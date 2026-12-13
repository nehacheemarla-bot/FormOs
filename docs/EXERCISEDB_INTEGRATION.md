# FORMOS — ExerciseDB API Integration & Licensing Notes

## 1. Repository & Licence Inspection
- **Source Inspected**: `https://github.com/ExerciseDB/exercisedb-api` (`README.md`, `LICENSE`) and documented V1 exploration endpoint `https://oss.exercisedb.dev/api/v1/exercises`.
- **Repository Licence**: **GNU Affero General Public License v3.0 (AGPL-3.0)**.
- **Public V1 Endpoint Terms**: Free exploration access (`GET https://oss.exercisedb.dev/api/v1/exercises`) for non-commercial prototypes/educational apps, returning JSON (`exerciseId`, `name`, `gifUrl` on `https://static.exercisedb.dev/media/...`, `targetMuscles`, `secondaryMuscles`, `bodyParts`, `equipments`, `instructions`).
- **Observed Upstream Behavior**: Public exploration endpoints enforce strict rate limits and exhibited `ECONNRESET` drops on repeated concurrent calls; V1 search query (`/api/v1/exercises/search?q=squat`) returned an empty list (`[]`), while list pagination (`/api/v1/exercises?offset=0&limit=100`) returned structured JSON.
- **Media Limitations**: V1 provides external `180p` GIF URLs (`gifUrl`); V2 (paid/RapidAPI plans) provides PNG images & MP4 videos. **Neither V1 nor V2 provides interactive 3D GLB/GLTF models.**

## 2. Architecture & Safety Rules Implemented
- **Server-Side Adapter (`server/exerciseDbService.ts` + `GET /api/exercises`)**:
  - Configurable via server-side environment variables (`EXERCISEDB_API_BASE_URL`, optional `EXERCISEDB_API_KEY` & `EXERCISEDB_API_HOST` for paid v2/RapidAPI tiers).
  - Enforces a `5,000 ms` `AbortController` timeout, strict Zod validation (`ExerciseDbListEnvelopeSchema`), normalized internal-to-external matching (`matchExternalExerciseRecord`), and `15-minute` bounded caching.
  - Handles `429`, HTTP errors, malformed JSON, and network failures gracefully by falling back automatically to the curated local 10-exercise catalogue (`EXERCISE_CATALOGUE`).
- **Client Integration (`src/services/exerciseCatalogClient.ts`)**: Live workouts never depend on ExerciseDB availability (`getOfflineFallbackCatalog()`).
- **ML Training Boundary**: ExerciseDB media assets are **never downloaded or used for ML dataset creation or model training**.
- **Attribution**: External ExerciseDB metadata renders explicit attribution (`EXERCISEDB_ATTRIBUTION`).
