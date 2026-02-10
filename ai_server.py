#!/usr/bin/env python3
"""
Local server for the AI editor.

What it does:
- Serves the static files (ai_editor.html, etc.) on localhost.
- Provides /api/layout with 3 modes:
  - rules: built-in auto layout (no key)
  - ollama: local AI via Ollama (no key)
  - openai: cloud AI (needs key)

Usage:
  python3 ai_server.py
  python3 ai_server.py --port 8787
  OPENAI_API_KEY=... python3 ai_server.py   # only if you use openai mode
"""

from __future__ import annotations

import argparse
import base64
import io
import json
import os
import time
from http.server import HTTPServer, SimpleHTTPRequestHandler
from typing import Any, Dict, Optional

import requests
from PIL import Image


def _json_error(message: str, *, code: int = 400, details: Optional[dict] = None) -> dict:
    payload: dict = {"ok": False, "error": {"message": message}}
    if details is not None:
        payload["error"]["details"] = details
    payload["error"]["code"] = code
    return payload


def _extract_first_json_object(text: str) -> Optional[dict]:
    """
    Best-effort extraction when the model returns extra text.
    We look for the first {...} block and try to json.loads it.
    """
    if not text:
        return None

    # Fast path: already valid JSON.
    try:
        obj = json.loads(text)
        if isinstance(obj, dict):
            return obj
    except Exception:
        pass

    # Best-effort: find first JSON object by braces.
    # This is not a full parser, but works well for typical cases.
    start = text.find("{")
    if start == -1:
        return None

    depth = 0
    in_str = False
    escape = False
    for i in range(start, len(text)):
        ch = text[i]
        if in_str:
            if escape:
                escape = False
            elif ch == "\\":
                escape = True
            elif ch == '"':
                in_str = False
            continue

        if ch == '"':
            in_str = True
            continue
        if ch == "{":
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth == 0:
                chunk = text[start : i + 1]
                try:
                    obj = json.loads(chunk)
                    if isinstance(obj, dict):
                        return obj
                except Exception:
                    return None
    return None


def _decode_image_data_url(data_url: str) -> bytes:
    if "," not in data_url:
        raise ValueError("Invalid data URL")
    header, data = data_url.split(",", 1)
    if ";base64" in header:
        return base64.b64decode(data)
    # Fallback: treat as raw bytes. (Not expected in this project.)
    return data.encode("utf-8")


def _data_url_to_pil_rgb(data_url: str) -> Image.Image:
    b = _decode_image_data_url(data_url)
    img = Image.open(io.BytesIO(b))
    return img.convert("RGB")


def _build_integral_tables(values: list[float], w: int, h: int) -> tuple[list[list[float]], list[list[float]]]:
    # Summed-area tables for fast region mean/variance.
    s = [[0.0] * (w + 1) for _ in range(h + 1)]
    s2 = [[0.0] * (w + 1) for _ in range(h + 1)]
    idx = 0
    for y in range(h):
        row_sum = 0.0
        row_sum2 = 0.0
        for x in range(w):
            v = float(values[idx])
            idx += 1
            row_sum += v
            row_sum2 += v * v
            s[y + 1][x + 1] = s[y][x + 1] + row_sum
            s2[y + 1][x + 1] = s2[y][x + 1] + row_sum2
    return s, s2


def _region_stats(
    s: list[list[float]],
    s2: list[list[float]],
    *,
    x0: int,
    y0: int,
    x1: int,
    y1: int,
) -> tuple[float, float]:
    x0 = max(0, x0)
    y0 = max(0, y0)
    x1 = max(x0 + 1, x1)
    y1 = max(y0 + 1, y1)

    area = float((x1 - x0) * (y1 - y0))
    sm = s[y1][x1] - s[y0][x1] - s[y1][x0] + s[y0][x0]
    sm2 = s2[y1][x1] - s2[y0][x1] - s2[y1][x0] + s2[y0][x0]
    mean = sm / area
    var = max(0.0, (sm2 / area) - (mean * mean))
    return mean, var


def _pick_contrast_colors(mean_luma: float) -> tuple[str, str, str]:
    """
    Returns (fill, stroke, panelColor).
    mean_luma is 0..255.
    """
    if mean_luma < 128:
        # Dark background -> light text.
        return ("#FFFFFF", "#000000", "rgba(0,0,0,0.35)")
    # Light background -> dark text.
    return ("#000000", "#FFFFFF", "rgba(255,255,255,0.35)")

def _clamp(v: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, v))


def build_rules_layout(*, request_data: dict) -> dict:
    """
    Key-less "auto layout" mode:
    - Uses simple image statistics to place text in a low-variance region.
    - Returns the same layout JSON shape as the AI mode.
    """
    user_text: str = (request_data.get("text") or "").strip()
    style_hint: str = (request_data.get("styleHint") or "").strip()
    variant_count: int = int(request_data.get("variantCount") or 1)
    variant_count = max(1, min(4, variant_count))

    fonts = request_data.get("fonts") or []
    default_font = "sans-serif"
    if isinstance(fonts, list) and fonts:
        default_font = (fonts[0].get("family") or "").strip() or default_font

    img = _data_url_to_pil_rgb((request_data.get("imageDataUrl") or "").strip())

    # Downscale for analysis
    max_side = 280
    w0, h0 = img.size
    scale = min(1.0, float(max_side) / float(max(w0, h0)))
    tw = max(8, int(round(w0 * scale)))
    th = max(8, int(round(h0 * scale)))
    small = img.resize((tw, th))

    # Luminance
    pix = list(small.getdata())
    luma = [0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2] for p in pix]
    s, s2 = _build_integral_tables(luma, tw, th)
    global_mean, global_var = _region_stats(s, s2, x0=0, y0=0, x1=tw, y1=th)

    # Candidate text areas (relative)
    candidates = [
        {"id": "top", "box": {"x": 0.08, "y": 0.08, "w": 0.84, "h": 0.30}, "align": "center"},
        {"id": "mid", "box": {"x": 0.08, "y": 0.35, "w": 0.84, "h": 0.30}, "align": "center"},
        {"id": "bottom", "box": {"x": 0.08, "y": 0.62, "w": 0.84, "h": 0.28}, "align": "center"},
        {"id": "left", "box": {"x": 0.08, "y": 0.14, "w": 0.52, "h": 0.72}, "align": "left"},
        {"id": "right", "box": {"x": 0.40, "y": 0.14, "w": 0.52, "h": 0.72}, "align": "right"},
    ]

    # If user gave a directional hint, bias ordering.
    hint = style_hint.replace(" ", "")
    preferred: Optional[str] = None
    if any(k in hint for k in ["左上", "左上角"]):
        preferred = "top"
    elif any(k in hint for k in ["右上", "右上角"]):
        preferred = "top"
    elif any(k in hint for k in ["左下", "左下角"]):
        preferred = "bottom"
    elif any(k in hint for k in ["右下", "右下角"]):
        preferred = "bottom"
    elif any(k in hint for k in ["上方", "上面", "頂部"]):
        preferred = "top"
    elif any(k in hint for k in ["下方", "下面", "底部"]):
        preferred = "bottom"
    elif any(k in hint for k in ["中間", "置中", "居中"]):
        preferred = "mid"

    scored = []
    for c in candidates:
        b = c["box"]
        x0 = int(round(b["x"] * tw))
        y0 = int(round(b["y"] * th))
        x1 = int(round((b["x"] + b["w"]) * tw))
        y1 = int(round((b["y"] + b["h"]) * th))
        mean, var = _region_stats(s, s2, x0=x0, y0=y0, x1=x1, y1=y1)
        score = var
        if preferred and c["id"] == preferred:
            score *= 0.75
        scored.append((score, mean, var, c))
    scored.sort(key=lambda t: t[0])

    def _text_size_for(text: str) -> tuple[float, float]:
        compact = "".join(ch for ch in text if not ch.isspace())
        n = len(compact)
        if n <= 18:
            return (0.085, 1.15)
        if n <= 48:
            return (0.062, 1.25)
        if n <= 120:
            return (0.050, 1.35)
        return (0.040, 1.45)

    def _style_from_stats(mean: float, var: float) -> tuple[str, str, dict, float, dict]:
        fill, stroke, panel_color = _pick_contrast_colors(mean)

        # Busy background -> add panel/stroke/shadow.
        if var > 950:
            panel = {
                "color": panel_color,
                "paddingRel": 0.35,
                "radiusRel": 0.30,
                "borderWidthRel": 0.0,
                "borderColor": stroke,
            }
            stroke_w_rel = 0.00
            shadow = {"blurRel": 0.0, "color": "rgba(0,0,0,0.0)", "xRel": 0.0, "yRel": 0.0}
        elif var > 450:
            panel = {
                "color": "rgba(0,0,0,0)",
                "paddingRel": 0.30,
                "radiusRel": 0.25,
                "borderWidthRel": 0.0,
                "borderColor": stroke,
            }
            stroke_w_rel = 0.10
            shadow = {"blurRel": 0.10, "color": "rgba(0,0,0,0.45)", "xRel": 0.08, "yRel": 0.08}
        else:
            panel = {
                "color": "rgba(0,0,0,0)",
                "paddingRel": 0.25,
                "radiusRel": 0.25,
                "borderWidthRel": 0.0,
                "borderColor": stroke,
            }
            stroke_w_rel = 0.0
            shadow = {"blurRel": 0.0, "color": "rgba(0,0,0,0.0)", "xRel": 0.0, "yRel": 0.0}
        return (fill, stroke, panel, float(stroke_w_rel), shadow)

    def _box_stats(box: dict) -> tuple[float, float]:
        x0 = int(round(box["x"] * tw))
        y0 = int(round(box["y"] * th))
        x1 = int(round((box["x"] + box["w"]) * tw))
        y1 = int(round((box["y"] + box["h"]) * th))
        return _region_stats(s, s2, x0=x0, y0=y0, x1=x1, y1=y1)

    # Split "names" into its own layer when it looks like a signature line.
    # This helps urgent production: users often need names bigger than the body text.
    lines = [ln.rstrip() for ln in user_text.splitlines()]
    non_empty = [i for i, ln in enumerate(lines) if ln.strip()]
    last_line = lines[non_empty[-1]].strip() if non_empty else ""
    wants_names_big = any(k in hint for k in ["人名", "名字", "姓名", "署名"])
    has_name_delim = ("&" in last_line) or ("＆" in last_line)
    split_names = len(non_empty) >= 2 and (wants_names_big or has_name_delim)

    body_text = user_text
    names_text = ""
    if split_names:
        body_text = "\n".join(lines[: non_empty[-1]]).strip()
        names_text = last_line.strip()
        if not body_text:
            split_names = False

    body_size_rel, body_lh = _text_size_for(body_text)
    full_size_rel, full_lh = _text_size_for(user_text)

    variants = []
    used_ids: set[str] = set()
    for i in range(variant_count):
        scored_for_pick = scored
        if split_names:
            # Avoid bottom area for the main text when we also want a separate signature line.
            scored_for_pick = [t for t in scored if t[3]["box"]["y"] <= 0.40] or scored

        if i < len(scored_for_pick):
            _, mean, var, cand = scored_for_pick[i]
        else:
            mean, var, cand = global_mean, global_var, candidates[0]

        # Avoid duplicates when scored list repeats (shouldn't, but safe).
        if cand["id"] in used_ids:
            for _, mean2, var2, cand2 in scored_for_pick:
                if cand2["id"] not in used_ids:
                    mean, var, cand = mean2, var2, cand2
                    break
        used_ids.add(cand["id"])

        if split_names:
            # Build 2 layers: body + names, with a safer overall vertical area.
            # Keep generous margins to avoid cutting into decorations near the bottom.
            safe_top = 0.10
            safe_h = 0.64
            gap = 0.02
            names_h = 0.12
            body_h = max(0.30, safe_h - names_h - gap)

            body_box = {
                "x": float(cand["box"]["x"]),
                "y": float(safe_top),
                "w": float(cand["box"]["w"]),
                "h": float(body_h),
            }
            names_box = {
                "x": float(cand["box"]["x"]),
                "y": float(safe_top + body_h + gap),
                "w": float(cand["box"]["w"]),
                "h": float(names_h),
            }

            body_mean, body_var = _box_stats(body_box)
            names_mean, names_var = _box_stats(names_box)
            body_fill, body_stroke, body_panel, body_sw, body_shadow = _style_from_stats(body_mean, body_var)
            names_fill, names_stroke, names_panel, names_sw, names_shadow = _style_from_stats(names_mean, names_var)

            # Names slightly bigger, but clamp.
            names_size_rel = _clamp(body_size_rel * 1.25, 0.05, 0.12)

            layers = [
                {
                    "type": "text",
                    "name": "內文",
                    "text": body_text,
                    "box": body_box,
                    "fontFamily": default_font,
                    "fontSizeRel": float(body_size_rel),
                    "align": cand.get("align") or "center",
                    "valign": "middle",
                    "lineHeight": float(body_lh),
                    "letterSpacingRel": 0.0,
                    "fill": body_fill,
                    "strokeWidthRel": float(body_sw),
                    "strokeColor": body_stroke,
                    "shadow": body_shadow,
                    "panel": body_panel,
                    "rotateDeg": 0,
                    "opacity": 1.0,
                    "autoFit": True,
                    "hidden": False,
                },
                {
                    "type": "text",
                    "name": "姓名",
                    "text": names_text,
                    "box": names_box,
                    "fontFamily": default_font,
                    "fontSizeRel": float(names_size_rel),
                    "align": "center",
                    "valign": "middle",
                    "lineHeight": 1.15,
                    "letterSpacingRel": 0.0,
                    "fill": names_fill,
                    "strokeWidthRel": float(names_sw),
                    "strokeColor": names_stroke,
                    "shadow": names_shadow,
                    "panel": names_panel,
                    "rotateDeg": 0,
                    "opacity": 1.0,
                    "autoFit": True,
                    "hidden": False,
                },
            ]

            variants.append({"name": f"自動排版 {i + 1}", "layers": layers, "toolNeeds": []})
        else:
            fill, stroke, panel, stroke_w_rel, shadow = _style_from_stats(mean, var)
            layer = {
                "type": "text",
                "name": f"文字 {i + 1}",
                "text": user_text,
                "box": cand["box"],
                "fontFamily": default_font,
                "fontSizeRel": float(full_size_rel),
                "align": cand.get("align") or "center",
                "valign": "middle",
                "lineHeight": float(full_lh),
                "letterSpacingRel": 0.0,
                "fill": fill,
                "strokeWidthRel": float(stroke_w_rel),
                "strokeColor": stroke,
                "shadow": shadow,
                "panel": panel,
                "rotateDeg": 0,
                "opacity": 1.0,
                "autoFit": True,
                "hidden": False,
            }
            variants.append({"name": f"自動排版 {i + 1}", "layers": [layer], "toolNeeds": []})

    return {"variants": variants}


def _call_openai_chat_completions(
    *,
    api_key: str,
    model: str,
    messages: list,
    temperature: float,
    timeout_s: int,
) -> dict:
    url = "https://api.openai.com/v1/chat/completions"
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }
    payload = {
        "model": model,
        "messages": messages,
        "temperature": temperature,
        # Ask for JSON only. If the model doesn't support this, we still do best-effort extraction.
        "response_format": {"type": "json_object"},
    }
    r = requests.post(url, headers=headers, json=payload, timeout=timeout_s)
    return {"status_code": r.status_code, "json": r.json() if r.content else None, "text": r.text}


def _call_ollama_chat(
    *,
    model: str,
    system_text: str,
    user_text: str,
    image_data_url: str,
    temperature: float,
    timeout_s: int,
) -> dict:
    url = (os.environ.get("OLLAMA_URL") or "").strip() or "http://127.0.0.1:11434/api/chat"
    # Ollama expects raw base64 without the data URL prefix.
    try:
        img_b64 = image_data_url.split(",", 1)[1]
    except Exception:
        img_b64 = ""

    payload = {
        "model": model,
        "messages": [
            {"role": "system", "content": system_text},
            {"role": "user", "content": user_text, "images": [img_b64] if img_b64 else []},
        ],
        "stream": False,
        "options": {"temperature": temperature},
    }
    r = requests.post(url, json=payload, timeout=timeout_s)
    return {"status_code": r.status_code, "json": r.json() if r.content else None, "text": r.text}

def build_layout_prompt(*, request_data: dict) -> Dict[str, Any]:
    """
    Returns a dict with:
      - system_text
      - user_text
    """
    user_text: str = (request_data.get("text") or "").strip()
    style_hint: str = (request_data.get("styleHint") or "").strip()
    variant_count: int = int(request_data.get("variantCount") or 1)
    variant_count = max(1, min(6, variant_count))

    image_w = int(request_data.get("imageWidth") or 0)
    image_h = int(request_data.get("imageHeight") or 0)

    fonts = request_data.get("fonts") or []
    # fonts: [{name, family, filename}]
    # We only pass families to avoid confusing the model.
    font_families = []
    for f in fonts:
        fam = (f.get("family") or "").strip()
        name = (f.get("name") or "").strip()
        if fam:
            font_families.append({"family": fam, "name": name or fam})

    # Keep system text short and strict.
    system_text = (
        "你是專業平面設計師。你的任務是把『文字』放到『背景圖片』上，做出好看且清楚的排版。"
        "你只能輸出 JSON，不能輸出任何其他文字。"
    )

    # A simple schema, using relative coordinates so it works with any image size.
    schema_text = """
輸出格式（JSON）：
{
  "variants": [
    {
      "name": "方案名稱(可空)",
      "layers": [
        {
          "type": "text",
          "name": "圖層名稱(可空)",
          "text": "要畫上去的文字(可用原文或拆成多段)",
          "box": { "x": 0.1, "y": 0.1, "w": 0.8, "h": 0.3 },
          "fontFamily": "必須從提供的字體清單挑一個 family",
          "fontSizeRel": 0.06,
          "align": "left|center|right",
          "valign": "top|middle|bottom",
          "lineHeight": 1.2,
          "letterSpacingRel": 0.0,
          "fill": "#RRGGBB",
          "strokeWidthRel": 0.0,
          "strokeColor": "#RRGGBB",
          "shadow": { "blurRel": 0.0, "color": "rgba(0,0,0,0.5)", "xRel": 0.0, "yRel": 0.0 },
          "panel": { "color": "rgba(0,0,0,0)", "paddingRel": 0.25, "radiusRel": 0.25, "borderWidthRel": 0.0, "borderColor": "#RRGGBB" },
          "rotateDeg": 0,
          "opacity": 1.0,
          "autoFit": true,
          "hidden": false
        }
      ],
      "toolNeeds": []
    }
  ]
}

欄位說明：
- box.x/y/w/h：相對座標(0~1)，以整張圖為基準，(0,0)是左上角。
- fontSizeRel：相對大小(0~1)，以「圖片高度」為基準，例如 0.06 = 高度的 6%。
- letterSpacingRel / strokeWidthRel / shadow.*Rel / panel.*Rel：以「字體大小」為基準的比例。
"""

    # Constraints and guidance.
    fonts_text = json.dumps(font_families, ensure_ascii=False)
    constraints = f"""
背景圖片尺寸：{image_w}x{image_h}
可用字體清單（只能從這裡挑 family）：{fonts_text}

設計要求：
- 優先確保可讀性（必要時加描邊/陰影/半透明底板 panel）。
- 不要讓文字超出圖片範圍；四周留白至少 3%（用 box 控制）。
- 如果原文太長，可以拆成 2~3 個文字圖層（例如：標題/內文/署名）。
- 盡量做 {variant_count} 種不同風格的 variants。

如果你覺得「缺少工具能力」才能做得更好，把需求寫在 toolNeeds（例如：需要文字旋轉、需要多文字框、需要裁切、需要自動避開人臉等）。
但請先用目前格式盡量完成。
"""

    user_payload = {
        "userText": user_text,
        "styleHint": style_hint,
        "variantCount": variant_count,
    }

    user_text_full = (
        f"{schema_text}\n\n{constraints}\n\n"
        f"使用者文字：{json.dumps(user_payload, ensure_ascii=False)}"
    )

    return {"system_text": system_text, "user_text": user_text_full, "variant_count": variant_count}


class _Handler(SimpleHTTPRequestHandler):
    server_version = "AIEditorHTTP/1.0"

    def end_headers(self) -> None:
        # Allow local tooling (including opening HTML as file://) to call the API.
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_OPTIONS(self) -> None:
        self.send_response(204)
        self.end_headers()

    def do_POST(self) -> None:
        path = (self.path or "").split("?", 1)[0]
        if path == "/api/ping":
            self._write_json({"ok": True, "time": int(time.time())})
            return
        if path == "/api/layout":
            self._handle_layout()
            return
        self._write_json(_json_error("Not found", code=404), code=404)

    def _write_json(self, payload: dict, *, code: int = 200) -> None:
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _handle_layout(self) -> None:

        try:
            length = int(self.headers.get("Content-Length") or "0")
        except Exception:
            length = 0
        if length <= 0:
            self._write_json(_json_error("Empty request body"), code=400)
            return
        # Hard cap: 25MB, to avoid accidental huge uploads.
        if length > 25 * 1024 * 1024:
            self._write_json(_json_error("Request too large (>25MB)"), code=413)
            return

        raw = self.rfile.read(length)
        try:
            req = json.loads(raw)
        except Exception:
            self._write_json(_json_error("Invalid JSON body"), code=400)
            return

        image_data_url = (req.get("imageDataUrl") or "").strip()
        if not image_data_url.startswith("data:image/"):
            self._write_json(_json_error("Missing imageDataUrl (data:image/...)"), code=400)
            return

        engine = (req.get("engine") or "").strip().lower() or "rules"
        if engine not in {"rules", "openai", "ollama"}:
            engine = "rules"

        model = (req.get("model") or "").strip()

        try:
            temperature = float(req.get("temperature") or 0.6)
        except Exception:
            temperature = 0.6
        temperature = max(0.0, min(1.2, temperature))

        try:
            timeout_s = int(req.get("timeoutSeconds") or 60)
        except Exception:
            timeout_s = 60
        timeout_s = max(10, min(180, timeout_s))

        # Key-less mode: no external AI required.
        if engine == "rules":
            try:
                layout = build_rules_layout(request_data=req)
            except Exception as e:
                self._write_json(_json_error("Auto layout failed", code=500, details={"exception": str(e)}), code=500)
                return
            self._write_json({"ok": True, "layout": layout, "engine": "rules", "model": "rules"})
            return

        prompt = build_layout_prompt(request_data=req)

        if engine == "ollama":
            model = model or (os.environ.get("OLLAMA_MODEL") or "").strip() or "llava"
            try:
                api_result = _call_ollama_chat(
                    model=model,
                    system_text=prompt["system_text"],
                    user_text=prompt["user_text"],
                    image_data_url=image_data_url,
                    temperature=temperature,
                    timeout_s=timeout_s,
                )
            except requests.exceptions.Timeout:
                self._write_json(_json_error("AI request timed out", code=504), code=504)
                return
            except Exception as e:
                self._write_json(
                    _json_error(
                        "AI request failed (ollama)",
                        code=502,
                        details={
                            "exception": str(e),
                            "hint": "請確認本機 Ollama 正在執行 (http://127.0.0.1:11434)",
                        },
                    ),
                    code=502,
                )
                return
        else:
            # Cloud mode (OpenAI): requires a key.
            api_key = (req.get("apiKey") or "").strip() or (os.environ.get("OPENAI_API_KEY") or "").strip()
            if not api_key:
                self._write_json(
                    _json_error(
                        "Missing OPENAI_API_KEY (set env var) or apiKey in request",
                        code=400,
                        details={"hint": "如果你不想用金鑰，請把模式改成：內建自動（rules）或本機 AI（ollama）"},
                    ),
                    code=400,
                )
                return

            model = model or (os.environ.get("OPENAI_MODEL") or "").strip() or "gpt-4o-mini"

            messages = [
                {"role": "system", "content": prompt["system_text"]},
                {
                    "role": "user",
                    "content": [
                        {"type": "text", "text": prompt["user_text"]},
                        {"type": "image_url", "image_url": {"url": image_data_url}},
                    ],
                },
            ]

            try:
                api_result = _call_openai_chat_completions(
                    api_key=api_key,
                    model=model,
                    messages=messages,
                    temperature=temperature,
                    timeout_s=timeout_s,
                )
            except requests.exceptions.Timeout:
                self._write_json(_json_error("AI request timed out", code=504), code=504)
                return
            except Exception as e:
                self._write_json(_json_error("AI request failed", code=502, details={"exception": str(e)}), code=502)
                return

        status_code = api_result.get("status_code") or 0
        if status_code < 200 or status_code >= 300:
            self._write_json(
                _json_error(
                    "AI API error",
                    code=502,
                    details={
                        "status_code": status_code,
                        "body": api_result.get("json") or api_result.get("text"),
                    },
                ),
                code=502,
            )
            return

        data = api_result.get("json") or {}
        if engine == "ollama":
            try:
                content = data["message"]["content"]
            except Exception:
                self._write_json(_json_error("Unexpected AI response format", code=502, details={"body": data}), code=502)
                return
        else:
            try:
                content = data["choices"][0]["message"]["content"]
            except Exception:
                self._write_json(_json_error("Unexpected AI response format", code=502, details={"body": data}), code=502)
                return

        obj = _extract_first_json_object(content)
        if not obj:
            self._write_json(_json_error("AI did not return valid JSON", code=502, details={"content": content}), code=502)
            return

        variants = obj.get("variants")
        if not isinstance(variants, list) or not variants:
            self._write_json(_json_error("JSON missing variants[]", code=502, details={"json": obj}), code=502)
            return

        self._write_json({"ok": True, "layout": obj, "engine": engine, "model": model})



def main() -> int:
    parser = argparse.ArgumentParser(description="Local server for AI image+text editor")
    parser.add_argument("--host", default="127.0.0.1", help="Bind host (default: 127.0.0.1)")
    parser.add_argument("--port", type=int, default=8787, help="Bind port (default: 8787)")
    args = parser.parse_args()

    root_dir = os.path.dirname(os.path.abspath(__file__))
    os.chdir(root_dir)

    handler_cls = lambda *a, **kw: _Handler(*a, directory=root_dir, **kw)  # type: ignore[misc]
    httpd = HTTPServer((args.host, args.port), handler_cls)
    print(f"AI editor server: http://{args.host}:{args.port}/ai_editor.html")
    print("Modes: rules (no key), ollama (local AI, no key), openai (cloud, needs key).")
    print("Tip: if you use openai mode, set OPENAI_API_KEY (env) or enter it in the UI (localhost only).")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping...")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
