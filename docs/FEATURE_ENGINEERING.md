# FORMOS — Landmark Normalization, Feature Engineering & Temporal Windows

Shared identically between TypeScript ([poseNormalization.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/ml/poseNormalization.ts), [featureExtraction.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/ml/featureExtraction.ts), [temporalWindowing.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/ml/temporalWindowing.ts)) and Python ([pose_features.py](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/ml/scripts/pose_features.py)).

## 1. Reproducible Landmark Normalization
1. **Space selection**: Prefer MediaPipe metric `worldLandmarks` (`world_3d`) when shoulder and hip anchor joints are finite and image-visible (`visibility >= 0.45`); otherwise fall back to aspect-corrected 2D normalized image landmarks `(x * imageAspectRatio, y, 0)` (`image_2d`).
2. **Origin**: Compute visible hip midpoint $\text{hipMid}$.
3. **Body Scale**: Compute visible shoulder midpoint $\text{shoulderMid}$ and Euclidean torso length $S = \|\text{shoulderMid} - \text{hipMid}\|_2$ (`S > 1e-4`).
4. **Normalized Coordinate**: $\hat{p}_i = \frac{p_i - \text{hipMid}}{S}$. Missing or occluded landmarks stay explicitly `null` (never zero-filled).

## 2. Per-Frame Features (`21` Ordered Kinematic Features)
Zero participant IDs, labels, filenames, or recording indices appear in feature vectors:
1–8. Interior joint angles (deg): `left_knee`, `right_knee`, `left_hip`, `right_hip`, `left_elbow`, `right_elbow`, `left_shoulder`, `right_shoulder`
9. `torso_inclination_deg`: Angle between `(shoulderMid - hipMid)` and upright up `(0, -1, 0)`
10. `hip_height_norm_y`: `ankleMid.y - hipMid.y` (in body-scale units)
11. `wrist_elevation_rel_shoulder`: `shoulderMid.y - wristMid.y` (positive when wrists rise above shoulders)
12. `knee_elevation_rel_hip`: `hipMid.y - kneeMid.y`
13. `ankle_separation_norm`: Euclidean distance between ankles in normalized units
14. `wrist_separation_norm`: Euclidean distance between wrists in normalized units
15. `shoulder_hip_alignment_y`: `|shoulderMid.y - hipMid.y|`
16. `hip_ankle_alignment_y`: `|hipMid.y - ankleMid.y|`
17. `lr_knee_angle_diff_deg`: `|left_knee_angle_deg - right_knee_angle_deg|`
18. `lr_hip_angle_diff_deg`: `|left_hip_angle_deg - right_hip_angle_deg|`
19. `mean_knee_angle_velocity_deg_s`: Clip-internal finite difference `Δmean_knee_angle / Δt_sec`
20. `mean_hip_angle_velocity_deg_s`: Clip-internal finite difference `Δmean_hip_angle / Δt_sec`
21. `wrist_elevation_velocity_s`: Clip-internal finite difference `Δwrist_elevation_rel_shoulder / Δt_sec`

## 3. Temporal Sliding Windows (`118` Features / Window)
- **Window duration**: `2000 ms` (`2.0 s`)
- **Target rate**: `15 Hz` (~30 target samples/window)
- **Stride**: `500 ms` (`0.5 s`)
- **Quality gate**: Rejects windows with `< 15` valid normalized frames or `valid_sample_ratio < 0.5`. Never crosses clip boundaries.
- **Window feature count (`WINDOW_FEATURE_MANIFEST`)**:
  - `18` static kinematic features × `6` statistics (`mean`, `std`, `min`, `max`, `range`, `delta`) = **108**
  - `3` velocity features × `3` statistics (`mean_abs`, `std`, `max_abs`) = **9**
  - `valid_sample_ratio` = **1**
  - **Total = 118 deterministic numeric features per window**.
