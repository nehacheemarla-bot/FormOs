"""Extract normalized pose windows CSV & feature manifest from raw dataset files."""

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


def main() -> int:
    parser = argparse.ArgumentParser(description="Extract FORMOS temporal window features")
    parser.add_argument("--input", default="ml/datasets/raw")
    parser.add_argument("--output-dir", default="ml/datasets/processed")
    parser.add_argument("--window-ms", type=float, default=2000.0)
    parser.add_argument("--stride-ms", type=float, default=500.0)
    parser.add_argument("--target-fps", type=float, default=15.0)
    parser.add_argument("--min-valid-samples", type=int, default=15)
    args = parser.parse_args()

    clips = load_raw_clips(Path(args.input), reject_synthetic=True)
    df, rejected_windows = build_windows_dataframe(
        clips,
        window_duration_ms=args.window_ms,
        window_stride_ms=args.stride_ms,
        target_sample_rate_hz=args.target_fps,
        min_valid_samples=args.min_valid_samples,
    )

    out_dir = Path(args.output_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    csv_path = out_dir / "feature_windows.csv"
    df.to_csv(csv_path, index=False)

    manifest_path = out_dir / "feature_manifest.json"
    manifest = {
        "schemaVersion": SCHEMA_VERSION,
        "generatedAtIso": datetime.now(timezone.utc).isoformat(),
        "windowConfig": {
            "windowDurationMs": args.window_ms,
            "windowStrideMs": args.stride_ms,
            "targetSampleRateHz": args.target_fps,
            "minValidSamplesPerWindow": args.min_valid_samples,
        },
        "featureCount": len(WINDOW_FEATURE_MANIFEST),
        "featureNames": WINDOW_FEATURE_MANIFEST,
        "excludedNonFeatures": ["window_id", "clip_id", "participant_id", "exercise_id", "camera_orientation"],
    }
    manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")

    metadata_path = out_dir / "dataset_metadata.json"
    metadata = {
        "schemaVersion": SCHEMA_VERSION,
        "generatedAtIso": datetime.now(timezone.utc).isoformat(),
        "clipCount": len(clips),
        "windowCount": int(len(df)),
        "rejectedWindowCount": int(rejected_windows),
        "synthetic": False,
    }
    metadata_path.write_text(json.dumps(metadata, indent=2), encoding="utf-8")

    print(
        f"[extract_features] windows={len(df)} features={len(WINDOW_FEATURE_MANIFEST)} "
        f"csv={csv_path} manifest={manifest_path}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
