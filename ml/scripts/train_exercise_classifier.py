"""FORMOS Phase 5C.3 Random Forest exercise recognition trainer, evaluator, and JSON exporter."""

from __future__ import annotations

import argparse
import hashlib
import json
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestClassifier
from sklearn.impute import SimpleImputer
from sklearn.metrics import (
    accuracy_score,
    classification_report,
    confusion_matrix,
    precision_recall_fscore_support,
)
from sklearn.model_selection import LeaveOneGroupOut

SCRIPTS_DIR = Path(__file__).resolve().parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from pose_features import (  # noqa: E402
    RECOGNITION_CLASS_LABELS,
    SCHEMA_VERSION,
    WINDOW_FEATURE_MANIFEST,
    build_windows_dataframe,
    load_raw_clips,
)
from split_dataset import generate_participant_split  # noqa: E402
from validate_dataset import validate_clips  # noqa: E402

MODEL_VERSION = "formos-rf-exercise-v1.0.0"
BLOCKED_NO_DATA_CODE = "MODEL_TRAINING_BLOCKED_NO_REAL_DATA"


def _serialize_tree(tree_: Any, model_classes: List[str], global_classes: Tuple[str, ...]) -> List[Dict[str, Any]]:
    """Serialize a fitted sklearn DecisionTreeClassifier into flat JSON tree nodes."""
    t = tree_.tree_
    # Map local model class indices -> global RECOGNITION_CLASS_LABELS indices
    class_map = {local_idx: global_classes.index(cls_name) for local_idx, cls_name in enumerate(model_classes)}
    nodes: List[Dict[str, Any]] = []
    for node_id in range(t.node_count):
        left = int(t.children_left[node_id])
        right = int(t.children_right[node_id])
        is_leaf = left == right
        if is_leaf:
            raw_counts = t.value[node_id][0]
            total = float(np.sum(raw_counts))
            probs = [0.0] * len(global_classes)
            if total > 0:
                for local_idx, val in enumerate(raw_counts):
                    probs[class_map[local_idx]] = round(float(val) / total, 6)
            nodes.append({"leaf": True, "probs": probs})
        else:
            nodes.append(
                {
                    "leaf": False,
                    "featureIndex": int(t.feature[node_id]),
                    "threshold": float(t.threshold[node_id]),
                    "left": left,
                    "right": right,
                }
            )
    return nodes


def predict_proba_from_json_artifact(artifact: Dict[str, Any], feature_row: List[Optional[float]]) -> List[float]:
    """Traverse serialized Random Forest trees deterministically using median imputation."""
    medians = artifact["imputerMedians"]
    x = [
        float(val) if (val is not None and not np.isnan(val) and np.isfinite(val)) else float(medians[i])
        for i, val in enumerate(feature_row)
    ]
    n_classes = len(artifact["classLabels"])
    acc = [0.0] * n_classes
    trees = artifact["trees"]
    for nodes in trees:
        idx = 0
        while not nodes[idx]["leaf"]:
            node = nodes[idx]
            idx = node["left"] if x[node["featureIndex"]] <= node["threshold"] else node["right"]
        probs = nodes[idx]["probs"]
        for c in range(n_classes):
            acc[c] += probs[c]
    n_trees = max(1, len(trees))
    return [v / n_trees for v in acc]


def train_and_export_classifier(
    input_path: Path,
    model_output_path: Path,
    report_output_path: Path,
    test_participant: Optional[str] = None,
) -> Dict[str, Any]:
    """Validate dataset, train RandomForestClassifier on genuine participant splits, and export JSON artifact."""
    clips = load_raw_clips(input_path, reject_synthetic=True)
    validation = validate_clips(clips)

    if len(clips) == 0 or validation["featureWindowCount"] == 0:
        blocked = {
            "status": BLOCKED_NO_DATA_CODE,
            "generatedAtIso": datetime.now(timezone.utc).isoformat(),
            "genuineClipsFound": len(clips),
            "genuineWindowsFound": validation["featureWindowCount"],
            "message": "Genuine consented participant recordings are absent under ml/datasets/raw; model training aborted cleanly without creating fake weights.",
            "validationSummary": validation,
        }
        report_output_path.parent.mkdir(parents=True, exist_ok=True)
        report_output_path.write_text(json.dumps(blocked, indent=2), encoding="utf-8")
        return blocked

    if validation["hasBlockingIssues"]:
        blocked = {
            "status": "MODEL_TRAINING_BLOCKED_INVALID_DATA",
            "generatedAtIso": datetime.now(timezone.utc).isoformat(),
            "warnings": validation["warnings"],
            "duplicateClipIds": validation["duplicateClipIds"],
            "invalidSchemaClipIds": validation["invalidSchemaClipIds"],
        }
        report_output_path.parent.mkdir(parents=True, exist_ok=True)
        report_output_path.write_text(json.dumps(blocked, indent=2), encoding="utf-8")
        return blocked

    df, _ = build_windows_dataframe(clips)
    split_manifest = generate_participant_split(clips, df, test_participant=test_participant)

    train_p = split_manifest["splits"]["train_dev"]["participants"]
    test_p = split_manifest["splits"]["test"]["participants"]

    train_df = df[df["participant_id"].isin(train_p)].reset_index(drop=True)
    test_df = df[df["participant_id"].isin(test_p)].reset_index(drop=True)

    X_train_raw = train_df[WINDOW_FEATURE_MANIFEST].to_numpy(dtype=np.float64)
    y_train = train_df["exercise_id"].astype(str).to_numpy()
    groups_train = train_df["participant_id"].astype(str).to_numpy()

    imputer = SimpleImputer(strategy="median")
    X_train = imputer.fit_transform(X_train_raw)
    medians = [
        0.0 if (m is None or not np.isfinite(m)) else round(float(m), 6)
        for m in imputer.statistics_
    ]

    # Participant-grouped CV on development set only (never touch held-out test set here)
    cv_scores: List[float] = []
    if len(set(groups_train)) >= 2:
        logo = LeaveOneGroupOut()
        for tr_idx, va_idx in logo.split(X_train, y_train, groups=groups_train):
            cv_clf = RandomForestClassifier(
                n_estimators=100,
                max_depth=12,
                min_samples_leaf=2,
                class_weight="balanced",
                random_state=42,
            )
            cv_clf.fit(X_train[tr_idx], y_train[tr_idx])
            va_preds = cv_clf.predict(X_train[va_idx])
            cv_scores.append(float(accuracy_score(y_train[va_idx], va_preds)))

    t0 = time.perf_counter()
    final_clf = RandomForestClassifier(
        n_estimators=100,
        max_depth=12,
        min_samples_leaf=2,
        class_weight="balanced",
        random_state=42,
    )
    final_clf.fit(X_train, y_train)
    train_duration_ms = round((time.perf_counter() - t0) * 1000.0, 2)

    # Final held-out test evaluation (single pass)
    eval_metrics: Dict[str, Any] = {
        "evaluatedOnHeldOutTest": len(test_df) > 0,
        "evaluationProtocolComplete": split_manifest["evaluationProtocolComplete"],
        "cvParticipantAccuracies": [round(s, 4) for s in cv_scores],
        "cvMeanAccuracy": round(float(np.mean(cv_scores)), 4) if cv_scores else None,
    }

    if len(test_df) > 0:
        X_test = imputer.transform(test_df[WINDOW_FEATURE_MANIFEST].to_numpy(dtype=np.float64))
        y_test = test_df["exercise_id"].astype(str).to_numpy()

        t_inf0 = time.perf_counter()
        y_pred = final_clf.predict(X_test)
        inf_ms = ((time.perf_counter() - t_inf0) * 1000.0) / max(1, len(X_test))

        prec, rec, f1, _ = precision_recall_fscore_support(
            y_test, y_pred, average="macro", zero_division=0
        )
        present_labels = sorted(set(y_test).union(set(y_pred)))
        cm = confusion_matrix(y_test, y_pred, labels=present_labels).tolist()
        per_class = classification_report(
            y_test, y_pred, output_dict=True, zero_division=0
        )
        eval_metrics.update(
            {
                "testSampleCount": int(len(test_df)),
                "accuracy": round(float(accuracy_score(y_test, y_pred)), 4),
                "macroPrecision": round(float(prec), 4),
                "macroRecall": round(float(rec), 4),
                "macroF1": round(float(f1), 4),
                "confusionLabels": present_labels,
                "confusionMatrix": cm,
                "perClassMetrics": per_class,
                "avgInferenceLatencyMs": round(inf_ms, 4),
            }
        )

    model_classes = [str(c) for c in final_clf.classes_]
    serialized_trees = [
        _serialize_tree(est, model_classes, RECOGNITION_CLASS_LABELS)
        for est in final_clf.estimators_
    ]

    core_payload = {
        "modelVersion": MODEL_VERSION,
        "featureSchemaVersion": SCHEMA_VERSION,
        "algorithm": "RandomForestClassifier",
        "hyperparameters": {
            "n_estimators": 100,
            "max_depth": 12,
            "min_samples_leaf": 2,
            "class_weight": "balanced",
            "random_state": 42,
        },
        "orderedFeatureNames": list(WINDOW_FEATURE_MANIFEST),
        "classLabels": list(RECOGNITION_CLASS_LABELS),
        "imputerMedians": medians,
        "trees": serialized_trees,
    }
    checksum = hashlib.sha256(
        json.dumps(core_payload, sort_keys=True).encode("utf-8")
    ).hexdigest()

    artifact = {
        **core_payload,
        "checksumSha256": checksum,
        "trainingMetadata": {
            "trainedAtIso": datetime.now(timezone.utc).isoformat(),
            "clipCount": validation["clipCount"],
            "windowCount": int(len(df)),
            "trainWindowCount": int(len(train_df)),
            "testWindowCount": int(len(test_df)),
            "participantDistribution": validation["participantDistribution"],
            "cameraOrientationDistribution": validation["cameraOrientationDistribution"],
            "trainingDurationMs": train_duration_ms,
        },
        "evaluationMetadata": eval_metrics,
    }

    # Verify sklearn predict_proba matches exported JSON forest on sample windows
    sample_verify_count = min(5, len(X_train))
    max_prob_diff = 0.0
    for idx in range(sample_verify_count):
        sk_probs = np.zeros(len(RECOGNITION_CLASS_LABELS), dtype=np.float64)
        raw_sk = final_clf.predict_proba(X_train[idx : idx + 1])[0]
        for li, cls_name in enumerate(model_classes):
            sk_probs[RECOGNITION_CLASS_LABELS.index(cls_name)] = float(raw_sk[li])
        json_probs = np.array(
            predict_proba_from_json_artifact(artifact, [None if np.isnan(v) else float(v) for v in X_train_raw[idx]]),
            dtype=np.float64,
        )
        max_prob_diff = max(max_prob_diff, float(np.max(np.abs(sk_probs - json_probs))))

    model_output_path.parent.mkdir(parents=True, exist_ok=True)
    serialized = json.dumps(artifact, indent=2)
    model_output_path.write_text(serialized, encoding="utf-8")

    summary_report = {
        "status": "TRAINED",
        "modelVersion": MODEL_VERSION,
        "artifactPath": str(model_output_path),
        "artifactSizeBytes": len(serialized.encode("utf-8")),
        "checksumSha256": checksum,
        "pythonJsonMaxProbDiff": round(max_prob_diff, 8),
        "trainingMetadata": artifact["trainingMetadata"],
        "evaluationMetadata": eval_metrics,
    }
    report_output_path.parent.mkdir(parents=True, exist_ok=True)
    report_output_path.write_text(json.dumps(summary_report, indent=2), encoding="utf-8")
    return summary_report


def main() -> int:
    parser = argparse.ArgumentParser(description="Train FORMOS RandomForest exercise classifier")
    parser.add_argument("--input", default="ml/datasets/raw")
    parser.add_argument("--model-out", default="ml/models/exercise_classifier.json")
    parser.add_argument("--report-out", default="ml/reports/model_training_report.json")
    parser.add_argument("--test-participant", default=None)
    args = parser.parse_args()

    res = train_and_export_classifier(
        Path(args.input),
        Path(args.model_out),
        Path(args.report_out),
        test_participant=args.test_participant,
    )
    print(f"[train_exercise_classifier] status={res['status']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
