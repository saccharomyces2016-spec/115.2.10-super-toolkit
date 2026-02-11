#!/usr/bin/env python3
"""
Batch-generate images through ChatGPT Web UI with Playwright.

Flow:
1) Read jobs from a file (filename + prompt).
2) Send one prompt at a time in ChatGPT.
3) Wait for a newly generated assistant image.
4) Download and save with the requested filename.
5) Move on to the next prompt.
"""

from __future__ import annotations

import argparse
import base64
import csv
import json
import sys
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Iterable, Optional


PROMPT_SELECTORS = [
    "textarea#prompt-textarea",
    "textarea[data-testid='prompt-textarea']",
    "textarea[placeholder*='Describe']",
    "textarea[placeholder*='描述新圖像']",
    "textarea[placeholder*='Message']",
    "textarea[placeholder*='訊息']",
    "textarea[placeholder*='发送']",
    "input[placeholder*='Describe']",
    "input[placeholder*='描述新圖像']",
    "input[aria-label*='Describe']",
    "input[aria-label*='描述']",
    "[role='textbox'][aria-label*='Describe']",
    "[role='textbox'][aria-label*='描述']",
    "div[contenteditable='true'][data-testid='prompt-textarea']",
]

SEND_BUTTON_SELECTORS = [
    "button[data-testid='send-button']",
    "button[data-testid='composer-submit-button']",
    "button[aria-label*='Send']",
    "button[aria-label*='傳送']",
    "button[aria-label*='发送']",
    "button[aria-label*='Generate']",
    "button[aria-label*='生成']",
]

STOP_BUTTON_SELECTORS = [
    "button[data-testid='stop-button']",
    "button[aria-label*='Stop']",
    "button[aria-label*='停止']",
    "button:has-text('Stop')",
    "button:has-text('停止')",
]

NEW_CHAT_SELECTORS = [
    "a[href='/']",
    "button:has-text('New chat')",
    "button:has-text('新對話')",
    "button:has-text('新增聊天')",
    "button:has-text('新聊天')",
]

TOOL_BUTTON_SELECTORS = [
    "button[aria-label*='Tools']",
    "button[aria-label*='工具']",
    "button:has-text('Tools')",
    "button:has-text('工具')",
]

IMAGE_MODE_SELECTORS = [
    "[role='menuitem']:has-text('Create image')",
    "[role='menuitem']:has-text('Create an image')",
    "[role='menuitem']:has-text('建立圖片')",
    "[role='menuitem']:has-text('生成圖片')",
    "button:has-text('Create image')",
    "button:has-text('建立圖片')",
    "button:has-text('生成圖片')",
]


@dataclass
class Job:
    index: int
    filename: str
    prompt: str


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Batch run prompts in ChatGPT Web image generation mode."
    )
    parser.add_argument(
        "--input",
        required=True,
        help="Input file (.txt/.csv/.json/.jsonl) with filename + prompt.",
    )
    parser.add_argument(
        "--output-dir",
        default="images/chatgpt_batch",
        help="Directory to store downloaded images.",
    )
    parser.add_argument(
        "--chat-url",
        default="https://chatgpt.com/images",
        help="ChatGPT URL to open.",
    )
    parser.add_argument(
        "--profile-dir",
        default=".playwright/chatgpt-profile",
        help="Persistent browser profile directory (keeps your login).",
    )
    parser.add_argument(
        "--browser-channel",
        default="chrome",
        help="Playwright browser channel, default 'chrome'. Use '' to disable.",
    )
    parser.add_argument(
        "--gen-timeout",
        type=int,
        default=180,
        help="Max seconds to wait for each image generation.",
    )
    parser.add_argument(
        "--idle-seconds",
        type=int,
        default=4,
        help="Seconds of no Stop button before considering generation finished.",
    )
    parser.add_argument(
        "--manual-login-wait",
        type=int,
        default=300,
        help="Max seconds to wait for manual login after opening page.",
    )
    parser.add_argument(
        "--send-delay",
        type=float,
        default=1.0,
        help="Seconds to wait between jobs.",
    )
    parser.add_argument(
        "--new-chat-on-start",
        action="store_true",
        help="Try clicking New chat before processing jobs.",
    )
    parser.add_argument(
        "--ensure-image-mode",
        dest="ensure_image_mode",
        action="store_true",
        default=True,
        help="Try enabling ChatGPT image mode before processing jobs (default: on).",
    )
    parser.add_argument(
        "--no-ensure-image-mode",
        dest="ensure_image_mode",
        action="store_false",
        help="Skip switching image mode.",
    )
    parser.add_argument(
        "--continue-on-error",
        action="store_true",
        help="Continue with next job when one job fails.",
    )
    parser.add_argument(
        "--headless",
        action="store_true",
        help="Run browser in headless mode.",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Only parse and print jobs, do not open browser.",
    )
    return parser.parse_args()


def _clean_filename(raw: str, idx: int) -> str:
    name = Path((raw or "").strip()).name
    if not name:
        name = f"image_{idx:03d}.png"
    if not Path(name).suffix:
        name = f"{name}.png"
    return name


def _load_jobs_from_txt(lines: Iterable[str]) -> list[Job]:
    jobs: list[Job] = []
    for line_no, raw in enumerate(lines, start=1):
        line = raw.strip()
        if not line or line.startswith("#"):
            continue

        if "\t" in line:
            filename, prompt = line.split("\t", 1)
        elif "|" in line:
            filename, prompt = line.split("|", 1)
        else:
            filename, prompt = f"image_{len(jobs) + 1:03d}.png", line

        prompt = prompt.strip()
        if not prompt:
            raise ValueError(f"Line {line_no}: empty prompt")
        jobs.append(
            Job(
                index=len(jobs) + 1,
                filename=_clean_filename(filename, len(jobs) + 1),
                prompt=prompt,
            )
        )
    return jobs


def _jobs_from_json_array(data: object) -> list[Job]:
    if isinstance(data, dict):
        if "jobs" not in data or not isinstance(data["jobs"], list):
            raise ValueError("JSON object must contain a 'jobs' array.")
        items = data["jobs"]
    elif isinstance(data, list):
        items = data
    else:
        raise ValueError("JSON root must be a list or {'jobs': [...]} object.")

    jobs: list[Job] = []
    for idx, item in enumerate(items, start=1):
        if not isinstance(item, dict):
            raise ValueError(f"JSON item {idx}: expected object.")
        filename = _clean_filename(str(item.get("filename", "")).strip(), idx)
        prompt = str(item.get("prompt", "")).strip()
        if not prompt:
            raise ValueError(f"JSON item {idx}: missing prompt.")
        jobs.append(Job(index=idx, filename=filename, prompt=prompt))
    return jobs


def load_jobs(path: Path) -> list[Job]:
    if not path.exists():
        raise FileNotFoundError(f"Input not found: {path}")

    suffix = path.suffix.lower()
    if suffix == ".csv":
        jobs: list[Job] = []
        with path.open("r", encoding="utf-8-sig", newline="") as f:
            reader = csv.DictReader(f)
            needed = {"filename", "prompt"}
            if not reader.fieldnames or not needed.issubset(set(reader.fieldnames)):
                raise ValueError("CSV must include header columns: filename,prompt")
            for idx, row in enumerate(reader, start=1):
                prompt = (row.get("prompt") or "").strip()
                if not prompt:
                    raise ValueError(f"CSV row {idx}: missing prompt.")
                filename = _clean_filename(row.get("filename") or "", idx)
                jobs.append(Job(index=idx, filename=filename, prompt=prompt))
        return jobs

    if suffix == ".json":
        data = json.loads(path.read_text(encoding="utf-8"))
        return _jobs_from_json_array(data)

    if suffix == ".jsonl":
        items: list[dict] = []
        for line_no, raw in enumerate(path.read_text(encoding="utf-8").splitlines(), start=1):
            line = raw.strip()
            if not line or line.startswith("#"):
                continue
            try:
                item = json.loads(line)
            except json.JSONDecodeError as exc:
                raise ValueError(f"JSONL line {line_no}: {exc}") from exc
            if not isinstance(item, dict):
                raise ValueError(f"JSONL line {line_no}: expected object.")
            items.append(item)
        return _jobs_from_json_array(items)

    return _load_jobs_from_txt(path.read_text(encoding="utf-8").splitlines())


def _find_first_visible(page: Any, selectors: list[str], timeout_s: float) -> Optional[str]:
    deadline = time.time() + timeout_s
    while time.time() < deadline:
        for sel in selectors:
            loc = page.locator(sel).first
            try:
                if loc.count() > 0 and loc.is_visible():
                    return sel
            except Exception:
                continue
        time.sleep(0.25)
    return None


def _candidate_images(page: Any) -> list[dict]:
    js = """
() => {
  const nodes = Array.from(document.querySelectorAll("img"));
  return nodes.map((img, idx) => ({
    idx,
    src: img.currentSrc || img.src || "",
    width: img.naturalWidth || img.width || 0,
    height: img.naturalHeight || img.height || 0
  })).filter(item => {
    if (!item.src) return false;
    const src = item.src.toLowerCase();
    if (src.includes("avatar")) return false;
    const area = item.width * item.height;
    if (area < 65536) return false;
    if (src.startsWith("data:image/") || src.startsWith("blob:")) return area > 0;
    if (src.includes("oaiusercontent") || src.includes("chatgpt")) return area > 0;
    return true;
  });
}
"""
    data = page.evaluate(js)
    if not isinstance(data, list):
        return []
    return [x for x in data if isinstance(x, dict)]


def _image_src_set(page: Any) -> set[str]:
    out = set()
    for item in _candidate_images(page):
        src = str(item.get("src", "")).strip()
        if src:
            out.add(src)
    return out


def _is_generating(page: Any) -> bool:
    for sel in STOP_BUTTON_SELECTORS:
        loc = page.locator(sel).first
        try:
            if loc.count() > 0 and loc.is_visible():
                return True
        except Exception:
            continue
    return False


def _wait_until_idle(page: Any, idle_seconds: int, hard_timeout_seconds: int) -> None:
    deadline = time.time() + hard_timeout_seconds
    idle_since: Optional[float] = None
    while time.time() < deadline:
        if _is_generating(page):
            idle_since = None
        else:
            if idle_since is None:
                idle_since = time.time()
            elif time.time() - idle_since >= idle_seconds:
                return
        time.sleep(0.5)
    raise TimeoutError("Generation did not become idle before timeout.")


def _send_prompt(page: Any, prompt_selector: str, prompt: str) -> None:
    input_box = page.locator(prompt_selector).first
    input_box.wait_for(state="visible", timeout=30_000)
    input_box.click()

    tag_name = input_box.evaluate("el => el.tagName.toLowerCase()")
    if tag_name in {"textarea", "input"}:
        input_box.fill(prompt)
    else:
        try:
            input_box.press("Meta+A")
        except Exception:
            pass
        try:
            input_box.press("Control+A")
        except Exception:
            pass
        page.keyboard.press("Backspace")
        page.keyboard.insert_text(prompt)

    for sel in SEND_BUTTON_SELECTORS:
        btn = page.locator(sel).first
        try:
            if btn.count() > 0 and btn.is_visible() and btn.is_enabled():
                btn.click()
                return
        except Exception:
            continue

    input_box.press("Enter")


def _wait_for_generation_start(page: Any, before_srcs: set[str], timeout_s: int) -> None:
    deadline = time.time() + timeout_s
    while time.time() < deadline:
        if _is_generating(page):
            return
        current = _image_src_set(page)
        if len(current - before_srcs) > 0:
            return
        time.sleep(0.4)
    raise RuntimeError(
        "Prompt may not have been submitted to the image input box (generation did not start)."
    )


def _fetch_data_url_from_page(page: Any, src: str) -> str:
    js = """
async (url) => {
  const resp = await fetch(url, { credentials: 'include' });
  if (!resp.ok) {
    throw new Error(`fetch failed: ${resp.status}`);
  }
  const blob = await resp.blob();
  return await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error || new Error('read failed'));
    reader.readAsDataURL(blob);
  });
}
"""
    out = page.evaluate(js, src)
    if not isinstance(out, str) or "," not in out:
        raise RuntimeError("Failed to fetch image bytes from page.")
    return out


def _download_image_bytes(context: Any, page: Any, src: str) -> tuple[bytes, str]:
    if src.startswith("data:image/"):
        header, b64 = src.split(",", 1)
        mime = header.split(";")[0].replace("data:", "").strip() or "image/png"
        return base64.b64decode(b64), mime

    if src.startswith("blob:"):
        data_url = _fetch_data_url_from_page(page, src)
        header, b64 = data_url.split(",", 1)
        mime = header.split(";")[0].replace("data:", "").strip() or "image/png"
        return base64.b64decode(b64), mime

    try:
        resp = context.request.get(src, timeout=60_000)
        if resp.ok:
            mime = (resp.headers.get("content-type") or "").split(";")[0].strip() or "image/png"
            return resp.body(), mime
    except Exception:
        pass

    data_url = _fetch_data_url_from_page(page, src)
    header, b64 = data_url.split(",", 1)
    mime = header.split(";")[0].replace("data:", "").strip() or "image/png"
    return base64.b64decode(b64), mime


def _extension_for_mime(mime: str) -> str:
    m = (mime or "").lower()
    if "png" in m:
        return ".png"
    if "webp" in m:
        return ".webp"
    if "jpeg" in m or "jpg" in m:
        return ".jpg"
    return ".png"


def _resolve_output_path(output_dir: Path, filename: str, mime: str) -> Path:
    out = output_dir / filename
    if out.suffix:
        return out
    return out.with_suffix(_extension_for_mime(mime))


def _try_new_chat(page: Any) -> None:
    for sel in NEW_CHAT_SELECTORS:
        btn = page.locator(sel).first
        try:
            if btn.count() > 0 and btn.is_visible():
                btn.click()
                return
        except Exception:
            continue


def _try_enable_image_mode(page: Any) -> bool:
    opened = False
    for sel in TOOL_BUTTON_SELECTORS:
        btn = page.locator(sel).first
        try:
            if btn.count() > 0 and btn.is_visible():
                btn.click()
                opened = True
                break
        except Exception:
            continue

    if not opened:
        return False

    time.sleep(0.4)
    for sel in IMAGE_MODE_SELECTORS:
        opt = page.locator(sel).first
        try:
            if opt.count() > 0 and opt.is_visible():
                opt.click()
                return True
        except Exception:
            continue
    return False


def _wait_for_new_image(page: Any, previous_srcs: set[str], timeout_s: int) -> dict:
    deadline = time.time() + timeout_s
    while time.time() < deadline:
        infos = _candidate_images(page)
        for info in reversed(infos):
            src = str(info.get("src", "")).strip()
            if src and src not in previous_srcs:
                return info
        time.sleep(1.0)
    raise TimeoutError("Timed out waiting for a newly generated assistant image.")


def run(args: argparse.Namespace) -> int:
    jobs = load_jobs(Path(args.input))
    if not jobs:
        raise ValueError("No jobs found.")

    if args.dry_run:
        print(f"Loaded {len(jobs)} jobs from {args.input}")
        for job in jobs:
            print(f"  [{job.index:03d}] {job.filename} <- {job.prompt[:60]}")
        return 0

    try:
        from playwright.sync_api import sync_playwright
    except ImportError as exc:
        raise RuntimeError(
            "Missing dependency: playwright. Install with:\n"
            "  python3 -m pip install playwright\n"
            "  python3 -m playwright install chromium"
        ) from exc

    print(f"Loaded {len(jobs)} jobs from {args.input}")
    for job in jobs:
        print(f"  [{job.index:03d}] {job.filename} <- {job.prompt[:60]}")

    output_dir = Path(args.output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)
    profile_dir = Path(args.profile_dir)
    profile_dir.mkdir(parents=True, exist_ok=True)

    with sync_playwright() as p:
        launch_kwargs = dict(
            user_data_dir=str(profile_dir),
            headless=args.headless,
            accept_downloads=True,
            viewport={"width": 1500, "height": 960},
        )

        if args.browser_channel:
            launch_kwargs["channel"] = args.browser_channel

        try:
            context = p.chromium.launch_persistent_context(**launch_kwargs)
        except Exception as exc:
            if args.browser_channel:
                print(
                    f"Warn: failed to launch with channel '{args.browser_channel}', retrying default chromium. ({exc})",
                    file=sys.stderr,
                )
                launch_kwargs.pop("channel", None)
                context = p.chromium.launch_persistent_context(**launch_kwargs)
            else:
                raise

        try:
            page = context.pages[0] if context.pages else context.new_page()
            page.goto(args.chat_url, wait_until="domcontentloaded")

            selector = _find_first_visible(page, PROMPT_SELECTORS, timeout_s=12)
            if selector is None:
                print(
                    "Please complete ChatGPT login/setup in browser. Press Enter here after ready...",
                    file=sys.stderr,
                )
                input()
                selector = _find_first_visible(page, PROMPT_SELECTORS, timeout_s=args.manual_login_wait)
                if selector is None:
                    raise RuntimeError("Could not find ChatGPT prompt input box after login wait.")

            if args.new_chat_on_start:
                _try_new_chat(page)
                selector = _find_first_visible(page, PROMPT_SELECTORS, timeout_s=15) or selector

            if args.ensure_image_mode:
                if _try_enable_image_mode(page):
                    print("Image mode enabled.")
                else:
                    print(
                        "Warn: could not confirm image mode toggle, proceeding anyway.",
                        file=sys.stderr,
                    )

            for job in jobs:
                print(f"\n[{job.index}/{len(jobs)}] Sending prompt for {job.filename}", flush=True)
                before_srcs = _image_src_set(page)

                try:
                    _send_prompt(page, selector, job.prompt)
                    _wait_for_generation_start(page, before_srcs, timeout_s=20)
                    _wait_for_new_image(page, before_srcs, args.gen_timeout)
                    _wait_until_idle(page, idle_seconds=args.idle_seconds, hard_timeout_seconds=args.gen_timeout)

                    latest = _candidate_images(page)
                    src = ""
                    for info in reversed(latest):
                        candidate = str(info.get("src", "")).strip()
                        if candidate and candidate not in before_srcs:
                            src = candidate
                            break
                    if not src:
                        raise RuntimeError("Generated image src is empty.")

                    img_bytes, mime = _download_image_bytes(context, page, src)
                    out_path = _resolve_output_path(output_dir, job.filename, mime)
                    out_path.parent.mkdir(parents=True, exist_ok=True)
                    out_path.write_bytes(img_bytes)

                    print(f"Saved: {out_path}", flush=True)
                except Exception as exc:
                    print(f"Error on job {job.index} ({job.filename}): {exc}", file=sys.stderr)
                    if not args.continue_on_error:
                        raise
                finally:
                    time.sleep(max(args.send_delay, 0.0))

        finally:
            context.close()

    return 0


def main() -> int:
    args = parse_args()
    try:
        return run(args)
    except (FileNotFoundError, ValueError, RuntimeError, TimeoutError) as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
