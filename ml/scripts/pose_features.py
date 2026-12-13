"""FORMOS shared Python preprocessing primitives (parity with src/ml/*.ts)."""

from __future__ import annotations

import json
import math
import re
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Tuple

import numpy as np
import pandas as pd

SCHEMA_VERSION = "1.0.0"
DEFAULT_MIN_VISIBILITY = 0.45
MIN_TORSO_SCALE = 1e-4
EPSILON = 1e-6

RECOGNITION_CLASS_LABELS = (
    "bodyweight_squat",
    "push_up",
    "forward_lunge",
    "forearm_plank",
    "jumping_jack",
    "high_knees",
    "mountain_climber",
    "crunch",
    "glute_bridge",
    "calf_raise",
    "idle",
    "unknown",
)

CAMERA_ORIENTATIONS = (
    "side_profile",
    "side_or_45_deg",
    "front_facing",
    "front_or_45_deg",
)

PARTICIPANT_ID_RE = re.compile(r"^[a-zA-Z0-9][a-zA-Z0-9_-]{1,31}$")

BLAZEPOSE_INDICES = {
    "NOSE": 0,
    "LEFT_SHOULDER": 11,
    "RIGHT_SHOULDER": 12,
    "LEFT_ELBOW": 13,
    "RIGHT_ELBOW": 14,
    "LEFT_WRIST": 15,
    "RIGHT_WRIST": 16,
    "LEFT_HIP": 23,
    "RIGHT_HIP": 24,
    "LEFT_KNEE": 25,
    "RIGHT_KNEE": 26,
    "LEFT_ANKLE": 27,
    "RIGHT_ANKLE": 28,
}

STATIC_FRAME_FEATURE_NAMES = (
    "left_knee_angle_deg",
    "right_knee_angle_deg",
    "left_hip_angle_deg",
    "right_hip_angle_deg",
    "left_elbow_angle_deg",
    "right_elbow_angle_deg",
    "left_shoulder_angle_deg",
    "right_shoulder_angle_deg",
    "torso_inclination_deg",
    "hip_height_norm_y",
    "wrist_elevation_rel_shoulder",
    "knee_elevation_rel_hip",
    "ankle_separation_norm",
    "wrist_separation_norm",
    "shoulder_hip_alignment_y",
    "hip_ankle_alignment_y",
    "lr_knee_angle_diff_deg",
    "lr_hip_angle_diff_deg",
)

VELOCITY_FRAME_FEATURE_NAMES = (
    "mean_knee_angle_velocity_deg_s",
    "mean_hip_angle_velocity_deg_s",
    "wrist_elevation_velocity_s",
)

STATIC_WINDOW_STATS = ("mean", "std", "min", "max", "range", "delta")
VELOCITY_WINDOW_STATS = ("mean_abs", "std", "max_abs")

WINDOW_FEATURE_MANIFEST: List[str] = (
    [f"{f}__{s}" for f in STATIC_FRAME_FEATURE_NAMES for s in STATIC_WINDOW_STATS]
    + [f"{f}__{s}" for f in VELOCITY_FRAME_FEATURE_NAMES for s in VELOCITY_WINDOW_STATS]
    + ["valid_sample_ratio"]
)


def load_raw_clips(input_path: Path, reject_synthetic: bool = True) -> List[Dict[str, Any]]:
    """Load clips from a .json bundle file, .jsonl file, or directory containing .json/.jsonl files."""
    files: List[Path] = []
    if input_path.is_dir():
        files = sorted(
            [p for p in input_path.iterdir() if p.suffix.lower() in (".json", ".jsonl")]
        )
    elif input_path.exists():
        files = [input_path]
    else:
        raise FileNotFoundError(f"Dataset input path does not exist: {input_path}")

    clips: List[Dict[str, Any]] = []
    for path in files:
        raw_text = path.read_text(encoding="utf-8").strip()
        if not raw_text:
            continue
        if path.suffix.lower() == ".jsonl":
            for line in raw_text.splitlines():
                line = line.strip()
                if not line:
                    continue
                obj = json.loads(line)
                if reject_synthetic and isinstance(obj, dict) and obj.get("synthetic") is True:
                    raise ValueError(f"Rejected synthetic clip in {path}")
                clips.append(obj)
        else:
            obj = json.loads(raw_text)
            if isinstance(obj, dict) and obj.get("synthetic") is True and reject_synthetic:
                raise ValueError(f"Rejected synthetic dataset bundle in {path}")
            if isinstance(obj, dict) and "clips" in obj and isinstance(obj["clips"], list):
                clips.extend(obj["clips"])
            elif isinstance(obj, list):
                clips.extend(obj)
            elif isinstance(obj, dict) and "clipId" in obj:
                clips.append(obj)
    return clips


def _is_finite_xyz(lm: Any) -> bool:
    return (
        isinstance(lm, dict)
        and all(
            isinstance(lm.get(k), (int, float)) and math.isfinite(float(lm[k]))
            for k in ("x", "y", "z")
        )
    )


def _is_image_visible(sample: Dict[str, Any], index: int, min_vis: float) -> bool:
    landmarks = sample.get("landmarks", [])
    if index >= len(landmarks):
        return False
    lm = landmarks[index]
    if not _is_finite_xyz(lm):
        return False
    vis = lm.get("visibility")
    return isinstance(vis, (int, float)) and math.isfinite(float(vis)) and float(vis) >= min_vis


def _midpoint(pts: Iterable[Optional[np.ndarray]]) -> Optional[np.ndarray]:
    valid = [p for p in pts if p is not None]
    if not valid:
        return None
    return np.mean(np.stack(valid, axis=0), axis=0)


def normalize_pose_sample(
    sample: Dict[str, Any], min_visibility: float = DEFAULT_MIN_VISIBILITY
) -> Tuple[bool, List[Optional[np.ndarray]], Optional[float]]:
    """Center pose at hip midpoint and scale by Euclidean torso length."""
    world_lms = sample.get("worldLandmarks")
    use_world = isinstance(world_lms, list) and len(world_lms) == 33
    if use_world:
        anchors = (
            BLAZEPOSE_INDICES["LEFT_SHOULDER"],
            BLAZEPOSE_INDICES["RIGHT_SHOULDER"],
            BLAZEPOSE_INDICES["LEFT_HIP"],
            BLAZEPOSE_INDICES["RIGHT_HIP"],
        )
        for idx in anchors:
            if _is_image_visible(sample, idx, min_visibility) and not _is_finite_xyz(world_lms[idx]):
                use_world = False
                break

    aspect = float(sample.get("imageAspectRatio", 16.0 / 9.0))
    landmarks = sample.get("landmarks", [])
    raw_pts: List[Optional[np.ndarray]] = [None] * 33

    for i in range(33):
        if not _is_image_visible(sample, i, min_visibility):
            continue
        if use_world and _is_finite_xyz(world_lms[i]):
            raw_pts[i] = np.array(
                [float(world_lms[i]["x"]), float(world_lms[i]["y"]), float(world_lms[i]["z"])],
                dtype=np.float64,
            )
        elif not use_world:
            raw_pts[i] = np.array(
                [float(landmarks[i]["x"]) * aspect, float(landmarks[i]["y"]), 0.0],
                dtype=np.float64,
            )

    hip_mid = _midpoint(
        [raw_pts[BLAZEPOSE_INDICES["LEFT_HIP"]], raw_pts[BLAZEPOSE_INDICES["RIGHT_HIP"]]]
    )
    shoulder_mid = _midpoint(
        [
            raw_pts[BLAZEPOSE_INDICES["LEFT_SHOULDER"]],
            raw_pts[BLAZEPOSE_INDICES["RIGHT_SHOULDER"]],
        ]
    )

    if hip_mid is None or shoulder_mid is None:
        return False, [None] * 33, None

    torso_scale = float(np.linalg.norm(shoulder_mid - hip_mid))
    if not math.isfinite(torso_scale) or torso_scale <= MIN_TORSO_SCALE:
        return False, [None] * 33, None

    normalized = [
        ((pt - hip_mid) / torso_scale) if pt is not None else None for pt in raw_pts
    ]
    return True, normalized, torso_scale


def _angle_deg(a: Optional[np.ndarray], b: Optional[np.ndarray], c: Optional[np.ndarray]) -> Optional[float]:
    if a is None or b is None or c is None:
        return None
    ba = a - b
    bc = c - b
    nba = float(np.linalg.norm(ba))
    nbc = float(np.linalg.norm(bc))
    if nba <= EPSILON or nbc <= EPSILON:
        return None
    cos_t = max(-1.0, min(1.0, float(np.dot(ba, bc)) / (nba * nbc)))
    return math.degrees(math.acos(cos_t))


def _dist(a: Optional[np.ndarray], b: Optional[np.ndarray]) -> Optional[float]:
    if a is None or b is None:
        return None
    return float(np.linalg.norm(a - b))


def _mean_defined(vals: Iterable[Optional[float]]) -> Optional[float]:
    present = [v for v in vals if v is not None and math.isfinite(v)]
    if not present:
        return None
    return sum(present) / len(present)


def extract_clip_frame_features(
    samples: List[Dict[str, Any]], min_visibility: float = DEFAULT_MIN_VISIBILITY
) -> List[Dict[str, Any]]:
    """Extract ordered kinematic & temporal velocity frame features inside a single clip."""
    static_rows: List[Dict[str, Any]] = []
    idx = BLAZEPOSE_INDICES

    for s in samples:
        valid, norm_pts, _ = normalize_pose_sample(s, min_visibility=min_visibility)
        ts_ms = float(s.get("timestampMs", 0.0))
        if not valid:
            values = {name: None for name in STATIC_FRAME_FEATURE_NAMES}
            static_rows.append({"timestampMs": ts_ms, "normalizedValid": False, "values": values})
            continue

        lk = _angle_deg(norm_pts[idx["LEFT_HIP"]], norm_pts[idx["LEFT_KNEE"]], norm_pts[idx["LEFT_ANKLE"]])
        rk = _angle_deg(norm_pts[idx["RIGHT_HIP"]], norm_pts[idx["RIGHT_KNEE"]], norm_pts[idx["RIGHT_ANKLE"]])
        lh = _angle_deg(norm_pts[idx["LEFT_SHOULDER"]], norm_pts[idx["LEFT_HIP"]], norm_pts[idx["LEFT_KNEE"]])
        rh = _angle_deg(norm_pts[idx["RIGHT_SHOULDER"]], norm_pts[idx["RIGHT_HIP"]], norm_pts[idx["RIGHT_KNEE"]])
        le = _angle_deg(norm_pts[idx["LEFT_SHOULDER"]], norm_pts[idx["LEFT_ELBOW"]], norm_pts[idx["LEFT_WRIST"]])
        re = _angle_deg(norm_pts[idx["RIGHT_SHOULDER"]], norm_pts[idx["RIGHT_ELBOW"]], norm_pts[idx["RIGHT_WRIST"]])
        ls = _angle_deg(norm_pts[idx["LEFT_HIP"]], norm_pts[idx["LEFT_SHOULDER"]], norm_pts[idx["LEFT_ELBOW"]])
        rs = _angle_deg(norm_pts[idx["RIGHT_HIP"]], norm_pts[idx["RIGHT_SHOULDER"]], norm_pts[idx["RIGHT_ELBOW"]])

        sh_mid = _midpoint([norm_pts[idx["LEFT_SHOULDER"]], norm_pts[idx["RIGHT_SHOULDER"]]])
        hp_mid = _midpoint([norm_pts[idx["LEFT_HIP"]], norm_pts[idx["RIGHT_HIP"]]])
        wr_mid = _midpoint([norm_pts[idx["LEFT_WRIST"]], norm_pts[idx["RIGHT_WRIST"]]])
        kn_mid = _midpoint([norm_pts[idx["LEFT_KNEE"]], norm_pts[idx["RIGHT_KNEE"]]])
        an_mid = _midpoint([norm_pts[idx["LEFT_ANKLE"]], norm_pts[idx["RIGHT_ANKLE"]]])

        torso_inc: Optional[float] = None
        if sh_mid is not None and hp_mid is not None:
            v = sh_mid - hp_mid
            nrm = float(np.linalg.norm(v))
            if nrm > EPSILON:
                cos_up = max(-1.0, min(1.0, float(-v[1]) / nrm))
                torso_inc = math.degrees(math.acos(cos_up))

        values = {
            "left_knee_angle_deg": lk,
            "right_knee_angle_deg": rk,
            "left_hip_angle_deg": lh,
            "right_hip_angle_deg": rh,
            "left_elbow_angle_deg": le,
            "right_elbow_angle_deg": re,
            "left_shoulder_angle_deg": ls,
            "right_shoulder_angle_deg": rs,
            "torso_inclination_deg": torso_inc,
            "hip_height_norm_y": float(an_mid[1] - hp_mid[1]) if (hp_mid is not None and an_mid is not None) else None,
            "wrist_elevation_rel_shoulder": float(sh_mid[1] - wr_mid[1]) if (sh_mid is not None and wr_mid is not None) else None,
            "knee_elevation_rel_hip": float(hp_mid[1] - kn_mid[1]) if (hp_mid is not None and kn_mid is not None) else None,
            "ankle_separation_norm": _dist(norm_pts[idx["LEFT_ANKLE"]], norm_pts[idx["RIGHT_ANKLE"]]),
            "wrist_separation_norm": _dist(norm_pts[idx["LEFT_WRIST"]], norm_pts[idx["RIGHT_WRIST"]]),
            "shoulder_hip_alignment_y": float(abs(sh_mid[1] - hp_mid[1])) if (sh_mid is not None and hp_mid is not None) else None,
            "hip_ankle_alignment_y": float(abs(hp_mid[1] - an_mid[1])) if (hp_mid is not None and an_mid is not None) else None,
            "lr_knee_angle_diff_deg": float(abs(lk - rk)) if (lk is not None and rk is not None) else None,
            "lr_hip_angle_diff_deg": float(abs(lh - rh)) if (lh is not None and rh is not None) else None,
        }
        static_rows.append({"timestampMs": ts_ms, "normalizedValid": True, "values": values})

    full_rows: List[Dict[str, Any]] = []
    for i, curr in enumerate(static_rows):
        vals = dict(curr["values"])
        prev = static_rows[i - 1] if i > 0 else None
        dt_sec = (curr["timestampMs"] - prev["timestampMs"]) / 1000.0 if prev else 0.0

        c_knee = _mean_defined([curr["values"]["left_knee_angle_deg"], curr["values"]["right_knee_angle_deg"]])
        p_knee = _mean_defined([prev["values"]["left_knee_angle_deg"], prev["values"]["right_knee_angle_deg"]]) if prev else None
        c_hip = _mean_defined([curr["values"]["left_hip_angle_deg"], curr["values"]["right_hip_angle_deg"]])
        p_hip = _mean_defined([prev["values"]["left_hip_angle_deg"], prev["values"]["right_hip_angle_deg"]]) if prev else None
        c_wrist = curr["values"]["wrist_elevation_rel_shoulder"]
        p_wrist = prev["values"]["wrist_elevation_rel_shoulder"] if prev else None

        vals["mean_knee_angle_velocity_deg_s"] = (
            (c_knee - p_knee) / dt_sec if (dt_sec > EPSILON and c_knee is not None and p_knee is not None) else None
        )
        vals["mean_hip_angle_velocity_deg_s"] = (
            (c_hip - p_hip) / dt_sec if (dt_sec > EPSILON and c_hip is not None and p_hip is not None) else None
        )
        vals["wrist_elevation_velocity_s"] = (
            (c_wrist - p_wrist) / dt_sec if (dt_sec > EPSILON and c_wrist is not None and p_wrist is not None) else None
        )
        full_rows.append(
            {
                "timestampMs": curr["timestampMs"],
                "normalizedValid": curr["normalizedValid"],
                "values": vals,
            }
        )
    return full_rows


def _summarize_static(vals: List[Optional[float]]) -> Dict[str, Optional[float]]:
    valid = [float(v) for v in vals if v is not None and math.isfinite(float(v))]
    if not valid:
        return {k: None for k in STATIC_WINDOW_STATS}
    arr = np.array(valid, dtype=np.float64)
    min_v = float(np.min(arr))
    max_v = float(np.max(arr))
    return {
        "mean": float(np.mean(arr)),
        "std": float(np.std(arr)),
        "min": min_v,
        "max": max_v,
        "range": max_v - min_v,
        "delta": float(arr[-1] - arr[0]),
    }


def _summarize_velocity(vals: List[Optional[float]]) -> Dict[str, Optional[float]]:
    valid = [float(v) for v in vals if v is not None and math.isfinite(float(v))]
    if not valid:
        return {k: None for k in VELOCITY_WINDOW_STATS}
    arr = np.array(valid, dtype=np.float64)
    abs_arr = np.abs(arr)
    return {
        "mean_abs": float(np.mean(abs_arr)),
        "std": float(np.std(arr)),
        "max_abs": float(np.max(abs_arr)),
    }


def build_temporal_windows_for_clip(
    clip: Dict[str, Any],
    window_duration_ms: float = 2000.0,
    window_stride_ms: float = 500.0,
    target_sample_rate_hz: float = 15.0,
    min_valid_samples: int = 15,
    min_valid_ratio: float = 0.5,
) -> Tuple[List[Dict[str, Any]], int]:
    """Build non-crossing temporal feature windows for one recorded clip."""
    frames = extract_clip_frame_features(clip.get("samples", []))
    if not frames:
        return [], 0

    first_ts = frames[0]["timestampMs"]
    last_ts = frames[-1]["timestampMs"]
    expected_frames = max(1, round((window_duration_ms / 1000.0) * target_sample_rate_hz))

    windows: List[Dict[str, Any]] = []
    rejected = 0

    def assemble(w_idx: int, start_ms: float, end_ms: float, sl: List[Dict[str, Any]], valid_cnt: int, ratio: float) -> Dict[str, Any]:
        row: Dict[str, Any] = {
            "window_id": f"{clip['clipId']}__w{w_idx:03d}",
            "clip_id": clip["clipId"],
            "participant_id": clip["participantId"],
            "exercise_id": clip["exerciseId"],
            "camera_orientation": clip["cameraOrientation"],
            "window_start_ms": round(start_ms, 3),
            "window_end_ms": round(end_ms, 3),
            "frame_count": len(sl),
            "valid_frame_count": valid_cnt,
        }
        for fname in STATIC_FRAME_FEATURE_NAMES:
            stats = _summarize_static([f["values"][fname] for f in sl])
            for stat_name, stat_val in stats.items():
                row[f"{fname}__{stat_name}"] = round(stat_val, 6) if stat_val is not None else np.nan
        for fname in VELOCITY_FRAME_FEATURE_NAMES:
            stats = _summarize_velocity([f["values"][fname] for f in sl])
            for stat_name, stat_val in stats.items():
                row[f"{fname}__{stat_name}"] = round(stat_val, 6) if stat_val is not None else np.nan
        row["valid_sample_ratio"] = round(ratio, 4)
        return row

    if last_ts - first_ts < window_duration_ms:
        valid_cnt = sum(1 for f in frames if f["normalizedValid"])
        ratio = min(1.0, valid_cnt / expected_frames)
        if valid_cnt >= min_valid_samples and ratio >= min_valid_ratio:
            windows.append(assemble(0, first_ts, last_ts, frames, valid_cnt, ratio))
        else:
            rejected += 1
        return windows, rejected

    w_idx = 0
    start_ms = first_ts
    while start_ms + window_duration_ms <= last_ts + 1e-6:
        end_ms = start_ms + window_duration_ms
        sl = [f for f in frames if start_ms <= f["timestampMs"] <= end_ms]
        valid_cnt = sum(1 for f in sl if f["normalizedValid"])
        ratio = min(1.0, valid_cnt / expected_frames)
        if valid_cnt < min_valid_samples or ratio < min_valid_ratio:
            rejected += 1
        else:
            windows.append(assemble(w_idx, start_ms, end_ms, sl, valid_cnt, ratio))
            w_idx += 1
        start_ms += window_stride_ms

    return windows, rejected


def build_windows_dataframe(
    clips: List[Dict[str, Any]],
    window_duration_ms: float = 2000.0,
    window_stride_ms: float = 500.0,
    target_sample_rate_hz: float = 15.0,
    min_valid_samples: int = 15,
    min_valid_ratio: float = 0.5,
) -> Tuple[pd.DataFrame, int]:
    all_rows: List[Dict[str, Any]] = []
    rejected_total = 0
    for clip in clips:
        rows, rej = build_temporal_windows_for_clip(
            clip,
            window_duration_ms=window_duration_ms,
            window_stride_ms=window_stride_ms,
            target_sample_rate_hz=target_sample_rate_hz,
            min_valid_samples=min_valid_samples,
            min_valid_ratio=min_valid_ratio,
        )
        all_rows.extend(rows)
        rejected_total += rej

    columns = [
        "window_id",
        "clip_id",
        "participant_id",
        "exercise_id",
        "camera_orientation",
        "window_start_ms",
        "window_end_ms",
        "frame_count",
        "valid_frame_count",
        *WINDOW_FEATURE_MANIFEST,
    ]
    df = pd.DataFrame(all_rows, columns=columns)
    return df, rejected_total
