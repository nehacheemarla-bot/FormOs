"""Validate FORMOS raw pose dataset files and emit a structured quality report."""

from __future__ import annotations

import argparse
import json
import math
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List

from pose_features import (
    CAMERA_ORIENTATIONS,
    PARTICIPANT_ID_RE,
    RECOGNITION_CLASS_LABELS,
    SCHEMA_VERSION,
    WINDOW_FEATURE_MANIFEST,
    build_windows_dataframe,
    load_raw_clips,
)


def validate_clips(
    clips: List[Dict[str, Any]],
    min_duration_ms: float = 2000.0,
    min_confidence: float = 0.55,
    min_clips_per_class: int = 4,
) -> Dict[str, Any]:
    class_dist = {label: 0 for label in RECOGNITION_CLASS_LABELS}
    participant_dist: Dict[str, int] = {}
    orientation_dist = {o: 0 for o in CAMERA_ORIENTATIONS}

    seen_ids = set()
    duplicate_ids: List[str] = []
    short_ids: List[str] = []
    low_conf_ids: List[str] = []
    invalid_schema_ids: List[str] = []

    valid_samples = 0
    rejected_samples = 0
    invalid_numeric = 0

    for clip in clips:
        cid = str(clip.get("clipId", "unknown_clip"))
        if cid in seen_ids:
            duplicate_ids.append(cid)
        seen_ids.add(cid)

        if clip.get("schemaVersion") != SCHEMA_VERSION or clip.get("consentAccepted") is not True:
            invalid_schema_ids.append(cid)

        pid = str(clip.get("participantId", ""))
        if not PARTICIPANT_ID_RE.match(pid):
            invalid_schema_ids.append(cid)
        else:
            participant_dist[pid] = participant_dist.get(pid, 0) + 1

        ex_id = clip.get("exerciseId")
        if ex_id in class_dist:
            class_dist[ex_id] += 1
        else:
            invalid_schema_ids.append(cid)

        orient = clip.get("cameraOrientation")
        if orient in orientation_dist:
            orientation_dist[orient] += 1

        valid_samples += int(clip.get("validFrameCount", 0))
        rejected_samples += int(clip.get("rejectedFrameCount", 0))

        duration_ms = float(clip.get("durationMs", 0.0))
        if duration_ms < min_duration_ms:
            short_ids.append(cid)

        samples = clip.get("samples", [])
        if not samples:
            low_conf_ids.append(cid)
        else:
            confs: List[float] = []
            prev_ts: float = -1.0
            for s in samples:
                ts = float(s.get("timestampMs", -1.0))
                conf = float(s.get("trackingConfidence", float("nan")))
                if not math.isfinite(ts) or ts <= prev_ts or not math.isfinite(conf):
                    invalid_numeric += 1
                else:
                    confs.append(conf)
                prev_ts = ts
                for lm in s.get("landmarks", []):
                    for k in ("x", "y", "z", "visibility"):
                        val = lm.get(k)
                        if not isinstance(val, (int, float)) or not math.isfinite(float(val)):
                            invalid_numeric += 1
            if not confs or (sum(confs) / len(confs)) < min_confidence:
                low_conf_ids.append(cid)

    df, rejected_windows = build_windows_dataframe(clips)
    missing_feature_vals = int(df[WINDOW_FEATURE_MANIFEST].isna().sum().sum()) if len(df) > 0 else 0

    underrepresented = [
        {"exerciseId": label, "clipCount": cnt}
        for label, cnt in class_dist.items()
        if cnt < min_clips_per_class
    ]

    warnings: List[str] = []
    if not clips:
        warnings.append("No genuine recorded clips exist in the dataset.")
    if duplicate_ids:
        warnings.append(f"Duplicate clip IDs detected: {', '.join(duplicate_ids)}.")
    if invalid_schema_ids:
        warnings.append(f"Schema/consent validation failed on {len(invalid_schema_ids)} clip(s).")
    if short_ids:
        warnings.append(f"{len(short_ids)} clip(s) shorter than {min_duration_ms}ms.")
    if low_conf_ids:
        warnings.append(f"{len(low_conf_ids)} clip(s) below tracking confidence {min_confidence}.")
    if underrepresented and clips:
        warnings.append(f"{len(underrepresented)} class(es) have fewer than {min_clips_per_class} clips.")
    if len(participant_dist) < 4 and clips:
        warnings.append(
            f"Only {len(participant_dist)} participant(s); 4+ recommended for 3 train_dev / 1 held-out test protocol."
        )

    return {
        "generatedAtIso": datetime.now(timezone.utc).isoformat(),
        "participantCount": len(participant_dist),
        "clipCount": len(clips),
        "validSampleCount": valid_samples,
        "rejectedSampleCount": rejected_samples,
        "featureWindowCount": int(len(df)),
        "rejectedWindowCount": int(rejected_windows),
        "windowFeatureCount": len(WINDOW_FEATURE_MANIFEST),
        "classDistribution": class_dist,
        "participantDistribution": participant_dist,
        "cameraOrientationDistribution": orientation_dist,
        "missingFeatureValuesCount": missing_feature_vals,
        "invalidNumericValuesCount": invalid_numeric,
        "duplicateClipIds": duplicate_ids,
        "invalidSchemaClipIds": sorted(set(invalid_schema_ids)),
        "shortClipIds": short_ids,
        "lowConfidenceClipIds": low_conf_ids,
        "underrepresentedClasses": underrepresented,
        "warnings": warnings,
        "hasBlockingIssues": bool(duplicate_ids or invalid_schema_ids or invalid_numeric > 0),
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Validate FORMOS raw pose dataset")
    parser.add_argument("--input", default="ml/datasets/raw", help="Path to raw JSON/JSONL or dir")
    parser.add_argument(
        "--output",
        default="ml/reports/dataset_validation_report.json",
        help="Path to write JSON validation report",
    )
    args = parser.parse_args()

    clips = load_raw_clips(Path(args.input), reject_synthetic=True)
    report = validate_clips(clips)
    out_path = Path(args.output)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(f"[validate_dataset] clips={report['clipCount']} windows={report['featureWindowCount']} report={out_path}")
    return 1 if report["hasBlockingIssues"] else 0


if __name__ == "__main__":
    raise SystemExit(main())
