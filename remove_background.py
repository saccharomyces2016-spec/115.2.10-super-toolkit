#!/usr/bin/env python3
"""
Background removal tool (single/batch) for local image pipeline.

Modes:
- edge-flood (default): estimate background from border colors, flood-fill connected background.
- white-threshold: remove near-white pixels directly.

Examples:
  python3 remove_background.py --input images
  python3 remove_background.py --input a.png --output out
  python3 remove_background.py --input images --output out --mode edge-flood --tolerance 30 --feather 1
"""

from __future__ import annotations

import argparse
from collections import deque
from pathlib import Path
from typing import Iterable

from PIL import Image, ImageFilter

SUPPORTED_EXT = {".png", ".jpg", ".jpeg", ".webp"}


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Remove image background in batch.")
    parser.add_argument("--input", required=True, help="Input image file or directory.")
    parser.add_argument(
        "--output",
        default="",
        help="Output directory (default: sibling *_cutout folder; for single file, sibling file).",
    )
    parser.add_argument(
        "--mode",
        choices=["edge-flood", "white-threshold"],
        default="edge-flood",
        help="Background removal mode.",
    )
    parser.add_argument(
        "--threshold",
        type=int,
        default=240,
        help="White threshold for white-threshold mode (0-255).",
    )
    parser.add_argument(
        "--tolerance",
        type=int,
        default=28,
        help="Color tolerance for edge-flood mode (0-255).",
    )
    parser.add_argument(
        "--alpha-min",
        type=int,
        default=10,
        help="Ignore pixels whose alpha is below this value when detecting background.",
    )
    parser.add_argument(
        "--feather",
        type=float,
        default=1.0,
        help="Alpha edge feather radius (0 to disable).",
    )
    parser.add_argument(
        "--recursive",
        action="store_true",
        help="Recursively process images in input directory.",
    )
    parser.add_argument(
        "--in-place",
        action="store_true",
        help="Overwrite original file (PNG). Use with caution.",
    )
    return parser.parse_args()


def iter_input_files(path: Path, recursive: bool) -> Iterable[Path]:
    if path.is_file():
        if path.suffix.lower() in SUPPORTED_EXT:
            yield path
        return
    if not path.is_dir():
        return
    it = path.rglob("*") if recursive else path.glob("*")
    for p in it:
        if p.is_file() and p.suffix.lower() in SUPPORTED_EXT:
            yield p


def median_channel(vals: list[int]) -> int:
    if not vals:
        return 255
    vals_sorted = sorted(vals)
    return vals_sorted[len(vals_sorted) // 2]


def border_reference_color(img: Image.Image, alpha_min: int) -> tuple[int, int, int]:
    px = img.load()
    w, h = img.size
    rs, gs, bs = [], [], []

    def add(x: int, y: int) -> None:
        r, g, b, a = px[x, y]
        if a >= alpha_min:
            rs.append(r)
            gs.append(g)
            bs.append(b)

    for x in range(w):
        add(x, 0)
        add(x, h - 1)
    for y in range(1, h - 1):
        add(0, y)
        add(w - 1, y)

    return (median_channel(rs), median_channel(gs), median_channel(bs))


def color_distance_sq(a: tuple[int, int, int], b: tuple[int, int, int]) -> int:
    dr = a[0] - b[0]
    dg = a[1] - b[1]
    db = a[2] - b[2]
    return dr * dr + dg * dg + db * db


def edge_flood_mask(img: Image.Image, tolerance: int, alpha_min: int) -> bytearray:
    px = img.load()
    w, h = img.size
    ref = border_reference_color(img, alpha_min)
    tol_sq = tolerance * tolerance
    size = w * h
    bg = bytearray(size)
    visited = bytearray(size)
    queue: deque[tuple[int, int]] = deque()

    def idx(x: int, y: int) -> int:
        return y * w + x

    def is_bg_candidate(x: int, y: int) -> bool:
        r, g, b, a = px[x, y]
        if a < alpha_min:
            return True
        return color_distance_sq((r, g, b), ref) <= tol_sq

    def try_push(x: int, y: int) -> None:
        i = idx(x, y)
        if visited[i]:
            return
        visited[i] = 1
        if is_bg_candidate(x, y):
            queue.append((x, y))
            bg[i] = 1

    for x in range(w):
        try_push(x, 0)
        try_push(x, h - 1)
    for y in range(1, h - 1):
        try_push(0, y)
        try_push(w - 1, y)

    while queue:
        x, y = queue.popleft()
        for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
            if nx < 0 or nx >= w or ny < 0 or ny >= h:
                continue
            i = idx(nx, ny)
            if visited[i]:
                continue
            visited[i] = 1
            if is_bg_candidate(nx, ny):
                bg[i] = 1
                queue.append((nx, ny))

    return bg


def remove_white_threshold(img: Image.Image, threshold: int) -> Image.Image:
    out = img.copy()
    px = out.load()
    w, h = out.size
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if r >= threshold and g >= threshold and b >= threshold:
                px[x, y] = (255, 255, 255, 0)
    return out


def apply_edge_mask(img: Image.Image, bg_mask: bytearray, feather: float) -> Image.Image:
    out = img.copy()
    w, h = out.size
    alpha = Image.new("L", (w, h), 255)
    apx = alpha.load()
    i = 0
    for y in range(h):
        for x in range(w):
            if bg_mask[i]:
                apx[x, y] = 0
            i += 1

    if feather > 0:
        alpha = alpha.filter(ImageFilter.GaussianBlur(radius=feather))

    out.putalpha(alpha)
    return out


def compute_output_path(src: Path, input_root: Path, output: Path | None, in_place: bool) -> Path:
    if in_place:
        return src.with_suffix(".png")

    if output is None:
        if input_root.is_file():
            return src.with_name(f"{src.stem}_cutout.png")
        default_dir = input_root.with_name(f"{input_root.name}_cutout")
        rel = src.relative_to(input_root)
        return default_dir / rel.with_suffix(".png")

    if input_root.is_file():
        return output / f"{src.stem}_cutout.png"

    rel = src.relative_to(input_root)
    return output / rel.with_suffix(".png")


def process_file(src: Path, dst: Path, mode: str, threshold: int, tolerance: int, alpha_min: int, feather: float) -> None:
    img = Image.open(src).convert("RGBA")
    if mode == "white-threshold":
        out = remove_white_threshold(img, threshold)
    else:
        mask = edge_flood_mask(img, tolerance, alpha_min)
        out = apply_edge_mask(img, mask, feather)

    dst.parent.mkdir(parents=True, exist_ok=True)
    out.save(dst, "PNG")


def main() -> int:
    args = parse_args()
    input_path = Path(args.input).expanduser().resolve()
    output_dir = Path(args.output).expanduser().resolve() if args.output else None

    files = list(iter_input_files(input_path, args.recursive))
    if not files:
        print(f"[ERROR] No supported image files found in: {input_path}")
        return 1

    print(f"[INFO] mode={args.mode} input={input_path} files={len(files)}")
    ok = 0
    fail = 0
    for src in files:
        try:
            dst = compute_output_path(src, input_path, output_dir, args.in_place)
            process_file(
                src=src,
                dst=dst,
                mode=args.mode,
                threshold=max(0, min(255, args.threshold)),
                tolerance=max(0, min(255, args.tolerance)),
                alpha_min=max(0, min(255, args.alpha_min)),
                feather=max(0.0, args.feather),
            )
            ok += 1
            print(f"[OK] {src} -> {dst}")
        except Exception as exc:
            fail += 1
            print(f"[FAIL] {src}: {exc}")

    print(f"[SUMMARY] ok={ok} fail={fail}")
    return 0 if fail == 0 else 2


if __name__ == "__main__":
    raise SystemExit(main())
