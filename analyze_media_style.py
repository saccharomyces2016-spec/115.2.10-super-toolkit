#!/usr/bin/env python3
"""
Local media style analyzer (image + video) that outputs AI-ready JSON.

Goals:
- Provide deterministic, script-based analysis of style/quality/composition.
- Work offline on local files.
- Produce structured output that external LLMs can directly consume.

Requirements:
- Python 3.9+
- numpy
- pillow
- ffprobe/ffmpeg (for video analysis)

Examples:
  python3 analyze_media_style.py images/output_senty.png
  python3 analyze_media_style.py /path/to/media_dir --recursive --output analysis.json
  python3 analyze_media_style.py demo.mp4 --video-samples 10 --output demo_analysis.json
  python3 analyze_media_style.py ./assets --recursive --output media_intel.json --ai-request-output media_ai_requests.json
"""

from __future__ import annotations

import argparse
import json
import math
import shutil
import subprocess
import tempfile
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterable

import numpy as np
from PIL import Image, ImageFilter

SUPPORTED_IMAGE_EXT = {".png", ".jpg", ".jpeg", ".webp", ".bmp", ".tif", ".tiff"}
SUPPORTED_VIDEO_EXT = {".mp4", ".mov", ".m4v", ".avi", ".mkv", ".webm", ".wmv"}

K_SOBEL_X = np.array(
    [[-1.0, 0.0, 1.0], [-2.0, 0.0, 2.0], [-1.0, 0.0, 1.0]],
    dtype=np.float32,
)
K_SOBEL_Y = np.array(
    [[-1.0, -2.0, -1.0], [0.0, 0.0, 0.0], [1.0, 2.0, 1.0]],
    dtype=np.float32,
)
K_LAPLACE = np.array(
    [[0.0, 1.0, 0.0], [1.0, -4.0, 1.0], [0.0, 1.0, 0.0]],
    dtype=np.float32,
)


@dataclass
class AnalyzerArgs:
    inputs: list[str]
    recursive: bool
    output: str
    ai_request_output: str
    max_side: int
    dominant_colors: int
    video_samples: int
    include_video_frame_details: bool
    ffmpeg_timeout: int
    compact: bool


def parse_args() -> AnalyzerArgs:
    parser = argparse.ArgumentParser(description="Analyze local image/video style and quality.")
    parser.add_argument("inputs", nargs="+", help="Input files or directories.")
    parser.add_argument("--recursive", action="store_true", help="Recursively scan directories.")
    parser.add_argument("--output", default="", help="Write output JSON to file (default: stdout).")
    parser.add_argument(
        "--ai-request-output",
        default="",
        help="Write external AI request-only JSON package to file.",
    )
    parser.add_argument(
        "--max-side",
        type=int,
        default=1800,
        help="Resize long side for analysis speed. 0 = no resize (default: 1800).",
    )
    parser.add_argument(
        "--dominant-colors",
        type=int,
        default=5,
        help="Dominant color count via k-means (default: 5).",
    )
    parser.add_argument(
        "--video-samples",
        type=int,
        default=8,
        help="How many frames to sample for each video (default: 8).",
    )
    parser.add_argument(
        "--include-video-frame-details",
        action="store_true",
        help="Include per-frame metric details in output (larger JSON).",
    )
    parser.add_argument(
        "--ffmpeg-timeout",
        type=int,
        default=18,
        help="Timeout seconds for each ffmpeg/ffprobe call (default: 18).",
    )
    parser.add_argument("--compact", action="store_true", help="Compact JSON output.")

    ns = parser.parse_args()
    return AnalyzerArgs(
        inputs=ns.inputs,
        recursive=ns.recursive,
        output=ns.output,
        ai_request_output=ns.ai_request_output,
        max_side=max(0, int(ns.max_side)),
        dominant_colors=max(1, min(8, int(ns.dominant_colors))),
        video_samples=max(1, min(24, int(ns.video_samples))),
        include_video_frame_details=bool(ns.include_video_frame_details),
        ffmpeg_timeout=max(3, int(ns.ffmpeg_timeout)),
        compact=bool(ns.compact),
    )


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def clamp01(value: float) -> float:
    return max(0.0, min(1.0, float(value)))


def rgb_to_hex(rgb: np.ndarray) -> str:
    r = int(max(0, min(255, round(float(rgb[0])))))
    g = int(max(0, min(255, round(float(rgb[1])))))
    b = int(max(0, min(255, round(float(rgb[2])))))
    return f"#{r:02x}{g:02x}{b:02x}"


def convolve3x3(img: np.ndarray, kernel: np.ndarray) -> np.ndarray:
    padded = np.pad(img, ((1, 1), (1, 1)), mode="reflect")
    out = (
        padded[:-2, :-2] * kernel[0, 0]
        + padded[:-2, 1:-1] * kernel[0, 1]
        + padded[:-2, 2:] * kernel[0, 2]
        + padded[1:-1, :-2] * kernel[1, 0]
        + padded[1:-1, 1:-1] * kernel[1, 1]
        + padded[1:-1, 2:] * kernel[1, 2]
        + padded[2:, :-2] * kernel[2, 0]
        + padded[2:, 1:-1] * kernel[2, 1]
        + padded[2:, 2:] * kernel[2, 2]
    )
    return out


def iter_media_paths(inputs: list[str], recursive: bool) -> Iterable[Path]:
    for raw in inputs:
        root = Path(raw).expanduser().resolve()
        if root.is_file():
            yield root
            continue
        if not root.is_dir():
            continue
        iterator = root.rglob("*") if recursive else root.glob("*")
        for p in iterator:
            if p.is_file():
                yield p.resolve()


def media_kind(path: Path) -> str:
    suffix = path.suffix.lower()
    if suffix in SUPPORTED_IMAGE_EXT:
        return "image"
    if suffix in SUPPORTED_VIDEO_EXT:
        return "video"
    return "unknown"


def load_image_rgba(path: Path, max_side: int) -> tuple[Image.Image, dict[str, Any]]:
    with Image.open(path) as src:
        fmt = src.format or ""
        src = src.convert("RGBA")
        orig_w, orig_h = src.size
        resized = False
        if max_side > 0 and max(orig_w, orig_h) > max_side:
            scale = max_side / float(max(orig_w, orig_h))
            new_size = (max(1, int(round(orig_w * scale))), max(1, int(round(orig_h * scale))))
            src = src.resize(new_size, Image.Resampling.LANCZOS)
            resized = True
        info = {
            "format": fmt,
            "original_size": {"width": orig_w, "height": orig_h},
            "analysis_size": {"width": src.width, "height": src.height},
            "resized_for_analysis": resized,
        }
        return src, info


def dominant_colors_kmeans(rgb_pixels: np.ndarray, k: int, seed: int = 42) -> list[dict[str, Any]]:
    if rgb_pixels.shape[0] == 0:
        return []
    rng = np.random.default_rng(seed)
    sample_n = min(25000, rgb_pixels.shape[0])
    sample_idx = rng.choice(rgb_pixels.shape[0], size=sample_n, replace=False)
    samples = rgb_pixels[sample_idx].astype(np.float32)

    k = min(k, sample_n)
    init_idx = rng.choice(sample_n, size=k, replace=False)
    centers = samples[init_idx]

    for _ in range(14):
        dists = ((samples[:, None, :] - centers[None, :, :]) ** 2).sum(axis=2)
        labels = np.argmin(dists, axis=1)
        new_centers = np.zeros_like(centers)
        for i in range(k):
            group = samples[labels == i]
            if group.size == 0:
                new_centers[i] = centers[i]
            else:
                new_centers[i] = group.mean(axis=0)
        if np.allclose(new_centers, centers, rtol=0.0, atol=0.45):
            centers = new_centers
            break
        centers = new_centers

    dists = ((samples[:, None, :] - centers[None, :, :]) ** 2).sum(axis=2)
    labels = np.argmin(dists, axis=1)
    counts = np.bincount(labels, minlength=k).astype(np.float64)
    ratios = counts / max(1.0, counts.sum())
    order = np.argsort(ratios)[::-1]

    out: list[dict[str, Any]] = []
    for rank, idx in enumerate(order.tolist(), start=1):
        rgb = centers[idx]
        out.append(
            {
                "rank": rank,
                "hex": rgb_to_hex(rgb),
                "rgb": [round(float(rgb[0]), 1), round(float(rgb[1]), 1), round(float(rgb[2]), 1)],
                "ratio": round(float(ratios[idx]), 4),
            }
        )
    return out


def normalize_score(value: float, lo: float, hi: float) -> float:
    if hi <= lo:
        return 0.0
    return clamp01((value - lo) / (hi - lo))


def style_tags(metrics: dict[str, Any]) -> list[str]:
    tags: list[str] = []
    color = metrics["color"]
    light = metrics["lighting"]
    texture = metrics["texture"]
    comp = metrics["composition"]

    temp = float(color["temperature_bias"])
    sat = float(color["mean_saturation"])
    cful = float(color["colorfulness"])
    val = float(light["mean_luminance"])
    edge = float(texture["edge_density"])
    contrast = float(light["contrast"])

    if temp > 0.045:
        tags.append("warm")
    elif temp < -0.045:
        tags.append("cool")

    if sat > 0.5 and cful > 0.45:
        tags.append("vivid")
    elif sat < 0.25:
        tags.append("muted")

    if val > 0.72:
        tags.append("high-key")
    elif val < 0.34:
        tags.append("low-key")

    if edge < 0.08 and float(color["palette_complexity"]) < 0.28:
        tags.append("minimal")
    if edge > 0.17 and contrast > 0.17:
        tags.append("detailed")

    if float(comp["symmetry_vertical"]) > 0.84 or float(comp["symmetry_horizontal"]) > 0.84:
        tags.append("symmetrical")
    if float(comp["thirds_alignment"]) > 0.74:
        tags.append("rule-of-thirds")

    if not tags:
        tags.append("balanced")
    return tags


def strengths_and_weaknesses(metrics: dict[str, Any]) -> tuple[list[str], list[str], list[str]]:
    strengths: list[str] = []
    weaknesses: list[str] = []
    suggestions: list[str] = []

    light = metrics["lighting"]
    texture = metrics["texture"]
    comp = metrics["composition"]
    color = metrics["color"]
    quality = metrics["quality"]

    contrast = float(light["contrast"])
    under = float(light["under_exposed_ratio"])
    over = float(light["over_exposed_ratio"])
    sharp = float(texture["sharpness"]["normalized"])
    noise = float(texture["noise_level"])
    edge = float(texture["edge_density"])
    colorfulness = float(color["colorfulness"])
    center_focus = float(comp["center_focus"])
    thirds = float(comp["thirds_alignment"])
    score = float(quality["overall_score"])

    if contrast >= 0.2:
        strengths.append("整體對比清楚，主次層次容易辨識。")
    else:
        weaknesses.append("整體對比偏弱，畫面層次感不足。")
        suggestions.append("建議提升局部對比或增加明暗差，強化視覺焦點。")

    if sharp >= 0.45:
        strengths.append("細節銳利度良好，邊緣資訊完整。")
    else:
        weaknesses.append("銳利度不足，可能有模糊或壓縮損失。")
        suggestions.append("建議進行局部銳化或重新輸出更高品質素材。")

    if under > 0.24:
        weaknesses.append("暗部比例偏高，容易喪失細節。")
        suggestions.append("建議提高暗部亮度或降低整體對比壓縮。")
    if over > 0.14:
        weaknesses.append("高光過曝比例偏高，亮部細節流失。")
        suggestions.append("建議壓低高光並分區調整亮度。")
    if under <= 0.18 and over <= 0.1:
        strengths.append("曝光控制平衡，亮暗區域資訊較完整。")

    if colorfulness >= 0.48:
        strengths.append("色彩表現鮮明，視覺吸引力強。")
    elif colorfulness < 0.22:
        weaknesses.append("色彩活性偏低，畫面略顯平淡。")
        suggestions.append("可提高飽和度或加入對比色重點。")

    if center_focus >= 0.72 or thirds >= 0.72:
        strengths.append("構圖焦點明確，閱讀路徑相對清晰。")
    else:
        weaknesses.append("構圖焦點不夠集中，視覺重心略分散。")
        suggestions.append("可重新定位主體到中央或三分法節點附近。")

    if noise > 0.3:
        weaknesses.append("噪點偏高，可能影響質感。")
        suggestions.append("建議先降噪再做銳化，避免噪點被放大。")
    elif noise < 0.12:
        strengths.append("畫面噪點控制佳，質感乾淨。")

    if edge > 0.22 and score < 0.58:
        weaknesses.append("細節密度過高但層次不足，可能造成畫面擁擠。")
        suggestions.append("可降低背景細節或增加留白，改善可讀性。")

    if not suggestions:
        suggestions.append("整體表現平衡，可優先依品牌語氣微調色彩與字重。")

    return strengths, weaknesses, suggestions


def analyze_image_core(img_rgba: Image.Image, path_label: str, args: AnalyzerArgs) -> tuple[dict[str, Any], dict[str, Any]]:
    rgb_img = img_rgba.convert("RGB")
    arr_rgba = np.asarray(img_rgba, dtype=np.float32) / 255.0
    arr_rgb = arr_rgba[..., :3]
    alpha = arr_rgba[..., 3]
    mask = alpha > 0.02
    if not np.any(mask):
        mask = np.ones(alpha.shape, dtype=bool)

    h, w = arr_rgb.shape[:2]
    rgb_pixels = arr_rgb[mask]
    gray = 0.2126 * arr_rgb[..., 0] + 0.7152 * arr_rgb[..., 1] + 0.0722 * arr_rgb[..., 2]
    gray_pixels = gray[mask]

    hsv = np.asarray(rgb_img.convert("HSV"), dtype=np.float32) / 255.0
    hue = hsv[..., 0][mask]
    sat = hsv[..., 1][mask]
    val = hsv[..., 2][mask]

    mean_rgb = rgb_pixels.mean(axis=0)
    std_rgb = rgb_pixels.std(axis=0)

    contrast = float(np.std(gray_pixels))
    dynamic_range = float(np.percentile(gray_pixels, 95) - np.percentile(gray_pixels, 5))
    under_exposed = float(np.mean(gray_pixels < 0.08))
    over_exposed = float(np.mean(gray_pixels > 0.92))
    mean_luminance = float(np.mean(gray_pixels))

    gx = convolve3x3(gray, K_SOBEL_X)
    gy = convolve3x3(gray, K_SOBEL_Y)
    grad_mag = np.hypot(gx, gy)
    grad_pixels = grad_mag[mask]

    lap = convolve3x3(gray, K_LAPLACE)
    lap_var = float(np.var(lap[mask]))
    sharp_norm = normalize_score(lap_var, 0.0006, 0.02)

    gray_uint8 = np.clip(gray * 255.0, 0.0, 255.0).astype(np.uint8)
    blur_uint8 = np.asarray(Image.fromarray(gray_uint8).filter(ImageFilter.GaussianBlur(radius=1.2)), dtype=np.float32)
    noise_sigma = float(np.std((gray_uint8.astype(np.float32) - blur_uint8)[mask]))
    noise_norm = normalize_score(noise_sigma, 1.8, 15.0)

    edge_thresh = float(np.mean(grad_pixels) + 0.9 * np.std(grad_pixels))
    edge_density = float(np.mean(grad_pixels > edge_thresh))

    hist = np.bincount(gray_uint8[mask].ravel(), minlength=256).astype(np.float64)
    hist = hist / max(1.0, hist.sum())
    non_zero = hist[hist > 0]
    entropy = float(-(non_zero * np.log2(non_zero)).sum() / 8.0)

    # Composition: weighted center by gradient energy.
    weights = grad_mag * mask.astype(np.float32)
    if float(weights.sum()) < 1e-8:
        weights = mask.astype(np.float32)
    ys, xs = np.mgrid[0:h, 0:w]
    cx = float((xs * weights).sum() / weights.sum()) / max(1.0, (w - 1))
    cy = float((ys * weights).sum() / weights.sum()) / max(1.0, (h - 1))

    center_dist = math.sqrt((cx - 0.5) ** 2 + (cy - 0.5) ** 2) / math.sqrt(0.5**2 + 0.5**2)
    center_focus = 1.0 - clamp01(center_dist)

    thirds_points = [(1 / 3, 1 / 3), (2 / 3, 1 / 3), (1 / 3, 2 / 3), (2 / 3, 2 / 3)]
    thirds_dist = min(math.sqrt((cx - tx) ** 2 + (cy - ty) ** 2) for tx, ty in thirds_points)
    thirds_alignment = 1.0 - clamp01(thirds_dist / math.sqrt((1 / 3) ** 2 + (1 / 3) ** 2))

    # Symmetry.
    half_w = w // 2
    half_h = h // 2
    left = gray[:, :half_w]
    right = np.fliplr(gray[:, w - half_w :]) if half_w > 0 else gray
    top = gray[:half_h, :]
    bottom = np.flipud(gray[h - half_h :, :]) if half_h > 0 else gray
    sym_v = 1.0 - float(np.mean(np.abs(left - right))) if half_w > 0 else 0.0
    sym_h = 1.0 - float(np.mean(np.abs(top - bottom))) if half_h > 0 else 0.0

    flat_thresh = float(np.mean(grad_pixels) * 0.55)
    empty_space_ratio = float(np.mean((grad_mag < flat_thresh)[mask]))

    # Palette complexity.
    quant = np.clip((rgb_pixels * 7.0).astype(np.int32), 0, 7)
    packed = quant[:, 0] * 64 + quant[:, 1] * 8 + quant[:, 2]
    unique_bins = int(np.unique(packed).size)
    palette_complexity = clamp01(unique_bins / 260.0)

    # Colorfulness (Hasler and Suesstrunk).
    px255 = rgb_pixels * 255.0
    rg = px255[:, 0] - px255[:, 1]
    yb = 0.5 * (px255[:, 0] + px255[:, 1]) - px255[:, 2]
    std_rg, std_yb = float(np.std(rg)), float(np.std(yb))
    mean_rg, mean_yb = float(np.mean(rg)), float(np.mean(yb))
    colorfulness_raw = math.sqrt(std_rg**2 + std_yb**2) + 0.3 * math.sqrt(mean_rg**2 + mean_yb**2)
    colorfulness = clamp01(colorfulness_raw / 120.0)

    temperature = float(mean_rgb[0] - mean_rgb[2])  # + warm, - cool.

    dominant = dominant_colors_kmeans(px255, args.dominant_colors)

    exposure_balance = clamp01(1.0 - (under_exposed * 1.2 + over_exposed * 1.4))
    contrast_score = normalize_score(contrast, 0.07, 0.27)
    noise_score = 1.0 - noise_norm
    composition_score = clamp01(0.55 * center_focus + 0.45 * thirds_alignment)
    color_score = clamp01(0.5 * colorfulness + 0.5 * normalize_score(float(np.mean(sat)), 0.15, 0.6))
    overall = clamp01(
        0.2 * contrast_score
        + 0.22 * sharp_norm
        + 0.14 * noise_score
        + 0.18 * exposure_balance
        + 0.16 * composition_score
        + 0.1 * color_score
    )

    metrics: dict[str, Any] = {
        "meta": {
            "path": path_label,
            "kind": "image",
            "size": {"width": int(w), "height": int(h)},
            "aspect_ratio": round(float(w / max(1, h)), 4),
            "transparent_ratio": round(float(np.mean(alpha < 0.02)), 4),
        },
        "color": {
            "mean_rgb": [round(float(v), 4) for v in mean_rgb.tolist()],
            "std_rgb": [round(float(v), 4) for v in std_rgb.tolist()],
            "mean_saturation": round(float(np.mean(sat)), 4),
            "mean_hue": round(float(np.mean(hue)), 4),
            "temperature_bias": round(temperature, 4),
            "colorfulness": round(colorfulness, 4),
            "palette_complexity": round(palette_complexity, 4),
            "dominant_colors": dominant,
        },
        "lighting": {
            "mean_luminance": round(mean_luminance, 4),
            "contrast": round(contrast, 4),
            "dynamic_range_p95_p5": round(dynamic_range, 4),
            "under_exposed_ratio": round(under_exposed, 4),
            "over_exposed_ratio": round(over_exposed, 4),
        },
        "texture": {
            "sharpness": {
                "laplacian_variance": round(lap_var, 6),
                "normalized": round(sharp_norm, 4),
            },
            "edge_density": round(edge_density, 4),
            "noise_sigma": round(noise_sigma, 4),
            "noise_level": round(noise_norm, 4),
            "entropy": round(entropy, 4),
        },
        "composition": {
            "visual_center_norm": {"x": round(cx, 4), "y": round(cy, 4)},
            "center_distance_norm": round(center_dist, 4),
            "center_focus": round(center_focus, 4),
            "thirds_alignment": round(thirds_alignment, 4),
            "symmetry_vertical": round(sym_v, 4),
            "symmetry_horizontal": round(sym_h, 4),
            "empty_space_ratio": round(empty_space_ratio, 4),
        },
        "quality": {
            "overall_score": round(overall, 4),
            "exposure_balance": round(exposure_balance, 4),
            "sub_scores": {
                "contrast": round(contrast_score, 4),
                "sharpness": round(sharp_norm, 4),
                "noise_control": round(noise_score, 4),
                "composition": round(composition_score, 4),
                "color_impact": round(color_score, 4),
            },
        },
    }

    tags = style_tags(metrics)
    strengths, weaknesses, suggestions = strengths_and_weaknesses(metrics)
    analysis = {
        "style_tags": tags,
        "strengths": strengths,
        "weaknesses": weaknesses,
        "suggestions": suggestions,
    }

    internals = {
        "gray_hist_32": normalize_histogram(gray_pixels, bins=32),
        "preview_gray_small": build_small_gray(rgb_img),
    }

    result = {"metrics": metrics, "analysis": analysis}
    return result, internals


def normalize_histogram(values: np.ndarray, bins: int = 32) -> list[float]:
    hist, _ = np.histogram(values, bins=bins, range=(0.0, 1.0))
    hist = hist.astype(np.float64)
    if float(hist.sum()) <= 0:
        return [0.0] * bins
    hist /= hist.sum()
    return [round(float(v), 6) for v in hist.tolist()]


def build_small_gray(img_rgb: Image.Image) -> np.ndarray:
    small = img_rgb.convert("L").resize((96, 96), Image.Resampling.BILINEAR)
    return np.asarray(small, dtype=np.float32) / 255.0


def ffprobe_metadata(path: Path, timeout_sec: int) -> dict[str, Any]:
    cmd = [
        "ffprobe",
        "-v",
        "error",
        "-print_format",
        "json",
        "-show_streams",
        "-show_format",
        str(path),
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout_sec, check=False)
    if proc.returncode != 0:
        raise RuntimeError(proc.stderr.strip() or "ffprobe failed")
    data = json.loads(proc.stdout or "{}")
    streams = data.get("streams", [])
    video_stream = next((s for s in streams if s.get("codec_type") == "video"), {})

    duration = parse_float(data.get("format", {}).get("duration"))
    if duration <= 0:
        duration = parse_float(video_stream.get("duration"))

    return {
        "duration_sec": duration,
        "size": {
            "width": int(video_stream.get("width") or 0),
            "height": int(video_stream.get("height") or 0),
        },
        "fps": parse_fps(video_stream.get("avg_frame_rate") or video_stream.get("r_frame_rate")),
        "codec": video_stream.get("codec_name") or "",
        "pixel_format": video_stream.get("pix_fmt") or "",
        "bit_rate": parse_int(data.get("format", {}).get("bit_rate")),
    }


def parse_float(value: Any) -> float:
    try:
        return float(value)
    except Exception:
        return 0.0


def parse_int(value: Any) -> int:
    try:
        return int(float(value))
    except Exception:
        return 0


def parse_fps(rate: Any) -> float:
    if not rate:
        return 0.0
    s = str(rate)
    if "/" in s:
        a, b = s.split("/", 1)
        try:
            num = float(a)
            den = float(b)
            return num / den if den != 0 else 0.0
        except Exception:
            return 0.0
    try:
        return float(s)
    except Exception:
        return 0.0


def sample_times(duration_sec: float, sample_count: int) -> list[float]:
    if duration_sec <= 0:
        return [0.0]
    if sample_count <= 1:
        return [duration_sec * 0.5]
    margin = min(0.35, duration_sec * 0.08)
    start = margin
    end = max(start, duration_sec - margin)
    if end <= start:
        return [duration_sec * 0.5]
    return np.linspace(start, end, num=sample_count).astype(float).tolist()


def extract_frame(video_path: Path, sec: float, output_file: Path, timeout_sec: int) -> bool:
    cmd = [
        "ffmpeg",
        "-hide_banner",
        "-loglevel",
        "error",
        "-ss",
        f"{sec:.3f}",
        "-i",
        str(video_path),
        "-frames:v",
        "1",
        "-q:v",
        "2",
        "-y",
        str(output_file),
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout_sec, check=False)
    return proc.returncode == 0 and output_file.exists()


def hist_distance(h1: list[float], h2: list[float]) -> float:
    a = np.array(h1, dtype=np.float64)
    b = np.array(h2, dtype=np.float64)
    if a.shape != b.shape or a.size == 0:
        return 0.0
    score = 1.0 - float(np.sum(np.sqrt(np.maximum(a, 0.0) * np.maximum(b, 0.0))))
    return clamp01(score)


def analyze_video(path: Path, args: AnalyzerArgs) -> dict[str, Any]:
    if shutil.which("ffprobe") is None or shutil.which("ffmpeg") is None:
        return {
            "path": str(path),
            "kind": "video",
            "status": "error",
            "error": "ffprobe/ffmpeg not found. Install ffmpeg to enable video analysis.",
        }

    try:
        meta = ffprobe_metadata(path, args.ffmpeg_timeout)
    except Exception as exc:
        return {
            "path": str(path),
            "kind": "video",
            "status": "error",
            "error": f"ffprobe failed: {exc}",
        }

    times = sample_times(meta["duration_sec"], args.video_samples)
    frame_results: list[dict[str, Any]] = []
    internals: list[dict[str, Any]] = []

    with tempfile.TemporaryDirectory(prefix="media_style_frames_") as td:
        temp_dir = Path(td)
        for idx, sec in enumerate(times):
            frame_file = temp_dir / f"frame_{idx:03d}.jpg"
            ok = extract_frame(path, sec, frame_file, args.ffmpeg_timeout)
            if not ok:
                continue
            try:
                frame_img, frame_info = load_image_rgba(frame_file, args.max_side)
                analyzed, intr = analyze_image_core(frame_img, f"{path.name}@{sec:.2f}s", args)
                frame_results.append(
                    {
                        "index": idx,
                        "time_sec": round(float(sec), 3),
                        "image_info": frame_info,
                        "metrics": analyzed["metrics"],
                        "analysis": analyzed["analysis"],
                    }
                )
                internals.append(intr)
            except Exception:
                continue

    if not frame_results:
        return {
            "path": str(path),
            "kind": "video",
            "status": "error",
            "error": "No frames could be extracted/analyzed.",
            "video_meta": meta,
        }

    scores = [float(f["metrics"]["quality"]["overall_score"]) for f in frame_results]
    contrasts = [float(f["metrics"]["lighting"]["contrast"]) for f in frame_results]
    sharpness = [float(f["metrics"]["texture"]["sharpness"]["normalized"]) for f in frame_results]
    colorfulness = [float(f["metrics"]["color"]["colorfulness"]) for f in frame_results]

    hist_dists: list[float] = []
    motion_vals: list[float] = []
    for i in range(1, len(frame_results)):
        h1 = internals[i - 1]["gray_hist_32"]
        h2 = internals[i]["gray_hist_32"]
        hist_dists.append(hist_distance(h1, h2))

        a = internals[i - 1]["preview_gray_small"]
        b = internals[i]["preview_gray_small"]
        motion_vals.append(float(np.mean(np.abs(a - b))))

    mean_hist_shift = float(np.mean(hist_dists)) if hist_dists else 0.0
    mean_motion = float(np.mean(motion_vals)) if motion_vals else 0.0
    estimated_scene_cuts = int(sum(1 for d in hist_dists if d > 0.32) + sum(1 for m in motion_vals if m > 0.17))

    consistency = clamp01(1.0 - float(np.std(scores)) * 1.8)
    overall_video = clamp01(
        0.38 * float(np.mean(scores))
        + 0.22 * consistency
        + 0.2 * clamp01(1.0 - mean_hist_shift)
        + 0.2 * clamp01(1.0 - mean_motion)
    )

    avg_metrics = {
        "quality_score_mean": round(float(np.mean(scores)), 4),
        "quality_score_std": round(float(np.std(scores)), 4),
        "contrast_mean": round(float(np.mean(contrasts)), 4),
        "sharpness_mean": round(float(np.mean(sharpness)), 4),
        "colorfulness_mean": round(float(np.mean(colorfulness)), 4),
        "scene_shift_mean": round(mean_hist_shift, 4),
        "motion_proxy_mean": round(mean_motion, 4),
        "estimated_scene_cuts": estimated_scene_cuts,
        "style_consistency": round(consistency, 4),
        "overall_video_score": round(overall_video, 4),
    }

    style_counter: dict[str, int] = {}
    for frame in frame_results:
        for tag in frame["analysis"]["style_tags"]:
            style_counter[tag] = style_counter.get(tag, 0) + 1
    sorted_tags = sorted(style_counter.items(), key=lambda kv: (-kv[1], kv[0]))
    dominant_tags = [tag for tag, _ in sorted_tags[:6]]

    strengths: list[str] = []
    weaknesses: list[str] = []
    suggestions: list[str] = []

    if consistency >= 0.72:
        strengths.append("影片整體風格一致性高，序列視覺語言穩定。")
    else:
        weaknesses.append("片段風格波動較大，品牌一致性可能不足。")
        suggestions.append("建議統一色調與對比策略，降低段落跳動感。")

    if mean_motion > 0.2:
        strengths.append("動態感強，畫面節奏明顯。")
    elif mean_motion < 0.06:
        weaknesses.append("動態變化偏少，可能較缺乏節奏感。")
        suggestions.append("可在轉場或局部元素加入節奏變化。")

    if mean_hist_shift > 0.35:
        strengths.append("場景切換明顯，敘事節點清楚。")
    elif estimated_scene_cuts <= 1 and meta["duration_sec"] > 8:
        weaknesses.append("長片段場景變化不足，視覺可能偏單一。")
        suggestions.append("可增加鏡位、構圖或色彩段落變化。")

    if avg_metrics["sharpness_mean"] < 0.35:
        weaknesses.append("平均銳利度偏低，細節表現有限。")
        suggestions.append("建議提高素材解析度或調整銳化流程。")

    if not suggestions:
        suggestions.append("可維持現有風格主軸，針對重點段落加強焦點與對比。")

    result: dict[str, Any] = {
        "path": str(path),
        "kind": "video",
        "status": "ok",
        "video_meta": meta,
        "sampling": {
            "requested_frames": args.video_samples,
            "analyzed_frames": len(frame_results),
            "times_sec": [round(float(t), 3) for t in times],
        },
        "metrics": avg_metrics,
        "analysis": {
            "style_tags": dominant_tags,
            "strengths": strengths,
            "weaknesses": weaknesses,
            "suggestions": suggestions,
        },
    }
    if args.include_video_frame_details:
        result["frames"] = frame_results
    return result


def analyze_image(path: Path, args: AnalyzerArgs) -> dict[str, Any]:
    try:
        img, info = load_image_rgba(path, args.max_side)
        analyzed, _ = analyze_image_core(img, str(path), args)
        return {
            "path": str(path),
            "kind": "image",
            "status": "ok",
            "image_info": info,
            "metrics": analyzed["metrics"],
            "analysis": analyzed["analysis"],
        }
    except Exception as exc:
        return {
            "path": str(path),
            "kind": "image",
            "status": "error",
            "error": str(exc),
        }


def make_external_ai_payload(item: dict[str, Any]) -> dict[str, Any]:
    kind = item.get("kind")
    if item.get("status") != "ok":
        return {
            "can_apply": False,
            "reason": item.get("error", "analysis failed"),
        }

    if kind == "image":
        analysis = item["analysis"]
        metrics = item["metrics"]
        return {
            "can_apply": True,
            "target_kind": "image",
            "style_tags": analysis["style_tags"],
            "strengths": analysis["strengths"],
            "weaknesses": analysis["weaknesses"],
            "suggestions": analysis["suggestions"],
            "priority_metrics": {
                "overall_score": metrics["quality"]["overall_score"],
                "contrast": metrics["lighting"]["contrast"],
                "sharpness": metrics["texture"]["sharpness"]["normalized"],
                "colorfulness": metrics["color"]["colorfulness"],
                "center_focus": metrics["composition"]["center_focus"],
            },
            "instruction_template": (
                "請基於此分析結果修改圖像；保留優點，優先處理 weaknesses，"
                "並依 suggestions 生成可執行調整方案與參數。"
            ),
        }

    if kind == "video":
        analysis = item["analysis"]
        metrics = item["metrics"]
        return {
            "can_apply": True,
            "target_kind": "video",
            "style_tags": analysis["style_tags"],
            "strengths": analysis["strengths"],
            "weaknesses": analysis["weaknesses"],
            "suggestions": analysis["suggestions"],
            "priority_metrics": {
                "overall_video_score": metrics["overall_video_score"],
                "style_consistency": metrics["style_consistency"],
                "scene_shift_mean": metrics["scene_shift_mean"],
                "motion_proxy_mean": metrics["motion_proxy_mean"],
            },
            "instruction_template": (
                "請依影片分析結果調整色調、節奏、構圖與銳利度；"
                "優先處理 weaknesses，並保持主風格標籤一致。"
            ),
        }

    return {"can_apply": False, "reason": "unsupported media kind"}


def style_signature(item: dict[str, Any]) -> dict[str, Any]:
    if item.get("status") != "ok":
        return {"version": "style-signature.v1", "vector": []}

    kind = item.get("kind")
    vector: list[float]
    dims: list[str]
    if kind == "image":
        metrics = item["metrics"]
        sym = (
            float(metrics["composition"]["symmetry_vertical"])
            + float(metrics["composition"]["symmetry_horizontal"])
        ) * 0.5
        vector = [
            float(metrics["quality"]["overall_score"]),
            float(metrics["lighting"]["contrast"]),
            float(metrics["quality"]["exposure_balance"]),
            float(metrics["texture"]["sharpness"]["normalized"]),
            float(metrics["quality"]["sub_scores"]["noise_control"]),
            float(metrics["composition"]["center_focus"]),
            float(metrics["composition"]["thirds_alignment"]),
            float(metrics["composition"]["empty_space_ratio"]),
            float(metrics["color"]["colorfulness"]),
            float(metrics["color"]["mean_saturation"]),
            clamp01((float(metrics["color"]["temperature_bias"]) + 0.35) / 0.7),
            sym,
        ]
        dims = [
            "overall",
            "contrast",
            "exposure_balance",
            "sharpness",
            "noise_control",
            "center_focus",
            "thirds_alignment",
            "empty_space",
            "colorfulness",
            "saturation",
            "temperature_norm",
            "symmetry",
        ]
    elif kind == "video":
        metrics = item["metrics"]
        meta = item.get("video_meta", {})
        wh = meta.get("size", {})
        w = max(1, int(wh.get("width") or 0))
        h = max(1, int(wh.get("height") or 0))
        aspect_norm = clamp01((float(w) / float(h)) / 3.0)
        vector = [
            float(metrics["overall_video_score"]),
            float(metrics["quality_score_mean"]),
            float(metrics["style_consistency"]),
            float(metrics["contrast_mean"]),
            float(metrics["sharpness_mean"]),
            float(metrics["colorfulness_mean"]),
            clamp01(1.0 - float(metrics["scene_shift_mean"])),
            clamp01(float(metrics["motion_proxy_mean"]) / 0.35),
            clamp01(float(metrics["estimated_scene_cuts"]) / 12.0),
            clamp01(float(meta.get("duration_sec") or 0.0) / 120.0),
            clamp01(float(meta.get("fps") or 0.0) / 60.0),
            aspect_norm,
        ]
        dims = [
            "overall_video",
            "frame_quality_mean",
            "style_consistency",
            "contrast",
            "sharpness",
            "colorfulness",
            "scene_stability",
            "motion_intensity",
            "cut_density_norm",
            "duration_norm",
            "fps_norm",
            "aspect_norm",
        ]
    else:
        return {"version": "style-signature.v1", "vector": []}

    return {
        "version": "style-signature.v1",
        "dimensions": dims,
        "vector": [round(float(v), 4) for v in vector],
    }


def make_external_ai_request(item: dict[str, Any]) -> dict[str, Any]:
    payload = item.get("external_ai_payload", {})
    if not payload.get("can_apply"):
        return {
            "enabled": False,
            "reason": payload.get("reason", "analysis failed"),
        }

    kind = item.get("kind")
    if kind == "image":
        objective = "分析並優化單張圖片風格、質感、構圖、色彩，輸出可執行調整建議。"
        response_focus = "調整亮度/對比/飽和/色溫、銳化降噪、主體聚焦、版面與留白。"
    elif kind == "video":
        objective = "分析並優化影片風格一致性、節奏、畫面層次與可讀性，輸出可執行調整建議。"
        response_focus = "分段調色、鏡頭節奏、場景銜接、銳化降噪、字幕/資訊可讀性。"
    else:
        return {"enabled": False, "reason": "unsupported media kind"}

    return {
        "enabled": True,
        "target_kind": kind,
        "objective": objective,
        "system_prompt": (
            "你是資深視覺總監與影像後製工程師。"
            "請只輸出 JSON，且建議必須可落地執行、可量化、可被腳本套用。"
        ),
        "user_prompt": (
            "以下為本機分析結果。請保留 strengths，優先修正 weaknesses，"
            "並基於 style_tags 給出可執行參數與步驟。"
        ),
        "response_focus": response_focus,
        "analysis_snapshot": {
            "style_tags": payload.get("style_tags", []),
            "strengths": payload.get("strengths", []),
            "weaknesses": payload.get("weaknesses", []),
            "suggestions": payload.get("suggestions", []),
            "priority_metrics": payload.get("priority_metrics", {}),
            "style_signature": item.get("style_signature", {}),
        },
        "expected_response_json_schema": {
            "edit_plan": [
                {
                    "step": "string",
                    "goal": "string",
                    "ops": [
                        {
                            "op": "color|contrast|curve|denoise|sharpen|crop|composition|text_layout|frame_timing|other",
                            "params": {"key": "value"},
                            "reason": "string",
                        }
                    ],
                }
            ],
            "quality_targets": {
                "target_scores": {"overall": 0.0},
                "must_keep_style_tags": ["string"],
                "must_fix": ["string"],
            },
            "automation_hints": {
                "safe_order": ["string"],
                "batchable": True,
                "estimated_risk": "low|medium|high",
            },
        },
    }


def build_ai_call_guide() -> dict[str, Any]:
    return {
        "schema": "super-toolkit.media-intel.ai-guide.v1",
        "purpose": "將本機圖像/影片分析結果交給外部 AI 進一步決策與改圖腳本生成。",
        "flow": [
            "1) 執行 analyze_media_style.py 產生完整分析 JSON。",
            "2) 取用每個 result.external_ai_request 丟給外部 LLM。",
            "3) 外部 LLM 依 expected_response_json_schema 回傳 JSON。",
            "4) 你的工具再把回傳 JSON 映射到本機影像處理流程。",
        ],
        "note": "此工具偏向可量化的技術分析，語意理解（品牌敘事/情緒意圖）仍建議外部 LLM 補強。",
    }


def build_ai_requests_export(items: list[dict[str, Any]]) -> dict[str, Any]:
    requests: list[dict[str, Any]] = []
    for item in items:
        requests.append(
            {
                "path": item.get("path", ""),
                "kind": item.get("kind", ""),
                "status": item.get("status", ""),
                "external_ai_request": item.get("external_ai_request", {}),
            }
        )
    return {
        "schema": "super-toolkit.media-intel.ai-request.v1",
        "generated_at": now_iso(),
        "count": len(requests),
        "requests": requests,
    }


def summarize_run(items: list[dict[str, Any]]) -> dict[str, Any]:
    total = len(items)
    ok_items = [i for i in items if i.get("status") == "ok"]
    err_items = [i for i in items if i.get("status") != "ok"]

    style_counts: dict[str, int] = {}
    for item in ok_items:
        for tag in item.get("analysis", {}).get("style_tags", []):
            style_counts[tag] = style_counts.get(tag, 0) + 1
    top_styles = sorted(style_counts.items(), key=lambda kv: (-kv[1], kv[0]))[:8]

    return {
        "total": total,
        "ok": len(ok_items),
        "error": len(err_items),
        "top_style_tags": [{"tag": t, "count": c} for t, c in top_styles],
    }


def main() -> int:
    args = parse_args()

    paths: list[Path] = []
    for p in iter_media_paths(args.inputs, args.recursive):
        if media_kind(p) != "unknown":
            paths.append(p)

    if not paths:
        result = {
            "schema": "super-toolkit.media-intel.v1",
            "generated_at": now_iso(),
            "status": "error",
            "error": "No supported media files found.",
            "supported": {
                "image_ext": sorted(SUPPORTED_IMAGE_EXT),
                "video_ext": sorted(SUPPORTED_VIDEO_EXT),
            },
        }
        emit_json(result, args.output, args.compact)
        return 2

    outputs: list[dict[str, Any]] = []
    for p in paths:
        kind = media_kind(p)
        if kind == "image":
            item = analyze_image(p, args)
        elif kind == "video":
            item = analyze_video(p, args)
        else:
            continue
        item["external_ai_payload"] = make_external_ai_payload(item)
        item["style_signature"] = style_signature(item)
        item["external_ai_request"] = make_external_ai_request(item)
        outputs.append(item)

    final = {
        "schema": "super-toolkit.media-intel.v1",
        "generated_at": now_iso(),
        "engine": {
            "name": "local_media_style_analyzer",
            "version": "1.1.0",
            "dependencies": {
                "numpy": np.__version__,
                "pillow": Image.__version__,
                "ffprobe_found": shutil.which("ffprobe") is not None,
                "ffmpeg_found": shutil.which("ffmpeg") is not None,
            },
        },
        "ai_call_guide": build_ai_call_guide(),
        "input_count": len(paths),
        "summary": summarize_run(outputs),
        "results": outputs,
    }
    emit_json(final, args.output, args.compact)
    if args.ai_request_output:
        req_data = build_ai_requests_export(outputs)
        emit_json(req_data, args.ai_request_output, args.compact)
    return 0


def emit_json(data: dict[str, Any], output_file: str, compact: bool) -> None:
    if compact:
        text = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    else:
        text = json.dumps(data, ensure_ascii=False, indent=2)
    if output_file:
        out_path = Path(output_file).expanduser().resolve()
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(text, encoding="utf-8")
        print(f"[ok] JSON written to: {out_path}")
    else:
        print(text)


if __name__ == "__main__":
    raise SystemExit(main())
