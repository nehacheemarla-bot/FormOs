"""Unit tests for Phase 5C.3 RandomForest training, evaluation, JSON export & prediction parity."""

from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPTS_DIR = Path(__file__).resolve().parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from test_preprocessing import make_synthetic_clip  # noqa: E402
from train_exercise_classifier import (  # noqa: E402
    BLOCKED_NO_DATA_CODE,
    predict_proba_from_json_artifact,
    train_and_export_classifier,
)
from pose_features import WINDOW_FEATURE_MANIFEST, build_windows_dataframe  # noqa: E402


class TestTrainingPipeline(unittest.TestCase):
    def test_blocks_cleanly_when_no_real_data_exists(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            empty_raw = root / "raw"
            empty_raw.mkdir()
            report_path = root / "reports" / "status.json"
            model_path = root / "models" / "model.json"

            res = train_and_export_classifier(empty_raw, model_path, report_path)
            self.assertEqual(res["status"], BLOCKED_NO_DATA_CODE)
            self.assertFalse(model_path.exists())
            self.assertTrue(report_path.exists())

    def test_trains_evaluates_exports_and_matches_json_parity_in_temp_dir(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            raw_dir = root / "raw"
            raw_dir.mkdir()
            clips = [
                make_synthetic_clip("s1", "p01", "bodyweight_squat"),
                make_synthetic_clip("s2", "p02", "bodyweight_squat"),
                make_synthetic_clip("s3", "p03", "push_up"),
                make_synthetic_clip("s4", "p04", "push_up"),
                make_synthetic_clip("s5", "p01", "forearm_plank"),
                make_synthetic_clip("s6", "p03", "forearm_plank"),
                make_synthetic_clip("s7", "p02", "idle"),
                make_synthetic_clip("s8", "p04", "idle"),
            ]
            bundle = {
                "schemaVersion": "1.0.0",
                "datasetType": "formos_raw_pose_dataset",
                "synthetic": False,
                "exportedAtIso": "2026-12-11T17:00:00Z",
                "privacyNotice": "Temp test fixture",
                "clips": clips,
            }
            (raw_dir / "clips.json").write_text(json.dumps(bundle), encoding="utf-8")

            model_path = root / "models" / "classifier.json"
            report_path = root / "reports" / "train_report.json"

            res = train_and_export_classifier(raw_dir, model_path, report_path, test_participant="p04")
            self.assertEqual(res["status"], "TRAINED")
            self.assertTrue(model_path.exists())
            self.assertLessEqual(res["pythonJsonMaxProbDiff"], 1e-5)

            artifact = json.loads(model_path.read_text(encoding="utf-8"))
            self.assertEqual(artifact["orderedFeatureNames"], WINDOW_FEATURE_MANIFEST)
            self.assertEqual(len(artifact["trees"]), 100)

            df, _ = build_windows_dataframe([clips[0]])
            row = [None if (v != v) else float(v) for v in df[WINDOW_FEATURE_MANIFEST].iloc[0].tolist()]
            probs = predict_proba_from_json_artifact(artifact, row)
            self.assertEqual(len(probs), 12)
            self.assertAlmostEqual(sum(probs), 1.0, places=4)


if __name__ == "__main__":
    unittest.main()
