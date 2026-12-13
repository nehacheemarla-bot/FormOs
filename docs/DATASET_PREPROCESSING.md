# FORMOS — Dataset Preprocessing Pipeline Guide

## 1. Python Environment Requirements
Verified workspace environment (`Python 3.10.8`):
- Dependencies declared in [requirements.txt](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/ml/requirements.txt): `numpy>=2.0,<3.0`, `pandas>=2.2,<3.0`, `scikit-learn>=1.5,<2.0`.
- Install (only needed inside a fresh virtualenv):
  ```powershell
  python -m pip install -r ml/requirements.txt
  ```

## 2. Reproducible Pipeline Commands (Run from `FormOsv1/`)
- **Run full pipeline (`validate -> extract -> split -> metadata`)**:
  ```powershell
  python ml/scripts/preprocess_dataset.py --input ml/datasets/raw --processed-dir ml/datasets/processed --splits-dir ml/datasets/splits --reports-dir ml/reports
  ```
- **Validate raw clips only**:
  ```powershell
  python ml/scripts/validate_dataset.py --input ml/datasets/raw --output ml/reports/dataset_validation_report.json
  ```
- **Extract feature windows CSV & manifest**:
  ```powershell
  python ml/scripts/extract_features.py --input ml/datasets/raw --output-dir ml/datasets/processed
  ```
- **Create participant-grouped splits**:
  ```powershell
  python ml/scripts/split_dataset.py --input ml/datasets/raw --windows-csv ml/datasets/processed/feature_windows.csv --output ml/datasets/splits/split_manifest.json
  ```
- **Summarize dataset coverage**:
  ```powershell
  python ml/scripts/dataset_summary.py --input ml/datasets/raw --output ml/reports/dataset_summary.json
  ```
- **Run Python preprocessing unit tests (synthetic fixtures only)**:
  ```powershell
  python -m unittest discover -s ml/scripts -p "test_*.py" -v
  ```

## 3. External Dataset Policy
ExerciseDB metadata is used strictly for demonstration display & UI catalogue enrichment. Media from ExerciseDB is **never downloaded, scraped, or included in ML datasets** unless explicit licensing allows model training.
