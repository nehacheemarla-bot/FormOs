# FORMOS — Exercise Recognition Model Evaluation Protocol

## 1. Anti-Leakage Split Strategy
- **Strict Grouping**: Every clip and every extracted temporal feature window belongs to a single `participantId`.
- **Forbidden Practices**: Random frame-level or random window-level splitting is strictly prohibited (overlapping 0.5s windows from the same clip share ~75% of frames).
- **Participant-Grouped Holdout**:
  - With **4 participants (`p01`–`p04`)**:
    - `3` participants form `train_dev` (evaluated internally via Leave-One-Participant-Out `LeaveOneGroupOut` cross-validation folds).
    - `1` independent participant forms the untouched held-out `test` set.
  - With **fewer than 4 participants**: `evaluationProtocolComplete` is explicitly flagged `false`; no independent generalization claim is allowed.

## 2. Rejection & Safety Boundaries (For Phase 5C.3)
- Classifying `'unknown'` training clips **does not** prove coverage over every possible human activity.
- Production inference must pair predicted class probabilities with confidence thresholding (`DEFAULT_CLASSIFIER_MIN_CONFIDENCE = 0.72` calibrated on `train_dev` validation folds) plus `'idle'` filtering.
- Metrics for future evaluation (`ml/reports/`): macro-F1, balanced accuracy, per-class precision/recall, confusion matrix on held-out participant `test` windows, and inference latency budget.
- Synthetic test accuracy must **never** be reported as real exercise recognition accuracy.
