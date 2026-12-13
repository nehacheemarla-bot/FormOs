"""Summarize raw dataset inventory and class/participant/orientation coverage."""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from pose_features import load_raw_clips
from validate_dataset import validate_clips


def main() -> int:
    parser = argparse.ArgumentParser(description="Summarize FORMOS dataset coverage")
    parser.add_argument("--input", default="ml/datasets/raw")
    parser.add_argument("--output", default="ml/reports/dataset_summary.json")
    args = parser.parse_args()

    clips = load_raw_clips(Path(args.input), reject_synthetic=True)
    report = validate_clips(clips)
    out_path = Path(args.output)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(report, indent=2), encoding="utf-8")

    print(f"Participants: {report['participantCount']}")
    print(f"Total clips: {report['clipCount']} (valid samples: {report['validSampleCount']}, rejected: {report['rejectedSampleCount']})")
    print(f"Feature windows: {report['featureWindowCount']} x {report['windowFeatureCount']} features")
    if report["warnings"]:
        print("Warnings:")
        for w in report["warnings"]:
            print(f"  - {w}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
