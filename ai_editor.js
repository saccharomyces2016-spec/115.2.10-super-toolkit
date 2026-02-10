/* global availableFonts */

(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  function safeJsonClone(obj) {
    try {
      if (typeof structuredClone === "function") return structuredClone(obj);
    } catch (e) {}
    return JSON.parse(JSON.stringify(obj));
  }

  function isTransparentColor(c) {
    if (!c) return true;
    const s = String(c).trim().toLowerCase();
    if (s === "transparent") return true;
    if (s.startsWith("rgba(")) {
      const m = s.match(/rgba\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*([0-9.]+)\s*\)/);
      if (m && parseFloat(m[1]) <= 0.001) return true;
    }
    if (s === "rgba(0,0,0,0)" || s === "rgba(0, 0, 0, 0)") return true;
    if (s.startsWith("#") && s.length === 9) {
      const a = parseInt(s.slice(7, 9), 16);
      if (!Number.isNaN(a) && a <= 0) return true;
    }
    return false;
  }

  function roundedRect(ctx, x, y, w, h, r) {
    const rr = clamp(r || 0, 0, Math.min(w, h) / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function measureTextWidth(ctx, text, letterSpacingPx) {
    const raw = ctx.measureText(text).width;
    if (!letterSpacingPx) return raw;
    const chars = Array.from(text);
    return raw + Math.max(0, chars.length - 1) * letterSpacingPx;
  }

  function wrapText(ctx, text, maxWidth, letterSpacingPx) {
    const lines = [];
    const paras = String(text || "").split("\n");
    for (const p of paras) {
      const para = String(p);
      if (!para.trim()) {
        lines.push("");
        continue;
      }
      let line = "";
      for (const ch of Array.from(para)) {
        const test = line + ch;
        if (line === "" || measureTextWidth(ctx, test, letterSpacingPx) <= maxWidth) {
          line = test;
        } else {
          lines.push(line);
          line = ch;
        }
      }
      if (line) lines.push(line);
    }
    return lines;
  }

  function computeTextLayout(ctx, opts) {
    const {
      text,
      fontFamily,
      fontSizePx,
      boxW,
      boxH,
      lineHeight,
      letterSpacingRel,
    } = opts;

    const size = clamp(Math.round(fontSizePx), 8, 600);
    ctx.font = `${size}px "${fontFamily}"`;
    const lsPx = (letterSpacingRel || 0) * size;
    const lines = wrapText(ctx, text, boxW, lsPx);
    let maxW = 0;
    for (const line of lines) {
      maxW = Math.max(maxW, measureTextWidth(ctx, line, lsPx));
    }
    const totalH = lines.length * size * (lineHeight || 1.2);
    const ok = maxW <= boxW + 0.5 && totalH <= boxH + 0.5;
    return { ok, lines, maxW, totalH, fontSizePx: size, letterSpacingPx: lsPx };
  }

  function fitTextToBox(ctx, opts) {
    const {
      text,
      fontFamily,
      initialFontSizePx,
      minFontSizePx,
      boxW,
      boxH,
      lineHeight,
      letterSpacingRel,
    } = opts;

    const lo0 = Math.max(8, Math.round(minFontSizePx || 10));
    const hi0 = Math.max(lo0, Math.round(initialFontSizePx || 42));

    let lo = lo0;
    let hi = hi0;
    let best = null;

    while (lo <= hi) {
      const mid = Math.floor((lo + hi) / 2);
      const m = computeTextLayout(ctx, {
        text,
        fontFamily,
        fontSizePx: mid,
        boxW,
        boxH,
        lineHeight,
        letterSpacingRel,
      });
      if (m.ok) {
        best = m;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }

    if (best) return best;
    // Still doesn't fit: use min size and accept overflow.
    return computeTextLayout(ctx, {
      text,
      fontFamily,
      fontSizePx: lo0,
      boxW,
      boxH,
      lineHeight,
      letterSpacingRel,
    });
  }

  function drawTextLine(ctx, line, x, y, align, fill, strokeWidth, strokeColor, letterSpacingPx) {
    if (!letterSpacingPx) {
      if (strokeWidth > 0) {
        ctx.lineWidth = strokeWidth;
        ctx.strokeStyle = strokeColor || "#000000";
        ctx.lineJoin = "round";
        ctx.strokeText(line, x, y);
      }
      ctx.fillStyle = fill || "#ffffff";
      ctx.fillText(line, x, y);
      return;
    }

    const chars = Array.from(line);
    const rawW = ctx.measureText(line).width;
    const w = rawW + Math.max(0, chars.length - 1) * letterSpacingPx;
    let startX = x;
    if (align === "center") startX = x - w / 2;
    if (align === "right") startX = x - w;

    let curX = startX;
    ctx.textAlign = "left";
    for (const ch of chars) {
      if (strokeWidth > 0) {
        ctx.lineWidth = strokeWidth;
        ctx.strokeStyle = strokeColor || "#000000";
        ctx.lineJoin = "round";
        ctx.strokeText(ch, curX, y);
      }
      ctx.fillStyle = fill || "#ffffff";
      ctx.fillText(ch, curX, y);
      curX += ctx.measureText(ch).width + letterSpacingPx;
    }
  }

  function normBoxToPx(box, cw, ch) {
    const b = box || { x: 0.1, y: 0.1, w: 0.8, h: 0.3 };
    const looksRelative = Math.max(b.x, b.y, b.w, b.h) <= 1.5;
    const x = looksRelative ? b.x * cw : b.x;
    const y = looksRelative ? b.y * ch : b.y;
    const w = looksRelative ? b.w * cw : b.w;
    const h = looksRelative ? b.h * ch : b.h;
    return { x, y, w, h, looksRelative };
  }

  function pxBoxToNorm(boxPx, cw, ch) {
    return {
      x: boxPx.x / cw,
      y: boxPx.y / ch,
      w: boxPx.w / cw,
      h: boxPx.h / ch,
    };
  }

  function makeAnalysisImageDataUrl(img, maxDim) {
    const md = maxDim || 768;
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    const scale = Math.min(1, md / Math.max(w, h));
    const tw = Math.max(1, Math.round(w * scale));
    const th = Math.max(1, Math.round(h * scale));
    const c = document.createElement("canvas");
    c.width = tw;
    c.height = th;
    const ctx = c.getContext("2d");
    ctx.drawImage(img, 0, 0, tw, th);
    return c.toDataURL("image/jpeg", 0.86);
  }

  const state = {
    bg: null, // { img, origW, origH, workW, workH, analysisDataUrl }
    variants: [],
    originalVariants: null,
    selectedVariant: 0,
    selectedLayer: 0,
    dragging: null, // { layerIndex, offsetX, offsetY }
  };

  const el = {
    dropArea: $("drop-area"),
    bgInput: $("bg-input"),
    canvas: $("canvas"),
    imgMeta: $("img-meta"),
    showGuides: $("show-guides"),
    downloadBtn: $("download-btn"),

    textInput: $("text-input"),
    styleHint: $("style-hint"),

    serverUrl: $("server-url"),
    engine: $("engine"),
    variantCount: $("variant-count"),
    model: $("model"),
    apiKey: $("api-key"),
    apiKeyRow: $("api-key-row"),
    aiBtn: $("ai-btn"),
    aiAgainBtn: $("ai-again-btn"),
    pingBtn: $("ping-btn"),
    aiMsg: $("ai-msg"),

    variantSelect: $("variant-select"),
    layers: $("layers"),

    fineFont: $("fine-font"),
    fineFill: $("fine-fill"),
    fineSize: $("fine-size"),
    fineLh: $("fine-lh"),
    fineStroke: $("fine-stroke"),
    fineStrokeC: $("fine-stroke-c"),
    exportJsonBtn: $("export-json-btn"),
    resetVariantBtn: $("reset-variant-btn"),

    needsCard: $("needs-card"),
    needs: $("needs"),
  };

  const STORAGE_KEY = "ai_editor_settings_v1";

  function updateEngineUI() {
    const engine = (el.engine && el.engine.value) ? String(el.engine.value) : "rules";
    const showKey = engine === "openai";
    if (el.apiKeyRow) el.apiKeyRow.style.display = showKey ? "grid" : "none";
    if (el.apiKey) el.apiKey.disabled = !showKey;

    if (engine === "rules") {
      el.model.placeholder = "（內建自動不需要）";
    } else if (engine === "ollama") {
      el.model.placeholder = "例如：llava（需先在本機安裝/下載）";
      // Best-effort default when user hasn't changed it.
      if (el.model.value.trim() === "gpt-4o-mini") el.model.value = "llava";
    } else {
      el.model.placeholder = "";
      if (!el.model.value.trim()) el.model.value = "gpt-4o-mini";
    }
  }

  function loadSettings() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const s = JSON.parse(raw);
      if (s && typeof s === "object") {
        if (typeof s.serverUrl === "string") el.serverUrl.value = s.serverUrl;
        if (typeof s.engine === "string") el.engine.value = s.engine;
        if (typeof s.model === "string") el.model.value = s.model;
        if (typeof s.variantCount === "string") el.variantCount.value = s.variantCount;
        if (typeof s.apiKey === "string") el.apiKey.value = s.apiKey;
        if (typeof s.showGuides === "boolean") el.showGuides.checked = s.showGuides;
      }
    } catch (e) {}
  }

  function saveSettings() {
    try {
      const s = {
        serverUrl: el.serverUrl.value.trim(),
        engine: el.engine.value,
        model: el.model.value.trim(),
        variantCount: el.variantCount.value,
        apiKey: el.apiKey.value, // stored locally in browser; localhost use only
        showGuides: !!el.showGuides.checked,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
    } catch (e) {}
  }

  function setMsg(text, kind) {
    const s = String(text || "");
    el.aiMsg.style.color = kind === "error" ? "var(--danger)" : kind === "ok" ? "var(--ok)" : "var(--muted)";
    el.aiMsg.textContent = s;
  }

  function ensureFonts() {
    if (typeof availableFonts === "undefined" || !Array.isArray(availableFonts) || availableFonts.length === 0) {
      return [{ name: "系統預設", family: "sans-serif", filename: "" }];
    }
    return availableFonts;
  }

  function populateFontSelect(selectEl) {
    const fonts = ensureFonts();
    selectEl.innerHTML = "";
    fonts.forEach((f) => {
      const opt = document.createElement("option");
      opt.value = f.family;
      opt.textContent = f.name || f.family;
      opt.style.fontFamily = f.family;
      selectEl.appendChild(opt);
    });
  }

  function currentVariant() {
    return state.variants[state.selectedVariant] || null;
  }

  function currentLayer() {
    const v = currentVariant();
    if (!v || !Array.isArray(v.layers)) return null;
    return v.layers[state.selectedLayer] || null;
  }

  function render() {
    const canvas = el.canvas;
    const ctx = canvas.getContext("2d");
    const cw = canvas.width;
    const ch = canvas.height;

    // Background
    ctx.clearRect(0, 0, cw, ch);
    ctx.fillStyle = "rgba(255,255,255,0.03)";
    ctx.fillRect(0, 0, cw, ch);

    if (state.bg && state.bg.img) {
      ctx.drawImage(state.bg.img, 0, 0, cw, ch);
    } else {
      // Placeholder grid
      ctx.save();
      ctx.strokeStyle = "rgba(255,255,255,0.07)";
      for (let x = 0; x < cw; x += 40) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, ch);
        ctx.stroke();
      }
      for (let y = 0; y < ch; y += 40) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(cw, y);
        ctx.stroke();
      }
      ctx.restore();
      ctx.fillStyle = "rgba(255,255,255,0.75)";
      ctx.font = '16px ui-sans-serif, system-ui, -apple-system, "Segoe UI", Arial';
      ctx.fillText("請先上傳背景圖片", 24, 32);
    }

    // Layers
    const v = currentVariant();
    if (v && Array.isArray(v.layers)) {
      v.layers.forEach((layer, idx) => {
        if (!layer || layer.hidden) return;
        if (layer.type !== "text") return;

        const boxPx = normBoxToPx(layer.box, cw, ch);
        const rotateDeg = Number(layer.rotateDeg || 0) || 0;

        ctx.save();
        const opacity = clamp(Number(layer.opacity ?? 1), 0, 1);
        ctx.globalAlpha = opacity;

        if (rotateDeg) {
          const cx = boxPx.x + boxPx.w / 2;
          const cy = boxPx.y + boxPx.h / 2;
          ctx.translate(cx, cy);
          ctx.rotate((rotateDeg * Math.PI) / 180);
          // Local box
          drawTextLayer(ctx, {
            layer,
            box: { x: -boxPx.w / 2, y: -boxPx.h / 2, w: boxPx.w, h: boxPx.h },
            canvasW: cw,
            canvasH: ch,
            selected: idx === state.selectedLayer,
          });
        } else {
          drawTextLayer(ctx, {
            layer,
            box: { x: boxPx.x, y: boxPx.y, w: boxPx.w, h: boxPx.h },
            canvasW: cw,
            canvasH: ch,
            selected: idx === state.selectedLayer,
          });
        }
        ctx.restore();
      });

      // Guides
      if (el.showGuides.checked) {
        ctx.save();
        v.layers.forEach((layer, idx) => {
          if (!layer || layer.hidden || layer.type !== "text") return;
          const boxPx = normBoxToPx(layer.box, cw, ch);
          ctx.strokeStyle = idx === state.selectedLayer ? "rgba(158,243,255,0.9)" : "rgba(255,255,255,0.25)";
          ctx.lineWidth = idx === state.selectedLayer ? 2 : 1;
          ctx.setLineDash(idx === state.selectedLayer ? [] : [6, 6]);
          ctx.strokeRect(boxPx.x, boxPx.y, boxPx.w, boxPx.h);
        });
        ctx.restore();
      }
    }
  }

  function drawTextLayer(ctx, args) {
    const { layer, box, canvasW, canvasH } = args;
    const text = String(layer.text || "").trim();
    if (!text) return;

    const fonts = ensureFonts();
    const fontFamily = String(layer.fontFamily || fonts[0].family || "sans-serif");
    const align = layer.align === "left" || layer.align === "right" ? layer.align : "center";
    const valign = layer.valign === "top" || layer.valign === "bottom" ? layer.valign : "middle";

    const fontSizeRel = Number(layer.fontSizeRel ?? 0.06);
    const baseSizePx = Math.round(clamp(fontSizeRel, 0.01, 0.2) * canvasH);

    const lineHeight = Number(layer.lineHeight || 1.2) || 1.2;
    const letterSpacingRel = Number(layer.letterSpacingRel || 0) || 0;

    const autoFit = layer.autoFit !== false;
    const metrics = autoFit
      ? fitTextToBox(ctx, {
          text,
          fontFamily,
          initialFontSizePx: baseSizePx,
          minFontSizePx: 10,
          boxW: Math.max(10, box.w),
          boxH: Math.max(10, box.h),
          lineHeight,
          letterSpacingRel,
        })
      : computeTextLayout(ctx, {
          text,
          fontFamily,
          fontSizePx: baseSizePx,
          boxW: Math.max(10, box.w),
          boxH: Math.max(10, box.h),
          lineHeight,
          letterSpacingRel,
        });

    const sizePx = metrics.fontSizePx;
    const lsPx = metrics.letterSpacingPx;
    const totalH = metrics.totalH;
    const maxW = metrics.maxW;

    ctx.font = `${sizePx}px "${fontFamily}"`;
    ctx.textBaseline = "top";
    ctx.textAlign = align;

    // Shadow
    const sh = layer.shadow || {};
    const shBlur = (Number(sh.blurRel || 0) || 0) * sizePx;
    const shX = (Number(sh.xRel || 0) || 0) * sizePx;
    const shY = (Number(sh.yRel || 0) || 0) * sizePx;
    const shC = String(sh.color || "rgba(0,0,0,0.4)");
    if (shBlur > 0.2) {
      ctx.shadowColor = shC;
      ctx.shadowBlur = shBlur;
      ctx.shadowOffsetX = shX;
      ctx.shadowOffsetY = shY;
    } else {
      ctx.shadowColor = "transparent";
      ctx.shadowBlur = 0;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 0;
    }

    // Position
    const anchorX =
      align === "left" ? box.x : align === "right" ? box.x + box.w : box.x + box.w / 2;
    let startY = box.y;
    if (valign === "middle") startY = box.y + (box.h - totalH) / 2;
    if (valign === "bottom") startY = box.y + (box.h - totalH);

    // Panel (readability background)
    const panel = layer.panel || {};
    const panelColor = String(panel.color || "rgba(0,0,0,0)");
    const pad = clamp(Number(panel.paddingRel ?? 0.25) || 0.25, 0, 2) * sizePx;
    const rad = clamp(Number(panel.radiusRel ?? 0.25) || 0.25, 0, 2) * sizePx;
    const bw = clamp(Number(panel.borderWidthRel ?? 0) || 0, 0, 1) * sizePx;
    const bc = String(panel.borderColor || "#000000");
    if (!isTransparentColor(panelColor)) {
      const bgW = maxW + pad * 2;
      const bgH = totalH + pad * 2;
      let bgX = anchorX - pad;
      if (align === "center") bgX = anchorX - bgW / 2;
      if (align === "right") bgX = anchorX - maxW - pad;
      const bgY = startY - pad;

      // Panel should NOT inherit text shadow. Make it crisp.
      ctx.save();
      ctx.shadowColor = "transparent";
      ctx.shadowBlur = 0;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 0;

      roundedRect(ctx, bgX, bgY, bgW, bgH, rad);
      ctx.fillStyle = panelColor;
      ctx.fill();
      if (bw > 0.25) {
        ctx.lineWidth = bw;
        ctx.strokeStyle = bc;
        ctx.stroke();
      }
      ctx.restore();
    }

    // Stroke / Fill
    const fill = String(layer.fill || "#ffffff");
    const sw = clamp(Number(layer.strokeWidthRel || 0) || 0, 0, 1) * sizePx;
    const sc = String(layer.strokeColor || "#000000");

    // Draw each line
    const lhPx = sizePx * lineHeight;
    let y = startY;
    for (const line of metrics.lines) {
      drawTextLine(ctx, line, anchorX, y, align, fill, sw, sc, lsPx);
      y += lhPx;
    }
  }

  function updateVariantUI() {
    el.variantSelect.innerHTML = "";
    if (!state.variants || state.variants.length === 0) {
      const opt = document.createElement("option");
      opt.value = "0";
      opt.textContent = "(尚無)";
      el.variantSelect.appendChild(opt);
      return;
    }
    state.variants.forEach((v, idx) => {
      const opt = document.createElement("option");
      opt.value = String(idx);
      opt.textContent = (v && v.name) ? String(v.name) : `方案 ${idx + 1}`;
      el.variantSelect.appendChild(opt);
    });
    el.variantSelect.value = String(state.selectedVariant);
  }

  function updateLayersUI() {
    const v = currentVariant();
    el.layers.innerHTML = "";
    if (!v || !Array.isArray(v.layers) || v.layers.length === 0) {
      el.layers.innerHTML = '<div class="fineprint">尚無圖層</div>';
      return;
    }
    v.layers.forEach((layer, idx) => {
      const item = document.createElement("div");
      item.className = "layer-item" + (idx === state.selectedLayer ? " active" : "");
      item.dataset.index = String(idx);

      const name = document.createElement("div");
      name.className = "layer-name";
      const t = String(layer.name || "").trim();
      const line1 = String(layer.text || "").split("\n")[0] || "";
      name.textContent = t || (line1 ? line1.slice(0, 18) : `文字 ${idx + 1}`);

      const pill = document.createElement("div");
      pill.className = "pill";
      pill.textContent = layer.hidden ? "已隱藏" : "顯示中";

      item.appendChild(name);
      item.appendChild(pill);

      item.addEventListener("click", (e) => {
        const i = parseInt(item.dataset.index, 10);
        if (Number.isNaN(i)) return;
        state.selectedLayer = i;
        updateLayersUI();
        syncFineTuneFromLayer();
        render();
      });

      item.addEventListener("dblclick", (e) => {
        const i = parseInt(item.dataset.index, 10);
        if (Number.isNaN(i)) return;
        const layer2 = v.layers[i];
        layer2.hidden = !layer2.hidden;
        updateLayersUI();
        render();
      });

      el.layers.appendChild(item);
    });
  }

  function syncFineTuneFromLayer() {
    const layer = currentLayer();
    if (!layer) return;
    populateFontSelect(el.fineFont);
    el.fineFont.value = String(layer.fontFamily || el.fineFont.value);
    el.fineFill.value = String(layer.fill || "#ffffff");
    el.fineSize.value = String(Number(layer.fontSizeRel ?? 0.06));
    el.fineLh.value = String(Number(layer.lineHeight ?? 1.2));
    el.fineStroke.value = String(Number(layer.strokeWidthRel ?? 0));
    el.fineStrokeC.value = String(layer.strokeColor || "#000000");
  }

  function applyFineTuneToLayer() {
    const layer = currentLayer();
    if (!layer) return;
    layer.fontFamily = el.fineFont.value;
    layer.fill = el.fineFill.value;
    layer.fontSizeRel = clamp(parseFloat(el.fineSize.value || "0.06"), 0.01, 0.2);
    layer.lineHeight = clamp(parseFloat(el.fineLh.value || "1.2"), 0.8, 3);
    layer.strokeWidthRel = clamp(parseFloat(el.fineStroke.value || "0"), 0, 1);
    layer.strokeColor = el.fineStrokeC.value;
    render();
    updateLayersUI();
  }

  function updateNeedsUI() {
    const v = currentVariant();
    const needs = v && Array.isArray(v.toolNeeds) ? v.toolNeeds : [];
    if (!needs || needs.length === 0) {
      el.needsCard.style.display = "none";
      el.needs.innerHTML = "";
      return;
    }
    el.needsCard.style.display = "block";
    el.needs.innerHTML = "";
    needs.forEach((n) => {
      const div = document.createElement("div");
      div.textContent = String(n);
      el.needs.appendChild(div);
    });
  }

  async function pingServer() {
    const base = el.serverUrl.value.trim().replace(/\/+$/, "");
    setMsg("測試中...", null);
    try {
      const r = await fetch(base + "/api/ping", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      const j = await r.json().catch(() => null);
      if (!r.ok || !j || !j.ok) throw new Error("ping failed");
      setMsg("OK：伺服器可連線", "ok");
    } catch (e) {
      setMsg("連線失敗：請先在終端機執行 python3 ai_server.py", "error");
    }
  }

  async function requestLayout() {
    if (!state.bg) {
      setMsg("請先上傳背景圖片", "error");
      return;
    }
    const txt = el.textInput.value.trim();
    if (!txt) {
      setMsg("請先輸入文字", "error");
      return;
    }

    const base = el.serverUrl.value.trim().replace(/\/+$/, "");
    const model = el.model.value.trim() || "gpt-4o-mini";
    const engine = el.engine.value || "rules";
    const apiKey = engine === "openai" ? el.apiKey.value.trim() : "";
    const variantCount = parseInt(el.variantCount.value, 10) || 1;

    setMsg("AI 排版中（視圖片大小可能需要幾秒）...", null);
    el.aiBtn.disabled = true;
    el.aiAgainBtn.disabled = true;

    const body = {
      engine,
      apiKey: apiKey || undefined,
      model,
      text: txt,
      styleHint: el.styleHint.value.trim(),
      variantCount,
      imageWidth: state.bg.origW,
      imageHeight: state.bg.origH,
      fonts: ensureFonts(),
      imageDataUrl: state.bg.analysisDataUrl,
      temperature: 0.7,
      timeoutSeconds: 90,
    };

    try {
      const r = await fetch(base + "/api/layout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const j = await r.json().catch(() => null);
      if (!r.ok || !j || !j.ok) {
        const msg = (j && j.error && j.error.message) ? j.error.message : "AI 失敗";
        const details = (j && j.error && j.error.details) ? j.error.details : null;
        setMsg(msg + (details ? "\n" + JSON.stringify(details, null, 2) : ""), "error");
        return;
      }

      const layout = j.layout;
      const variants = layout && Array.isArray(layout.variants) ? layout.variants : [];
      if (variants.length === 0) {
        setMsg("AI 回傳內容不完整（variants 空）", "error");
        return;
      }

      state.variants = safeJsonClone(variants);
      state.originalVariants = safeJsonClone(variants);
      state.selectedVariant = 0;
      state.selectedLayer = 0;

      updateVariantUI();
      updateLayersUI();
      updateNeedsUI();
      syncFineTuneFromLayer();
      render();

      setMsg(`完成：收到 ${variants.length} 個方案（模型：${j.model || model}）\n提示：雙擊圖層可以隱藏/顯示`, "ok");
    } catch (e) {
      setMsg("呼叫失敗：請確認 ai_server.py 正在執行，並且有設定 OPENAI_API_KEY", "error");
    } finally {
      el.aiBtn.disabled = false;
      el.aiAgainBtn.disabled = false;
    }
  }

  function exportLayoutJson() {
    const payload = {
      image: state.bg ? { width: state.bg.origW, height: state.bg.origH } : null,
      variants: state.variants || [],
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    downloadBlob(blob, "ai_layout.json");
  }

  function resetVariant() {
    if (!state.originalVariants) return;
    state.variants = safeJsonClone(state.originalVariants);
    state.selectedLayer = 0;
    updateVariantUI();
    updateLayersUI();
    updateNeedsUI();
    syncFineTuneFromLayer();
    render();
    setMsg("已回到 AI 原始版本", "ok");
  }

  function canvasPointFromEvent(e) {
    const rect = el.canvas.getBoundingClientRect();
    const x = (e.clientX - rect.left) * (el.canvas.width / rect.width);
    const y = (e.clientY - rect.top) * (el.canvas.height / rect.height);
    return { x, y };
  }

  function hitTestLayer(pt) {
    const v = currentVariant();
    if (!v || !Array.isArray(v.layers)) return null;
    const cw = el.canvas.width;
    const ch = el.canvas.height;
    for (let i = v.layers.length - 1; i >= 0; i--) {
      const layer = v.layers[i];
      if (!layer || layer.hidden || layer.type !== "text") continue;
      const b = normBoxToPx(layer.box, cw, ch);
      if (pt.x >= b.x && pt.x <= b.x + b.w && pt.y >= b.y && pt.y <= b.y + b.h) {
        return { index: i, box: b };
      }
    }
    return null;
  }

  function bindCanvasDragging() {
    const canvas = el.canvas;
    canvas.addEventListener("pointerdown", (e) => {
      const pt = canvasPointFromEvent(e);
      const hit = hitTestLayer(pt);
      if (!hit) return;
      state.selectedLayer = hit.index;
      updateLayersUI();
      syncFineTuneFromLayer();
      render();

      state.dragging = {
        layerIndex: hit.index,
        offsetX: pt.x - hit.box.x,
        offsetY: pt.y - hit.box.y,
      };
      canvas.setPointerCapture(e.pointerId);
    });

    canvas.addEventListener("pointermove", (e) => {
      if (!state.dragging) return;
      const v = currentVariant();
      if (!v || !Array.isArray(v.layers)) return;
      const layer = v.layers[state.dragging.layerIndex];
      if (!layer) return;

      const pt = canvasPointFromEvent(e);
      const cw = canvas.width;
      const ch = canvas.height;
      const b = normBoxToPx(layer.box, cw, ch);
      const newX = clamp(pt.x - state.dragging.offsetX, 0, cw - b.w);
      const newY = clamp(pt.y - state.dragging.offsetY, 0, ch - b.h);
      const nextNorm = pxBoxToNorm({ x: newX, y: newY, w: b.w, h: b.h }, cw, ch);
      layer.box = Object.assign({}, layer.box || {}, nextNorm);
      render();
    });

    function endDrag(e) {
      state.dragging = null;
    }
    canvas.addEventListener("pointerup", endDrag);
    canvas.addEventListener("pointercancel", endDrag);
    canvas.addEventListener("pointerleave", endDrag);
  }

  async function loadBackgroundFile(file) {
    if (!file) return;
    const url = await new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = () => reject(r.error || new Error("read failed"));
      r.readAsDataURL(file);
    });

    const img = new Image();
    img.onload = () => {
      const origW = img.naturalWidth || img.width;
      const origH = img.naturalHeight || img.height;

      // Work size: cap to 4096 on the long side.
      const maxDim = 4096;
      const scale = Math.min(1, maxDim / Math.max(origW, origH));
      const workW = Math.max(1, Math.round(origW * scale));
      const workH = Math.max(1, Math.round(origH * scale));

      el.canvas.width = workW;
      el.canvas.height = workH;

      const analysisDataUrl = makeAnalysisImageDataUrl(img, 768);

      state.bg = { img, origW, origH, workW, workH, analysisDataUrl };
      el.imgMeta.textContent =
        scale < 1
          ? `背景圖：${origW}x${origH}（工作尺寸：${workW}x${workH}，已縮小以避免卡頓）`
          : `背景圖：${origW}x${origH}`;

      // Clear prior results
      state.variants = [];
      state.originalVariants = null;
      state.selectedVariant = 0;
      state.selectedLayer = 0;
      updateVariantUI();
      updateLayersUI();
      updateNeedsUI();
      render();
      setMsg("背景圖已載入。下一步：按「AI 自動排版」", "ok");
    };
    img.onerror = () => setMsg("背景圖載入失敗（檔案可能損壞）", "error");
    img.src = url;
  }

  function bindDropArea() {
    const area = el.dropArea;
    area.addEventListener("dragover", (e) => {
      e.preventDefault();
      area.style.borderBottom = "1px solid rgba(158,243,255,0.55)";
    });
    area.addEventListener("dragleave", () => {
      area.style.borderBottom = "1px solid var(--line)";
    });
    area.addEventListener("drop", (e) => {
      e.preventDefault();
      area.style.borderBottom = "1px solid var(--line)";
      const file = e.dataTransfer.files && e.dataTransfer.files[0];
      if (file && file.type && file.type.startsWith("image/")) {
        loadBackgroundFile(file);
      } else {
        setMsg("請拖曳圖片檔", "error");
      }
    });
  }

  function init() {
    loadSettings();
    updateEngineUI();

    populateFontSelect(el.fineFont);

    el.bgInput.addEventListener("change", (e) => {
      const file = e.target.files && e.target.files[0];
      loadBackgroundFile(file);
    });

    el.showGuides.addEventListener("change", render);
    el.showGuides.addEventListener("change", saveSettings);
    el.downloadBtn.addEventListener("click", () => {
      render();
      el.canvas.toBlob((blob) => {
        if (!blob) return;
        downloadBlob(blob, "ai_result.png");
      }, "image/png");
    });

    el.pingBtn.addEventListener("click", pingServer);
    el.aiBtn.addEventListener("click", requestLayout);
    el.aiAgainBtn.addEventListener("click", requestLayout);

    ["input", "change"].forEach((ev) => {
      el.serverUrl.addEventListener(ev, saveSettings);
      el.engine.addEventListener(ev, () => {
        updateEngineUI();
        saveSettings();
      });
      el.model.addEventListener(ev, saveSettings);
      el.variantCount.addEventListener(ev, saveSettings);
      el.apiKey.addEventListener(ev, saveSettings);
    });

    el.variantSelect.addEventListener("change", () => {
      state.selectedVariant = parseInt(el.variantSelect.value, 10) || 0;
      state.selectedLayer = 0;
      updateLayersUI();
      updateNeedsUI();
      syncFineTuneFromLayer();
      render();
    });

    ["input", "change"].forEach((ev) => {
      el.fineFont.addEventListener(ev, applyFineTuneToLayer);
      el.fineFill.addEventListener(ev, applyFineTuneToLayer);
      el.fineSize.addEventListener(ev, applyFineTuneToLayer);
      el.fineLh.addEventListener(ev, applyFineTuneToLayer);
      el.fineStroke.addEventListener(ev, applyFineTuneToLayer);
      el.fineStrokeC.addEventListener(ev, applyFineTuneToLayer);
    });

    el.exportJsonBtn.addEventListener("click", exportLayoutJson);
    el.resetVariantBtn.addEventListener("click", resetVariant);

    bindDropArea();
    bindCanvasDragging();

    updateVariantUI();
    updateLayersUI();
    render();

    setMsg("請先上傳背景圖。提示：先執行 python3 ai_server.py 再開這頁。", null);
  }

  window.addEventListener("load", init);
})();
