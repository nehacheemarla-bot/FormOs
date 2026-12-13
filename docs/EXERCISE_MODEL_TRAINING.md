# FORMOS — Custom Exercise Recognition Model Training (Phase 5C.3)

## 1. Current Dataset & Training Status
- **Status Code**: `MODEL_TRAINING_BLOCKED_NO_REAL_DATA`
- **Genuine Participant Clips Available (`ml/datasets/raw/`)**: **`0` clips (`0` participants, `0` extracted windows)**.
- Consistent with FORMOS honesty & anti-fabrication rules, **no synthetic dataset was generated to fake a trained classifier**, and **no weight file exists under `ml/models/`**.
- Both [train_exercise_classifier.py](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/ml/scripts/train_exercise_classifier.py) and [autoExerciseRecognizer.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/ml/autoExerciseRecognizer.ts) handle absent models safely:
  - Python trainer exits cleanly writing `MODEL_TRAINING_BLOCKED_NO_REAL_DATA` when real clips are absent.
  - Browser inference lazily checks `/models/exercise_classifier.json` and cleanly leaves manual exercise selection active (`classifierAvailable: false`) without calling Gemini or sending images over the network.

## 2. Implemented Reproducible Pipeline
Once genuine consented participant bundles (`p01`–`p04`) are placed in `ml/datasets/raw/`, run:
```powershell
python ml/scripts/train_exercise_classifier.py --input ml/datasets/raw --model-out ml/models/exercise_classifier.json --report-out ml/reports/model_training_report.json
```
- **Model**: `scikit-learn` `RandomForestClassifier(n_estimators=100, max_depth=12, min_samples_leaf=2, class_weight='balanced', random_state=42)` + `SimpleImputer(strategy='median')`.
- **Feature Ordering**: All `118` ordered kinematic & velocity window features from `WINDOW_FEATURE_MANIFEST`.
- **Anti-Leakage Split**: `LeaveOneGroupOut` participant cross-validation strictly inside `train_dev` participants; final held-out participant remains untouched until single-pass evaluation.
- **Browser Export Schema ([randomForestBrowserInference.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/ml/randomForestBrowserInference.ts))**: Exports validated flat decision trees, median imputation vector, class labels (`12`), metadata, and SHA-256 checksum verified deterministically in browser JavaScript with `<= 1e-5` probability parity against `sklearn.predict_proba`.
