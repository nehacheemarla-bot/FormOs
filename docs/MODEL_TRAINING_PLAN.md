# FORMOS — Custom Exercise Recognition ML Plan (Phase 5C.2 Contracts & Pipeline)

> **Status**: Phase 5C.2 Dataset Collection Laboratory, Reproducible Feature Engineering, and Python Preprocessing Pipeline implemented. **Zero genuine human clips collected yet (`0` real training samples)**; classifier training remains intentionally deferred until Phase 5C.3 after team dataset collection.

## 1. Documented Contracts (`src/ml/`)
- **Classes (`RECOGNITION_CLASS_LABELS`, 12 total)**: All `10` registered `SupportedExerciseId` movements + `'idle'` + `'unknown'`.
- **Raw Dataset Schema (`src/ml/datasetTypes.ts`)**: `DATASET_SCHEMA_VERSION = '1.0.0'`, anonymous participant IDs (`p01`–`p04`), explicit consent guard, normalized 33 image landmarks, optional 3D `worldLandmarks`, tracking confidence, image aspect ratio, and non-duplicated actual-timestamp sampling (`~15 Hz`).
- **Normalization & Features (`poseNormalization.ts`, `featureExtraction.ts`, `ml/scripts/pose_features.py`)**: Hip-midpoint centering, torso-length normalization, `21` kinematic/velocity per-frame features, expanded into **118 deterministic window features** (`2.0 s` window, `0.5 s` stride).
- **Validation & Leak-Free Splits (`datasetValidation.ts`, `split_dataset.py`)**: Strict participant-grouped holdout (`3 train_dev / 1 held-out test` protocol).

## 2. Scaffolded Directories
- `ml/scripts/` — Python `3.10.8` preprocessing suite (`validate_dataset.py`, `extract_features.py`, `split_dataset.py`, `dataset_summary.py`, `preprocess_dataset.py`, `test_preprocessing.py`)
- `ml/datasets/raw/`, `ml/datasets/processed/`, `ml/datasets/splits/` — Excluded from Git by `.gitignore`
- `ml/models/` — Deferred to Phase 5C.3
- `ml/reports/` — Dataset quality & validation reports (excluded from Git by `.gitignore`)
