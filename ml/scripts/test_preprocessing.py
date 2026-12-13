"""Unit tests for FORMOS Phase 5C.2 Python preprocessing scripts using synthetic fixtures."""

from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPTS_DIR = Path(__file__).resolve().parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from pose_features import (  # noqa: E402
    WINDOW_FEATURE_MANIFEST,
    build_windows_dataframe,
    normalize_pose_sample,
)
from preprocess_dataset import run_pipeline  # noqa: E402
from split_dataset import generate_participant_split  # noqa: E402
from validate_dataset import validate_clips  # noqa: E402


def make_synthetic_sample(ts_ms: float, hip_y: float = 0.55) -> dict:
    """Create a 33-landmark synthetic fixture purely for unit testing."""
    landmarks = [{"x": 0.5, "y": 0.5, "z": 0.0, "visibility": 0.9} for _ in range(33)]
    landmarks[11] = {"x": 0.44, "y": 0.30, "z": 0.0, "visibility": 0.95}
    landmarks[12] = {"x": 0.56, "y": 0.30, "z": 0.0, "visibility": 0.95}
    landmarks[13] = {"x": 0.40, "y": 0.44, "z": 0.0, "visibility": 0.92}
    landmarks[14] = {"x": 0.60, "y": 0.44, "z": 0.0, "visibility": 0.92}
    landmarks[15] = {"x": 0.39, "y": 0.56, "z": 0.0, "visibility": 0.9}
    landmarks[16] = {"x": 0.61, "y": 0.56, "z": 0.0, "visibility": 0.9}
    landmarks[23] = {"x": 0.45, "y": hip_y, "z": 0.0, "visibility": 0.95}
    landmarks[24] = {"x": 0.55, "y": hip_y, "z": 0.0, "visibility": 0.95}
    landmarks[25] = {"x": 0.45, "y": 0.74, "z": 0.0, "visibility": 0.93}
    landmarks[26] = {"x": 0.55, "y": 0.74, "z": 0.0, "visibility": 0.93}
    landmarks[27] = {"x": 0.45, "y": 0.92, "z": 0.0, "visibility": 0.9}
    landmarks[28] = {"x": 0.55, "y": 0.92, "z": 0.0, "visibility": 0.9}
    return {
        "timestampMs": ts_ms,
        "landmarks": landmarks,
        "trackingConfidence": 0.92,
        "imageAspectRatio": 16 / 9,
    }


def make_synthetic_clip(clip_id: str, participant_id: str, exercise_id: str, frames: int = 45) -> dict:
    samples = [make_synthetic_sample(i * 67.0, hip_y=0.52 + 0.06 * ((i % 10) / 10.0)) for i in range(frames)]
    return {
        "schemaVersion": "1.0.0",
        "clipId": clip_id,
        "participantId": participant_id,
        "exerciseId": exercise_id,
        "cameraOrientation": "side_or_45_deg",
        "consentAccepted": True,
        "consentVersion": "formos-ml-consent-v1",
        "captureTimestamp": "2026-12-11T17:00:00Z",
        "targetSampleRateHz": 15,
        "durationMs": (frames - 1) * 67.0,
        "actualSampleRate": 14.9,
        "modelVersion": "synthetic-fixture",
        "frameCount": frames,
        "validFrameCount": frames,
        "rejectedFrameCount": 0,
        "samples": samples,
    }


class TestPythonPreprocessing(unittest.TestCase):
    def test_feature_manifest_count_and_no_leakage_columns(self) -> None:
        self.assertEqual(len(WINDOW_FEATURE_MANIFEST), 118)
        for forbidden in ("participant_id", "exercise_id", "clip_id", "window_id"):
            self.assertNotIn(forbidden, WINDOW_FEATURE_MANIFEST)

    def test_normalization_preserves_missing_landmark_as_none(self) -> None:
        sample = make_synthetic_sample(0.0)
        sample["landmarks"][15]["visibility"] = 0.1  # hidden left wrist
        valid, norm_pts, scale = normalize_pose_sample(sample)
        self.assertTrue(valid)
        self.assertIsNotNone(scale)
        self.assertIsNone(norm_pts[15])

    def test_window_boundaries_and_participant_split_isolation(self) -> None:
        clips = [
            make_synthetic_clip("c1", "p01", "bodyweight_squat"),
            make_synthetic_clip("c2", "p02", "push_up"),
            make_synthetic_clip("c3", "p03", "forward_lunge"),
            make_synthetic_clip("c4", "p04", "calf_raise"),
        ]
        df, _ = build_windows_dataframe(clips)
        self.assertGreater(len(df), 0)
        # Ensure each window maps to exactly one clip and participant.
        self.assertEqual(len(df[df["clip_id"] == "c1"]["participant_id"].unique()), 1)

        split = generate_participant_split(clips, df)
        self.assertTrue(split["evaluationProtocolComplete"])
        train_p = set(split["splits"]["train_dev"]["participants"])
        test_p = set(split["splits"]["test"]["participants"])
        self.assertEqual(len(train_p.intersection(test_p)), 0)

    def test_end_to_end_pipeline_outputs_in_temp_dir(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            raw_dir = root / "raw"
            raw_dir.mkdir()
            bundle = {
                "schemaVersion": "1.0.0",
                "datasetType": "formos_raw_pose_dataset",
                "synthetic": False,
                "exportedAtIso": "2026-12-11T17:00:00Z",
                "privacyNotice": "Synthetic test bundle in temp dir",
                "clips": [
                    make_synthetic_clip("c1", "p01", "bodyweight_squat"),
                    make_synthetic_clip("c2", "p02", "push_up"),
                    make_synthetic_clip("c3", "p03", "forearm_plank"),
                    make_synthetic_clip("c4", "p04", "idle"),
                ],
            }
            (raw_dir / "bundle.json").write_text(json.dumps(bundle), encoding="utf-8")

            rc = run_pipeline(
                raw_dir,
                root / "processed",
                root / "splits",
                root / "reports",
            )
            self.assertEqual(rc, 0)
            self.assertTrue((root / "processed" / "feature_windows.csv").exists())
            self.assertTrue((root / "processed" / "feature_manifest.json").exists())
            self.assertTrue((root / "splits" / "split_manifest.json").exists())
            self.assertTrue((root / "reports" / "dataset_validation_report.json").exists())


if __name__ == "__main__":
    unittest.main()
