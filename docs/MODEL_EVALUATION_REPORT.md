# FORMOS — Custom Exercise Classifier Evaluation Report

> **Status**: **MODEL_TRAINING_BLOCKED_NO_REAL_DATA** (`0` genuine clips collected).

## 1. Real-Data Evaluation Results
- **Accuracy / Macro-F1 / Confusion Matrix**: **Unavailable (`0` real participant clips in `ml/datasets/raw/`)**.
- **Pipeline Parity Test Evidence (Temp Synthetic Fixture Only — Not Real Accuracy)**:
  - `python -m unittest discover -s ml/scripts -p "test_*.py" -v` verified:
    - Empty raw folder triggers `MODEL_TRAINING_BLOCKED_NO_REAL_DATA` with `0` weight files created.
    - Training -> held-out participant evaluation -> 100-tree JSON artifact export -> `predict_proba_from_json_artifact` probability parity (`<= 1e-5` max error).
- Synthetic fixture results are never reported as human exercise classification accuracy.

## 2. Safeguards Implemented for Production Rollout
- `DEFAULT_CLASSIFIER_MIN_CONFIDENCE = 0.72` low-confidence rejection -> maps below-threshold predictions cleanly to `'unknown'`.
- Explicit `'idle'` rejection and `3`-window stability smoothing (`REQUIRED_STABLE_WINDOWS = 3`) in `AutoExerciseRecognizer`.
- Active workout sessions never silently switch exercises from classifier predictions; confirmed user switch banner is enforced.

## 3. Phase 5C.8 Re-Check
- Verified `ml/datasets/raw/` remains at `0` participant clips (`MODEL_TRAINING_BLOCKED_NO_REAL_DATA`); `python -m unittest discover -s ml/scripts -p "test_*.py" -v` re-verified `6` passing tests (`1.203s`) with manual selection + deterministic 10-exercise tracking active cleanly.
