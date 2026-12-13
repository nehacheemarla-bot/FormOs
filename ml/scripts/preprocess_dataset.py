"""End-to-end FORMOS dataset preprocessing pipeline (validate -> extract -> split -> summary)."""

from __future__ import annotations

import argparse
import json
from datetime import datetime, timezone
from pathlib import Path

from pose_features import (
    SCHEMA_VERSION,
    WINDOW_FEATURE_MANIFEST,
    build_windows_dataframe,
    load_raw_clips,
)
from split_dataset import generate_participant_split
from validate_dataset import validate_clips


def run_pipeline(
    input_path: Path,
    processed_dir: Path,
    splits_dir: Path,
    reports_dir: Path,
    test_participant: str | None = None,
) -> int:
    clips = load_raw_clips(input_path, reject_synthetic=True)
    report = validate_clips(clips)

    reports_dir.mkdir(parents=True, exist_ok=True)
    processed_dir.mkdir(parents=True, exist_ok=True)
    splits_dir.mkdir(parents=True, exist_ok=True)

    (reports_dir / "dataset_validation_report.json").write_text(
        json.dumps(report, indent=2), encoding="utf-8"
    )

    df, rejected_windows = build_windows_dataframe(clips)
    df.to_csv(processed_dir / "feature_windows.csv", index=False)

    manifest = {
        "schemaVersion": SCHEMA_VERSION,
        "generatedAtIso": datetime.now(timezone.utc).isoformat(),
        "windowConfig": {
            "windowDurationMs": 2000.0,
            "windowStrideMs": 500.0,
            "targetSampleRateHz": 15.0,
            "minValidSamplesPerWindow": 15,
        },
        "featureCount": len(WINDOW_FEATURE_MANIFEST),
        "featureNames": WINDOW_FEATURE_MANIFEST,
    }
    (processed_dir / "feature_manifest.json").write_text(
        json.dumps(manifest, indent=2), encoding="utf-8"
    )

    metadata = {
        "schemaVersion": SCHEMA_VERSION,
        "generatedAtIso": datetime.now(timezone.utc).isoformat(),
        "clipCount": len(clips),
        "participantCount": report["participantCount"],
        "windowCount": int(len(df)),
        "rejectedWindowCount": int(rejected_windows),
        "synthetic": False,
    }
    (processed_dir / "dataset_metadata.json").write_text(
        json.dumps(metadata, indent=2), encoding="utf-8"
    )

    split_manifest = generate_participant_split(clips, df, test_participant=test_participant)
    (splits_dir / "split_manifest.json").write_text(
        json.dumps(split_manifest, indent=2), encoding="utf-8"
    )

    print(
        f"[preprocess_dataset] clips={len(clips)} windows={len(df)} "
        f"features={len(WINDOW_FEATURE_MANIFEST)} "
        f"protocolComplete={split_manifest['evaluationProtocolComplete']}"
    )
    return 1 if report["hasBlockingIssues"] else 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Run full FORMOS Phase 5C.2 dataset preprocessing pipeline")
    parser.add_argument("--input", default="ml/datasets/raw")
    parser.add_argument("--processed-dir", default="ml/datasets/processed")
    parser.add_argument("--splits-dir", default="ml/datasets/splits")
    parser.add_argument("--reports-dir", default="ml/reports")
    parser.add_argument("--test-participant", default=None)
    args = parser.parse_args()

    return run_pipeline(
        Path(args.input),
        Path(args.processed_dir),
        Path(args.splits_dir),
        Path(args.reports_dir),
        test_participant=args.test_participant,
    )


if __name__ == "__main__":
    raise SystemExit(main())
