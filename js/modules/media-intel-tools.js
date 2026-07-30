/**
 * 115.2.10 超級工具包 - 媒體智慧分析模組
 * 單張/批量分析本機圖片與影片，輸出可給外部 AI 直接調用的 JSON
 */

import { copyTextToClipboard, downloadBlob, formatFileSize, showToast } from '../core/utils.js';

const MEDIA_SCHEMA = 'super-toolkit.media-intel.v1';
const AI_REQ_SCHEMA = 'super-toolkit.media-intel.ai-request.v1';
const STANDALONE_AUDIT = [
  {
    name: 'AI 編輯獨立頁',
    file: 'ai_editor.html',
    status: '已整合入口',
    note: '已由圖文創作 > AI 模式 iframe 內嵌呼叫'
  },
  {
    name: '媒體分析 Python 腳本',
    file: 'analyze_media_style.py',
    status: '已整合功能',
    note: '此頁提供同類分析流程；CLI 版可離線批量執行更細節'
  },
  {
    name: '批次網頁 ChatGPT 產圖腳本',
    file: 'batch_chatgpt_web_image.py',
    status: '獨立工具',
    note: '需終端機執行（瀏覽器自動化流程）'
  },
  {
    name: '本機 AI 伺服器',
    file: 'ai_server.py',
    status: '獨立工具',
    note: '提供 ai_editor 後端能力，需獨立啟動'
  },
  {
    name: '批量去背 CLI',
    file: 'remove_background.py',
    status: '獨立工具',
    note: '與網頁版圖片處理功能重疊，但仍可做離線批次'
  },
  {
    name: '字體批次輸出 CLI',
    file: 'generate_image.py',
    status: '獨立工具',
    note: '終端機批次產圖'
  },
  {
    name: '字體索引更新工具',
    file: 'update_web_tool.py',
    status: '獨立工具',
    note: '維護型腳本，更新 fonts.js / fonts.css'
  }
];

const state = {
  files: [],
  results: [],
  analyzing: false,
  settings: {
    maxSide: 1600,
    dominantColors: 5,
    videoSamples: 8,
    includeVideoFrameDetails: false
  }
};

export async function init(container) {
  render(container);
  bindEvents(container);
}

export function destroy() {
  state.files = [];
  state.results = [];
  state.analyzing = false;
}

function render(container) {
  container.innerHTML = `
    <div class="tool-page media-intel-page">
      <div class="tool-header">
        <h1>媒體智慧分析</h1>
        <p class="tool-desc">可分析本機圖片與影片風格、優缺點與細節，並輸出外部 AI 可直接執行的請求 JSON。</p>
      </div>

      <div class="tool-section media-intel-layout">
        <div class="media-intel-left">
          <div class="tool-section" style="margin-bottom:12px;">
            <label class="tool-label">上傳媒體（圖片 / 影片）</label>
            <div class="upload-area" id="mi-upload-area">
              <div class="upload-icon">AI</div>
              <div class="upload-text">拖曳或選擇檔案</div>
              <div class="upload-hint">支援 PNG/JPG/WebP/BMP/TIFF + MP4/MOV/WEBM/MKV/AVI</div>
              <input id="mi-file-input" type="file" accept="image/*,video/*,.mkv,.avi,.mov,.mp4,.webm" multiple style="display:none;">
              <button id="mi-select-btn" class="btn btn-primary" style="margin-top:12px;">選擇檔案</button>
            </div>
          </div>

          <div class="compress-controls-grid" style="margin-bottom:12px;">
            <div class="bg-control-item">
              <label for="mi-max-side">分析尺寸上限</label>
              <select id="mi-max-side" class="bg-control-input">
                <option value="2400">2400 px</option>
                <option value="1800">1800 px</option>
                <option value="1600" selected>1600 px</option>
                <option value="1200">1200 px</option>
                <option value="0">不縮放</option>
              </select>
            </div>

            <div class="bg-control-item">
              <label for="mi-dominant-colors">主色數量：<span id="mi-dominant-colors-val">5</span></label>
              <input id="mi-dominant-colors" type="range" class="bg-control-input" min="3" max="8" step="1" value="5">
            </div>

            <div class="bg-control-item">
              <label for="mi-video-samples">影片取樣幀數：<span id="mi-video-samples-val">8</span></label>
              <input id="mi-video-samples" type="range" class="bg-control-input" min="3" max="20" step="1" value="8">
            </div>

            <div class="bg-control-item">
              <label class="unified-check-row">
                <input id="mi-include-frames" type="checkbox">
                包含影片逐幀細節（JSON 較大）
              </label>
            </div>
          </div>

          <div class="tool-actions" style="margin-bottom:12px; display:flex; gap:8px; flex-wrap:wrap;">
            <button id="mi-run-btn" class="btn btn-primary">開始分析</button>
            <button id="mi-clear-btn" class="btn btn-secondary">清空清單</button>
            <button id="mi-copy-full-btn" class="btn btn-secondary">複製完整 JSON</button>
            <button id="mi-copy-ai-btn" class="btn btn-secondary">複製 AI 請求 JSON</button>
            <button id="mi-download-full-btn" class="btn btn-secondary">下載完整 JSON</button>
            <button id="mi-download-ai-btn" class="btn btn-secondary">下載 AI 請求 JSON</button>
          </div>

          <div class="tool-section" style="margin-bottom:12px;">
            <label class="tool-label">媒體清單</label>
            <div id="mi-file-list" class="bg-job-list" style="max-height:240px; overflow:auto;"></div>
          </div>

          <div class="tool-section">
            <label class="tool-label">專案整合盤點（獨立 / 已整合）</label>
            <div id="mi-audit-list" class="result-box" style="max-height:280px; overflow:auto;"></div>
          </div>
        </div>

        <div class="media-intel-right">
          <div class="tool-section" style="margin-bottom:12px;">
            <label class="tool-label">分析摘要</label>
            <div id="mi-summary" class="result-box" style="min-height:92px;">尚未分析</div>
          </div>

          <div class="tool-section" style="margin-bottom:12px;">
            <label class="tool-label">完整 JSON（${MEDIA_SCHEMA}）</label>
            <textarea id="mi-full-json" class="tool-textarea" style="min-height:230px; font-family:monospace;"></textarea>
          </div>

          <div class="tool-section">
            <label class="tool-label">外部 AI 請求 JSON（${AI_REQ_SCHEMA}）</label>
            <textarea id="mi-ai-json" class="tool-textarea" style="min-height:230px; font-family:monospace;"></textarea>
          </div>
        </div>
      </div>

      <style>
        .media-intel-layout {
          display: grid;
          gap: 12px;
          grid-template-columns: minmax(320px, 420px) minmax(0, 1fr);
        }
        .media-intel-left, .media-intel-right { min-width: 0; }
        .mi-file-item {
          border: 1px solid var(--color-border);
          border-radius: 10px;
          padding: 10px;
          background: var(--color-surface);
          margin-bottom: 8px;
          cursor: pointer;
        }
        .mi-file-item.active {
          border-color: var(--color-primary);
          box-shadow: 0 0 0 2px var(--color-primary-transparent);
        }
        .mi-file-meta {
          display:flex;
          gap:8px;
          flex-wrap:wrap;
          color: var(--color-text-secondary);
          font-size: 12px;
          margin-top: 4px;
        }
        .mi-pill {
          display:inline-flex;
          align-items:center;
          padding:2px 8px;
          border-radius:999px;
          border: 1px solid var(--color-border);
          background: var(--color-bg);
          font-size: 12px;
        }
        @media (max-width: 1100px) {
          .media-intel-layout { grid-template-columns: 1fr; }
        }
      </style>
    </div>
  `;

  renderFileList();
  renderStandaloneAudit();
  renderOutputJson();
}

function bindEvents(container) {
  const input = container.querySelector('#mi-file-input');
  const selectBtn = container.querySelector('#mi-select-btn');
  const uploadArea = container.querySelector('#mi-upload-area');
  const runBtn = container.querySelector('#mi-run-btn');
  const clearBtn = container.querySelector('#mi-clear-btn');
  const copyFullBtn = container.querySelector('#mi-copy-full-btn');
  const copyAiBtn = container.querySelector('#mi-copy-ai-btn');
  const dlFullBtn = container.querySelector('#mi-download-full-btn');
  const dlAiBtn = container.querySelector('#mi-download-ai-btn');

  const maxSideEl = container.querySelector('#mi-max-side');
  const domColorsEl = container.querySelector('#mi-dominant-colors');
  const domColorsValEl = container.querySelector('#mi-dominant-colors-val');
  const videoSamplesEl = container.querySelector('#mi-video-samples');
  const videoSamplesValEl = container.querySelector('#mi-video-samples-val');
  const includeFramesEl = container.querySelector('#mi-include-frames');

  selectBtn?.addEventListener('click', () => input?.click());

  input?.addEventListener('change', (e) => {
    addFiles(Array.from(e.target.files || []));
    if (input) input.value = '';
  });

  ['dragenter', 'dragover'].forEach((evt) => {
    uploadArea?.addEventListener(evt, (e) => {
      e.preventDefault();
      uploadArea.style.borderColor = 'var(--color-primary)';
    });
  });
  ['dragleave', 'drop'].forEach((evt) => {
    uploadArea?.addEventListener(evt, (e) => {
      e.preventDefault();
      uploadArea.style.borderColor = '';
    });
  });

  uploadArea?.addEventListener('drop', (e) => {
    const files = Array.from(e.dataTransfer?.files || []);
    addFiles(files);
  });

  maxSideEl?.addEventListener('change', () => {
    state.settings.maxSide = Number(maxSideEl.value || 1600);
  });

  domColorsEl?.addEventListener('input', () => {
    state.settings.dominantColors = Number(domColorsEl.value || 5);
    if (domColorsValEl) domColorsValEl.textContent = String(state.settings.dominantColors);
  });

  videoSamplesEl?.addEventListener('input', () => {
    state.settings.videoSamples = Number(videoSamplesEl.value || 8);
    if (videoSamplesValEl) videoSamplesValEl.textContent = String(state.settings.videoSamples);
  });

  includeFramesEl?.addEventListener('change', () => {
    state.settings.includeVideoFrameDetails = !!includeFramesEl.checked;
  });

  runBtn?.addEventListener('click', runAnalyze);

  clearBtn?.addEventListener('click', () => {
    state.files = [];
    state.results = [];
    renderFileList();
    renderSummary();
    renderOutputJson();
    showToast('已清空媒體清單', 'info');
  });

  copyFullBtn?.addEventListener('click', async () => {
    const full = getFullOutput();
    const ok = await copyTextToClipboard(JSON.stringify(full, null, 2));
    showToast(ok ? '已複製完整 JSON' : '複製失敗', ok ? 'success' : 'error');
  });

  copyAiBtn?.addEventListener('click', async () => {
    const out = getAiRequestOutput();
    const ok = await copyTextToClipboard(JSON.stringify(out, null, 2));
    showToast(ok ? '已複製 AI 請求 JSON' : '複製失敗', ok ? 'success' : 'error');
  });

  dlFullBtn?.addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(getFullOutput(), null, 2)], { type: 'application/json' });
    downloadBlob(blob, `media_intel_${Date.now()}.json`);
    showToast('已下載完整 JSON', 'success');
  });

  dlAiBtn?.addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(getAiRequestOutput(), null, 2)], { type: 'application/json' });
    downloadBlob(blob, `media_ai_requests_${Date.now()}.json`);
    showToast('已下載 AI 請求 JSON', 'success');
  });
}

function addFiles(files) {
  if (!files.length) return;
  const accepted = files
    .filter((f) => isMediaFile(f))
    .map((file) => ({
      id: cryptoRandomId(),
      file,
      kind: mediaKind(file),
      status: 'pending'
    }));

  if (!accepted.length) {
    showToast('沒有可用的圖片或影片檔案', 'warning');
    return;
  }

  state.files.push(...accepted);
  renderFileList();
  showToast(`已加入 ${accepted.length} 個檔案`, 'success');
}

function isMediaFile(file) {
  const ext = getExt(file.name);
  return imageExtSet.has(ext) || videoExtSet.has(ext) || String(file.type || '').startsWith('image/') || String(file.type || '').startsWith('video/');
}

function mediaKind(file) {
  const ext = getExt(file.name);
  if (videoExtSet.has(ext) || String(file.type || '').startsWith('video/')) return 'video';
  return 'image';
}

function getExt(name = '') {
  const m = String(name).toLowerCase().match(/\.([a-z0-9]+)$/);
  return m ? `.${m[1]}` : '';
}

const imageExtSet = new Set(['.png', '.jpg', '.jpeg', '.webp', '.bmp', '.tif', '.tiff']);
const videoExtSet = new Set(['.mp4', '.mov', '.m4v', '.avi', '.mkv', '.webm', '.wmv']);

async function runAnalyze() {
  if (state.analyzing) return;
  if (!state.files.length) {
    showToast('請先加入媒體檔案', 'warning');
    return;
  }

  state.analyzing = true;
  state.results = [];
  const pending = [...state.files];

  for (let i = 0; i < pending.length; i += 1) {
    const item = pending[i];
    setItemStatus(item.id, 'analyzing');
    try {
      let result;
      if (item.kind === 'image') {
        result = await analyzeImageFile(item.file);
      } else {
        result = await analyzeVideoFile(item.file, state.settings.videoSamples);
      }
      state.results.push(result);
      setItemStatus(item.id, 'done');
      renderSummary();
      renderOutputJson();
    } catch (error) {
      state.results.push({
        path: item.file.name,
        kind: item.kind,
        status: 'error',
        error: error?.message || '分析失敗',
        external_ai_payload: { can_apply: false, reason: error?.message || '分析失敗' },
        style_signature: { version: 'style-signature.v1', vector: [] },
        external_ai_request: { enabled: false, reason: error?.message || '分析失敗' }
      });
      setItemStatus(item.id, 'error');
      renderSummary();
      renderOutputJson();
    }
  }

  state.analyzing = false;
  showToast('媒體分析完成', 'success');
}

function setItemStatus(id, status) {
  const target = state.files.find((x) => x.id === id);
  if (!target) return;
  target.status = status;
  renderFileList();
}

function renderFileList() {
  const list = document.getElementById('mi-file-list');
  if (!list) return;
  if (!state.files.length) {
    list.innerHTML = '<div style="color:var(--color-text-secondary); padding:10px;">尚未加入檔案</div>';
    return;
  }

  list.innerHTML = state.files.map((item) => {
    const statusLabel = item.status === 'analyzing'
      ? '分析中'
      : item.status === 'done'
        ? '完成'
        : item.status === 'error'
          ? '失敗'
          : '待分析';
    const kind = item.kind === 'video' ? '影片' : '圖片';
    return `
      <div class="mi-file-item" data-mi-id="${item.id}">
        <div style="font-weight:600; word-break:break-all;">${escapeHtml(item.file.name)}</div>
        <div class="mi-file-meta">
          <span class="mi-pill">${kind}</span>
          <span class="mi-pill">${formatFileSize(item.file.size || 0)}</span>
          <span class="mi-pill">${statusLabel}</span>
        </div>
      </div>
    `;
  }).join('');
}

function renderStandaloneAudit() {
  const el = document.getElementById('mi-audit-list');
  if (!el) return;
  el.innerHTML = STANDALONE_AUDIT.map((item) => {
    const done = String(item.status || '').includes('已整合');
    return `
      <div style="padding:8px 0; border-bottom:1px dashed var(--color-border);">
        <div style="font-weight:600;">${escapeHtml(item.name)}</div>
        <div style="font-size:12px; color:var(--color-text-secondary); margin-top:2px;">
          檔案：<code>${escapeHtml(item.file)}</code> ｜ 狀態：<span style="color:${done ? 'var(--color-success)' : 'var(--color-warning)'}">${escapeHtml(item.status)}</span>
        </div>
        <div style="font-size:12px; color:var(--color-text-secondary); margin-top:2px;">
          ${escapeHtml(item.note)}
        </div>
      </div>
    `;
  }).join('');
}

function renderSummary() {
  const el = document.getElementById('mi-summary');
  if (!el) return;
  if (!state.results.length) {
    el.textContent = '尚未分析';
    return;
  }

  const ok = state.results.filter((x) => x.status === 'ok');
  const err = state.results.filter((x) => x.status !== 'ok');
  const styles = {};
  ok.forEach((item) => {
    (item.analysis?.style_tags || []).forEach((t) => {
      styles[t] = (styles[t] || 0) + 1;
    });
  });
  const top = Object.entries(styles)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([tag, count]) => `${tag}(${count})`)
    .join('、') || '無';

  el.innerHTML = `
    <div>總數：${state.results.length} ｜ 成功：${ok.length} ｜ 失敗：${err.length}</div>
    <div style="margin-top:6px; color:var(--color-text-secondary);">主要風格：${escapeHtml(top)}</div>
  `;
}

function renderOutputJson() {
  const fullEl = document.getElementById('mi-full-json');
  const aiEl = document.getElementById('mi-ai-json');
  if (fullEl) fullEl.value = JSON.stringify(getFullOutput(), null, 2);
  if (aiEl) aiEl.value = JSON.stringify(getAiRequestOutput(), null, 2);
}

function getFullOutput() {
  const cleanResults = state.results.map(stripInternalMetrics);
  return {
    schema: MEDIA_SCHEMA,
    generated_at: new Date().toISOString(),
    engine: {
      name: 'browser_media_style_analyzer',
      version: '1.0.0',
      runtime: 'web-canvas'
    },
    input_count: state.files.length,
    summary: {
      total: cleanResults.length,
      ok: cleanResults.filter((x) => x.status === 'ok').length,
      error: cleanResults.filter((x) => x.status !== 'ok').length
    },
    results: cleanResults,
    ai_call_guide: {
      schema: 'super-toolkit.media-intel.ai-guide.v1',
      flow: [
        '1) 把 result.external_ai_request 丟給外部 AI。',
        '2) 外部 AI 按 expected_response_json_schema 回傳 JSON。',
        '3) 將回傳 JSON 套用到你的圖文/影像處理腳本。'
      ]
    }
  };
}

function getAiRequestOutput() {
  const cleanResults = state.results.map(stripInternalMetrics);
  return {
    schema: AI_REQ_SCHEMA,
    generated_at: new Date().toISOString(),
    count: cleanResults.length,
    requests: cleanResults.map((item) => ({
      path: item.path,
      kind: item.kind,
      status: item.status,
      external_ai_request: item.external_ai_request
    }))
  };
}

function stripInternalMetrics(result) {
  if (!result || typeof result !== 'object') return result;
  const cloned = JSON.parse(JSON.stringify(result));
  if (cloned.metrics && cloned.metrics._internals) {
    delete cloned.metrics._internals;
  }
  if (Array.isArray(cloned.frames)) {
    cloned.frames = cloned.frames.map((frame) => {
      if (frame?.metrics?._internals) {
        delete frame.metrics._internals;
      }
      return frame;
    });
  }
  return cloned;
}

async function analyzeImageFile(file) {
  const img = await loadImageFromFile(file);
  const { canvas, ctx, width, height, resized } = drawScaledImage(img, state.settings.maxSide);
  const data = ctx.getImageData(0, 0, width, height);
  const metrics = computeImageMetrics(data, width, height, state.settings.dominantColors, {
    path: file.name,
    kind: 'image'
  });
  const analysis = analyzeStrengths(metrics);
  const result = {
    path: file.name,
    kind: 'image',
    status: 'ok',
    image_info: {
      format: guessImageFormat(file.name),
      original_size: { width: img.naturalWidth || img.width, height: img.naturalHeight || img.height },
      analysis_size: { width, height },
      resized_for_analysis: resized
    },
    metrics,
    analysis
  };
  result.external_ai_payload = makeExternalPayload(result);
  result.style_signature = makeStyleSignature(result);
  result.external_ai_request = makeExternalRequest(result);
  canvas.width = 0;
  canvas.height = 0;
  return result;
}

async function analyzeVideoFile(file, samples) {
  const { video, url } = await loadVideoFromFile(file);
  const duration = Number(video.duration || 0);
  const vw = Math.max(1, video.videoWidth || 1);
  const vh = Math.max(1, video.videoHeight || 1);

  const times = sampleTimes(duration, samples);
  const frameResults = [];

  for (let i = 0; i < times.length; i += 1) {
    const t = times[i];
    await seekVideo(video, t);
    const { canvas, ctx, width, height } = drawVideoFrame(video, state.settings.maxSide);
    const frame = ctx.getImageData(0, 0, width, height);
    const metrics = computeImageMetrics(frame, width, height, state.settings.dominantColors, {
      path: `${file.name}@${t.toFixed(2)}s`,
      kind: 'image'
    });
    const analysis = analyzeStrengths(metrics);
    frameResults.push({
      index: i,
      time_sec: round(t, 3),
      image_info: {
        format: 'FRAME',
        original_size: { width: vw, height: vh },
        analysis_size: { width, height },
        resized_for_analysis: width !== vw || height !== vh
      },
      metrics,
      analysis
    });
    canvas.width = 0;
    canvas.height = 0;
  }

  URL.revokeObjectURL(url);

  if (!frameResults.length) {
    throw new Error('無法抽取影片影格');
  }

  const scores = frameResults.map((f) => Number(f.metrics.quality.overall_score || 0));
  const contrasts = frameResults.map((f) => Number(f.metrics.lighting.contrast || 0));
  const sharpness = frameResults.map((f) => Number(f.metrics.texture.sharpness.normalized || 0));
  const colorfulness = frameResults.map((f) => Number(f.metrics.color.colorfulness || 0));

  const histDist = [];
  const motionProxy = [];
  for (let i = 1; i < frameResults.length; i += 1) {
    const h1 = frameResults[i - 1].metrics._internals?.gray_hist_32 || [];
    const h2 = frameResults[i].metrics._internals?.gray_hist_32 || [];
    histDist.push(histDistance(h1, h2));

    const c1 = frameResults[i - 1].metrics.composition.visual_center_norm;
    const c2 = frameResults[i].metrics.composition.visual_center_norm;
    motionProxy.push(Math.hypot((c1.x || 0) - (c2.x || 0), (c1.y || 0) - (c2.y || 0)));
  }

  const meanHist = avg(histDist);
  const meanMotion = avg(motionProxy);
  const cuts = histDist.filter((x) => x > 0.32).length + motionProxy.filter((x) => x > 0.17).length;
  const consistency = clamp01(1 - std(scores) * 1.8);
  const overallVideo = clamp01(0.38 * avg(scores) + 0.22 * consistency + 0.2 * clamp01(1 - meanHist) + 0.2 * clamp01(1 - meanMotion));

  const avgMetrics = {
    quality_score_mean: round(avg(scores), 4),
    quality_score_std: round(std(scores), 4),
    contrast_mean: round(avg(contrasts), 4),
    sharpness_mean: round(avg(sharpness), 4),
    colorfulness_mean: round(avg(colorfulness), 4),
    scene_shift_mean: round(meanHist, 4),
    motion_proxy_mean: round(meanMotion, 4),
    estimated_scene_cuts: cuts,
    style_consistency: round(consistency, 4),
    overall_video_score: round(overallVideo, 4)
  };

  const tagCounter = {};
  frameResults.forEach((f) => {
    (f.analysis.style_tags || []).forEach((t) => {
      tagCounter[t] = (tagCounter[t] || 0) + 1;
    });
  });
  const dominantTags = Object.entries(tagCounter).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([tag]) => tag);

  const strengths = [];
  const weaknesses = [];
  const suggestions = [];

  if (consistency >= 0.72) strengths.push('影片整體風格一致性高，序列視覺語言穩定。');
  else {
    weaknesses.push('片段風格波動較大，品牌一致性可能不足。');
    suggestions.push('建議統一色調與對比策略，降低段落跳動感。');
  }

  if (meanMotion > 0.2) strengths.push('動態感強，畫面節奏明顯。');
  else if (meanMotion < 0.06) {
    weaknesses.push('動態變化偏少，可能較缺乏節奏感。');
    suggestions.push('可在轉場或局部元素加入節奏變化。');
  }

  if (avgMetrics.sharpness_mean < 0.35) {
    weaknesses.push('平均銳利度偏低，細節表現有限。');
    suggestions.push('建議提高素材解析度或調整銳化流程。');
  }
  if (!suggestions.length) suggestions.push('可維持現有風格主軸，針對重點段落加強焦點與對比。');

  const result = {
    path: file.name,
    kind: 'video',
    status: 'ok',
    video_meta: {
      duration_sec: round(duration, 4),
      size: { width: vw, height: vh },
      fps: 0,
      codec: '',
      pixel_format: '',
      bit_rate: 0
    },
    sampling: {
      requested_frames: samples,
      analyzed_frames: frameResults.length,
      times_sec: times.map((t) => round(t, 3))
    },
    metrics: avgMetrics,
    analysis: {
      style_tags: dominantTags.length ? dominantTags : ['balanced'],
      strengths,
      weaknesses,
      suggestions
    }
  };

  if (state.settings.includeVideoFrameDetails) {
    result.frames = frameResults.map((f) => {
      const cloned = { ...f, metrics: { ...f.metrics } };
      delete cloned.metrics._internals;
      return cloned;
    });
  }

  result.external_ai_payload = makeExternalPayload(result);
  result.style_signature = makeStyleSignature(result);
  result.external_ai_request = makeExternalRequest(result);

  return result;
}

function makeExternalPayload(item) {
  if (item.status !== 'ok') {
    return { can_apply: false, reason: item.error || 'analysis failed' };
  }

  if (item.kind === 'image') {
    return {
      can_apply: true,
      target_kind: 'image',
      style_tags: item.analysis.style_tags,
      strengths: item.analysis.strengths,
      weaknesses: item.analysis.weaknesses,
      suggestions: item.analysis.suggestions,
      priority_metrics: {
        overall_score: item.metrics.quality.overall_score,
        contrast: item.metrics.lighting.contrast,
        sharpness: item.metrics.texture.sharpness.normalized,
        colorfulness: item.metrics.color.colorfulness,
        center_focus: item.metrics.composition.center_focus
      },
      instruction_template: '請基於此分析結果修改圖像；保留優點，優先處理 weaknesses，並依 suggestions 生成可執行調整方案與參數。'
    };
  }

  return {
    can_apply: true,
    target_kind: 'video',
    style_tags: item.analysis.style_tags,
    strengths: item.analysis.strengths,
    weaknesses: item.analysis.weaknesses,
    suggestions: item.analysis.suggestions,
    priority_metrics: {
      overall_video_score: item.metrics.overall_video_score,
      style_consistency: item.metrics.style_consistency,
      scene_shift_mean: item.metrics.scene_shift_mean,
      motion_proxy_mean: item.metrics.motion_proxy_mean
    },
    instruction_template: '請依影片分析結果調整色調、節奏、構圖與銳利度；優先處理 weaknesses，並保持主風格標籤一致。'
  };
}

function makeStyleSignature(item) {
  if (item.status !== 'ok') return { version: 'style-signature.v1', vector: [] };
  if (item.kind === 'image') {
    const m = item.metrics;
    const sym = (m.composition.symmetry_vertical + m.composition.symmetry_horizontal) / 2;
    return {
      version: 'style-signature.v1',
      dimensions: [
        'overall', 'contrast', 'exposure_balance', 'sharpness', 'noise_control', 'center_focus',
        'thirds_alignment', 'empty_space', 'colorfulness', 'saturation', 'temperature_norm', 'symmetry'
      ],
      vector: [
        m.quality.overall_score,
        m.lighting.contrast,
        m.quality.exposure_balance,
        m.texture.sharpness.normalized,
        m.quality.sub_scores.noise_control,
        m.composition.center_focus,
        m.composition.thirds_alignment,
        m.composition.empty_space_ratio,
        m.color.colorfulness,
        m.color.mean_saturation,
        clamp01((m.color.temperature_bias + 0.35) / 0.7),
        sym
      ].map((v) => round(v, 4))
    };
  }

  const m = item.metrics;
  const w = Math.max(1, Number(item.video_meta?.size?.width || 1));
  const h = Math.max(1, Number(item.video_meta?.size?.height || 1));
  return {
    version: 'style-signature.v1',
    dimensions: [
      'overall_video', 'frame_quality_mean', 'style_consistency', 'contrast', 'sharpness', 'colorfulness',
      'scene_stability', 'motion_intensity', 'cut_density_norm', 'duration_norm', 'fps_norm', 'aspect_norm'
    ],
    vector: [
      m.overall_video_score,
      m.quality_score_mean,
      m.style_consistency,
      m.contrast_mean,
      m.sharpness_mean,
      m.colorfulness_mean,
      clamp01(1 - m.scene_shift_mean),
      clamp01(m.motion_proxy_mean / 0.35),
      clamp01(m.estimated_scene_cuts / 12),
      clamp01((item.video_meta?.duration_sec || 0) / 120),
      clamp01((item.video_meta?.fps || 0) / 60),
      clamp01((w / h) / 3)
    ].map((v) => round(v, 4))
  };
}

function makeExternalRequest(item) {
  const payload = item.external_ai_payload || {};
  if (!payload.can_apply) {
    return {
      enabled: false,
      reason: payload.reason || 'analysis failed'
    };
  }

  const isImage = item.kind === 'image';
  return {
    enabled: true,
    target_kind: item.kind,
    objective: isImage
      ? '分析並優化單張圖片風格、質感、構圖、色彩，輸出可執行調整建議。'
      : '分析並優化影片風格一致性、節奏、畫面層次與可讀性，輸出可執行調整建議。',
    system_prompt: '你是資深視覺總監與影像後製工程師。請只輸出 JSON，且建議必須可落地執行、可量化、可被腳本套用。',
    user_prompt: '以下為本機分析結果。請保留 strengths，優先修正 weaknesses，並基於 style_tags 給出可執行參數與步驟。',
    response_focus: isImage
      ? '調整亮度/對比/飽和/色溫、銳化降噪、主體聚焦、版面與留白。'
      : '分段調色、鏡頭節奏、場景銜接、銳化降噪、字幕/資訊可讀性。',
    analysis_snapshot: {
      style_tags: payload.style_tags || [],
      strengths: payload.strengths || [],
      weaknesses: payload.weaknesses || [],
      suggestions: payload.suggestions || [],
      priority_metrics: payload.priority_metrics || {},
      style_signature: item.style_signature || {}
    },
    expected_response_json_schema: {
      edit_plan: [
        {
          step: 'string',
          goal: 'string',
          ops: [
            {
              op: 'color|contrast|curve|denoise|sharpen|crop|composition|text_layout|frame_timing|other',
              params: { key: 'value' },
              reason: 'string'
            }
          ]
        }
      ],
      quality_targets: {
        target_scores: { overall: 0 },
        must_keep_style_tags: ['string'],
        must_fix: ['string']
      },
      automation_hints: {
        safe_order: ['string'],
        batchable: true,
        estimated_risk: 'low|medium|high'
      }
    }
  };
}

function computeImageMetrics(imageData, width, height, dominantColors, meta) {
  const data = imageData.data;
  const pixels = width * height;
  const luma = new Float32Array(pixels);
  const sat = new Float32Array(pixels);
  const hue = new Float32Array(pixels);
  const grayHist = new Float32Array(256);

  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let sumR2 = 0;
  let sumG2 = 0;
  let sumB2 = 0;

  let under = 0;
  let over = 0;
  let meanSat = 0;
  let meanHue = 0;

  const rg = new Float32Array(pixels);
  const yb = new Float32Array(pixels);

  for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
    const r = data[i] / 255;
    const g = data[i + 1] / 255;
    const b = data[i + 2] / 255;

    sumR += r;
    sumG += g;
    sumB += b;
    sumR2 += r * r;
    sumG2 += g * g;
    sumB2 += b * b;

    const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    luma[p] = y;

    if (y < 0.08) under += 1;
    if (y > 0.92) over += 1;

    const hsl = rgbToHsv(r, g, b);
    sat[p] = hsl.s;
    hue[p] = hsl.h;
    meanSat += hsl.s;
    meanHue += hsl.h;

    const gy = clamp(Math.round(y * 255), 0, 255);
    grayHist[gy] += 1;

    rg[p] = (r * 255) - (g * 255);
    yb[p] = 0.5 * ((r * 255) + (g * 255)) - (b * 255);
  }

  const meanR = sumR / pixels;
  const meanG = sumG / pixels;
  const meanB = sumB / pixels;
  const stdR = Math.sqrt(Math.max(0, (sumR2 / pixels) - meanR * meanR));
  const stdG = Math.sqrt(Math.max(0, (sumG2 / pixels) - meanG * meanG));
  const stdB = Math.sqrt(Math.max(0, (sumB2 / pixels) - meanB * meanB));

  meanSat /= pixels;
  meanHue /= pixels;

  const meanL = avg(luma);
  const contrast = std(luma);
  const p95 = percentile(luma, 95);
  const p5 = percentile(luma, 5);
  const dynamicRange = p95 - p5;

  const edgeRes = sobelAndLaplacian(luma, width, height);
  const edgeDensity = edgeRes.edgeDensity;
  const sharpNorm = clamp01((edgeRes.laplacianVar - 0.0006) / (0.02 - 0.0006));

  const noiseSigma = estimateNoiseSigma(luma, width, height);
  const noiseNorm = clamp01((noiseSigma - 1.8) / (15 - 1.8));

  const entropy = calcEntropy(grayHist);

  const comp = compositionFromGrad(edgeRes.grad, width, height);

  const quant = dominantColorsByQuant(data, dominantColors);

  const stdRg = std(rg);
  const stdYb = std(yb);
  const meanRg = avg(rg);
  const meanYb = avg(yb);
  const colorfulnessRaw = Math.sqrt(stdRg * stdRg + stdYb * stdYb) + 0.3 * Math.sqrt(meanRg * meanRg + meanYb * meanYb);
  const colorfulness = clamp01(colorfulnessRaw / 120);

  const temperatureBias = meanR - meanB;

  const exposureBalance = clamp01(1 - ((under / pixels) * 1.2 + (over / pixels) * 1.4));
  const contrastScore = clamp01((contrast - 0.07) / (0.27 - 0.07));
  const noiseScore = 1 - noiseNorm;
  const compositionScore = clamp01(0.55 * comp.centerFocus + 0.45 * comp.thirdsAlignment);
  const colorScore = clamp01(0.5 * colorfulness + 0.5 * clamp01((meanSat - 0.15) / (0.6 - 0.15)));

  const overall = clamp01(
    0.2 * contrastScore +
      0.22 * sharpNorm +
      0.14 * noiseScore +
      0.18 * exposureBalance +
      0.16 * compositionScore +
      0.1 * colorScore
  );

  const metrics = {
    meta: {
      path: meta.path,
      kind: meta.kind,
      size: { width, height },
      aspect_ratio: round(width / Math.max(1, height), 4),
      transparent_ratio: 0
    },
    color: {
      mean_rgb: [round(meanR, 4), round(meanG, 4), round(meanB, 4)],
      std_rgb: [round(stdR, 4), round(stdG, 4), round(stdB, 4)],
      mean_saturation: round(meanSat, 4),
      mean_hue: round(meanHue, 4),
      temperature_bias: round(temperatureBias, 4),
      colorfulness: round(colorfulness, 4),
      palette_complexity: round(clamp01(quant.uniqueBins / 260), 4),
      dominant_colors: quant.colors
    },
    lighting: {
      mean_luminance: round(meanL, 4),
      contrast: round(contrast, 4),
      dynamic_range_p95_p5: round(dynamicRange, 4),
      under_exposed_ratio: round(under / pixels, 4),
      over_exposed_ratio: round(over / pixels, 4)
    },
    texture: {
      sharpness: {
        laplacian_variance: round(edgeRes.laplacianVar, 6),
        normalized: round(sharpNorm, 4)
      },
      edge_density: round(edgeDensity, 4),
      noise_sigma: round(noiseSigma, 4),
      noise_level: round(noiseNorm, 4),
      entropy: round(entropy, 4)
    },
    composition: {
      visual_center_norm: { x: round(comp.cx, 4), y: round(comp.cy, 4) },
      center_distance_norm: round(comp.centerDistance, 4),
      center_focus: round(comp.centerFocus, 4),
      thirds_alignment: round(comp.thirdsAlignment, 4),
      symmetry_vertical: round(comp.symV, 4),
      symmetry_horizontal: round(comp.symH, 4),
      empty_space_ratio: round(comp.emptySpace, 4)
    },
    quality: {
      overall_score: round(overall, 4),
      exposure_balance: round(exposureBalance, 4),
      sub_scores: {
        contrast: round(contrastScore, 4),
        sharpness: round(sharpNorm, 4),
        noise_control: round(noiseScore, 4),
        composition: round(compositionScore, 4),
        color_impact: round(colorScore, 4)
      }
    },
    _internals: {
      gray_hist_32: normalizeHist32(grayHist)
    }
  };

  return metrics;
}

function analyzeStrengths(metrics) {
  const tags = styleTags(metrics);
  const strengths = [];
  const weaknesses = [];
  const suggestions = [];

  const contrast = Number(metrics.lighting.contrast);
  const under = Number(metrics.lighting.under_exposed_ratio);
  const over = Number(metrics.lighting.over_exposed_ratio);
  const sharp = Number(metrics.texture.sharpness.normalized);
  const noise = Number(metrics.texture.noise_level);
  const edge = Number(metrics.texture.edge_density);
  const colorfulness = Number(metrics.color.colorfulness);
  const center = Number(metrics.composition.center_focus);
  const thirds = Number(metrics.composition.thirds_alignment);
  const score = Number(metrics.quality.overall_score);

  if (contrast >= 0.2) strengths.push('整體對比清楚，主次層次容易辨識。');
  else {
    weaknesses.push('整體對比偏弱，畫面層次感不足。');
    suggestions.push('建議提升局部對比或增加明暗差，強化視覺焦點。');
  }

  if (sharp >= 0.45) strengths.push('細節銳利度良好，邊緣資訊完整。');
  else {
    weaknesses.push('銳利度不足，可能有模糊或壓縮損失。');
    suggestions.push('建議進行局部銳化或重新輸出更高品質素材。');
  }

  if (under > 0.24) {
    weaknesses.push('暗部比例偏高，容易喪失細節。');
    suggestions.push('建議提高暗部亮度或降低整體對比壓縮。');
  }
  if (over > 0.14) {
    weaknesses.push('高光過曝比例偏高，亮部細節流失。');
    suggestions.push('建議壓低高光並分區調整亮度。');
  }
  if (under <= 0.18 && over <= 0.1) strengths.push('曝光控制平衡，亮暗區域資訊較完整。');

  if (colorfulness >= 0.48) strengths.push('色彩表現鮮明，視覺吸引力強。');
  else if (colorfulness < 0.22) {
    weaknesses.push('色彩活性偏低，畫面略顯平淡。');
    suggestions.push('可提高飽和度或加入對比色重點。');
  }

  if (center >= 0.72 || thirds >= 0.72) strengths.push('構圖焦點明確，閱讀路徑相對清晰。');
  else {
    weaknesses.push('構圖焦點不夠集中，視覺重心略分散。');
    suggestions.push('可重新定位主體到中央或三分法節點附近。');
  }

  if (noise > 0.3) {
    weaknesses.push('噪點偏高，可能影響質感。');
    suggestions.push('建議先降噪再做銳化，避免噪點被放大。');
  } else if (noise < 0.12) {
    strengths.push('畫面噪點控制佳，質感乾淨。');
  }

  if (edge > 0.22 && score < 0.58) {
    weaknesses.push('細節密度過高但層次不足，可能造成畫面擁擠。');
    suggestions.push('可降低背景細節或增加留白，改善可讀性。');
  }

  if (!suggestions.length) suggestions.push('整體表現平衡，可優先依品牌語氣微調色彩與字重。');

  return { style_tags: tags, strengths, weaknesses, suggestions };
}

function styleTags(metrics) {
  const tags = [];
  const c = metrics.color;
  const l = metrics.lighting;
  const t = metrics.texture;
  const cp = metrics.composition;

  if (c.temperature_bias > 0.045) tags.push('warm');
  else if (c.temperature_bias < -0.045) tags.push('cool');

  if (c.mean_saturation > 0.5 && c.colorfulness > 0.45) tags.push('vivid');
  else if (c.mean_saturation < 0.25) tags.push('muted');

  if (l.mean_luminance > 0.72) tags.push('high-key');
  else if (l.mean_luminance < 0.34) tags.push('low-key');

  if (t.edge_density < 0.08 && c.palette_complexity < 0.28) tags.push('minimal');
  if (t.edge_density > 0.17 && l.contrast > 0.17) tags.push('detailed');

  if (cp.symmetry_vertical > 0.84 || cp.symmetry_horizontal > 0.84) tags.push('symmetrical');
  if (cp.thirds_alignment > 0.74) tags.push('rule-of-thirds');

  if (!tags.length) tags.push('balanced');
  return tags;
}

function loadImageFromFile(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('圖片載入失敗'));
    };
    img.src = url;
  });
}

function loadVideoFromFile(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;

    const onLoaded = () => {
      cleanup();
      resolve({ video, url });
    };
    const onError = () => {
      cleanup();
      URL.revokeObjectURL(url);
      reject(new Error('影片載入失敗'));
    };
    const cleanup = () => {
      video.removeEventListener('loadedmetadata', onLoaded);
      video.removeEventListener('error', onError);
    };

    video.addEventListener('loadedmetadata', onLoaded, { once: true });
    video.addEventListener('error', onError, { once: true });
    video.src = url;
    video.load();
  });
}

function seekVideo(video, timeSec) {
  return new Promise((resolve, reject) => {
    const target = Math.max(0, Math.min(Number(video.duration || 0), Number(timeSec || 0)));

    const onSeeked = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new Error('影片定位失敗'));
    };
    const cleanup = () => {
      video.removeEventListener('seeked', onSeeked);
      video.removeEventListener('error', onError);
    };

    video.addEventListener('seeked', onSeeked, { once: true });
    video.addEventListener('error', onError, { once: true });
    video.currentTime = target;
  });
}

function drawScaledImage(img, maxSide) {
  let w = img.naturalWidth || img.width;
  let h = img.naturalHeight || img.height;
  let resized = false;
  if (maxSide > 0 && Math.max(w, h) > maxSide) {
    const scale = maxSide / Math.max(w, h);
    w = Math.max(1, Math.round(w * scale));
    h = Math.max(1, Math.round(h * scale));
    resized = true;
  }
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, w, h);
  return { canvas, ctx, width: w, height: h, resized };
}

function drawVideoFrame(video, maxSide) {
  let w = Math.max(1, video.videoWidth || 1);
  let h = Math.max(1, video.videoHeight || 1);
  if (maxSide > 0 && Math.max(w, h) > maxSide) {
    const scale = maxSide / Math.max(w, h);
    w = Math.max(1, Math.round(w * scale));
    h = Math.max(1, Math.round(h * scale));
  }
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(video, 0, 0, w, h);
  return { canvas, ctx, width: w, height: h };
}

function sampleTimes(durationSec, count) {
  const duration = Math.max(0, Number(durationSec || 0));
  if (duration <= 0) return [0];
  if (count <= 1) return [duration * 0.5];
  const margin = Math.min(0.35, duration * 0.08);
  const start = margin;
  const end = Math.max(start, duration - margin);
  if (end <= start) return [duration * 0.5];
  const arr = [];
  for (let i = 0; i < count; i += 1) {
    const t = start + ((end - start) * (i / (count - 1)));
    arr.push(t);
  }
  return arr;
}

function sobelAndLaplacian(luma, width, height) {
  const grad = new Float32Array(width * height);
  const lap = new Float32Array(width * height);
  let gSum = 0;
  let g2Sum = 0;

  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const i = y * width + x;
      const i00 = (y - 1) * width + (x - 1);
      const i01 = (y - 1) * width + x;
      const i02 = (y - 1) * width + (x + 1);
      const i10 = y * width + (x - 1);
      const i12 = y * width + (x + 1);
      const i20 = (y + 1) * width + (x - 1);
      const i21 = (y + 1) * width + x;
      const i22 = (y + 1) * width + (x + 1);

      const gx =
        -luma[i00] + luma[i02] +
        -2 * luma[i10] + 2 * luma[i12] +
        -luma[i20] + luma[i22];

      const gy =
        -luma[i00] - 2 * luma[i01] - luma[i02] +
        luma[i20] + 2 * luma[i21] + luma[i22];

      const g = Math.hypot(gx, gy);
      grad[i] = g;
      gSum += g;
      g2Sum += g * g;

      const l = luma[i01] + luma[i10] - 4 * luma[i] + luma[i12] + luma[i21];
      lap[i] = l;
    }
  }

  const n = Math.max(1, (width - 2) * (height - 2));
  const gMean = gSum / n;
  const gStd = Math.sqrt(Math.max(0, (g2Sum / n) - gMean * gMean));
  const threshold = gMean + 0.9 * gStd;

  let edgeCount = 0;
  for (let i = 0; i < grad.length; i += 1) {
    if (grad[i] > threshold) edgeCount += 1;
  }

  const lapVar = variance(lap);

  return {
    grad,
    edgeDensity: edgeCount / Math.max(1, grad.length),
    laplacianVar: lapVar
  };
}

function compositionFromGrad(grad, width, height) {
  let wSum = 0;
  let xw = 0;
  let yw = 0;
  let gSum = 0;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = y * width + x;
      const g = Math.max(0, grad[idx]);
      wSum += g;
      xw += x * g;
      yw += y * g;
      gSum += g;
    }
  }

  if (wSum <= 1e-8) {
    wSum = width * height;
    xw = ((width - 1) * width * 0.5) * height;
    yw = ((height - 1) * height * 0.5) * width;
  }

  const cx = (xw / wSum) / Math.max(1, width - 1);
  const cy = (yw / wSum) / Math.max(1, height - 1);

  const centerDist = Math.hypot(cx - 0.5, cy - 0.5) / Math.hypot(0.5, 0.5);
  const centerFocus = 1 - clamp01(centerDist);

  const thirds = [
    [1 / 3, 1 / 3],
    [2 / 3, 1 / 3],
    [1 / 3, 2 / 3],
    [2 / 3, 2 / 3]
  ];
  let minDist = Infinity;
  thirds.forEach(([tx, ty]) => {
    minDist = Math.min(minDist, Math.hypot(cx - tx, cy - ty));
  });
  const thirdsAlignment = 1 - clamp01(minDist / Math.hypot(1 / 3, 1 / 3));

  const symV = symmetryVertical(grad, width, height);
  const symH = symmetryHorizontal(grad, width, height);

  const mean = gSum / Math.max(1, grad.length);
  const flat = mean * 0.55;
  let empty = 0;
  for (let i = 0; i < grad.length; i += 1) {
    if (grad[i] < flat) empty += 1;
  }

  return {
    cx,
    cy,
    centerDistance: centerDist,
    centerFocus,
    thirdsAlignment,
    symV,
    symH,
    emptySpace: empty / Math.max(1, grad.length)
  };
}

function symmetryVertical(field, width, height) {
  const half = Math.floor(width / 2);
  if (half <= 0) return 0;
  let diff = 0;
  let n = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < half; x += 1) {
      const a = field[y * width + x];
      const b = field[y * width + (width - 1 - x)];
      diff += Math.abs(a - b);
      n += 1;
    }
  }
  const avgDiff = diff / Math.max(1, n);
  return clamp01(1 - avgDiff / 0.5);
}

function symmetryHorizontal(field, width, height) {
  const half = Math.floor(height / 2);
  if (half <= 0) return 0;
  let diff = 0;
  let n = 0;
  for (let y = 0; y < half; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const a = field[y * width + x];
      const b = field[(height - 1 - y) * width + x];
      diff += Math.abs(a - b);
      n += 1;
    }
  }
  const avgDiff = diff / Math.max(1, n);
  return clamp01(1 - avgDiff / 0.5);
}

function estimateNoiseSigma(luma, width, height) {
  if (width < 3 || height < 3) return 0;
  let sum = 0;
  let sum2 = 0;
  let n = 0;
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const i = y * width + x;
      const around =
        luma[(y - 1) * width + x] +
        luma[(y + 1) * width + x] +
        luma[y * width + (x - 1)] +
        luma[y * width + (x + 1)];
      const blur = around / 4;
      const d = (luma[i] - blur) * 255;
      sum += d;
      sum2 += d * d;
      n += 1;
    }
  }
  const mean = sum / Math.max(1, n);
  return Math.sqrt(Math.max(0, (sum2 / Math.max(1, n)) - mean * mean));
}

function dominantColorsByQuant(data, k) {
  const bins = new Map();
  for (let i = 0; i < data.length; i += 4) {
    const r = Math.floor((data[i] / 255) * 7);
    const g = Math.floor((data[i + 1] / 255) * 7);
    const b = Math.floor((data[i + 2] / 255) * 7);
    const key = `${r}-${g}-${b}`;
    bins.set(key, (bins.get(key) || 0) + 1);
  }
  const total = data.length / 4;
  const sorted = [...bins.entries()].sort((a, b) => b[1] - a[1]);
  const colors = sorted.slice(0, k).map(([key, cnt], idx) => {
    const [r, g, b] = key.split('-').map((v) => Number(v));
    const rr = ((r + 0.5) / 8) * 255;
    const gg = ((g + 0.5) / 8) * 255;
    const bb = ((b + 0.5) / 8) * 255;
    return {
      rank: idx + 1,
      hex: rgbToHex255(rr, gg, bb),
      rgb: [round(rr, 1), round(gg, 1), round(bb, 1)],
      ratio: round(cnt / Math.max(1, total), 4)
    };
  });

  return {
    uniqueBins: bins.size,
    colors
  };
}

function normalizeHist32(grayHist256) {
  const out = new Array(32).fill(0);
  let sum = 0;
  for (let i = 0; i < 256; i += 1) {
    const b = Math.min(31, Math.floor(i / 8));
    out[b] += grayHist256[i];
    sum += grayHist256[i];
  }
  if (sum <= 0) return out.map(() => 0);
  return out.map((v) => round(v / sum, 6));
}

function histDistance(h1, h2) {
  if (!Array.isArray(h1) || !Array.isArray(h2) || h1.length !== h2.length) return 0;
  let s = 0;
  for (let i = 0; i < h1.length; i += 1) {
    s += Math.sqrt(Math.max(0, h1[i]) * Math.max(0, h2[i]));
  }
  return clamp01(1 - s);
}

function calcEntropy(hist) {
  let sum = 0;
  for (let i = 0; i < hist.length; i += 1) sum += hist[i];
  if (sum <= 0) return 0;
  let e = 0;
  for (let i = 0; i < hist.length; i += 1) {
    const p = hist[i] / sum;
    if (p > 0) e += -p * Math.log2(p);
  }
  return e / 8;
}

function rgbToHsv(r, g, b) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  const s = max === 0 ? 0 : d / max;
  const v = max;

  if (d !== 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h /= 6;
    if (h < 0) h += 1;
  }

  return { h, s, v };
}

function guessImageFormat(name) {
  const ext = getExt(name).replace('.', '').toUpperCase();
  return ext || 'IMAGE';
}

function percentile(arrLike, p) {
  const arr = Array.from(arrLike || []);
  if (!arr.length) return 0;
  arr.sort((a, b) => a - b);
  const idx = ((arr.length - 1) * p) / 100;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return arr[lo];
  const t = idx - lo;
  return arr[lo] * (1 - t) + arr[hi] * t;
}

function variance(arrLike) {
  const arr = arrLike || [];
  const m = avg(arr);
  let s = 0;
  let n = 0;
  for (let i = 0; i < arr.length; i += 1) {
    const d = arr[i] - m;
    s += d * d;
    n += 1;
  }
  return n ? s / n : 0;
}

function avg(arrLike) {
  if (!arrLike || !arrLike.length) return 0;
  let s = 0;
  for (let i = 0; i < arrLike.length; i += 1) s += Number(arrLike[i] || 0);
  return s / arrLike.length;
}

function std(arrLike) {
  return Math.sqrt(Math.max(0, variance(arrLike)));
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function clamp01(v) {
  return clamp(Number(v || 0), 0, 1);
}

function round(v, n = 4) {
  const p = 10 ** n;
  return Math.round(Number(v || 0) * p) / p;
}

function rgbToHex255(r, g, b) {
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function toHex(n) {
  const v = clamp(Math.round(Number(n || 0)), 0, 255);
  return v.toString(16).padStart(2, '0');
}

function cryptoRandomId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return `mi_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function escapeHtml(text = '') {
  return String(text)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}
