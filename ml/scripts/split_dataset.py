"""Create leak-free participant-grouped train_dev / held-out test split manifest."""

from __future__ import annotations

import argparse
import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

import pandas as pd
from sklearn.model_selection import LeaveOneGroupOut

from pose_features import load_raw_clips


def generate_participant_split(
    clips: List[Dict[str, Any]],
    windows_df: Optional[pd.DataFrame] = None,
    test_participant: Optional[str] = None,
) -> Dict[str, Any]:
    participants = sorted({str(c["participantId"]) for c in clips})
    total_windows = int(len(windows_df)) if windows_df is not None else 0
    warnings: List[str] = []

    if len(participants) < 2:
        warnings.append(
            "Independent evaluation incomplete: at least 2 participants required (4 recommended: 3 train_dev + 1 held-out test)."
        )
        return {
            "generatedAtIso": datetime.now(timezone.utc).isoformat(),
            "strategy": "participant_grouped_holdout",
            "totalParticipants": len(participants),
            "totalClips": len(clips),
            "totalWindows": total_windows,
            "evaluationProtocolComplete": False,
            "warnings": warnings,
            "splits": {
                "train_dev": {
                    "participants": participants,
                    "clipIds": [c["clipId"] for c in clips],
                    "windowCount": total_windows,
                    "cvFolds": [],
                },
                "test": {"participants": [], "clipIds": [], "windowCount": 0},
            },
        }

    chosen_test = test_participant if test_participant in participants else participants[-1]
    train_dev_p = [p for p in participants if p != chosen_test]
    test_p = [chosen_test]

    protocol_complete = len(train_dev_p) >= 3 and len(test_p) >= 1
    if not protocol_complete:
        warnings.append(
            f"Only {len(participants)} participants found ({len(train_dev_p)} train_dev, 1 test); >= 4 recommended."
        )

    train_clips = [c["clipId"] for c in clips if c["participantId"] in train_dev_p]
    test_clips = [c["clipId"] for c in clips if c["participantId"] in test_p]

    train_windows = (
        int(windows_df[windows_df["participant_id"].isin(train_dev_p)].shape[0])
        if windows_df is not None and len(windows_df) > 0
        else 0
    )
    test_windows = (
        int(windows_df[windows_df["participant_id"].isin(test_p)].shape[0])
        if windows_df is not None and len(windows_df) > 0
        else 0
    )

    cv_folds: List[Dict[str, Any]] = []
    if len(train_dev_p) >= 2:
        logo = LeaveOneGroupOut()
        dummy_idx = list(range(len(train_dev_p)))
        for fold_idx, (tr_pos, va_pos) in enumerate(logo.split(dummy_idx, groups=train_dev_p)):
            cv_folds.append(
                {
                    "foldIndex": fold_idx,
                    "validationParticipant": train_dev_p[int(va_pos[0])],
                    "trainParticipants": [train_dev_p[int(i)] for i in tr_pos],
                }
            )

    return {
        "generatedAtIso": datetime.now(timezone.utc).isoformat(),
        "strategy": "participant_grouped_holdout",
        "totalParticipants": len(participants),
        "totalClips": len(clips),
        "totalWindows": total_windows,
        "evaluationProtocolComplete": protocol_complete,
        "warnings": warnings,
        "splits": {
            "train_dev": {
                "participants": train_dev_p,
                "clipIds": train_clips,
                "windowCount": train_windows,
                "cvFolds": cv_folds,
            },
            "test": {
                "participants": test_p,
                "clipIds": test_clips,
                "windowCount": test_windows,
            },
        },
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Create FORMOS participant-grouped splits")
    parser.add_argument("--input", default="ml/datasets/raw")
    parser.add_argument("--windows-csv", default="ml/datasets/processed/feature_windows.csv")
    parser.add_argument("--output", default="ml/datasets/splits/split_manifest.json")
    parser.add_argument("--test-participant", default=None)
    args = parser.parse_args()

    clips = load_raw_clips(Path(args.input), reject_synthetic=True)
    csv_path = Path(args.windows_csv)
    windows_df = pd.read_csv(csv_path) if csv_path.exists() else None
    manifest = generate_participant_split(clips, windows_df, args.test_participant)

    out_path = Path(args.output)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(
        f"[split_dataset] participants={manifest['totalParticipants']} "
        f"protocolComplete={manifest['evaluationProtocolComplete']} out={out_path}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
