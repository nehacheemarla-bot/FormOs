# FORMOS — Raw Pose Dataset Schema (`v1.0.0`)

Defined authoritatively in [datasetTypes.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/ml/datasetTypes.ts) and [datasetStorage.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/ml/datasetStorage.ts).

## 1. Storage & Export Containers
- **Browser Isolation Key**: `formos.ml_dataset.v1` (completely separate from `formos.workout_sessions.v1`, `formos.recommendations.v1`, `formos.trainer_memory.v1`, and `formos.coaching_verification.v1`).
- **Bundle JSON (`RawDatasetBundleSchema`)**:
  - `schemaVersion`: `"1.0.0"`
  - `datasetType`: `"formos_raw_pose_dataset"`
  - `synthetic`: `false` (any bundle tagged `true` is rejected from real dataset imports)
  - `exportedAtIso`: ISO-8601 UTC timestamp
  - `privacyNotice`: Biometric/consent disclosure
  - `clips`: `RawRecordedClip[]`
- **JSONL Export**: One serialized `RawRecordedClip` JSON object per line (`*.jsonl`).

## 2. Clip Record (`RawRecordedClipSchema`)
| Field | Type | Constraints / Notes |
|---|---|---|
| `schemaVersion` | `"1.0.0"` | Exact schema gate |
| `clipId` | `string` | Unique identifier; duplicate IDs rejected |
| `participantId` | `string` | Anonymous regex `^[a-zA-Z0-9][a-zA-Z0-9_-]{1,31}$` (blocks `@`) |
| `exerciseId` | enum | `10` exercises + `'idle'` + `'unknown'` |
| `cameraOrientation` | enum | `side_profile`, `side_or_45_deg`, `front_facing`, `front_or_45_deg` |
| `consentAccepted` | `true` | Must be explicitly true |
| `consentVersion` | `"formos-ml-consent-v1"` | Consent audit version |
| `captureTimestamp` | `string` | ISO-8601 capture timestamp |
| `targetSampleRateHz` | `number` | Default `15` FPS |
| `durationMs` | `number` | Actual observed clip span in ms |
| `actualSampleRate` | `number` | Measured rate from actual frame timestamps |
| `modelVersion` | `string` | Landmarker delegate identifier |
| `frameCount` | `int` | `validFrameCount + rejectedFrameCount` |
| `validFrameCount` | `int` | Accepted sample count |
| `rejectedFrameCount` | `int` | Rejected frame count (tracking loss / low visibility / NaN / non-monotonic) |
| `samples` | `RawPoseSample[]` | Timestamped MediaPipe pose frames (~15 Hz max, never duplicated) |

## 3. Pose Sample (`RawPoseSampleSchema`)
Reuses `TimestampedPoseSampleSchema` fields:
- `timestampMs` (relative ms from capture start, strictly increasing)
- `landmarks` (`33` BlazePose normalized image landmarks `{ x, y, z, visibility, presence? }`)
- `worldLandmarks` (optional `33` metric 3D landmarks when finite)
- `trackingConfidence` (mean landmark visibility `[0..1]`)
- `imageAspectRatio` (actual video width / height)
- `frameWidth`, `frameHeight` (optional actual stream resolution pixels)
