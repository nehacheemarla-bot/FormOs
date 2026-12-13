# FORMOS — Team Dataset Collection Guide (Phase 5C.2)

> **Important**: Only collect genuine consented team recordings. Never import synthetic test fixtures into the training dataset, never store video/audio/names/emails, and only perform exercises comfortably with rest breaks between clips.

---

## 1. Opening the Dataset Collector
1. Start the FORMOS backend (`npm run dev:server`) and frontend (`npm run dev:client`).
2. Open `http://localhost:5173/diagnostics/dataset` in Chrome/Edge (or click **ML Dataset Collector** inside `/diagnostics`).
3. Confirm **Workout Status** is `idle`, `ready`, or `planning`. Dataset collection is intentionally locked whenever a workout is `active`, `paused`, or `resting`.

---

## 2. Anonymous Participant IDs & Consent
Assign each team member a fixed anonymous identifier (no names or emails):
- Member 1: `p01`
- Member 2: `p02`
- Member 3: `p03`
- Member 4: `p04`

Check the **Participant Consent & Biometric Privacy Guard** box only after the participant understands that normalized MediaPipe pose landmarks (`x`, `y`, `z`, `visibility`) are saved locally under `formos.ml_dataset.v1`. Zero webcam video, images, audio, names, emails, or API keys are recorded.

---

## 3. Recommended Camera Orientations
Select the exercise class (`10` exercises + `idle` + `unknown`). Camera orientation auto-suggests the optimal setup:
- **Side profile / 45 deg (`side_profile` / `side_or_45_deg`)**: `bodyweight_squat`, `push_up`, `forward_lunge`, `forearm_plank`, `mountain_climber`, `crunch`, `glute_bridge`, `calf_raise`.
- **Front / 45 deg (`front_facing` / `front_or_45_deg`)**: `jumping_jack`, `high_knees`, `idle`, `unknown`.

Position the camera 2–3 meters back so head shoulders, hips, knees, and ankles stay inside the frame.

---

## 4. Recording Workflow per Clip
1. Enable the shared camera in the preview card (ensure green **Tracking active** badge and visible skeleton overlay).
2. Enter your anonymous ID (`p01`–`p04`), select the exercise class, confirm duration (**10 seconds recommended**) and countdown (**3s or 5s**).
3. Click **Start Recording**, step into position during the countdown, and perform steady, natural reps (or stationary pose for `idle`, or non-catalogue movement like bicep curls / shadow boxing for `unknown`).
4. Click **Stop & Review** early if fatigued, or let the 10s timer complete automatically.
5. Inspect the **Clip Review Required** summary:
   - Aim for **Valid samples >= 100** (~15 Hz over 10s) and minimal **Rejected frames**.
   - Click **Save Clip** if quality is good, or **Discard Clip** and re-record if tracking dropped.

### Recommended Minimum Collection Target (Per Participant)
Collect at least **2–4 clips × 10 seconds** per class per participant (`p01`–`p04`) across comfortable sessions with breaks.

---

## 5. Exporting, Merging Team Data & Running Preprocessing
1. Each participant clicks **Export Raw JSON** (`formos_raw_dataset_YYYY-MM-DD.json`) and saves their file under `ml/datasets/raw/` (for example `ml/datasets/raw/p01_dataset.json`, `p02_dataset.json`, `p03_dataset.json`, `p04_dataset.json`).
2. Or import teammates' JSON/JSONL files directly into one browser via **Import JSON / JSONL**.
3. Run the Python validation, feature extraction, and participant-split pipeline from `FormOsv1/`:
   ```powershell
   python ml/scripts/preprocess_dataset.py --input ml/datasets/raw
   ```
4. Inspect generated reports under `ml/reports/dataset_validation_report.json` and `ml/datasets/splits/split_manifest.json` (`ml/datasets/*` and `ml/reports/*` remain ignored by `.gitignore`).
