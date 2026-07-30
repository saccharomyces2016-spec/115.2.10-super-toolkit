/* global availableFonts */

(function () {
    "use strict";

    const $ = (id) => document.getElementById(id);
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    const LIFECYCLE = {
        cleanup: [],
        initialized: false,
    };

    function bindTracked(target, type, handler, options) {
        if (!target) return;
        target.addEventListener(type, handler, options);
        LIFECYCLE.cleanup.push(() => {
            target.removeEventListener(type, handler, options);
        });
    }

    function setEditorInitialized(flag) {
        LIFECYCLE.initialized = !!flag;
        if (flag) window.__studioIntegratedEditorInit = true;
        else delete window.__studioIntegratedEditorInit;
    }

    // --- Utility Functions ---
    function safeJsonClone(obj) {
        try {
            if (typeof structuredClone === "function") return structuredClone(obj);
        } catch (e) { }
        return JSON.parse(JSON.stringify(obj));
    }

    const PUNCT_RE = /[!"#$%&'()*+,-./:;<=>?@[\]^_`{|}~，。、；：？！「」『』【】（）—…《》〈〉·～]/g;

    function stripPunctuation(text) {
        return String(text || "").replace(PUNCT_RE, "");
    }

    async function copyTextToClipboard(text) {
        const s = String(text ?? "");
        if (!s) return false;

        try {
            if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
                await navigator.clipboard.writeText(s);
                return true;
            }
        } catch (e) {
            // Fall through to execCommand.
        }

        try {
            const ta = document.createElement("textarea");
            ta.value = s;
            ta.setAttribute("readonly", "true");
            ta.style.position = "fixed";
            ta.style.left = "-9999px";
            ta.style.top = "0";
            document.body.appendChild(ta);
            ta.select();
            const ok = document.execCommand("copy");
            ta.remove();
            return !!ok;
        } catch (e) {
            return false;
        }
    }

    function parseHexToRgb(hex) {
        const s = String(hex || "").trim();
        if (!s.startsWith("#")) return null;
        if (s.length === 4) {
            const r = parseInt(s[1] + s[1], 16);
            const g = parseInt(s[2] + s[2], 16);
            const b = parseInt(s[3] + s[3], 16);
            if ([r, g, b].some((v) => Number.isNaN(v))) return null;
            return { r, g, b, a: 1 };
        }
        if (s.length === 7 || s.length === 9) {
            const r = parseInt(s.slice(1, 3), 16);
            const g = parseInt(s.slice(3, 5), 16);
            const b = parseInt(s.slice(5, 7), 16);
            if ([r, g, b].some((v) => Number.isNaN(v))) return null;
            let a = 1;
            if (s.length === 9) {
                const aa = parseInt(s.slice(7, 9), 16);
                if (!Number.isNaN(aa)) a = clamp(aa / 255, 0, 1);
            }
            return { r, g, b, a };
        }
        return null;
    }

    function rgbToHex(r, g, b) {
        const to2 = (n) => clamp(Math.round(Number(n) || 0), 0, 255).toString(16).padStart(2, "0");
        return `#${to2(r)}${to2(g)}${to2(b)}`;
    }

    function parseColorToRgba(color) {
        const s = String(color || "").trim();
        if (!s) return { r: 0, g: 0, b: 0, a: 0 };
        if (s === "transparent") return { r: 0, g: 0, b: 0, a: 0 };
        const hx = parseHexToRgb(s);
        if (hx) return hx;

        const m = s.match(/rgba?\(\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*([0-9.]+)\s*(?:,\s*([0-9.]+)\s*)?\)/i);
        if (m) {
            const r = clamp(parseFloat(m[1]), 0, 255);
            const g = clamp(parseFloat(m[2]), 0, 255);
            const b = clamp(parseFloat(m[3]), 0, 255);
            const a = m[4] == null ? 1 : clamp(parseFloat(m[4]), 0, 1);
            return { r, g, b, a };
        }

        return { r: 0, g: 0, b: 0, a: 0 };
    }

    function rgbaFromHexAndAlpha(hex, alpha) {
        const rgb = parseHexToRgb(hex) || { r: 0, g: 0, b: 0, a: 1 };
        const a = clamp(Number(alpha ?? rgb.a) || 0, 0, 1);
        return `rgba(${Math.round(rgb.r)},${Math.round(rgb.g)},${Math.round(rgb.b)},${a})`;
    }

    function extractFirstJsonObject(text) {
        const src = String(text || "");
        // Fast path.
        try {
            const obj = JSON.parse(src);
            if (obj && typeof obj === "object") return obj;
        } catch (e) { }

        const start = src.indexOf("{");
        if (start < 0) return null;
        let depth = 0;
        let inStr = false;
        let esc = false;
        for (let i = start; i < src.length; i++) {
            const ch = src[i];
            if (inStr) {
                if (esc) esc = false;
                else if (ch === "\\") esc = true;
                else if (ch === "\"") inStr = false;
                continue;
            }
            if (ch === "\"") { inStr = true; continue; }
            if (ch === "{") depth++;
            else if (ch === "}") {
                depth--;
                if (depth === 0) {
                    const chunk = src.slice(start, i + 1);
                    try {
                        const obj = JSON.parse(chunk);
                        if (obj && typeof obj === "object") return obj;
                    } catch (e) {
                        return null;
                    }
                }
            }
        }
        return null;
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

    // --- State & History ---
    const state = {
        bg: null, // { originalImg: Image, displayCanvas: Canvas|null, origW, origH, filters }
        layers: [],
        selectedLayer: -1,
        dragging: null, // { layerIndex, offsetX, offsetY, startX, startY }
        history: [],
        historyIndex: -1
    };
    let docDeleteKeyHandler = null;

    const MAX_HISTORY = 20;

    function pushHistory() {
        // If not at the end, truncate future
        if (state.historyIndex < state.history.length - 1) {
            state.history = state.history.slice(0, state.historyIndex + 1);
        }
        const snapshot = safeJsonClone(state.layers);
        state.history.push(snapshot);
        if (state.history.length > MAX_HISTORY) {
            state.history.shift();
        } else {
            state.historyIndex++;
        }
        updateHistoryButtons();
    }

    function undo() {
        if (state.historyIndex > 0) {
            state.historyIndex--;
            state.layers = safeJsonClone(state.history[state.historyIndex]);
            state.selectedLayer = -1; // Deselect to avoid issues
            render();
            updateLayersUI();
            updateHistoryButtons();
        }
    }

    function redo() {
        if (state.historyIndex < state.history.length - 1) {
            state.historyIndex++;
            state.layers = safeJsonClone(state.history[state.historyIndex]);
            state.selectedLayer = -1;
            render();
            updateLayersUI();
            updateHistoryButtons();
        }
    }

    function updateHistoryButtons() {
        const undoBtn = $("undo-btn");
        const redoBtn = $("redo-btn");
        if (undoBtn) undoBtn.disabled = state.historyIndex <= 0;
        if (redoBtn) redoBtn.disabled = state.historyIndex >= state.history.length - 1;
    }

    // --- UI Elements ---
    const el = {
        editorHost: document.querySelector(".integrated-editor-host"),
        toggleLeftPanelBtn: $("toggle-left-panel-btn"),
        stage: $("ie-stage"),
        emptyState: $("empty-state"),
        canvasWrap: $("canvas-wrap"),
        dropHint: $("drop-hint"),

        bgInput: $("bg-input"),
        bgUploadBtn: $("bg-upload-btn"),
        canvas: $("canvas"),

        // Text
        textInput: $("ie-text-input"),
        removePunctuation: $("ie-remove-punctuation"),
        addTextBtn: $("add-text-btn"),
        textPropertiesPanel: $("text-properties-panel"),
        globalPropertiesPanel: $("global-properties-panel"),

        // Layers
        layers: $("layers"),

        // Fine Tune
        fineFont: $("fine-font"),
        fineFill: $("fine-fill"),
        fineSize: $("fine-size"),
        fineLh: $("fine-lh"),
        fineLetterSpacing: $("fine-letter-spacing"),
        fineValign: $("fine-valign"),
        fineOpacity: $("fine-opacity"),
        fineRotate: $("fine-rotate"),
        fineAutoFit: $("fine-auto-fit"),
        fineStroke: $("fine-stroke"),
        fineStrokeC: $("fine-stroke-c"),
        fineAlign: $("fine-align"),
        fineShadowColor: $("fine-shadow-color"),
        fineShadowOpacity: $("fine-shadow-opacity"),
        fineShadowBlur: $("fine-shadow-blur"),
        fineShadowX: $("fine-shadow-x"),
        fineShadowY: $("fine-shadow-y"),
        finePanelColor: $("fine-panel-color"),
        finePanelOpacity: $("fine-panel-opacity"),
        finePanelPadding: $("fine-panel-padding"),
        finePanelRadius: $("fine-panel-radius"),
        fontPreviewInput: $("font-preview-input"),
        fontPreviewText: $("font-preview-text"),
        fontPreviewMeta: $("font-preview-meta"),

        // JSON
        copyJsonBtn: $("copy-json-btn"),
        copyAiPromptBtn: $("copy-ai-prompt-btn"),
        importJsonBtn: $("import-json-btn"),
        importJsonText: $("import-json-text"),
        exportThumb: $("ie-export-thumb"),
        showGuides: $("ie-show-guides"),

        // Image Filters
        filterBrightness: $("filter-brightness"),
        filterContrast: $("filter-contrast"),
        filterSharpen: $("filter-sharpen"),
        applyFilterBtn: $("apply-filter-btn"),
        autoEnhanceBtn: $("auto-enhance-btn"),

        // Export
        downloadBtn: $("download-btn"),
        downloadSize: $("ie-download-size")
    };

    // --- Rendering ---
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

    function render() {
        const canvas = el.canvas;
        const ctx = canvas.getContext("2d");
        const cw = canvas.width;
        const ch = canvas.height;

        // Background
        ctx.clearRect(0, 0, cw, ch);

        if (state.bg && (state.bg.displayCanvas || state.bg.originalImg)) {
            const bgSource = state.bg.displayCanvas || state.bg.originalImg;
            ctx.drawImage(bgSource, 0, 0, cw, ch);
        } else {
            // Placeholder
            ctx.fillStyle = "#f0f0f0";
            ctx.fillRect(0, 0, cw, ch);
            ctx.strokeStyle = "#ccc";
            ctx.lineWidth = 1;
            for (let x = 0; x < cw; x += 50) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, ch); ctx.stroke(); }
            for (let y = 0; y < ch; y += 50) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(cw, y); ctx.stroke(); }
            ctx.fillStyle = "#999";
            ctx.font = '20px sans-serif';
            ctx.fillText("請上傳背景圖片", 20, 40);
        }

        // Layers
        if (state.layers) {
            state.layers.forEach((layer, idx) => {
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
            if (el.showGuides && el.showGuides.checked) {
                ctx.save();
                state.layers.forEach((layer, idx) => {
                    if (!layer || layer.hidden || layer.type !== "text") return;
                    const boxPx = normBoxToPx(layer.box, cw, ch);
                    ctx.strokeStyle = idx === state.selectedLayer ? "rgba(0,123,255,0.9)" : "rgba(255,255,255,0.5)";
                    ctx.lineWidth = idx === state.selectedLayer ? 2 : 1;
                    ctx.setLineDash(idx === state.selectedLayer ? [] : [5, 5]);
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
        const baseSizePx = Math.round(clamp(fontSizeRel, 0.001, 0.5) * canvasH); // Wider range

        const lineHeight = Number(layer.lineHeight || 1.2) || 1.2;
        const letterSpacingRel = Number(layer.letterSpacingRel || 0) || 0;

        const autoFit = layer.autoFit !== false;
        const boxW = Math.max(10, box.w);
        const boxH = Math.max(10, box.h);

        // Compute Layout
        const metrics = autoFit ? fitTextToBox(ctx, {
            text,
            fontFamily,
            initialFontSizePx: baseSizePx,
            minFontSizePx: Math.max(8, Math.round(0.012 * canvasH)),
            boxW,
            boxH,
            lineHeight,
            letterSpacingRel,
        }) : computeTextLayout(ctx, {
            text,
            fontFamily,
            fontSizePx: baseSizePx,
            boxW,
            boxH,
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

        // Panel
        const panel = layer.panel || {};
        const panelColor = String(panel.color || "rgba(0,0,0,0)");
        if (!isTransparentColor(panelColor)) {
            const pad = clamp(Number(panel.paddingRel ?? 0.25) || 0.25, 0, 2) * sizePx;
            const rad = clamp(Number(panel.radiusRel ?? 0.25) || 0.25, 0, 2) * sizePx;
            const bgW = maxW + pad * 2;
            const bgH = totalH + pad * 2;
            let bgX = anchorX - pad;
            if (align === "center") bgX = anchorX - bgW / 2;
            if (align === "right") bgX = anchorX - maxW - pad;
            const bgY = startY - pad;

            ctx.save();
            ctx.shadowColor = "transparent";
            roundedRect(ctx, bgX, bgY, bgW, bgH, rad);
            ctx.fillStyle = panelColor;
            ctx.fill();
            ctx.restore();
        }

        // Stroke / Fill
        const fill = String(layer.fill || "#ffffff");
        const sw = clamp(Number(layer.strokeWidthRel || 0) || 0, 0, 1) * sizePx;
        const sc = String(layer.strokeColor || "#000000");

        // Draw
        const lhPx = sizePx * lineHeight;
        let y = startY;
        for (const line of metrics.lines) {
            drawTextLine(ctx, line, anchorX, y, align, fill, sw, sc, lsPx);
            y += lhPx;
        }
    }

    // --- Interaction ---
    function initInteraction() {
        const canvas = el.canvas;

        // Mouse Down
        canvas.addEventListener("mousedown", (e) => {
            if (!state.layers.length) return;
            const rect = canvas.getBoundingClientRect();
            const scaleX = canvas.width / rect.width;
            const scaleY = canvas.height / rect.height;
            const x = (e.clientX - rect.left) * scaleX;
            const y = (e.clientY - rect.top) * scaleY;

            // Find clicked layer (top to bottom)
            for (let i = state.layers.length - 1; i >= 0; i--) {
                const layer = state.layers[i];
                if (layer.hidden || layer.type !== "text") continue;
                const boxPx = normBoxToPx(layer.box, canvas.width, canvas.height);
                if (x >= boxPx.x && x <= boxPx.x + boxPx.w && y >= boxPx.y && y <= boxPx.y + boxPx.h) {
                    state.selectedLayer = i;
                    state.dragging = { layerIndex: i, offsetX: x - boxPx.x, offsetY: y - boxPx.y, startX: x, startY: y };
                    updateLayersUI();
                    syncFineTuneFromLayer();
                    render();
                    return;
                }
            }

            // Clicked nothing
            if (state.selectedLayer !== -1) {
                state.selectedLayer = -1;
                updateLayersUI();
                render();
            }
        });

        // Mouse Move
        canvas.addEventListener("mousemove", (e) => {
            if (!state.dragging) return;
            const rect = canvas.getBoundingClientRect();
            const scaleX = canvas.width / rect.width;
            const scaleY = canvas.height / rect.height;
            const x = (e.clientX - rect.left) * scaleX;
            const y = (e.clientY - rect.top) * scaleY;

            const layer = state.layers[state.dragging.layerIndex];
            if (!layer) return;

            const cw = canvas.width;
            const ch = canvas.height;

            // Update box position
            // We store normalized coordinates, so convert back
            const newX = x - state.dragging.offsetX;
            const newY = y - state.dragging.offsetY;

            layer.box.x = newX / cw;
            layer.box.y = newY / ch;

            render();
        });

        // Mouse Up
        canvas.addEventListener("mouseup", () => {
            if (state.dragging) {
                pushHistory(); // Commit change
                state.dragging = null;
            }
        });

        // Keyboard Delete
        if (docDeleteKeyHandler) {
            document.removeEventListener("keydown", docDeleteKeyHandler);
        }
        docDeleteKeyHandler = (e) => {
            if ((e.key === "Delete" || e.key === "Backspace")) {
                // Check if user is typing in an input
                const tag = document.activeElement.tagName.toLowerCase();
                const editable = document.activeElement.getAttribute("contenteditable");
                if (tag === "input" || tag === "textarea" || editable) return;

                if (state.selectedLayer !== -1) {
                    state.layers.splice(state.selectedLayer, 1);
                    state.selectedLayer = -1;
                    pushHistory();
                    updateLayersUI();
                    render();
                    // Clear inputs
                    el.textInput.value = "";
                    syncFineTuneFromLayer();
                }
            }
        };
        document.addEventListener("keydown", docDeleteKeyHandler);
    }

    function syncFineTuneFromLayer() {
        const layer = state.layers[state.selectedLayer];

        // Sync Text Input
        if (el.textInput) {
            el.textInput.value = layer ? layer.text : "";
        }

        if (!layer) {
            updateFontPreview();
            return;
        }

        // Safety checks for inputs
        const fonts = ensureFonts();
        if (el.fineFont) el.fineFont.value = String(layer.fontFamily || (fonts[0] && fonts[0].family) || "sans-serif");
        if (el.fineFill) el.fineFill.value = String(layer.fill || "#ffffff");
        if (el.fineSize) el.fineSize.value = String(Number(layer.fontSizeRel ?? 0.06));
        if (el.fineLh) el.fineLh.value = String(Number(layer.lineHeight ?? 1.2));
        if (el.fineLetterSpacing) el.fineLetterSpacing.value = String(Number(layer.letterSpacingRel ?? 0));
        if (el.fineValign) el.fineValign.value = String(layer.valign || "middle");
        if (el.fineOpacity) el.fineOpacity.value = String(clamp(Number(layer.opacity ?? 1), 0, 1));
        if (el.fineRotate) el.fineRotate.value = String(Number(layer.rotateDeg || 0) || 0);
        if (el.fineAutoFit) el.fineAutoFit.checked = layer.autoFit !== false;
        if (el.fineStroke) el.fineStroke.value = String(Number(layer.strokeWidthRel ?? 0));
        if (el.fineStrokeC) el.fineStrokeC.value = String(layer.strokeColor || "#000000");
        if (el.fineAlign) el.fineAlign.value = String(layer.align || "center");

        const sh = layer.shadow || {};
        const shRgba = parseColorToRgba(sh.color || "rgba(0,0,0,0)");
        if (el.fineShadowColor) el.fineShadowColor.value = rgbToHex(shRgba.r, shRgba.g, shRgba.b);
        if (el.fineShadowOpacity) el.fineShadowOpacity.value = String(clamp(Number(shRgba.a ?? 0), 0, 1));
        if (el.fineShadowBlur) el.fineShadowBlur.value = String(Number(sh.blurRel ?? 0));
        if (el.fineShadowX) el.fineShadowX.value = String(Number(sh.xRel ?? 0));
        if (el.fineShadowY) el.fineShadowY.value = String(Number(sh.yRel ?? 0));

        const panel = layer.panel || {};
        const pRgba = parseColorToRgba(panel.color || "rgba(0,0,0,0)");
        if (el.finePanelColor) el.finePanelColor.value = rgbToHex(pRgba.r, pRgba.g, pRgba.b);
        if (el.finePanelOpacity) el.finePanelOpacity.value = String(clamp(Number(pRgba.a ?? 0), 0, 1));
        if (el.finePanelPadding) el.finePanelPadding.value = String(Number(panel.paddingRel ?? 0.25));
        if (el.finePanelRadius) el.finePanelRadius.value = String(Number(panel.radiusRel ?? 0.25));
        updateFontPreview();
    }

    function applyFineTuneToLayer(opts) {
        const commit = !!(opts && opts.commit);
        const layer = state.layers[state.selectedLayer];
        if (!layer) return;

        if (el.fineFont) layer.fontFamily = el.fineFont.value;
        if (el.fineFill) layer.fill = el.fineFill.value;
        if (el.fineSize) layer.fontSizeRel = parseFloat(el.fineSize.value || "0.06");
        if (el.fineLh) layer.lineHeight = parseFloat(el.fineLh.value || "1.2");
        if (el.fineLetterSpacing) layer.letterSpacingRel = parseFloat(el.fineLetterSpacing.value || "0");
        if (el.fineValign) layer.valign = el.fineValign.value;
        if (el.fineOpacity) layer.opacity = clamp(parseFloat(el.fineOpacity.value || "1"), 0, 1);
        if (el.fineRotate) layer.rotateDeg = parseFloat(el.fineRotate.value || "0");
        if (el.fineAutoFit) layer.autoFit = !!el.fineAutoFit.checked;
        if (el.fineStroke) layer.strokeWidthRel = parseFloat(el.fineStroke.value || "0");
        if (el.fineStrokeC) layer.strokeColor = el.fineStrokeC.value;
        if (el.fineAlign) layer.align = el.fineAlign.value;

        // Shadow
        layer.shadow = layer.shadow || {};
        if (el.fineShadowColor && el.fineShadowOpacity) {
            layer.shadow.color = rgbaFromHexAndAlpha(el.fineShadowColor.value, parseFloat(el.fineShadowOpacity.value || "0"));
        }
        if (el.fineShadowBlur) layer.shadow.blurRel = parseFloat(el.fineShadowBlur.value || "0");
        if (el.fineShadowX) layer.shadow.xRel = parseFloat(el.fineShadowX.value || "0");
        if (el.fineShadowY) layer.shadow.yRel = parseFloat(el.fineShadowY.value || "0");

        // Panel
        layer.panel = layer.panel || {};
        if (el.finePanelColor && el.finePanelOpacity) {
            layer.panel.color = rgbaFromHexAndAlpha(el.finePanelColor.value, parseFloat(el.finePanelOpacity.value || "0"));
        }
        if (el.finePanelPadding) layer.panel.paddingRel = parseFloat(el.finePanelPadding.value || "0.25");
        if (el.finePanelRadius) layer.panel.radiusRel = parseFloat(el.finePanelRadius.value || "0.25");

        render();
        updateFontPreview();
        if (commit) pushHistory();
    }

    function setLeftPanelCollapsed(collapsed) {
        const host = el.editorHost;
        if (!host) return;
        const finalValue = !!collapsed;
        host.classList.toggle("ie-left-collapsed", finalValue);
        if (el.toggleLeftPanelBtn) {
            el.toggleLeftPanelBtn.textContent = finalValue ? "⟩ 展開左欄" : "⟨ 收合左欄";
            el.toggleLeftPanelBtn.setAttribute("aria-pressed", finalValue ? "true" : "false");
        }
        try {
            localStorage.setItem("studio.leftPanelCollapsed", finalValue ? "1" : "0");
        } catch (e) {
            // Ignore storage errors in private mode or restricted env.
        }
    }

    function updateFontPreview() {
        if (!el.fontPreviewText) return;

        const fonts = ensureFonts();
        const layer = state.layers[state.selectedLayer] || null;
        const fallbackFont = String((fonts[0] && fonts[0].family) || "sans-serif");
        const fontFamily = String(
            (layer && layer.fontFamily) ||
            (el.fineFont && el.fineFont.value) ||
            fallbackFont
        );

        const customPreviewText = String((el.fontPreviewInput && el.fontPreviewInput.value) || "").trim();
        const layerPreview = layer ? String(layer.text || "").split("\n").filter(Boolean).slice(0, 2).join("  ") : "";
        const displayText = customPreviewText || layerPreview || "Aa 字型預覽 Font Preview 123";

        const fillColor = String((layer && layer.fill) || "#eef4ff");
        const fontSizeRel = layer ? Number(layer.fontSizeRel ?? 0.08) : Number((el.fineSize && el.fineSize.value) || 0.08);
        const lineHeight = layer ? Number(layer.lineHeight ?? 1.2) : Number((el.fineLh && el.fineLh.value) || 1.2);
        const letterSpacingRel = layer ? Number(layer.letterSpacingRel ?? 0) : Number((el.fineLetterSpacing && el.fineLetterSpacing.value) || 0);

        const previewFontPx = clamp(Math.round(clamp(fontSizeRel || 0.08, 0.02, 0.2) * 680), 26, 72);
        const previewSpacing = Math.round(letterSpacingRel * previewFontPx * 100) / 100;

        el.fontPreviewText.textContent = displayText;
        el.fontPreviewText.style.fontFamily = `"${fontFamily}", sans-serif`;
        el.fontPreviewText.style.color = fillColor;
        el.fontPreviewText.style.fontSize = `${previewFontPx}px`;
        el.fontPreviewText.style.lineHeight = String(clamp(lineHeight || 1.2, 0.8, 3));
        el.fontPreviewText.style.letterSpacing = `${previewSpacing}px`;

        if (el.fontPreviewMeta) {
            if (layer) {
                el.fontPreviewMeta.textContent = `圖層 ${state.selectedLayer + 1} ｜ ${fontFamily} ｜ ${previewFontPx}px`;
            } else {
                el.fontPreviewMeta.textContent = `未選圖層 ｜ 預設字型 ${fontFamily}`;
            }
        }
    }

    function updatePropertyPanels() {
        const hasSelection = state.selectedLayer >= 0 && !!state.layers[state.selectedLayer];
        if (el.textPropertiesPanel) {
            el.textPropertiesPanel.style.display = hasSelection ? "block" : "none";
        }
        if (el.globalPropertiesPanel) {
            el.globalPropertiesPanel.style.display = hasSelection ? "none" : "block";
        }
    }

    function updateLayersUI() {
        updatePropertyPanels();

        // Also update selection status text
        const statusEl = $("current-layer-name");
        if (statusEl) {
            if (state.selectedLayer >= 0 && state.layers[state.selectedLayer]) {
                const l = state.layers[state.selectedLayer];
                statusEl.textContent = `圖層 ${state.selectedLayer + 1}: ${l.text ? l.text.substring(0, 10) : '未命名'}`;
                statusEl.style.color = "#00d4ff";
            } else {
                statusEl.textContent = "無 (請點擊畫布上的文字圖層)";
                statusEl.style.color = "#aaa";
            }
        }

        if (!el.layers) return;
        el.layers.innerHTML = "";
        if (!state.layers || state.layers.length === 0) {
            el.layers.innerHTML = '<div style="color:#999; text-align:center; padding:10px; font-size:12px;">尚無圖層</div>';
            updateFontPreview();
            return;
        }
        state.layers.forEach((layer, idx) => {
            const item = document.createElement("div");
            // Use CSS class for styling instead of inline
            item.className = "layer-item-row" + (idx === state.selectedLayer ? " active" : "");
            item.style.cssText = `
        padding: 8px;
        border-radius: 4px;
        margin-bottom: 4px;
        cursor: pointer;
        background: ${idx === state.selectedLayer ? "rgba(0, 123, 255, 0.2)" : "rgba(255,255,255,0.05)"};
        border: 1px solid ${idx === state.selectedLayer ? "#007bff" : "transparent"};
        color: #eee; 
        font-size: 13px;
        display: flex; justify-content: space-between;
      `;

            const nameLines = String(layer.text || "").split("\n");
            const displayName = nameLines[0] ? nameLines[0].substring(0, 15) : "文字圖層";

            item.textContent = `${idx + 1}. ${displayName}`;

            item.addEventListener("click", () => {
                state.selectedLayer = idx;
                updateLayersUI();
                syncFineTuneFromLayer();
                render();
            });
            el.layers.appendChild(item);
        });
        updateFontPreview();
    }

    // Expose for HTML buttons
    window.applyAlign = function (align) {
        if (state.selectedLayer < 0) return;
        state.layers[state.selectedLayer].align = align;
        render();
        pushHistory();
    };

    // --- Image Processing (Filters) ---
    function getBgFilterSettingsFromUI() {
        return {
            brightness: parseInt(el.filterBrightness && el.filterBrightness.value, 10) || 0, // -100..100
            contrast: parseInt(el.filterContrast && el.filterContrast.value, 10) || 0, // -100..100
            sharpen: parseInt(el.filterSharpen && el.filterSharpen.value, 10) || 0, // 0..100
        };
    }

    function bgFiltersAreZero(f) {
        return !f || (!f.brightness && !f.contrast && !f.sharpen);
    }

    function renderFilteredBackgroundIntoCanvas(targetCanvas, filters) {
        if (!state.bg || !state.bg.originalImg) return;
        const canvas = targetCanvas;
        const ctx = canvas.getContext("2d");
        const w = canvas.width;
        const h = canvas.height;

        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(state.bg.originalImg, 0, 0, w, h);

        if (bgFiltersAreZero(filters)) return;

        const brightness = clamp(Number(filters.brightness || 0), -100, 100);
        const contrast = clamp(Number(filters.contrast || 0), -100, 100);
        const sharpen = clamp(Number(filters.sharpen || 0), 0, 100);

        const idata = ctx.getImageData(0, 0, w, h);
        const data = idata.data;

        // Brightness + Contrast
        const factor = (259 * (contrast + 255)) / (255 * (259 - contrast));
        for (let i = 0; i < data.length; i += 4) {
            let r = data[i] + brightness;
            let g = data[i + 1] + brightness;
            let b = data[i + 2] + brightness;
            r = factor * (r - 128.0) + 128.0;
            g = factor * (g - 128.0) + 128.0;
            b = factor * (b - 128.0) + 128.0;
            data[i] = r < 0 ? 0 : (r > 255 ? 255 : r);
            data[i + 1] = g < 0 ? 0 : (g > 255 ? 255 : g);
            data[i + 2] = b < 0 ? 0 : (b > 255 ? 255 : b);
        }

        // Sharpen (cross kernel), mixed with original by intensity.
        if (sharpen > 0) {
            const mix = sharpen / 100.0;
            const src = new Uint8ClampedArray(data);
            for (let y = 0; y < h; y++) {
                for (let x = 0; x < w; x++) {
                    const idx = (y * w + x) * 4;
                    if (x === 0 || y === 0 || x === w - 1 || y === h - 1) continue;
                    const up = ((y - 1) * w + x) * 4;
                    const down = ((y + 1) * w + x) * 4;
                    const left = (y * w + (x - 1)) * 4;
                    const right = (y * w + (x + 1)) * 4;
                    for (let c = 0; c < 3; c++) {
                        const val = (5 * src[idx + c]) - (src[up + c] + src[down + c] + src[left + c] + src[right + c]);
                        const mixed = (src[idx + c] * (1 - mix)) + (val * mix);
                        data[idx + c] = mixed < 0 ? 0 : (mixed > 255 ? 255 : mixed);
                    }
                }
            }
        }

        ctx.putImageData(idata, 0, 0);
    }

    let _filterDebounce = null;
    function scheduleApplyFilters() {
        clearTimeout(_filterDebounce);
        _filterDebounce = setTimeout(applyFilters, 120);
    }

    function applyFilters() {
        if (!state.bg || !state.bg.originalImg) return;

        const filters = getBgFilterSettingsFromUI();
        state.bg.filters = filters;

        if (bgFiltersAreZero(filters)) {
            state.bg.displayCanvas = null;
            render();
            return;
        }

        const proc = document.createElement("canvas");
        proc.width = el.canvas.width;
        proc.height = el.canvas.height;
        renderFilteredBackgroundIntoCanvas(proc, filters);
        state.bg.displayCanvas = proc;
        render();
    }

    // --- JSON Workflow ---
    function round4(n) {
        const v = Number(n);
        if (!Number.isFinite(v)) return 0;
        return Number(v.toFixed(4));
    }

    function getEditorStateForExport(opts) {
        const { includeThumb } = opts || {};
        const bg = state.bg;
        const filters = getBgFilterSettingsFromUI();

        let thumb = null;
        if (includeThumb && bg && bg.originalImg) {
            const maxW = 320;
            const scale = Math.min(1, maxW / bg.origW);
            const tw = Math.max(32, Math.round(bg.origW * scale));
            const th = Math.max(32, Math.round(bg.origH * scale));
            const c = document.createElement("canvas");
            c.width = tw;
            c.height = th;
            renderFilteredBackgroundIntoCanvas(c, filters);
            try {
                thumb = c.toDataURL("image/jpeg", 0.7);
            } catch (e) {
                thumb = null;
            }
        }

        const layers = (state.layers || []).map((l) => serializeLayer(l)).filter(Boolean);

        return {
            schema: "super-toolkit.integrated-editor",
            version: 1,
            canvas: {
                previewW: el.canvas ? el.canvas.width : 1200,
                previewH: el.canvas ? el.canvas.height : 800,
            },
            background: {
                hasImage: !!(bg && bg.originalImg),
                origW: bg ? bg.origW : null,
                origH: bg ? bg.origH : null,
                filters: {
                    brightness: Number(filters.brightness || 0),
                    contrast: Number(filters.contrast || 0),
                    sharpen: Number(filters.sharpen || 0),
                },
                thumbnailDataUrl: thumb,
            },
            layers,
        };
    }

    function serializeLayer(l) {
        if (!l || l.type !== "text") return null;
        const box = l.box || {};
        const shadow = l.shadow || {};
        const panel = l.panel || {};

        return {
            type: "text",
            text: String(l.text || ""),
            box: {
                x: round4(box.x ?? 0.3),
                y: round4(box.y ?? 0.4),
                w: round4(box.w ?? 0.4),
                h: round4(box.h ?? 0.1),
            },
            rotateDeg: round4(l.rotateDeg ?? 0),
            opacity: round4(l.opacity ?? 1),
            hidden: !!l.hidden,

            fontFamily: String(l.fontFamily || "sans-serif"),
            fontSizeRel: round4(l.fontSizeRel ?? 0.06),
            autoFit: l.autoFit !== false,
            lineHeight: round4(l.lineHeight ?? 1.2),
            letterSpacingRel: round4(l.letterSpacingRel ?? 0),
            align: l.align === "left" || l.align === "right" ? l.align : "center",
            valign: l.valign === "top" || l.valign === "bottom" ? l.valign : "middle",

            fill: String(l.fill || "#ffffff"),
            strokeWidthRel: round4(l.strokeWidthRel ?? 0),
            strokeColor: String(l.strokeColor || "#000000"),

            shadow: {
                color: String(shadow.color || "rgba(0,0,0,0)"),
                blurRel: round4(shadow.blurRel ?? 0),
                xRel: round4(shadow.xRel ?? 0),
                yRel: round4(shadow.yRel ?? 0),
            },
            panel: {
                color: String(panel.color || "rgba(0,0,0,0)"),
                paddingRel: round4(panel.paddingRel ?? 0.25),
                radiusRel: round4(panel.radiusRel ?? 0.25),
            },
        };
    }

    function normalizeImportedLayer(l) {
        if (!l || l.type !== "text") return null;

        const box = l.box || {};
        const hasRel = Math.max(Number(box.x || 0), Number(box.y || 0), Number(box.w || 0), Number(box.h || 0)) <= 1.5;
        const normBox = {
            x: Number(box.x ?? 0.3),
            y: Number(box.y ?? 0.4),
            w: Number(box.w ?? 0.4),
            h: Number(box.h ?? 0.1),
        };
        if (!hasRel && el.canvas && el.canvas.width && el.canvas.height) {
            // Convert pixels to normalized if someone pasted px coords.
            normBox.x = normBox.x / el.canvas.width;
            normBox.y = normBox.y / el.canvas.height;
            normBox.w = normBox.w / el.canvas.width;
            normBox.h = normBox.h / el.canvas.height;
        }

        const shadow = l.shadow || {};
        const panel = l.panel || {};

        return {
            type: "text",
            text: String(l.text || ""),
            box: {
                x: Number.isFinite(normBox.x) ? normBox.x : 0.3,
                y: Number.isFinite(normBox.y) ? normBox.y : 0.4,
                w: Number.isFinite(normBox.w) ? normBox.w : 0.4,
                h: Number.isFinite(normBox.h) ? normBox.h : 0.1,
            },
            rotateDeg: Number(l.rotateDeg || 0) || 0,
            opacity: clamp(Number(l.opacity ?? 1), 0, 1),
            hidden: !!l.hidden,

            fontFamily: String(l.fontFamily || "sans-serif"),
            fontSizeRel: Number(l.fontSizeRel ?? 0.06) || 0.06,
            autoFit: l.autoFit !== false,
            lineHeight: Number(l.lineHeight ?? 1.2) || 1.2,
            letterSpacingRel: Number(l.letterSpacingRel ?? 0) || 0,
            align: l.align === "left" || l.align === "right" ? l.align : "center",
            valign: l.valign === "top" || l.valign === "bottom" ? l.valign : "middle",

            fill: String(l.fill || "#ffffff"),
            strokeWidthRel: Number(l.strokeWidthRel ?? 0) || 0,
            strokeColor: String(l.strokeColor || "#000000"),

            shadow: {
                color: String(shadow.color || "rgba(0,0,0,0)"),
                blurRel: Number(shadow.blurRel ?? 0) || 0,
                xRel: Number(shadow.xRel ?? 0) || 0,
                yRel: Number(shadow.yRel ?? 0) || 0,
            },
            panel: {
                color: String(panel.color || "rgba(0,0,0,0)"),
                paddingRel: Number(panel.paddingRel ?? 0.25) || 0.25,
                radiusRel: Number(panel.radiusRel ?? 0.25) || 0.25,
            },
        };
    }

    function exportJsonInfo() {
        const includeThumb = !!(el.exportThumb && el.exportThumb.checked);
        const obj = getEditorStateForExport({ includeThumb });
        const json = JSON.stringify(obj, null, 2);
        copyTextToClipboard(json).then((ok) => {
            if (ok) {
                alert("已複製 JSON");
            } else {
                window.prompt("複製失敗（瀏覽器限制）。請手動複製下方文字：", json);
            }
        });
    }

    function exportAiPromptTemplate() {
        const includeThumb = !!(el.exportThumb && el.exportThumb.checked);
        const obj = getEditorStateForExport({ includeThumb });
        const json = JSON.stringify(obj, null, 2);
        const bgInfo = obj.background && obj.background.hasImage ? `${obj.background.origW}x${obj.background.origH}` : "無";

        const prompt = [
            "你是一個平面排版助理。請依照我提供的版面 JSON 修改排版。",
            "",
            "規則：",
            "- 請只回傳 JSON（不要解釋、不要加 code block）。",
            "- schema/version 必須保留。",
            "- layers 只能包含 type=\"text\" 的圖層。",
            "- box 的 x/y/w/h 請維持 0..1 的相對座標。",
            "- 不要亂加標點符號到 text（除非我指示）。",
            "",
            `背景圖尺寸: ${bgInfo}`,
            "",
            "目前狀態 JSON：",
            json,
            "",
            "我的修改指令：",
            "\"\"\"",
            "(在這裡寫你的要求，例如：把標題移到上方、字更大、加陰影、加底板、左右對齊...)",
            "\"\"\"",
        ].join("\n");

        copyTextToClipboard(prompt).then((ok) => {
            if (ok) {
                alert("已複製 AI 提示");
            } else {
                window.prompt("複製失敗（瀏覽器限制）。請手動複製下方文字：", prompt);
            }
        });
    }

    function resolveImportedVariants(data) {
        if (!data) return [];
        if (Array.isArray(data)) {
            if (data.length > 0 && data[0] && data[0].layers) return data;
            for (let i = 0; i < data.length; i++) {
                const nested = resolveImportedVariants(data[i]);
                if (nested.length) return nested;
            }
            return [];
        }
        if (typeof data !== "object") return [];
        if (Array.isArray(data.variants) && data.variants.length) return data.variants;
        if (data.layers) return [data];

        const nestedKeys = ["result", "response", "payload", "data", "editorState", "design", "output", "patch"];
        for (const key of nestedKeys) {
            if (data[key] == null) continue;
            const nested = resolveImportedVariants(data[key]);
            if (nested.length) return nested;
        }
        return [];
    }

    function applyImportedVariants(variants) {
        if (!Array.isArray(variants) || variants.length === 0 || !variants[0] || !variants[0].layers) return false;
        state.layers = variants[0].layers.map(normalizeImportedLayer).filter(Boolean);
        state.selectedLayer = -1;

        // If background filter settings exist, apply them.
        const bgFilters = variants[0].background && variants[0].background.filters;
        if (bgFilters && el.filterBrightness && el.filterContrast && el.filterSharpen) {
            el.filterBrightness.value = String(parseInt(bgFilters.brightness || 0, 10) || 0);
            el.filterContrast.value = String(parseInt(bgFilters.contrast || 0, 10) || 0);
            el.filterSharpen.value = String(parseInt(bgFilters.sharpen || 0, 10) || 0);
            scheduleApplyFilters();
        }

        render();
        updateLayersUI();
        pushHistory();
        return true;
    }

    function importJson(input) {
        const raw = typeof input === "string" ? input.trim() : String((el.importJsonText && el.importJsonText.value) || "").trim();
        if (!raw && !(input && typeof input === "object")) return false;

        try {
            const data = input && typeof input === "object" ? input : extractFirstJsonObject(raw);
            if (!data) throw new Error("no_json");

            const variants = resolveImportedVariants(data);
            if (applyImportedVariants(variants)) {
                alert("成功匯入版面設計！");
                return true;
            }
            alert("JSON 格式不符");
            return false;
        } catch (e) {
            console.error(e);
            alert("解析 JSON 失敗");
            return false;
        }
    }

    // --- Main Init ---
    window.initIntegratedEditor = function () {
        if (LIFECYCLE.initialized && typeof window.destroyIntegratedEditor === "function") {
            window.destroyIntegratedEditor();
        }
        console.log("Initializing Integrated Editor v2...");

        // Refs
        el.editorHost = document.querySelector(".integrated-editor-host");
        el.toggleLeftPanelBtn = $("toggle-left-panel-btn");
        el.stage = $("ie-stage");
        el.emptyState = $("empty-state");
        el.canvasWrap = $("canvas-wrap");
        el.dropHint = $("drop-hint");
        el.bgInput = $("bg-input");
        el.bgUploadBtn = $("bg-upload-btn");
        el.canvas = $("canvas");
        el.textInput = $("ie-text-input");
        el.removePunctuation = $("ie-remove-punctuation");
        el.addTextBtn = $("add-text-btn");
        el.textPropertiesPanel = $("text-properties-panel");
        el.globalPropertiesPanel = $("global-properties-panel");
        el.showGuides = $("ie-show-guides");

        el.copyJsonBtn = $("copy-json-btn");
        el.copyAiPromptBtn = $("copy-ai-prompt-btn");
        el.importJsonBtn = $("import-json-btn");
        el.importJsonText = $("import-json-text");
        el.exportThumb = $("ie-export-thumb");

        el.fineFont = $("fine-font");
        el.fineFill = $("fine-fill");
        el.fineSize = $("fine-size");
        el.fineLh = $("fine-lh");
        el.fineLetterSpacing = $("fine-letter-spacing");
        el.fineValign = $("fine-valign");
        el.fineOpacity = $("fine-opacity");
        el.fineRotate = $("fine-rotate");
        el.fineAutoFit = $("fine-auto-fit");
        el.fineStroke = $("fine-stroke");
        el.fineStrokeC = $("fine-stroke-c");
        el.fineAlign = $("fine-align");
        el.fineShadowColor = $("fine-shadow-color");
        el.fineShadowOpacity = $("fine-shadow-opacity");
        el.fineShadowBlur = $("fine-shadow-blur");
        el.fineShadowX = $("fine-shadow-x");
        el.fineShadowY = $("fine-shadow-y");
        el.finePanelColor = $("fine-panel-color");
        el.finePanelOpacity = $("fine-panel-opacity");
        el.finePanelPadding = $("fine-panel-padding");
        el.finePanelRadius = $("fine-panel-radius");
        el.fontPreviewInput = $("font-preview-input");
        el.fontPreviewText = $("font-preview-text");
        el.fontPreviewMeta = $("font-preview-meta");

        el.filterBrightness = $("filter-brightness");
        el.filterContrast = $("filter-contrast");
        el.filterSharpen = $("filter-sharpen");
        el.applyFilterBtn = $("apply-filter-btn");
        el.autoEnhanceBtn = $("auto-enhance-btn");

        el.downloadBtn = $("download-btn");
        el.downloadSize = $("ie-download-size");

        // -- DRAG & DROP & CLICK --
        // Click stage to upload
        if (el.stage) {
            el.stage.addEventListener("click", (e) => {
                // If clicked on canvas or empty state, trigger input
                // Check if we clicked a control or layer
                if (e.target === el.stage || e.target === el.emptyState || e.target.parentNode === el.emptyState || e.target === el.canvasWrap) {
                    el.bgInput.click();
                }
            });

            // Drag Over
            el.stage.addEventListener("dragover", (e) => {
                e.preventDefault();
                if (el.dropHint) el.dropHint.style.display = "flex";
            });

            // Drag Leave
            el.stage.addEventListener("dragleave", (e) => {
                e.preventDefault();
                // Only hide if leaving the stage
                if (e.relatedTarget && !el.stage.contains(e.relatedTarget)) {
                    if (el.dropHint) el.dropHint.style.display = "none";
                }
            });

            // Drop
            el.stage.addEventListener("drop", (e) => {
                e.preventDefault();
                if (el.dropHint) el.dropHint.style.display = "none";

                if (e.dataTransfer.files && e.dataTransfer.files[0]) {
                    loadBgImage(e.dataTransfer.files[0]);
                }
            });
        }

        // Input change
        if (el.bgInput) {
            el.bgInput.addEventListener("change", (e) => {
                if (e.target.files && e.target.files[0]) {
                    loadBgImage(e.target.files[0]);
                }
            });
        }
        if (el.bgUploadBtn && el.bgInput) {
            el.bgUploadBtn.addEventListener("click", () => el.bgInput.click());
        }
        if (el.toggleLeftPanelBtn) {
            el.toggleLeftPanelBtn.addEventListener("click", () => {
                const host = el.editorHost;
                const currentlyCollapsed = !!(host && host.classList.contains("ie-left-collapsed"));
                setLeftPanelCollapsed(!currentlyCollapsed);
            });
        }
        if (el.fontPreviewInput) {
            el.fontPreviewInput.addEventListener("input", updateFontPreview);
            el.fontPreviewInput.addEventListener("change", updateFontPreview);
        }

        // Helper: Load Image
        function loadBgImage(file) {
            const reader = new FileReader();
            reader.onload = (evt) => {
                const img = new Image();
                img.onload = () => {
                    state.bg = {
                        originalImg: img,
                        displayCanvas: null,
                        origW: img.width,
                        origH: img.height,
                        filters: { brightness: 0, contrast: 0, sharpen: 0 }
                    };
                    el.canvas.width = 1200;
                    el.canvas.height = Math.round(1200 * (img.height / img.width));

                    // Reset: Show canvas, hide empty
                    if (el.emptyState) el.emptyState.style.display = "none";
                    if (el.canvasWrap) el.canvasWrap.style.display = "flex";

                    // Initialize filters
                    el.filterBrightness.value = 0;
                    el.filterContrast.value = 0;
                    el.filterSharpen.value = 0;

                    render();
                    updateLayersUI();
                };
                img.src = evt.target.result;
            };
            reader.readAsDataURL(file);
        }

        // Text Input Real-time Sync (+ optional punctuation stripping)
        let _suppressTextInput = false;
        function _applyTextInputToSelectedLayer(opts) {
            const commit = !!(opts && opts.commit);
            if (!el.textInput) return;

            let v = el.textInput.value;
            if (el.removePunctuation && el.removePunctuation.checked) {
                const start = el.textInput.selectionStart ?? v.length;
                const end = el.textInput.selectionEnd ?? v.length;
                const cleaned = stripPunctuation(v);
                if (cleaned !== v) {
                    const newStart = stripPunctuation(v.slice(0, start)).length;
                    const newEnd = stripPunctuation(v.slice(0, end)).length;
                    _suppressTextInput = true;
                    el.textInput.value = cleaned;
                    try { el.textInput.setSelectionRange(newStart, newEnd); } catch (e) { }
                    _suppressTextInput = false;
                    v = cleaned;
                }
            }

            if (state.selectedLayer >= 0 && state.layers[state.selectedLayer]) {
                state.layers[state.selectedLayer].text = v;
                updateLayersUI();
                render();
                if (commit) pushHistory();
            }
            updateFontPreview();
        }

        if (el.textInput) {
            el.textInput.addEventListener("input", () => {
                if (_suppressTextInput) return;
                _applyTextInputToSelectedLayer({ commit: false });
            });
            el.textInput.addEventListener("change", () => _applyTextInputToSelectedLayer({ commit: true }));
        }

        if (el.removePunctuation) {
            el.removePunctuation.addEventListener("change", () => {
                if (el.removePunctuation.checked) {
                    _applyTextInputToSelectedLayer({ commit: true });
                }
            });
        }

        // Add Text Button
        if (el.addTextBtn) {
            el.addTextBtn.addEventListener("click", () => {
                const fonts = ensureFonts();
                const defaultFont = String((fonts[0] && fonts[0].family) || "sans-serif");

                let newText = (el.textInput && el.textInput.value) || "新文字";
                if (el.removePunctuation && el.removePunctuation.checked) {
                    const cleaned = stripPunctuation(newText);
                    newText = cleaned;
                    if (el.textInput) el.textInput.value = cleaned;
                }

                state.layers.push({
                    type: "text",
                    text: newText,
                    fontFamily: defaultFont,
                    fontSizeRel: 0.06,
                    autoFit: el.fineAutoFit ? !!el.fineAutoFit.checked : true,
                    lineHeight: 1.2,
                    letterSpacingRel: 0,
                    box: { x: 0.3, y: 0.4, w: 0.4, h: 0.1 },
                    align: "center",
                    valign: "middle",
                    fill: "#ffffff",
                    opacity: 1,
                    rotateDeg: 0,
                    strokeWidthRel: 0,
                    strokeColor: "#000000",
                    shadow: { color: "rgba(0,0,0,0)", blurRel: 0, xRel: 0, yRel: 0 },
                    panel: { color: "rgba(0,0,0,0)", paddingRel: 0.25, radiusRel: 0.25 }
                });
                state.selectedLayer = state.layers.length - 1;
                pushHistory();
                render();
                updateLayersUI();
                syncFineTuneFromLayer();
            });
        }

        if (el.copyJsonBtn) el.copyJsonBtn.addEventListener("click", exportJsonInfo);
        if (el.copyAiPromptBtn) el.copyAiPromptBtn.addEventListener("click", exportAiPromptTemplate);
        if (el.importJsonBtn) el.importJsonBtn.addEventListener("click", importJson);

        if (el.showGuides) el.showGuides.addEventListener("change", render);

        // Filters: live preview (debounced) + explicit apply button
        ["filterBrightness", "filterContrast", "filterSharpen"].forEach((k) => {
            if (el[k]) {
                el[k].addEventListener("input", scheduleApplyFilters);
                el[k].addEventListener("change", applyFilters);
            }
        });
        if (el.applyFilterBtn) el.applyFilterBtn.addEventListener("click", applyFilters);
        if (el.autoEnhanceBtn) el.autoEnhanceBtn.addEventListener("click", () => {
            if (!el.filterSharpen || !el.filterContrast || !el.filterBrightness) return;
            el.filterSharpen.value = "60";
            el.filterContrast.value = "15";
            el.filterBrightness.value = "0";
            applyFilters();
        });

        if ($("undo-btn")) $("undo-btn").addEventListener("click", undo);
        if ($("redo-btn")) $("redo-btn").addEventListener("click", redo);
        if ($("delete-layer-btn")) $("delete-layer-btn").addEventListener("click", () => {
            if (state.selectedLayer >= 0) {
                state.layers.splice(state.selectedLayer, 1);
                state.selectedLayer = -1;
                pushHistory();
                updateLayersUI();
                render();
            }
        });

        if (el.downloadBtn) {
            el.downloadBtn.addEventListener("click", () => {
                const mode = el.downloadSize ? String(el.downloadSize.value || "preview") : "preview";
                const filters = getBgFilterSettingsFromUI();

                // Preview export: what you see on screen.
                if (mode !== "original" || !state.bg || !state.bg.originalImg) {
                    el.canvas.toBlob((blob) => {
                        downloadBlob(blob, "design.png");
                    }, "image/png");
                    return;
                }

                // High-quality export: original background resolution.
                const exportCanvas = document.createElement("canvas");
                exportCanvas.width = state.bg.origW;
                exportCanvas.height = state.bg.origH;

                renderFilteredBackgroundIntoCanvas(exportCanvas, filters);

                const ctx = exportCanvas.getContext("2d");
                const cw = exportCanvas.width;
                const ch = exportCanvas.height;

                // Draw layers (same logic as render(), but without guides).
                (state.layers || []).forEach((layer, idx) => {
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
                        drawTextLayer(ctx, {
                            layer,
                            box: { x: -boxPx.w / 2, y: -boxPx.h / 2, w: boxPx.w, h: boxPx.h },
                            canvasW: cw,
                            canvasH: ch,
                            selected: false,
                        });
                    } else {
                        drawTextLayer(ctx, {
                            layer,
                            box: { x: boxPx.x, y: boxPx.y, w: boxPx.w, h: boxPx.h },
                            canvasW: cw,
                            canvasH: ch,
                            selected: false,
                        });
                    }
                    ctx.restore();
                });

                exportCanvas.toBlob((blob) => {
                    downloadBlob(blob, "design.png");
                }, "image/png");
            });
        }

        // Fine tune listeners (input = live preview, change = commit to history)
        [
            "fineFont",
            "fineFill",
            "fineSize",
            "fineLh",
            "fineLetterSpacing",
            "fineValign",
            "fineOpacity",
            "fineRotate",
            "fineAutoFit",
            "fineStroke",
            "fineStrokeC",
            "fineShadowColor",
            "fineShadowOpacity",
            "fineShadowBlur",
            "fineShadowX",
            "fineShadowY",
            "finePanelColor",
            "finePanelOpacity",
            "finePanelPadding",
            "finePanelRadius",
        ].forEach((k) => {
            const dom = el[k];
            if (!dom) return;
            dom.addEventListener("input", () => applyFineTuneToLayer({ commit: false }));
            dom.addEventListener("change", () => applyFineTuneToLayer({ commit: true }));
        });

        // Populate Font Selects
        if (el.fineFont) populateFontSelect(el.fineFont);

        let leftCollapsed = false;
        try {
            leftCollapsed = localStorage.getItem("studio.leftPanelCollapsed") === "1";
        } catch (e) {
            leftCollapsed = false;
        }
        setLeftPanelCollapsed(leftCollapsed);

        initInteraction();
        updateLayersUI();
        updateFontPreview();
        render(); // Initial clear
        setEditorInitialized(true);
    };

    window.destroyIntegratedEditor = function () {
        if (docDeleteKeyHandler) {
            document.removeEventListener("keydown", docDeleteKeyHandler);
            docDeleteKeyHandler = null;
        }
        setEditorInitialized(false);
    };

    window.integratedEditorExportState = function (opts) {
        return getEditorStateForExport(opts || {});
    };

    window.integratedEditorExportJson = function (opts) {
        return JSON.stringify(getEditorStateForExport(opts || {}), null, 2);
    };

    window.integratedEditorExportAiPrompt = function (opts) {
        const includeThumb = !!(opts && opts.includeThumb);
        const stateObj = getEditorStateForExport({ includeThumb });
        const json = JSON.stringify(stateObj, null, 2);
        const bgInfo = stateObj.background && stateObj.background.hasImage
            ? `${stateObj.background.origW}x${stateObj.background.origH}`
            : "無";
        return [
            "你是一個平面排版助理。請依照我提供的版面 JSON 修改排版。",
            "",
            "規則：",
            "- 請只回傳 JSON（不要解釋、不要加 code block）。",
            "- schema/version 必須保留。",
            "- layers 只能包含 type=\"text\" 的圖層。",
            "- box 的 x/y/w/h 請維持 0..1 的相對座標。",
            "",
            `背景圖尺寸: ${bgInfo}`,
            "",
            "目前狀態 JSON：",
            json,
            "",
            "我的修改指令：",
            "\"\"\"",
            "(在這裡寫你的要求)",
            "\"\"\"",
        ].join("\n");
    };

    window.integratedEditorImportJson = function (raw) {
        return importJson(raw);
    };

    window.integratedEditorImportState = function (payload) {
        if (!payload || typeof payload !== "object") return false;
        const variants = resolveImportedVariants(payload);
        return applyImportedVariants(variants);
    };

    window.integratedEditorRunAutoEnhance = function () {
        if (!el.filterSharpen || !el.filterContrast || !el.filterBrightness) return false;
        el.filterSharpen.value = "60";
        el.filterContrast.value = "15";
        el.filterBrightness.value = "0";
        applyFilters();
        return true;
    };

})();
