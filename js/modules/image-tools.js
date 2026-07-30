/**
 * 115.2.10 超級工具包 - 圖片工具模組
 * 內容：圖片壓縮 + 單張/批量智慧切割 + AI JSON 外送/回填
 */

import {
  copyTextToClipboard,
  downloadBlob,
  extractFirstJsonObject,
  formatFileSize,
  showToast
} from '../core/utils.js';

const moduleState = {
  compressChangeHandler: null,
  compressUrl: null,
  heicLoaderPromise: null,
  heicFallbackLoaderPromise: null,
  compressBatch: {
    jobs: [],
    processing: false
  },
  unified: {
    jobs: [],
    processing: false,
    autoRun: false
  },
  remove: createRemoveState()
};

let autoPreviewDebounceTimer = null;
let smartSplitPreviewDebounceTimer = null;

function createRemoveState() {
  return {
    jobs: [],
    activeJobId: null,
    mode: 'split-smart',
    auto: {
      tolerance: 28,
      edgePercent: 4,
      feather: 1,
      holeMode: 'auto'
    },
    manual: {
      tool: 'erase',
      brushSize: 26,
      drawing: false,
      lastPoint: null,
      previewRaf: null,
      display: null
    },
    ai: {
      requestJson: '',
      requestScope: 'single'
    },
    split: {
      rows: 3,
      cols: 3,
      detectGaps: true,
      gapThreshold: 10,
      minPiecePercent: 2,
      seamPad: 0,
      trimEdges: true,
      trimEdgeTolerance: 10,
      centerSnap: true,
      centerWidthPercent: 80,
      centerHeightPercent: 80,
      objectPaddingPx: 20,
      objectAlphaThreshold: 24,
      objectMinAreaPercent: 0.12,
      uniformOutput: 'piece-square',
      drawMode: 'object',
      selectedLineType: null,
      selectedLineIndex: -1,
      snapToPixel: true,
      drawing: false,
      startPoint: null,
      tempRect: null,
      tempLine: null,
      selectedRectIndex: -1,
      interaction: null,
      interactionHit: null,
      objectPicking: false
    },
    objectUrls: new Set()
  };
}

function resetRemoveState() {
  clearRemoveObjectUrls();
  moduleState.remove.jobs.forEach((job) => {
    if (job?.image?.close) {
      job.image.close();
    }
  });
  moduleState.remove = createRemoveState();
}

/**
 * 初始化圖片工具模組
 * @param {HTMLElement} container - 容器元素
 * @param {object} context - 上下文
 */
export async function init(container, context = {}) {
  resetRemoveState();
  renderImageTools(container);
  setupUnifiedProcessor();
  setupImageCompressor();
  setupBackgroundRemover();
}

/**
 * 卸載模組
 */
export function destroy() {
  const input = document.getElementById('img-compress-input');
  if (input && moduleState.compressChangeHandler) {
    input.removeEventListener('change', moduleState.compressChangeHandler);
  }
  moduleState.compressChangeHandler = null;

  if (moduleState.compressUrl) {
    URL.revokeObjectURL(moduleState.compressUrl);
    moduleState.compressUrl = null;
  }
  moduleState.compressBatch.jobs = [];
  moduleState.compressBatch.processing = false;
  moduleState.unified.jobs = [];
  moduleState.unified.processing = false;
  if (autoPreviewDebounceTimer) {
    clearTimeout(autoPreviewDebounceTimer);
    autoPreviewDebounceTimer = null;
  }
  if (smartSplitPreviewDebounceTimer) {
    clearTimeout(smartSplitPreviewDebounceTimer);
    smartSplitPreviewDebounceTimer = null;
  }

  clearRemoveObjectUrls();
}

function clearRemoveObjectUrls() {
  moduleState.remove.objectUrls.forEach((url) => URL.revokeObjectURL(url));
  moduleState.remove.objectUrls.clear();
}

function registerRemoveObjectUrl(url) {
  if (!url) return;
  moduleState.remove.objectUrls.add(url);
}

function revokeRemoveObjectUrl(url) {
  if (!url) return;
  if (moduleState.remove.objectUrls.has(url)) {
    URL.revokeObjectURL(url);
    moduleState.remove.objectUrls.delete(url);
  }
}

/**
 * 渲染圖片工具頁面
 */
function renderImageTools(container) {
  container.innerHTML = `
    <div class="tool-page image-tools-page">
      <div class="tool-header">
        <h1>圖片工具箱</h1>
        <p class="tool-desc">圖片壓縮、去背、切割流程整合：單張、批量、智慧自動、AI JSON 外送/回填</p>
      </div>

      <section id="image-tab-compress" class="image-unified-panel">
        <div class="tool-section">
          <div class="result-header">
            <h3>圖片處理工作台（去背 / 切割 / 壓縮 / 轉檔）</h3>
          </div>

          <div class="upload-area" id="unified-upload-area" style="margin-top: 12px;">
            <div class="upload-icon">整合</div>
            <div class="upload-text">同一個區域丟檔：單張或批量都可</div>
            <div class="upload-hint">固定流程：自動去背＋智慧壓縮＋智慧切割（支援 JPG/PNG/WebP/HEIC/HEIF）</div>
            <input type="file" id="img-unified-input" accept="image/*,.heic,.heif,.hif" multiple style="display:none;">
            <button class="btn btn-primary" id="btn-unified-select" style="margin-top: 16px;">
              選擇圖片
            </button>
          </div>

          <div id="unified-fixed-summary" class="bg-control-item" style="margin-top: 14px;">
            <label>固定流程（已套用）</label>
            <div class="capsule-group">
              <span class="unified-fixed-chip">自動去背</span>
              <span class="unified-fixed-chip">智慧壓縮</span>
              <span class="unified-fixed-chip">智慧切割</span>
              <span class="unified-fixed-chip">單張下載</span>
              <span class="unified-fixed-chip">保留原檔名</span>
            </div>
            <p class="mode-note" style="margin-top:8px;">處理功能已鎖定為固定預設，避免流程複雜化。</p>
            <div class="bg-control-item" style="margin-top:10px;">
              <label for="bg-auto-hole-mode">內圈處理</label>
              <select id="bg-auto-hole-mode" class="bg-control-input">
                <option value="auto">智慧判斷（預設）</option>
                <option value="keep-inner">只去外圈（保留內圈）</option>
                <option value="remove-inner">外圈＋內圈都去（挖空）</option>
              </select>
              <p class="mode-note" style="margin-top:6px;">框型素材通常建議「外圈＋內圈都去」，一般人物/物件可用智慧判斷。</p>
            </div>
          </div>

          <div class="compress-controls-grid" style="margin-top: 14px; display:none;">
            <div class="bg-control-item">
              <label>處理功能（可複選）</label>
              <div class="capsule-group">
                <label class="capsule-option">
                  <input type="checkbox" id="unified-op-remove-bg" checked>
                  <span>智慧去背</span>
                </label>
                <label class="capsule-option">
                  <input type="checkbox" id="unified-op-compress" checked>
                  <span>壓縮 / 縮圖</span>
                </label>
                <label class="capsule-option">
                  <input type="checkbox" id="unified-op-convert">
                  <span>轉檔</span>
                </label>
              </div>
            </div>

            <div class="bg-control-item">
              <label for="unified-output-format">輸出格式（轉檔）</label>
              <select id="unified-output-format" class="bg-control-input">
                <option value="auto">自動（原格式；去背時預設 PNG）</option>
                <option value="image/jpeg">JPG</option>
                <option value="image/png">PNG</option>
                <option value="image/webp">WebP</option>
              </select>
            </div>

            <div class="bg-control-item">
              <label for="unified-quality">壓縮品質：<span id="unified-quality-val">82</span>%</label>
              <input id="unified-quality" class="bg-control-input" type="range" min="40" max="100" step="1" value="82">
            </div>

            <div class="bg-control-item">
              <label for="unified-max-dim">最大邊長</label>
              <select id="unified-max-dim" class="bg-control-input">
                <option value="2048">2048 px（預設）</option>
                <option value="1600">1600 px</option>
                <option value="1280">1280 px</option>
                <option value="0">不縮放（保留原尺寸）</option>
              </select>
            </div>

            <div class="bg-control-item">
              <label>輸出下載</label>
              <div class="unified-check-list">
                <label class="unified-check-row">
                  <input type="radio" name="unified-output-mode" value="zip">
                  輸出 ZIP 壓縮檔
                </label>
                <label class="unified-check-row">
                  <input type="radio" name="unified-output-mode" value="single" checked>
                  逐張單檔下載
                </label>
                <label class="unified-check-row">
                  <input type="checkbox" id="unified-auto-run">
                  加入後自動開始處理
                </label>
                <label class="unified-check-row">
                  <input type="checkbox" id="unified-jpeg-white-bg" checked>
                  JPG 輸出時填白底
                </label>
              </div>
            </div>
          </div>

          <div id="unified-remove-settings" class="mode-controls" style="margin-top: 12px; display:none;">
            <div class="bg-controls-grid">
              <div class="bg-control-item">
                <label for="unified-bg-tolerance">去背色差容差：<span id="unified-bg-tolerance-val">28</span></label>
                <input id="unified-bg-tolerance" class="bg-control-input" type="range" min="8" max="80" step="1" value="28">
              </div>
              <div class="bg-control-item">
                <label for="unified-bg-edge">邊緣採樣：<span id="unified-bg-edge-val">4</span>%</label>
                <input id="unified-bg-edge" class="bg-control-input" type="range" min="1" max="20" step="1" value="4">
              </div>
              <div class="bg-control-item">
                <label for="unified-bg-feather">羽化：<span id="unified-bg-feather-val">1</span></label>
                <input id="unified-bg-feather" class="bg-control-input" type="range" min="0" max="6" step="1" value="1">
              </div>
            </div>
          </div>

          <div class="tool-actions" style="margin-top: 12px;">
            <button class="btn btn-primary" id="btn-unified-run">開始處理</button>
            <button class="btn btn-secondary" id="btn-unified-clear">清空清單</button>
          </div>

          <div id="unified-status" class="batch-status">尚未加入任務</div>
          <div id="unified-list" class="batch-list"></div>
        </div>

        <div class="tool-section">
          <div class="result-header">
            <h3>智慧 / AI 模式</h3>
          </div>
          <p class="mode-note">
            只保留兩種模式：智慧（全自動切割）與 AI（JSON 外送 / 回填）。智慧模式會自動偵測九宮格與多物件，輸出主體置中正方形。
          </p>
          <div class="bg-mode-bar">
            <label class="mode-bar-title">處理模式</label>
            <div id="bg-mode-pills" class="bg-mode-pill-group" role="tablist" aria-label="處理模式">
              <button type="button" class="bg-mode-pill active" data-mode="split-smart">智慧</button>
              <button type="button" class="bg-mode-pill" data-mode="split-ai">AI</button>
            </div>
            <select id="bg-mode-select" class="bg-control-input sr-only" aria-hidden="true" tabindex="-1">
              <option value="split-smart">智慧模式（全自動切割）</option>
              <option value="split-ai">AI 模式（輸出 / 匯入 JSON）</option>
            </select>
          </div>

          <div id="bg-ai-controls" class="mode-controls" style="display:none;">
            <label for="bg-ai-extra-prompt">額外 AI 指令（可選）</label>
            <textarea id="bg-ai-extra-prompt" class="bg-textarea" rows="3" placeholder="例如：頭髮邊緣要保留細節，不要裁掉半透明物件。"></textarea>

            <div class="tool-actions">
              <button id="bg-ai-generate-current" class="btn btn-primary">產生目前圖片 JSON</button>
              <button id="bg-ai-generate-all" class="btn btn-secondary">產生批量 JSON</button>
              <button id="bg-ai-copy-json" class="btn btn-secondary">複製 JSON</button>
              <button id="bg-ai-download-json" class="btn btn-secondary">下載 JSON 檔</button>
            </div>

            <label for="bg-ai-request-json">送外部 AI 的完整 JSON</label>
            <textarea id="bg-ai-request-json" class="bg-textarea mono" rows="8" readonly placeholder="點上方按鈕產生"></textarea>

            <label for="bg-ai-response-json">貼回外部 AI 回傳 JSON</label>
            <textarea id="bg-ai-response-json" class="bg-textarea mono" rows="8" placeholder="支援 results[].maskDataUrl / alphaMask / polygons / cutoutDataUrl"></textarea>

            <div class="tool-actions">
              <input id="bg-ai-response-file" type="file" accept=".json,application/json,text/plain" style="display:none;">
              <button id="bg-ai-load-response-file" class="btn btn-secondary">讀取回傳 JSON 檔</button>
              <button id="bg-ai-apply-json" class="btn btn-success">套用 AI 回傳結果</button>
            </div>
          </div>

          <div id="bg-split-controls" class="mode-controls" style="display:none;">
            <p id="bg-split-mode-note" class="mode-note">智慧模式會自動分離可用物件、修正切割白邊，並輸出主體置中正方形；不需手動調整任何參數。</p>
            <div class="tool-actions" style="margin-top:10px;">
              <button id="bg-split-detect-all-objects" class="btn btn-secondary" data-visible-modes="split-smart">重新智慧分析</button>
              <button id="bg-split-clear-rects" class="btn btn-secondary">清空智慧結果</button>
              <button id="bg-split-download-current" class="btn btn-success">下載目前切割（ZIP）</button>
              <button id="bg-split-download-all" class="btn btn-secondary">下載全部切割（ZIP）</button>
            </div>
          </div>

          <div class="tool-actions" style="margin-top: 12px;">
            <button id="bg-process-current" class="btn btn-primary">套用到目前圖片</button>
            <button id="bg-process-all" class="btn btn-secondary">批量套用全部</button>
            <button id="bg-reset-current" class="btn btn-secondary">重置目前蒙版</button>
            <button id="bg-clear-all" class="btn btn-secondary">清空清單</button>
          </div>
        </div>

        <div class="tool-section">
          <div class="bg-main-layout">
            <aside class="bg-job-panel">
              <div class="result-header bg-panel-header">
                <h3>批量清單</h3>
                <span id="bg-job-count">0 張</span>
              </div>
              <div id="bg-jobs-empty" class="empty-tip">尚未匯入圖片</div>
              <div id="bg-jobs-list" class="bg-jobs-list"></div>
            </aside>

            <div class="bg-preview-panel">
              <div id="bg-preview-empty" class="empty-tip">載入圖片後可在此預覽與編輯</div>
              <div id="bg-preview-content" style="display:none;">
                <div id="bg-preview-meta" class="bg-preview-meta">-</div>

                <div class="image-comparison">
                  <div class="comparison-item">
                    <div class="comparison-label">原圖 / 智慧切割框</div>
                    <div class="canvas-stack">
                      <canvas id="bg-original-canvas"></canvas>
                      <canvas id="bg-overlay-canvas"></canvas>
                    </div>
                    <div id="bg-original-info" class="image-info">-</div>
                  </div>

                  <div class="comparison-item">
                    <div class="comparison-label">智慧輸出預覽</div>
                    <div class="image-wrapper">
                      <img id="bg-result-image" class="preview-image" alt="去背結果">
                    </div>
                    <div id="bg-result-info" class="image-info">-</div>
                  </div>
                </div>

                <div class="tool-actions" style="margin-top: 16px;">
                  <button id="bg-download-current" class="btn btn-success">下載目前 PNG</button>
                  <button id="bg-download-all" class="btn btn-secondary">批量下載全部</button>
                </div>

                <div id="bg-split-results-wrap" style="display:none; margin-top: 16px;">
                  <div class="comparison-label">切割結果預覽</div>
                  <div id="bg-split-results-grid" class="split-results-grid"></div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <style>
        .image-tools-page .tool-header h1 { margin-bottom: 8px; }

        .image-unified-panel + .image-unified-panel {
          margin-top: 16px;
        }

        #image-tab-compress {
          display: grid;
          grid-template-columns: minmax(320px, 42%) minmax(0, 1fr);
          gap: 14px;
          align-items: start;
        }

        #image-tab-compress > .tool-section:first-child {
          grid-column: 1 / -1;
        }

        #image-tab-compress > .tool-section:nth-child(2) {
          grid-column: 1;
        }

        #image-tab-compress > .tool-section:nth-child(3) {
          grid-column: 2;
        }

        .bg-mode-bar {
          margin-top: 12px;
          border: 1px solid var(--color-border);
          border-radius: 10px;
          padding: 10px;
          background: var(--color-surface);
        }

        .mode-bar-title {
          display: block;
          margin-bottom: 8px;
          font-size: 12px;
          color: var(--color-text-secondary);
          font-weight: 600;
        }

        .bg-mode-pill-group {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
        }

        .bg-mode-pill {
          border: 1px solid var(--color-border);
          background: var(--color-bg);
          color: var(--color-text);
          border-radius: 999px;
          padding: 8px 12px;
          font-size: 12px;
          font-weight: 700;
          cursor: pointer;
          line-height: 1;
        }

        .bg-mode-pill:hover {
          border-color: var(--color-primary);
        }

        .bg-mode-pill.active {
          color: var(--color-primary);
          border-color: rgba(59, 130, 246, 0.55);
          background: rgba(59, 130, 246, 0.08);
        }

        .capsule-group {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
        }

        .capsule-option {
          position: relative;
          display: inline-flex;
          align-items: center;
          cursor: pointer;
        }

        .capsule-option input {
          position: absolute;
          opacity: 0;
          pointer-events: none;
        }

        .capsule-option span {
          display: inline-flex;
          align-items: center;
          border-radius: 999px;
          border: 1px solid var(--color-border);
          background: var(--color-bg);
          color: var(--color-text);
          font-size: 12px;
          font-weight: 600;
          padding: 7px 12px;
          line-height: 1;
          user-select: none;
          transition: border-color 0.2s, color 0.2s, background 0.2s;
        }

        .capsule-option input:checked + span {
          color: var(--color-primary);
          border-color: rgba(59, 130, 246, 0.55);
          background: rgba(59, 130, 246, 0.08);
        }

        .unified-fixed-chip {
          display: inline-flex;
          align-items: center;
          border-radius: 999px;
          border: 1px solid rgba(59, 130, 246, 0.45);
          background: rgba(59, 130, 246, 0.1);
          color: var(--color-text);
          font-size: 12px;
          font-weight: 700;
          padding: 7px 12px;
          line-height: 1;
        }

        .sr-only {
          position: absolute !important;
          width: 1px !important;
          height: 1px !important;
          padding: 0 !important;
          margin: -1px !important;
          overflow: hidden !important;
          clip: rect(0, 0, 0, 0) !important;
          border: 0 !important;
          white-space: nowrap !important;
        }

        .mode-hidden {
          display: none !important;
        }

        .upload-area {
          border: 2px dashed var(--color-border);
          border-radius: 12px;
          padding: 36px 20px;
          text-align: center;
          background: var(--color-surface);
          transition: all 0.2s;
          cursor: pointer;
        }

        .upload-area:hover {
          border-color: var(--color-primary);
          background: var(--color-bg);
        }

        .upload-area.dragging {
          border-color: var(--color-primary);
          background: rgba(59, 130, 246, 0.08);
        }

        .upload-icon {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 64px;
          height: 64px;
          border-radius: 999px;
          border: 1px solid var(--color-border);
          font-size: 14px;
          font-weight: 700;
          margin-bottom: 12px;
        }

        .upload-text {
          font-size: 17px;
          font-weight: 600;
          color: var(--color-text);
          margin-bottom: 8px;
        }

        .upload-hint {
          font-size: 13px;
          color: var(--color-text-secondary);
        }

        .result-stats {
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 24px;
          padding: 24px;
          background: var(--color-surface);
          border-radius: 12px;
          flex-wrap: wrap;
        }

        .stat-item { text-align: center; }
        .stat-label {
          font-size: 13px;
          color: var(--color-text-secondary);
          margin-bottom: 8px;
        }

        .stat-value {
          font-size: 24px;
          font-weight: 700;
          color: var(--color-text);
        }

        .stat-highlight .stat-value { color: var(--color-success); }
        .stat-arrow { font-size: 24px; color: var(--color-text-secondary); }

        .image-comparison {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
          gap: 16px;
        }

        .comparison-item {
          background: var(--color-surface);
          border: 1px solid var(--color-border);
          border-radius: 12px;
          padding: 12px;
        }

        .comparison-label {
          font-size: 13px;
          font-weight: 700;
          color: var(--color-text-secondary);
          margin-bottom: 10px;
          text-align: center;
        }

        .image-wrapper,
        .canvas-stack {
          background-image:
            linear-gradient(45deg, #ddd 25%, transparent 25%),
            linear-gradient(-45deg, #ddd 25%, transparent 25%),
            linear-gradient(45deg, transparent 75%, #ddd 75%),
            linear-gradient(-45deg, transparent 75%, #ddd 75%);
          background-size: 20px 20px;
          background-position: 0 0, 0 10px, 10px -10px, -10px 0;
          border-radius: 8px;
          overflow: hidden;
          min-height: 180px;
          display: flex;
          align-items: center;
          justify-content: center;
          position: relative;
        }

        [data-theme="dark"] .image-wrapper,
        [data-theme="dark"] .canvas-stack {
          background-image:
            linear-gradient(45deg, #444 25%, transparent 25%),
            linear-gradient(-45deg, #444 25%, transparent 25%),
            linear-gradient(45deg, transparent 75%, #444 75%),
            linear-gradient(-45deg, transparent 75%, #444 75%);
        }

        .canvas-stack canvas {
          max-width: 100%;
          display: block;
          touch-action: none;
        }

        #bg-overlay-canvas {
          position: absolute;
          left: 50%;
          top: 50%;
          transform: translate(-50%, -50%);
          pointer-events: none;
          z-index: 3;
        }

        #bg-original-canvas {
          position: relative;
          z-index: 1;
        }

        .preview-image {
          max-width: 100%;
          max-height: 420px;
          display: block;
          margin: 0 auto;
        }

        .image-info {
          text-align: center;
          margin-top: 10px;
          font-size: 12px;
          color: var(--color-text-secondary);
        }

        .bg-controls-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
          gap: 12px;
        }

        .bg-control-item {
          background: var(--color-surface);
          border: 1px solid var(--color-border);
          border-radius: 10px;
          padding: 10px;
        }

        .bg-control-item label {
          display: block;
          font-size: 12px;
          color: var(--color-text-secondary);
          margin-bottom: 6px;
        }

        .bg-control-input {
          width: 100%;
        }

        .unified-check-list {
          display: grid;
          gap: 6px;
        }

        .bg-control-item .unified-check-row {
          display: flex;
          align-items: center;
          gap: 8px;
          margin: 0;
          font-size: 13px;
          color: var(--color-text);
        }

        .unified-check-row input {
          margin: 0;
        }

        .mode-controls {
          margin-top: 12px;
          border: 1px solid var(--color-border);
          border-radius: 10px;
          background: var(--color-surface);
          padding: 12px;
        }

        .manual-tool-row {
          display: flex;
          align-items: center;
          gap: 8px;
          flex-wrap: wrap;
        }

        .manual-tool-btn.active {
          border-color: var(--color-primary);
          color: var(--color-primary);
        }

        .manual-range-label {
          font-size: 12px;
          color: var(--color-text-secondary);
          min-width: 120px;
        }

        .mode-note {
          margin: 8px 0 0;
          font-size: 12px;
          color: var(--color-text-secondary);
        }

        .split-results-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
          gap: 10px;
          margin-top: 8px;
        }

        .split-result-card {
          border: 1px solid var(--color-border);
          border-radius: 8px;
          background: var(--color-bg);
          padding: 8px;
          display: grid;
          gap: 6px;
        }

        .split-result-card img {
          width: 100%;
          height: 120px;
          object-fit: contain;
          border-radius: 6px;
          background: var(--color-surface);
        }

        .split-result-meta {
          font-size: 11px;
          color: var(--color-text-secondary);
          text-align: center;
        }

        .bg-textarea {
          width: 100%;
          resize: vertical;
          border: 1px solid var(--color-border);
          border-radius: 8px;
          background: var(--color-bg);
          color: var(--color-text);
          padding: 8px;
          margin-top: 6px;
          margin-bottom: 10px;
          font-size: 13px;
          line-height: 1.5;
        }

        .bg-textarea.mono {
          font-family: "SFMono-Regular", Menlo, Consolas, monospace;
          font-size: 12px;
        }

        .bg-main-layout {
          display: grid;
          grid-template-columns: minmax(0, 1fr);
          gap: 12px;
        }

        .compress-controls-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
          gap: 12px;
        }

        .batch-status {
          margin-top: 10px;
          font-size: 13px;
          color: var(--color-text-secondary);
        }

        .batch-list {
          display: flex;
          flex-direction: column;
          gap: 8px;
          margin-top: 10px;
          max-height: 300px;
          overflow: auto;
        }

        .batch-row {
          border: 1px solid var(--color-border);
          border-radius: 8px;
          background: var(--color-surface);
          padding: 8px 10px;
          display: grid;
          grid-template-columns: 1fr auto auto;
          gap: 8px;
          align-items: center;
        }

        .batch-row-name {
          font-size: 12px;
          color: var(--color-text);
          word-break: break-word;
        }

        .batch-row-size {
          font-size: 11px;
          color: var(--color-text-secondary);
          white-space: nowrap;
        }

        .batch-row-status {
          font-size: 11px;
          border: 1px solid var(--color-border);
          border-radius: 999px;
          padding: 3px 8px;
          white-space: nowrap;
        }

        .batch-row-status.pending { color: var(--color-text-secondary); }
        .batch-row-status.processing { color: var(--color-primary); }
        .batch-row-status.done { color: var(--color-success); }
        .batch-row-status.error { color: var(--color-error); }

        .bg-job-panel,
        .bg-preview-panel {
          background: var(--color-surface);
          border: 1px solid var(--color-border);
          border-radius: 12px;
          padding: 12px;
        }

        .bg-panel-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
        }

        .bg-jobs-list {
          display: flex;
          flex-direction: column;
          gap: 8px;
          margin-top: 10px;
          max-height: 520px;
          overflow: auto;
          padding-right: 2px;
        }

        .bg-job-item {
          border: 1px solid var(--color-border);
          background: var(--color-bg);
          border-radius: 8px;
          padding: 8px;
          cursor: pointer;
          display: grid;
          gap: 4px;
        }

        .bg-job-item.active {
          border-color: var(--color-primary);
          box-shadow: inset 0 0 0 1px rgba(59, 130, 246, 0.2);
        }

        .bg-job-title {
          font-size: 12px;
          font-weight: 700;
          color: var(--color-text);
          word-break: break-word;
        }

        .bg-job-meta {
          font-size: 11px;
          color: var(--color-text-secondary);
          display: flex;
          justify-content: space-between;
          gap: 8px;
        }

        .bg-job-status {
          display: inline-flex;
          font-size: 11px;
          line-height: 1;
          border-radius: 999px;
          padding: 3px 7px;
          width: fit-content;
          border: 1px solid var(--color-border);
        }

        .bg-job-status.ready { color: var(--color-info); border-color: rgba(2,132,199,0.35); }
        .bg-job-status.edited { color: var(--color-warning); border-color: rgba(217,119,6,0.35); }
        .bg-job-status.done { color: var(--color-success); border-color: rgba(22,163,74,0.35); }
        .bg-job-status.error { color: var(--color-error); border-color: rgba(220,38,38,0.35); }
        .bg-job-status.processing { color: var(--color-primary); border-color: rgba(59,130,246,0.35); }

        .bg-job-remove {
          justify-self: end;
          border: none;
          border-radius: 6px;
          background: transparent;
          color: var(--color-text-secondary);
          cursor: pointer;
          font-size: 12px;
          padding: 2px 6px;
        }

        .bg-job-remove:hover {
          background: rgba(220, 38, 38, 0.1);
          color: var(--color-error);
        }

        .bg-preview-meta {
          font-size: 12px;
          color: var(--color-text-secondary);
          margin-bottom: 10px;
          border-bottom: 1px dashed var(--color-border);
          padding-bottom: 8px;
        }

        .empty-tip {
          font-size: 13px;
          color: var(--color-text-secondary);
          text-align: center;
          border: 1px dashed var(--color-border);
          border-radius: 8px;
          padding: 20px 12px;
        }

        @media (max-width: 1000px) {
          #image-tab-compress {
            grid-template-columns: 1fr;
          }

          #image-tab-compress > .tool-section:nth-child(2),
          #image-tab-compress > .tool-section:nth-child(3) {
            grid-column: 1;
          }

          .bg-main-layout {
            grid-template-columns: 1fr;
          }
        }
      </style>
    </div>
  `;
}

/**
 * 一站式整合（去背 + 壓縮 + 轉檔）
 */
function setupUnifiedProcessor() {
  const input = document.getElementById('img-unified-input');
  const uploadArea = document.getElementById('unified-upload-area');
  const selectBtn = document.getElementById('btn-unified-select');
  const runBtn = document.getElementById('btn-unified-run');
  const clearBtn = document.getElementById('btn-unified-clear');
  const qualityInput = document.getElementById('unified-quality');
  const qualityVal = document.getElementById('unified-quality-val');
  const holeModeSelect = document.getElementById('bg-auto-hole-mode');
  if (!input || !uploadArea || !selectBtn || !runBtn || !clearBtn) return;

  setUnifiedFixedDefaults();

  selectBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    input.click();
  });

  uploadArea.addEventListener('click', (e) => {
    if (e.target === uploadArea || e.target.closest('.upload-icon, .upload-text, .upload-hint')) {
      input.click();
    }
  });

  bindDragAndDrop(uploadArea, async (files) => {
    await enqueueUnifiedFiles(Array.from(files || []));
  });

  input.addEventListener('change', async () => {
    await enqueueUnifiedFiles(Array.from(input.files || []));
    input.value = '';
  });

  runBtn.addEventListener('click', async () => {
    await runUnifiedProcessing({ allowRedownloadWhenNoPending: true });
  });

  clearBtn.addEventListener('click', () => {
    clearUnifiedJobs();
  });

  moduleState.unified.autoRun = false;
  if (qualityInput && qualityVal) {
    qualityInput.value = '82';
    qualityVal.textContent = '82';
  }
  if (holeModeSelect) {
    holeModeSelect.value = moduleState.remove.auto.holeMode || 'auto';
    holeModeSelect.addEventListener('change', () => {
      const value = String(holeModeSelect.value || 'auto');
      moduleState.remove.auto.holeMode = value === 'keep-inner' || value === 'remove-inner' ? value : 'auto';
      scheduleAutoPreviewForActiveJob(true);
      scheduleSmartSplitPreviewForActiveJob(true);
    });
  }

  updateUnifiedControlState();
  renderUnifiedList();
}

function setUnifiedFixedDefaults() {
  const removeBgToggle = document.getElementById('unified-op-remove-bg');
  const compressToggle = document.getElementById('unified-op-compress');
  const convertToggle = document.getElementById('unified-op-convert');
  const outputFormat = document.getElementById('unified-output-format');
  const qualityInput = document.getElementById('unified-quality');
  const maxDim = document.getElementById('unified-max-dim');
  const toleranceInput = document.getElementById('unified-bg-tolerance');
  const edgeInput = document.getElementById('unified-bg-edge');
  const featherInput = document.getElementById('unified-bg-feather');
  const holeModeSelect = document.getElementById('bg-auto-hole-mode');
  const autoRunInput = document.getElementById('unified-auto-run');
  const jpegWhiteBg = document.getElementById('unified-jpeg-white-bg');
  const singleMode = document.querySelector('input[name="unified-output-mode"][value="single"]');
  const zipMode = document.querySelector('input[name="unified-output-mode"][value="zip"]');

  if (removeBgToggle) removeBgToggle.checked = true;
  if (compressToggle) compressToggle.checked = true;
  if (convertToggle) convertToggle.checked = false;
  if (outputFormat) outputFormat.value = 'auto';
  if (qualityInput) qualityInput.value = '82';
  if (maxDim) maxDim.value = '2048';
  if (toleranceInput) toleranceInput.value = '28';
  if (edgeInput) edgeInput.value = '4';
  if (featherInput) featherInput.value = '1';
  if (holeModeSelect) holeModeSelect.value = 'auto';
  moduleState.remove.auto.holeMode = 'auto';
  if (autoRunInput) autoRunInput.checked = false;
  if (jpegWhiteBg) jpegWhiteBg.checked = true;
  if (singleMode) singleMode.checked = true;
  if (zipMode) zipMode.checked = false;
}

function updateUnifiedControlState() {
  const removeSettings = document.getElementById('unified-remove-settings');
  if (removeSettings) removeSettings.style.display = 'none';

  const statusEl = document.getElementById('unified-status');
  if (!statusEl || moduleState.unified.jobs.length) return;
  statusEl.textContent = '預設流程：自動去背 + 智慧壓縮 + 智慧切割 + 單張下載 + 原檔名';
}

async function enqueueUnifiedFiles(files) {
  const imageFiles = files.filter((file) => isLikelyImageFile(file));
  if (!imageFiles.length) {
    showToast('請選擇圖片檔案', 'warning');
    return;
  }

  const maxSize = 30 * 1024 * 1024;
  const accepted = imageFiles.filter((file) => file.size <= maxSize);
  const rejectedCount = imageFiles.length - accepted.length;

  accepted.forEach((file) => {
    moduleState.unified.jobs.push({
      id: `unified-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      file,
      status: 'pending',
      message: '等待處理',
      outputBlob: null,
      outputName: '',
      outputSize: 0,
      sourceWidth: 0,
      sourceHeight: 0,
      outputWidth: 0,
      outputHeight: 0,
      convertedFromHeic: false
    });
  });

  if (rejectedCount > 0) {
    showToast(`略過 ${rejectedCount} 張超過 30MB 的圖片`, 'warning');
  }

  await syncUnifiedFilesToRemoveJobs(accepted);

  renderUnifiedList();

  if (moduleState.unified.autoRun) {
    await runUnifiedProcessing();
  }
}

function clearUnifiedJobs() {
  if (moduleState.unified.processing) {
    showToast('處理中，請稍後再清空', 'warning');
    return;
  }
  moduleState.unified.jobs = [];
  clearAllRemoveJobs();
  renderUnifiedList();
}

async function syncUnifiedFilesToRemoveJobs(files) {
  const normalized = Array.isArray(files) ? files.filter((file) => isLikelyImageFile(file)) : [];
  if (!normalized.length) return;
  await addRemoveFiles(normalized, { silent: true });
}

function getUnifiedSettings() {
  const holeModeRaw = String(document.getElementById('bg-auto-hole-mode')?.value || moduleState.remove.auto.holeMode || 'auto');
  const holeMode = holeModeRaw === 'keep-inner' || holeModeRaw === 'remove-inner' ? holeModeRaw : 'auto';
  moduleState.remove.auto.holeMode = holeMode;
  return {
    removeBg: true,
    compress: true,
    convert: false,
    outputFormat: 'auto',
    quality: 0.82,
    maxDim: 2048,
    jpegWhiteBg: true,
    outputMode: 'single',
    auto: {
      tolerance: 28,
      edgePercent: 4,
      feather: 1,
      holeMode
    }
  };
}

function hasUnifiedOperation(settings) {
  return !!settings;
}

function renderUnifiedList() {
  const statusEl = document.getElementById('unified-status');
  const listEl = document.getElementById('unified-list');
  const runBtn = document.getElementById('btn-unified-run');
  const clearBtn = document.getElementById('btn-unified-clear');
  if (!statusEl || !listEl) return;

  if (runBtn) runBtn.disabled = moduleState.unified.processing;
  if (clearBtn) clearBtn.disabled = moduleState.unified.processing;

  const jobs = moduleState.unified.jobs;
  if (!jobs.length) {
    listEl.innerHTML = '';
    updateUnifiedControlState();
    return;
  }

  const done = jobs.filter((item) => item.status === 'done').length;
  const failed = jobs.filter((item) => item.status === 'error').length;
  const pending = jobs.filter((item) => item.status === 'pending').length;
  const processing = jobs.filter((item) => item.status === 'processing').length;
  statusEl.textContent = `共 ${jobs.length} 張｜待處理 ${pending}｜完成 ${done}｜失敗 ${failed}${processing ? `｜處理中 ${processing}` : ''}`;

  listEl.innerHTML = jobs.map((job) => {
    const convertedHint = job.convertedFromHeic ? '（含 HEIC 轉換）' : '';
    const outputHint = job.outputName
      ? `<div class="batch-row-name" style="font-size:11px;color:var(--color-text-secondary);margin-top:4px;">輸出：${escapeHtml(job.outputName)}</div>`
      : '';
    const sizeInfo = job.outputSize
      ? `${formatFileSize(job.file.size)} → ${formatFileSize(job.outputSize)}`
      : formatFileSize(job.file.size);
    return `
      <div class="batch-row">
        <div class="batch-row-name">${escapeHtml(job.file.name)} ${convertedHint}${outputHint}</div>
        <div class="batch-row-size">${sizeInfo}</div>
        <div class="batch-row-status ${job.status}">${escapeHtml(job.message)}</div>
      </div>
    `;
  }).join('');
}

async function runUnifiedProcessing(options = {}) {
  const settings = getUnifiedSettings();
  if (!hasUnifiedOperation(settings)) {
    showToast('請至少勾選一種處理功能', 'warning');
    return;
  }
  if (moduleState.unified.processing) {
    showToast('整合任務處理中，請稍候', 'warning');
    return;
  }

  const jobs = moduleState.unified.jobs;
  if (!jobs.length) {
    showToast('請先加入圖片', 'warning');
    return;
  }

  const pendingJobs = jobs.filter((job) => job.status === 'pending');
  const doneJobs = jobs.filter((job) => job.status === 'done' && job.outputBlob);

  if (!pendingJobs.length) {
    if (options.allowRedownloadWhenNoPending && doneJobs.length) {
      await downloadUnifiedResults(doneJobs, settings.outputMode);
      showToast(`已重新下載 ${doneJobs.length} 張結果`, 'success');
      return;
    }
    showToast('目前沒有待處理任務', 'warning');
    return;
  }

  const existingDoneIds = new Set(doneJobs.map((job) => job.id));
  moduleState.unified.processing = true;
  renderUnifiedList();

  let okCount = 0;
  for (const job of pendingJobs) {
    job.status = 'processing';
    job.message = '處理中';
    renderUnifiedList();

    try {
      const output = await processUnifiedJob(job.file, settings);
      job.outputBlob = output.blob;
      job.outputName = buildUnifiedOutputName(job.file.name, output.extension);
      job.outputSize = output.blob.size;
      job.sourceWidth = output.sourceWidth;
      job.sourceHeight = output.sourceHeight;
      job.outputWidth = output.outputWidth;
      job.outputHeight = output.outputHeight;
      job.convertedFromHeic = output.convertedFromHeic;
      job.status = 'done';
      job.message = `完成 ${output.outputWidth}×${output.outputHeight}`;
      okCount++;
    } catch (error) {
      console.error('整合處理失敗:', job.file.name, error);
      job.status = 'error';
      job.message = `失敗：${error?.message || 'unknown'}`;
    }
    renderUnifiedList();
  }

  moduleState.unified.processing = false;
  renderUnifiedList();

  const newlyDoneJobs = jobs.filter((job) => job.status === 'done' && job.outputBlob && !existingDoneIds.has(job.id));
  if (newlyDoneJobs.length) {
    await downloadUnifiedResults(newlyDoneJobs, settings.outputMode);
  }

  if (!okCount) {
    showToast('整合任務完成，但沒有成功輸出', 'error');
    return;
  }

  showToast(`整合處理完成：成功 ${okCount}/${pendingJobs.length}`, okCount === pendingJobs.length ? 'success' : 'warning');
}

async function processUnifiedJob(file, settings) {
  const normalized = await normalizeImageFileForBrowser(file);
  const workingFile = normalized.file;
  let decodedSource = null;

  try {
    const decoded = await decodeImageFile(workingFile);
    decodedSource = decoded.source;
    const sourceWidth = decoded.width;
    const sourceHeight = decoded.height;

    const sourceCanvas = document.createElement('canvas');
    sourceCanvas.width = sourceWidth;
    sourceCanvas.height = sourceHeight;
    const sourceCtx = sourceCanvas.getContext('2d');
    if (!sourceCtx) throw new Error('Canvas 初始化失敗');
    sourceCtx.drawImage(decoded.source, 0, 0);

    let workingCanvas = sourceCanvas;
    if (settings.removeBg) {
      const rgba = sourceCtx.getImageData(0, 0, sourceWidth, sourceHeight).data;
      const mask = computeAutoMask(rgba, sourceWidth, sourceHeight, settings.auto);
      workingCanvas = buildMaskedCanvasFromRgba(rgba, sourceWidth, sourceHeight, mask);
    }

    let outputWidth = sourceWidth;
    let outputHeight = sourceHeight;
    if (settings.compress && settings.maxDim > 0 && (outputWidth > settings.maxDim || outputHeight > settings.maxDim)) {
      if (outputWidth > outputHeight) {
        outputHeight = Math.round(outputHeight * (settings.maxDim / outputWidth));
        outputWidth = settings.maxDim;
      } else {
        outputWidth = Math.round(outputWidth * (settings.maxDim / outputHeight));
        outputHeight = settings.maxDim;
      }
    }

    const { mimeType, extension } = getUnifiedTargetMimeTypeAndExt(
      settings,
      workingFile.type || file.type || 'image/jpeg'
    );
    const outputCanvas = document.createElement('canvas');
    outputCanvas.width = outputWidth;
    outputCanvas.height = outputHeight;
    const outCtx = outputCanvas.getContext('2d');
    if (!outCtx) throw new Error('輸出 Canvas 初始化失敗');

    if (mimeType === 'image/jpeg' && settings.jpegWhiteBg) {
      outCtx.fillStyle = '#ffffff';
      outCtx.fillRect(0, 0, outputWidth, outputHeight);
    } else {
      outCtx.clearRect(0, 0, outputWidth, outputHeight);
    }
    outCtx.drawImage(workingCanvas, 0, 0, outputWidth, outputHeight);

    const quality = (mimeType === 'image/jpeg' || mimeType === 'image/webp')
      ? (settings.compress ? settings.quality : 0.95)
      : undefined;
    const blob = await canvasToBlob(outputCanvas, mimeType, quality);
    if (!blob) throw new Error('輸出檔案失敗');

    return {
      blob,
      mimeType,
      extension,
      sourceWidth,
      sourceHeight,
      outputWidth,
      outputHeight,
      convertedFromHeic: normalized.converted
    };
  } finally {
    if (decodedSource && typeof decodedSource.close === 'function') {
      decodedSource.close();
    }
  }
}

function buildMaskedCanvasFromRgba(rgba, width, height, mask) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const imageData = ctx.createImageData(width, height);
  const out = imageData.data;
  for (let i = 0; i < mask.length; i++) {
    const p = i * 4;
    out[p] = rgba[p];
    out[p + 1] = rgba[p + 1];
    out[p + 2] = rgba[p + 2];
    out[p + 3] = Math.round((rgba[p + 3] * mask[i]) / 255);
  }
  ctx.putImageData(imageData, 0, 0);
  return canvas;
}

function getUnifiedTargetMimeTypeAndExt(settings, sourceMimeType) {
  if (settings.removeBg && (!settings.convert || settings.outputFormat === 'auto')) {
    return { mimeType: 'image/png', extension: 'png' };
  }
  if (settings.convert) {
    return getTargetMimeTypeAndExt(settings.outputFormat, sourceMimeType);
  }
  return getTargetMimeTypeAndExt('auto', sourceMimeType);
}

function buildUnifiedOutputName(fileName, extension) {
  return `${toSafeBaseName(fileName)}.${extension}`;
}

function makeUniqueFileName(fileName, usedNames) {
  const clean = String(fileName || 'output').replace(/[\\/:*?"<>|]+/g, '_');
  const lower = clean.toLowerCase();
  if (!usedNames.has(lower)) {
    usedNames.add(lower);
    return clean;
  }

  const dot = clean.lastIndexOf('.');
  const base = dot > 0 ? clean.slice(0, dot) : clean;
  const ext = dot > 0 ? clean.slice(dot) : '';
  let index = 2;
  while (true) {
    const candidate = `${base}_${index}${ext}`;
    const key = candidate.toLowerCase();
    if (!usedNames.has(key)) {
      usedNames.add(key);
      return candidate;
    }
    index++;
  }
}

function collectUnifiedDownloadItems(jobs) {
  const usedNames = new Set();
  return jobs.map((job) => ({
    blob: job.outputBlob,
    name: makeUniqueFileName(job.outputName || `${toSafeBaseName(job.file?.name)}.png`, usedNames)
  }));
}

async function downloadUnifiedResults(jobs, outputMode) {
  const items = collectUnifiedDownloadItems(jobs.filter((job) => job.outputBlob));
  if (!items.length) return;

  const shouldZip = outputMode !== 'single';
  if (shouldZip) {
    const JSZipClass = await ensureJSZip();
    if (JSZipClass) {
      const zip = new JSZipClass();
      items.forEach((item) => zip.file(item.name, item.blob));
      const zipBlob = await zip.generateAsync({ type: 'blob' });
      downloadBlob(zipBlob, `image_toolkit_output_${Date.now()}.zip`);
      return;
    }
  }

  items.forEach((item, index) => {
    setTimeout(() => {
      downloadBlob(item.blob, item.name);
    }, index * 180);
  });
}

/**
 * 圖片壓縮 - 事件綁定
 */
function setupImageCompressor() {
  const input = document.getElementById('img-compress-input');
  const uploadArea = document.getElementById('upload-area');
  const batchInput = document.getElementById('img-compress-batch-input');
  const batchUploadArea = document.getElementById('upload-area-batch');
  const selectBtn = document.getElementById('btn-compress-select');
  const batchSelectBtn = document.getElementById('btn-compress-batch-select');
  const resetBtn = document.getElementById('btn-compress-reset');
  const batchClearBtn = document.getElementById('btn-compress-batch-clear');
  const resultWrap = document.getElementById('compress-result');
  const qualityInput = document.getElementById('compress-quality');
  const qualityVal = document.getElementById('compress-quality-val');

  if (
    !input ||
    !uploadArea ||
    !batchInput ||
    !batchUploadArea ||
    !selectBtn ||
    !batchSelectBtn ||
    !resetBtn ||
    !batchClearBtn ||
    !resultWrap ||
    !qualityInput ||
    !qualityVal
  ) return;

  if (moduleState.compressChangeHandler) {
    input.removeEventListener('change', moduleState.compressChangeHandler);
  }

  moduleState.compressChangeHandler = () => handleImageSelect();
  input.addEventListener('change', moduleState.compressChangeHandler);

  selectBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    input.click();
  });

  batchSelectBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    batchInput.click();
  });

  resetBtn.addEventListener('click', () => {
    resultWrap.style.display = 'none';
    input.value = '';
    if (moduleState.compressUrl) {
      URL.revokeObjectURL(moduleState.compressUrl);
      moduleState.compressUrl = null;
    }
  });

  batchClearBtn.addEventListener('click', () => {
    clearBatchJobs();
  });

  uploadArea.addEventListener('click', (e) => {
    if (e.target === uploadArea || e.target.closest('.upload-icon, .upload-text, .upload-hint')) {
      input.click();
    }
  });

  batchUploadArea.addEventListener('click', (e) => {
    if (e.target === batchUploadArea || e.target.closest('.upload-icon, .upload-text, .upload-hint')) {
      batchInput.click();
    }
  });

  bindDragAndDrop(uploadArea, async (files) => {
    const imageFiles = Array.from(files).filter((file) => isLikelyImageFile(file));
    if (imageFiles.length === 0) {
      showToast('請拖曳圖片檔案', 'warning');
      return;
    }
    handleImageFile(imageFiles[0]);
  });

  bindDragAndDrop(batchUploadArea, async (files) => {
    await enqueueBatchFiles(Array.from(files));
  });

  batchInput.addEventListener('change', async () => {
    await enqueueBatchFiles(Array.from(batchInput.files || []));
    batchInput.value = '';
  });

  qualityInput.addEventListener('input', () => {
    qualityVal.textContent = String(qualityInput.value);
  });

  renderBatchList();
}

function bindDragAndDrop(element, onDropFiles) {
  element.addEventListener('dragover', (e) => {
    e.preventDefault();
    element.classList.add('dragging');
  });

  element.addEventListener('dragleave', () => {
    element.classList.remove('dragging');
  });

  element.addEventListener('drop', (e) => {
    e.preventDefault();
    element.classList.remove('dragging');
    onDropFiles(e.dataTransfer.files);
  });
}

/**
 * 壓縮：處理圖片選擇
 */
function handleImageSelect() {
  const input = document.getElementById('img-compress-input');
  if (!input || input.files.length === 0) {
    showToast('請選擇圖片', 'warning');
    return;
  }

  const file = input.files[0];
  handleImageFile(file);
}

function handleImageFile(file) {
  if (!file) {
    showToast('請選擇圖片', 'warning');
    return;
  }

  if (!isLikelyImageFile(file)) {
    showToast('請選擇圖片檔案', 'error');
    return;
  }

  const maxSize = 10 * 1024 * 1024;
  if (file.size > maxSize) {
    showToast('圖片太大，請選擇小於 10MB 的圖片', 'error');
    return;
  }

  compressImage(file);
}

/**
 * 壓縮 + 轉檔圖片
 */
async function compressImage(file) {
  showToast('正在壓縮與轉檔...', 'info');

  try {
    const result = await convertImageFile(file, { needOriginalDataUrl: true });
    if (result.convertedFromHeic) {
      showToast('已自動將 HEIC/HEIF 轉為 JPG 再處理', 'info');
    }

    if (moduleState.compressUrl) URL.revokeObjectURL(moduleState.compressUrl);
    moduleState.compressUrl = URL.createObjectURL(result.blob);
    displayCompressResult(
      result.originalInputFile,
      result.blob,
      result.originalDataUrl,
      moduleState.compressUrl,
      result.sourceW,
      result.sourceH,
      result.width,
      result.height,
      result.mimeType,
      result.extension
    );
    showToast('壓縮與轉檔完成', 'success');
  } catch (error) {
    console.error('壓縮或轉檔錯誤:', error);
    showToast(`圖片載入失敗：${error.message || '格式可能不支援或檔案損壞'}`, 'error');
  }
}

function getCurrentCompressSettings(sourceMimeType = '') {
  const outputFormat = document.getElementById('compress-output-format')?.value || 'auto';
  const qualityRaw = Number(document.getElementById('compress-quality')?.value || 82);
  const quality = clamp(qualityRaw / 100, 0.4, 1);
  const maxDimRaw = Number(document.getElementById('compress-max-dim')?.value || 2048);
  const maxDim = maxDimRaw > 0 ? maxDimRaw : 0;
  const jpegWhiteBg = !!document.getElementById('compress-jpeg-white-bg')?.checked;
  const { mimeType, extension } = getTargetMimeTypeAndExt(outputFormat, sourceMimeType);

  return {
    mimeType,
    extension,
    quality,
    maxDim,
    jpegWhiteBg
  };
}

async function convertImageFile(file, options = {}) {
  const needOriginalDataUrl = !!options.needOriginalDataUrl;
  const originalInputFile = file;
  let decodedSource = null;

  try {
    const normalized = await normalizeImageFileForBrowser(file);
    const workingFile = normalized.file;
    const settings = getCurrentCompressSettings(workingFile.type);

    const originalDataUrl = needOriginalDataUrl ? await readAsDataURL(workingFile) : null;
    const decoded = await decodeImageFile(workingFile);
    decodedSource = decoded.source;

    let width = decoded.width;
    let height = decoded.height;
    if (settings.maxDim > 0 && (width > settings.maxDim || height > settings.maxDim)) {
      if (width > height) {
        height = Math.round(height * (settings.maxDim / width));
        width = settings.maxDim;
      } else {
        width = Math.round(width * (settings.maxDim / height));
        height = settings.maxDim;
      }
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 初始化失敗');

    if (settings.mimeType === 'image/jpeg' && settings.jpegWhiteBg) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
    } else {
      ctx.clearRect(0, 0, width, height);
    }
    ctx.drawImage(decoded.source, 0, 0, width, height);

    const qualityOpt = (settings.mimeType === 'image/jpeg' || settings.mimeType === 'image/webp')
      ? settings.quality
      : undefined;
    const blob = await canvasToBlob(canvas, settings.mimeType, qualityOpt);
    if (!blob) throw new Error('輸出失敗');

    return {
      originalInputFile,
      workingFile,
      convertedFromHeic: normalized.converted,
      originalDataUrl,
      blob,
      sourceW: decoded.width,
      sourceH: decoded.height,
      width,
      height,
      mimeType: settings.mimeType,
      extension: settings.extension
    };
  } finally {
    if (decodedSource && typeof decodedSource.close === 'function') {
      decodedSource.close();
    }
  }
}

async function enqueueBatchFiles(files) {
  const imageFiles = files.filter((file) => isLikelyImageFile(file));
  if (!imageFiles.length) {
    showToast('請選擇圖片檔案', 'warning');
    return;
  }

  const maxSize = 30 * 1024 * 1024;
  const accepted = imageFiles.filter((file) => file.size <= maxSize);
  const rejectedCount = imageFiles.length - accepted.length;

  accepted.forEach((file) => {
    moduleState.compressBatch.jobs.push({
      id: `batch-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      file,
      status: 'pending',
      message: '等待處理',
      outputBlob: null,
      outputName: '',
      outputSize: 0
    });
  });

  if (rejectedCount > 0) {
    showToast(`略過 ${rejectedCount} 張超過 30MB 的圖片`, 'warning');
  }

  renderBatchList();
  await runBatchConversion();
}

function clearBatchJobs() {
  if (moduleState.compressBatch.processing) {
    showToast('批量處理中，請稍後再清空', 'warning');
    return;
  }
  moduleState.compressBatch.jobs = [];
  renderBatchList();
}

function renderBatchList() {
  const statusEl = document.getElementById('compress-batch-status');
  const listEl = document.getElementById('compress-batch-list');
  if (!statusEl || !listEl) return;

  const jobs = moduleState.compressBatch.jobs;
  if (!jobs.length) {
    statusEl.textContent = '尚未加入批量任務';
    listEl.innerHTML = '';
    return;
  }

  const done = jobs.filter((j) => j.status === 'done').length;
  const failed = jobs.filter((j) => j.status === 'error').length;
  const processing = jobs.filter((j) => j.status === 'processing').length;
  statusEl.textContent = `共 ${jobs.length} 張｜完成 ${done}｜失敗 ${failed}${processing ? `｜處理中 ${processing}` : ''}`;

  listEl.innerHTML = jobs.map((job) => `
    <div class="batch-row">
      <div class="batch-row-name">${escapeHtml(job.file.name)}</div>
      <div class="batch-row-size">${formatFileSize(job.file.size)}${job.outputSize ? ` → ${formatFileSize(job.outputSize)}` : ''}</div>
      <div class="batch-row-status ${job.status}">${escapeHtml(job.message)}</div>
    </div>
  `).join('');
}

async function runBatchConversion() {
  if (moduleState.compressBatch.processing) return;
  const jobs = moduleState.compressBatch.jobs;
  if (!jobs.some((job) => job.status === 'pending')) return;
  const existingDoneIds = new Set(
    jobs.filter((job) => job.status === 'done' && job.outputBlob).map((job) => job.id)
  );

  moduleState.compressBatch.processing = true;
  renderBatchList();

  while (true) {
    const pending = jobs.filter((job) => job.status === 'pending');
    if (!pending.length) break;

    for (const job of pending) {
      job.status = 'processing';
      job.message = '轉檔中';
      renderBatchList();

      try {
        const result = await convertImageFile(job.file, { needOriginalDataUrl: false });
        job.outputBlob = result.blob;
        job.outputName = `converted_${toSafeBaseName(job.file.name)}.${result.extension}`;
        job.outputSize = result.blob.size;
        job.status = 'done';
        job.message = result.convertedFromHeic ? '完成（含 HEIC 轉換）' : '完成';
      } catch (error) {
        job.status = 'error';
        job.message = `失敗：${error?.message || 'unknown'}`;
      }
      renderBatchList();
    }
  }

  moduleState.compressBatch.processing = false;

  const doneJobs = jobs.filter(
    (job) => job.status === 'done' && job.outputBlob && !existingDoneIds.has(job.id)
  );
  if (!doneJobs.length) {
    showToast('批量轉檔完成，但本次沒有成功輸出', 'error');
    return;
  }

  const autoDownload = !!document.getElementById('compress-batch-auto-download')?.checked;
  if (autoDownload) {
    await autoDownloadBatchResults(doneJobs);
  }

  showToast(`批量轉檔完成：本次成功 ${doneJobs.length} 張`, 'success');
}

async function autoDownloadBatchResults(doneJobs) {
  const JSZipClass = await ensureJSZip();
  if (JSZipClass) {
    const zip = new JSZipClass();
    doneJobs.forEach((job) => {
      zip.file(job.outputName, job.outputBlob);
    });
    const zipBlob = await zip.generateAsync({ type: 'blob' });
    downloadBlob(zipBlob, `batch_converted_${Date.now()}.zip`);
    return;
  }

  doneJobs.forEach((job, idx) => {
    setTimeout(() => {
      downloadBlob(job.outputBlob, job.outputName);
    }, idx * 220);
  });
}

/**
 * 顯示壓縮結果
 */
function displayCompressResult(
  originalFile,
  compressedBlob,
  originalUrl,
  compressedUrl,
  origWidth,
  origHeight,
  newWidth,
  newHeight,
  outputMimeType,
  outputExt
) {
  const wrap = document.getElementById('compress-result');
  if (!wrap) return;
  wrap.style.display = 'block';

  const originalSize = originalFile.size;
  const compressedSize = compressedBlob.size;
  const savedPercent = ((1 - (compressedSize / originalSize)) * 100).toFixed(1);
  const savedBytes = originalSize - compressedSize;

  const sizeOriginal = document.getElementById('size-original');
  const sizeCompressed = document.getElementById('size-compressed');
  const sizeSaved = document.getElementById('size-saved');
  const originalImage = document.getElementById('img-original');
  const previewImage = document.getElementById('img-preview');
  const infoOriginal = document.getElementById('info-original');
  const infoCompressed = document.getElementById('info-compressed');
  const downloadLink = document.getElementById('download-compress');

  if (sizeOriginal) sizeOriginal.textContent = formatFileSize(originalSize);
  if (sizeCompressed) sizeCompressed.textContent = formatFileSize(compressedSize);
  if (sizeSaved) {
    sizeSaved.textContent = `${savedPercent}% (${formatFileSize(savedBytes)})`;
    if (savedPercent > 50) {
      sizeSaved.style.color = 'var(--color-success)';
    } else if (savedPercent > 20) {
      sizeSaved.style.color = 'var(--color-info)';
    } else {
      sizeSaved.style.color = 'var(--color-warning)';
    }
  }

  if (originalImage) originalImage.src = originalUrl;
  if (previewImage) previewImage.src = compressedUrl;
  if (infoOriginal) infoOriginal.textContent = `${origWidth} × ${origHeight} px`;
  if (infoCompressed) infoCompressed.textContent = `${newWidth} × ${newHeight} px ｜ ${outputMimeType.toUpperCase()}`;
  if (downloadLink) {
    downloadLink.href = compressedUrl;
    downloadLink.download = `compressed_${toSafeBaseName(originalFile.name)}.${outputExt}`;
  }
}

async function decodeImageFile(file) {
  // 先嘗試 createImageBitmap，失敗再 fallback Image()
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        width: bitmap.width,
        height: bitmap.height,
        source: bitmap
      };
    } catch (error) {
      console.warn('createImageBitmap decode failed, fallback to data URL', error);
    }
  }

  const dataUrl = await readAsDataURL(file);
  const img = await loadImageFromDataUrl(dataUrl);
  return {
    width: img.width,
    height: img.height,
    source: img
  };
}

function readAsDataURL(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('讀取檔案失敗'));
    reader.readAsDataURL(file);
  });
}

function getTargetMimeTypeAndExt(formatValue, sourceMimeType) {
  const source = (sourceMimeType || '').toLowerCase();
  let mimeType = 'image/jpeg';

  if (formatValue && formatValue !== 'auto') {
    mimeType = formatValue;
  } else if (source === 'image/jpeg' || source === 'image/png' || source === 'image/webp') {
    mimeType = source;
  }

  if (!canUseMimeType(mimeType)) {
    mimeType = 'image/jpeg';
  }

  const extMap = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp'
  };
  return {
    mimeType,
    extension: extMap[mimeType] || 'jpg'
  };
}

function canUseMimeType(mimeType) {
  const canvas = document.createElement('canvas');
  const dataUrl = canvas.toDataURL(mimeType);
  return dataUrl.startsWith(`data:${mimeType}`);
}

function toSafeBaseName(name) {
  return String(name || 'image')
    .replace(/\.[^/.]+$/, '')
    .replace(/[\\/:*?"<>|]+/g, '_');
}

function getFileExt(name) {
  return String(name || '')
    .trim()
    .toLowerCase()
    .split('.')
    .pop() || '';
}

function isHeicLike(file) {
  const mime = String(file?.type || '').toLowerCase();
  const ext = getFileExt(file?.name);
  if (ext === 'heic' || ext === 'heif' || ext === 'hif') return true;
  return mime === 'image/heic' ||
    mime === 'image/heif' ||
    mime === 'image/heic-sequence' ||
    mime === 'image/heif-sequence';
}

function isLikelyImageFile(file) {
  const mime = String(file?.type || '').toLowerCase();
  if (mime.startsWith('image/')) return true;
  return isHeicLike(file);
}

async function normalizeImageFileForBrowser(file) {
  if (!isHeicLike(file)) {
    return { file, converted: false };
  }

  const converted = await convertHeicToJpeg(file);
  return { file: converted, converted: true };
}

async function convertHeicToJpeg(file) {
  const errors = [];

  try {
    const heicTo = await ensureHeicTo();
    const outBlob = await heicTo({
      blob: file,
      type: 'image/jpeg',
      quality: 0.92
    });
    if (outBlob instanceof Blob) {
      return new File(
        [outBlob],
        `${toSafeBaseName(file.name)}_converted.jpg`,
        { type: 'image/jpeg', lastModified: Date.now() }
      );
    }
    errors.push('heic-to 回傳格式不正確');
  } catch (error) {
    errors.push(error?.message || 'heic-to 轉換失敗');
  }

  try {
    const heic2any = await ensureHeic2Any();
    if (typeof heic2any !== 'function') {
      throw new Error('heic2any 載入失敗');
    }

    let outBlob = await heic2any({
      blob: file,
      toType: 'image/jpeg',
      quality: 0.92
    });

    if (Array.isArray(outBlob)) {
      outBlob = outBlob[0];
    }
    if (!(outBlob instanceof Blob)) {
      throw new Error('heic2any 轉換失敗');
    }

    return new File(
      [outBlob],
      `${toSafeBaseName(file.name)}_converted.jpg`,
      { type: 'image/jpeg', lastModified: Date.now() }
    );
  } catch (error) {
    errors.push(error?.message || 'heic2any 轉換失敗');
  }

  throw new Error(`HEIC 轉換失敗（${errors.join('；')}）`);
}

async function ensureHeicTo() {
  const getConverter = () => {
    if (typeof window.HeicTo === 'function') return window.HeicTo;
    if (window.HeicTo && typeof window.HeicTo.heicTo === 'function') return window.HeicTo.heicTo;
    if (typeof window.heicTo === 'function') return window.heicTo;
    return null;
  };

  const existingConverter = getConverter();
  if (existingConverter) {
    return existingConverter;
  }

  if (!moduleState.heicLoaderPromise) {
    moduleState.heicLoaderPromise = new Promise((resolve, reject) => {
      const existing = document.getElementById('heicto-cdn-script');
      if (existing) {
        existing.addEventListener('load', () => {
          const converter = getConverter();
          if (converter) {
            resolve(converter);
          } else {
            reject(new Error('heic-to 轉換器不可用'));
          }
        }, { once: true });
        existing.addEventListener('error', () => reject(new Error('heic-to 腳本載入失敗')), { once: true });
        return;
      }

      const script = document.createElement('script');
      script.id = 'heicto-cdn-script';
      script.src = 'https://cdn.jsdelivr.net/npm/heic-to@1.4.2/dist/iife/heic-to.js';
      script.async = true;
      script.onload = () => {
        const converter = getConverter();
        if (converter) {
          resolve(converter);
        } else {
          reject(new Error('heic-to 轉換器不可用'));
        }
      };
      script.onerror = () => reject(new Error('heic-to 腳本載入失敗'));
      document.head.appendChild(script);
    }).catch((error) => {
      moduleState.heicLoaderPromise = null;
      throw error;
    });
  }

  return moduleState.heicLoaderPromise;
}

async function ensureHeic2Any() {
  if (typeof window.heic2any === 'function') {
    return window.heic2any;
  }

  if (!moduleState.heicFallbackLoaderPromise) {
    moduleState.heicFallbackLoaderPromise = new Promise((resolve, reject) => {
      const existing = document.getElementById('heic2any-cdn-script');
      if (existing) {
        existing.addEventListener('load', () => resolve(window.heic2any), { once: true });
        existing.addEventListener('error', () => reject(new Error('HEIC 腳本載入失敗')), { once: true });
        return;
      }

      const script = document.createElement('script');
      script.id = 'heic2any-cdn-script';
      script.src = 'https://cdn.jsdelivr.net/npm/heic2any@0.0.4/dist/heic2any.min.js';
      script.async = true;
      script.onload = () => {
        if (typeof window.heic2any === 'function') {
          resolve(window.heic2any);
        } else {
          reject(new Error('HEIC 轉換器不可用'));
        }
      };
      script.onerror = () => reject(new Error('HEIC 腳本載入失敗'));
      document.head.appendChild(script);
    }).catch((error) => {
      moduleState.heicFallbackLoaderPromise = null;
      throw error;
    });
  }

  return moduleState.heicFallbackLoaderPromise;
}

/**
 * 去背工具初始化
 */
function setupBackgroundRemover() {
  const input = document.getElementById('bg-remove-input');
  const uploadArea = document.getElementById('bg-upload-area');
  const selectBtn = document.getElementById('btn-bg-select');
  const splitDrawModeRadios = document.querySelectorAll('input[name="bg-split-draw-mode"]');
  const bind = (el, event, handler) => {
    if (!el) return;
    el.addEventListener(event, handler);
  };

  if (input && uploadArea && selectBtn) {
    bind(selectBtn, 'click', (e) => {
      e.stopPropagation();
      input.click();
    });

    bind(uploadArea, 'click', (e) => {
      if (e.target === uploadArea || e.target.closest('.upload-icon, .upload-text, .upload-hint')) {
        input.click();
      }
    });

    bindDragAndDrop(uploadArea, async (files) => {
      await addRemoveFiles(Array.from(files));
    });

    bind(input, 'change', async () => {
      await addRemoveFiles(Array.from(input.files || []));
      input.value = '';
    });
  }

  const modeSelect = document.getElementById('bg-mode-select');
  const modePills = document.querySelectorAll('.bg-mode-pill');
  const tolerance = document.getElementById('bg-auto-tolerance');
  const edge = document.getElementById('bg-auto-edge');
  const feather = document.getElementById('bg-auto-feather');
  const holeModeSelect = document.getElementById('bg-auto-hole-mode');
  const brush = document.getElementById('bg-brush-size');
  const splitRows = document.getElementById('bg-split-rows');
  const splitCols = document.getElementById('bg-split-cols');
  const splitGapThreshold = document.getElementById('bg-split-gap-threshold');
  const splitMinPiece = document.getElementById('bg-split-min-piece');
  const splitDetectGaps = document.getElementById('bg-split-detect-gaps');
  const splitSeamPad = document.getElementById('bg-split-seam-pad');
  const splitTrimEdges = document.getElementById('bg-split-trim-edges');
  const splitTrimEdgeTolerance = document.getElementById('bg-split-trim-edge-tolerance');
  const splitSnapPixel = document.getElementById('bg-split-snap-pixel');
  const splitCenterSnap = document.getElementById('bg-split-center-snap');
  const splitCenterWidth = document.getElementById('bg-split-center-width');
  const splitCenterHeight = document.getElementById('bg-split-center-height');
  const splitObjectPadding = document.getElementById('bg-split-object-padding');
  const splitObjectAlpha = document.getElementById('bg-split-object-alpha');
  const splitObjectMinArea = document.getElementById('bg-split-object-min-area');
  const splitUniformOutput = document.getElementById('bg-split-uniform-output');
  const splitAddCenteredBtn = document.getElementById('bg-split-add-centered');
  const splitCenterSelectedBtn = document.getElementById('bg-split-center-selected');
  const splitDetectAllObjectsBtn = document.getElementById('bg-split-detect-all-objects');
  const splitUseCustomNames = document.getElementById('bg-split-use-custom-names');
  const splitCustomNames = document.getElementById('bg-split-custom-names');

  if (!modeSelect && !modePills.length) {
    showToast('背景移除核心控制項缺少，部分功能將停用', 'warning');
  } else {
    bind(modeSelect, 'change', () => {
      setRemoveMode(modeSelect.value);
    });
    modePills.forEach((pill) => {
      bind(pill, 'click', () => {
        setRemoveMode(pill.dataset.mode || 'split-smart');
      });
    });
  }

  bind(tolerance, 'input', () => {
    moduleState.remove.auto.tolerance = Number(tolerance.value);
    setText('bg-auto-tolerance-val', String(moduleState.remove.auto.tolerance));
    scheduleAutoPreviewForActiveJob();
  });
  bind(edge, 'input', () => {
    moduleState.remove.auto.edgePercent = Number(edge.value);
    setText('bg-auto-edge-val', String(moduleState.remove.auto.edgePercent));
    scheduleAutoPreviewForActiveJob();
  });
  bind(feather, 'input', () => {
    moduleState.remove.auto.feather = Number(feather.value);
    setText('bg-auto-feather-val', String(moduleState.remove.auto.feather));
    scheduleAutoPreviewForActiveJob();
  });
  if (holeModeSelect) {
    bind(holeModeSelect, 'change', () => {
      const value = String(holeModeSelect.value || 'auto');
      moduleState.remove.auto.holeMode = value === 'keep-inner' || value === 'remove-inner' ? value : 'auto';
      scheduleAutoPreviewForActiveJob(true);
      scheduleSmartSplitPreviewForActiveJob(true);
    });
  }
  bind(brush, 'input', () => {
    moduleState.remove.manual.brushSize = Number(brush.value);
    setText('bg-brush-size-val', String(moduleState.remove.manual.brushSize));
  });
  bind(splitRows, 'input', () => {
    moduleState.remove.split.rows = clamp(Number(splitRows.value) || 2, 1, 8);
    scheduleSmartSplitPreviewForActiveJob();
  });
  bind(splitCols, 'input', () => {
    moduleState.remove.split.cols = clamp(Number(splitCols.value) || 2, 1, 8);
    scheduleSmartSplitPreviewForActiveJob();
  });
  bind(splitGapThreshold, 'input', () => {
    moduleState.remove.split.gapThreshold = clamp(Number(splitGapThreshold.value) || 10, 2, 40);
    setText('bg-split-gap-threshold-val', String(moduleState.remove.split.gapThreshold));
    scheduleSmartSplitPreviewForActiveJob();
  });
  bind(splitMinPiece, 'input', () => {
    moduleState.remove.split.minPiecePercent = clamp(Number(splitMinPiece.value) || 5, 1, 20);
    setText('bg-split-min-piece-val', String(moduleState.remove.split.minPiecePercent));
    scheduleSmartSplitPreviewForActiveJob();
  });
  bind(splitDetectGaps, 'change', () => {
    moduleState.remove.split.detectGaps = !!splitDetectGaps.checked;
    scheduleSmartSplitPreviewForActiveJob();
  });
  if (splitSeamPad) {
    bind(splitSeamPad, 'input', () => {
      moduleState.remove.split.seamPad = clamp(Number(splitSeamPad.value) || 0, 0, 6);
      setText('bg-split-seam-pad-val', String(moduleState.remove.split.seamPad));
    });
    setText('bg-split-seam-pad-val', String(moduleState.remove.split.seamPad));
  }
  if (splitTrimEdges) {
    moduleState.remove.split.trimEdges = !!splitTrimEdges.checked;
    bind(splitTrimEdges, 'change', () => {
      moduleState.remove.split.trimEdges = !!splitTrimEdges.checked;
    });
  }
  if (splitTrimEdgeTolerance) {
    moduleState.remove.split.trimEdgeTolerance = clamp(Number(splitTrimEdgeTolerance.value) || 10, 1, 30);
    bind(splitTrimEdgeTolerance, 'input', () => {
      moduleState.remove.split.trimEdgeTolerance = clamp(Number(splitTrimEdgeTolerance.value) || 10, 1, 30);
      setText('bg-split-trim-edge-tolerance-val', String(moduleState.remove.split.trimEdgeTolerance));
    });
    setText('bg-split-trim-edge-tolerance-val', String(moduleState.remove.split.trimEdgeTolerance));
  }
  if (splitSnapPixel) {
    bind(splitSnapPixel, 'change', () => {
      moduleState.remove.split.snapToPixel = !!splitSnapPixel.checked;
    });
    moduleState.remove.split.snapToPixel = !!splitSnapPixel.checked;
  }
  if (splitCenterSnap) {
    bind(splitCenterSnap, 'change', () => {
      moduleState.remove.split.centerSnap = !!splitCenterSnap.checked;
      drawMaskOverlay(getActiveJob());
    });
    moduleState.remove.split.centerSnap = !!splitCenterSnap.checked;
  }
  if (splitCenterWidth) {
    bind(splitCenterWidth, 'input', () => {
      moduleState.remove.split.centerWidthPercent = clamp(Number(splitCenterWidth.value) || 80, 10, 100);
      setText('bg-split-center-width-val', String(moduleState.remove.split.centerWidthPercent));
    });
    setText('bg-split-center-width-val', String(moduleState.remove.split.centerWidthPercent));
  }
  if (splitCenterHeight) {
    bind(splitCenterHeight, 'input', () => {
      moduleState.remove.split.centerHeightPercent = clamp(Number(splitCenterHeight.value) || 80, 10, 100);
      setText('bg-split-center-height-val', String(moduleState.remove.split.centerHeightPercent));
    });
    setText('bg-split-center-height-val', String(moduleState.remove.split.centerHeightPercent));
  }
  if (splitObjectPadding) {
    bind(splitObjectPadding, 'input', () => {
      moduleState.remove.split.objectPaddingPx = clamp(Number(splitObjectPadding.value) || 20, 0, 80);
      setText('bg-split-object-padding-val', String(moduleState.remove.split.objectPaddingPx));
    });
    setText('bg-split-object-padding-val', String(moduleState.remove.split.objectPaddingPx));
  }
  if (splitObjectAlpha) {
    bind(splitObjectAlpha, 'input', () => {
      moduleState.remove.split.objectAlphaThreshold = clamp(Number(splitObjectAlpha.value) || 24, 1, 120);
      setText('bg-split-object-alpha-val', String(moduleState.remove.split.objectAlphaThreshold));
    });
    setText('bg-split-object-alpha-val', String(moduleState.remove.split.objectAlphaThreshold));
  }
  if (splitObjectMinArea) {
    bind(splitObjectMinArea, 'input', () => {
      const next = clamp(Number(splitObjectMinArea.value) || 0.25, 0.05, 8);
      moduleState.remove.split.objectMinAreaPercent = next;
      setText('bg-split-object-min-area-val', formatDecimalLabel(next, 2));
    });
    splitObjectMinArea.value = String(moduleState.remove.split.objectMinAreaPercent);
    setText('bg-split-object-min-area-val', formatDecimalLabel(moduleState.remove.split.objectMinAreaPercent, 2));
  }
  if (splitUniformOutput) {
    bind(splitUniformOutput, 'change', () => {
      const value = String(splitUniformOutput.value || 'none');
      moduleState.remove.split.uniformOutput = value === 'max-square' || value === 'max-rect' || value === 'piece-square'
        ? value
        : 'none';
    });
    splitUniformOutput.value = moduleState.remove.split.uniformOutput;
  }
  splitDrawModeRadios.forEach((radio) => {
    radio.checked = radio.value === moduleState.remove.split.drawMode;
  });
  bind(splitAddCenteredBtn, 'click', addCenteredSplitRect);
  bind(splitCenterSelectedBtn, 'click', centerSelectedSplitRect);
  bind(splitDetectAllObjectsBtn, 'click', () => detectAllSplitObjectsForActiveJob());
  bind(splitUseCustomNames, 'change', () => {
    renderSplitResults(getActiveJob());
  });
  bind(splitCustomNames, 'input', () => {
    renderSplitResults(getActiveJob());
  });

  splitDrawModeRadios.forEach((radio) => {
    bind(radio, 'change', () => {
      if (!radio.checked) return;
      const value = String(radio.value || 'rect');
      moduleState.remove.split.drawMode = value === 'line' || value === 'object' ? value : 'rect';
      moduleState.remove.split.tempRect = null;
      moduleState.remove.split.tempLine = null;
      moduleState.remove.split.drawing = false;
      moduleState.remove.split.interaction = null;
      moduleState.remove.split.interactionHit = null;
      updateModePanels();
      drawMaskOverlay(getActiveJob());
      renderActiveJobPreview();
    });
  });

  const toolErase = document.getElementById('bg-tool-erase');
  const toolKeep = document.getElementById('bg-tool-keep');
  bind(toolErase, 'click', () => setManualTool('erase'));
  bind(toolKeep, 'click', () => setManualTool('keep'));

  const jobsList = document.getElementById('bg-jobs-list');
  bind(jobsList, 'click', (e) => {
    const removeBtn = e.target.closest('[data-action="remove"]');
    if (removeBtn) {
      e.stopPropagation();
      removeJobById(removeBtn.dataset.id);
      return;
    }

    const row = e.target.closest('.bg-job-item');
    if (row && row.dataset.id) {
      setActiveJob(row.dataset.id);
    }
  });

  bind(document.getElementById('bg-process-current'), 'click', () => processCurrentByMode());
  bind(document.getElementById('bg-process-all'), 'click', () => processAllByMode());
  bind(document.getElementById('bg-reset-current'), 'click', () => resetCurrentMask());
  bind(document.getElementById('bg-clear-all'), 'click', () => clearAllRemoveJobs());
  bind(document.getElementById('bg-download-current'), 'click', () => downloadCurrentResult());
  bind(document.getElementById('bg-download-all'), 'click', () => downloadAllResults());

  bind(document.getElementById('bg-ai-generate-current'), 'click', () => generateAiJsonByMode('current'));
  bind(document.getElementById('bg-ai-generate-all'), 'click', () => generateAiJsonByMode('all'));
  bind(document.getElementById('bg-ai-copy-json'), 'click', copyAiJsonToClipboard);
  bind(document.getElementById('bg-ai-download-json'), 'click', downloadAiRequestJsonFile);
  bind(document.getElementById('bg-ai-load-response-file'), 'click', () => {
    const inputFile = document.getElementById('bg-ai-response-file');
    if (inputFile) inputFile.click();
  });
  bind(document.getElementById('bg-ai-response-file'), 'change', loadAiResponseFile);
  bind(document.getElementById('bg-ai-apply-json'), 'click', applyAiResponseJsonByMode);
  bind(document.getElementById('bg-split-clear-rects'), 'click', clearCurrentSplitRects);
  bind(document.getElementById('bg-split-download-current'), 'click', downloadCurrentSplitZip);
  bind(document.getElementById('bg-split-download-all'), 'click', downloadAllSplitZip);

  setupManualCanvasDrawing();
  setRemoveMode(moduleState.remove.mode);
  renderJobsList();
  renderActiveJobPreview();
}

function setText(id, text) {
  const el = document.getElementById(id);
  if (el) el.textContent = text;
}

function formatDecimalLabel(value, digits = 2) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '0';
  return n.toFixed(digits).replace(/\.?0+$/, '');
}

function scheduleAutoPreviewForActiveJob(force = false) {
  if (moduleState.remove.mode !== 'auto') return;
  const job = getActiveJob();
  if (!job) return;

  if (autoPreviewDebounceTimer) {
    clearTimeout(autoPreviewDebounceTimer);
    autoPreviewDebounceTimer = null;
  }

  const delay = force ? 0 : 120;
  autoPreviewDebounceTimer = setTimeout(async () => {
    autoPreviewDebounceTimer = null;
    if (moduleState.remove.mode !== 'auto') return;
    const active = getActiveJob();
    if (!active) return;
    try {
      active.status = 'processing';
      active.statusLabel = '自動預覽中';
      renderJobsList();
      await applyAutoMask(active);
      active.statusLabel = '自動預覽完成';
      renderJobsList();
      renderActiveJobPreview();
    } catch (error) {
      console.error('自動預覽失敗:', error);
      active.status = 'error';
      active.statusLabel = '自動預覽失敗';
      renderJobsList();
    }
  }, delay);
}

function scheduleSmartSplitPreviewForActiveJob(force = false) {
  if (moduleState.remove.mode !== 'split-smart') return;
  const job = getActiveJob();
  if (!job) return;

  if (smartSplitPreviewDebounceTimer) {
    clearTimeout(smartSplitPreviewDebounceTimer);
    smartSplitPreviewDebounceTimer = null;
  }

  const delay = force ? 0 : 120;
  smartSplitPreviewDebounceTimer = setTimeout(async () => {
    smartSplitPreviewDebounceTimer = null;
    if (moduleState.remove.mode !== 'split-smart') return;
    const active = getActiveJob();
    if (!active) return;
    try {
      active.status = 'processing';
      active.statusLabel = '智慧切割預覽中';
      renderJobsList();
      await applySmartSplit(active);
      active.statusLabel = `智慧切割預覽 ${active.splitRects.length} 區`;
      renderJobsList();
      renderActiveJobPreview();
    } catch (error) {
      console.error('智慧切割預覽失敗:', error);
      active.status = 'error';
      active.statusLabel = '智慧切割預覽失敗';
      renderJobsList();
    }
  }, delay);
}

function addCenteredSplitRect() {
  const job = getActiveJob();
  if (!job) {
    showToast('請先選擇圖片', 'warning');
    return;
  }

  const split = moduleState.remove.split;
  split.drawMode = 'rect';
  document.querySelectorAll('input[name="bg-split-draw-mode"]').forEach((radio) => {
    radio.checked = radio.value === 'rect';
  });
  updateModePanels();

  const widthPercent = clamp(Number(split.centerWidthPercent) || 80, 10, 100);
  const heightPercent = clamp(Number(split.centerHeightPercent) || 80, 10, 100);
  const w = clamp(Math.round(job.width * (widthPercent / 100)), 1, job.width);
  const h = clamp(Math.round(job.height * (heightPercent / 100)), 1, job.height);
  const x = clamp(Math.round((job.width - w) / 2), 0, Math.max(0, job.width - w));
  const y = clamp(Math.round((job.height - h) / 2), 0, Math.max(0, job.height - h));

  if (!Array.isArray(job.splitRects)) job.splitRects = [];
  job.splitRects.push({ x, y, w, h });
  clearSplitOutputs(job);
  job.splitRectSource = 'manual';

  split.selectedRectIndex = job.splitRects.length - 1;
  split.selectedLineType = null;
  split.selectedLineIndex = -1;
  split.tempRect = null;
  split.tempLine = null;
  split.drawing = false;
  split.interaction = null;
  split.interactionHit = null;

  job.status = 'edited';
  job.statusLabel = `手動切割框 ${job.splitRects.length}`;
  renderJobsList();
  renderActiveJobPreview();
}

function centerSelectedSplitRect() {
  const job = getActiveJob();
  if (!job || !Array.isArray(job.splitRects) || !job.splitRects.length) {
    showToast('目前沒有可置中的切割框', 'warning');
    return;
  }

  const split = moduleState.remove.split;
  const idx = split.selectedRectIndex >= 0 && split.selectedRectIndex < job.splitRects.length
    ? split.selectedRectIndex
    : job.splitRects.length - 1;
  const target = job.splitRects[idx];
  if (!target) return;

  target.x = clamp(Math.round((job.width - target.w) / 2), 0, Math.max(0, job.width - target.w));
  target.y = clamp(Math.round((job.height - target.h) / 2), 0, Math.max(0, job.height - target.h));
  job.splitRects[idx] = snapRectToIntBounds(target, job.width, job.height, split.snapToPixel);
  split.selectedRectIndex = idx;
  split.selectedLineType = null;
  split.selectedLineIndex = -1;

  clearSplitOutputs(job);
  job.splitRectSource = 'manual';
  job.status = 'edited';
  job.statusLabel = `手動切割框 ${job.splitRects.length}`;
  renderJobsList();
  renderActiveJobPreview();
}

function setManualTool(tool) {
  moduleState.remove.manual.tool = tool === 'keep' ? 'keep' : 'erase';
  const eraseBtn = document.getElementById('bg-tool-erase');
  const keepBtn = document.getElementById('bg-tool-keep');
  if (eraseBtn) eraseBtn.classList.toggle('active', moduleState.remove.manual.tool === 'erase');
  if (keepBtn) keepBtn.classList.toggle('active', moduleState.remove.manual.tool === 'keep');
}

function setRemoveMode(nextMode) {
  const rawMode = String(nextMode || '').trim();
  const modeAlias = {
    smart: 'split-smart',
    auto: 'split-smart',
    manual: 'split-smart',
    'split-manual': 'split-smart',
    'split-smart': 'split-smart',
    ai: 'split-ai',
    'split-ai': 'split-ai'
  };
  const mode = modeAlias[rawMode] || 'split-smart';
  moduleState.remove.mode = mode;

  const modeSelect = document.getElementById('bg-mode-select');
  if (modeSelect && modeSelect.value !== mode) {
    modeSelect.value = mode;
  }

  updateModePanels();
  renderActiveJobPreview();
  if (mode === 'split-smart') {
    scheduleSmartSplitPreviewForActiveJob(true);
  }
}

function updateModeConditionalVisibility(mode) {
  const drawMode = moduleState.remove.split.drawMode;
  const scopedNodes = document.querySelectorAll('[data-visible-modes], [data-visible-draw-modes]');
  scopedNodes.forEach((node) => {
    const modeTokens = String(node.getAttribute('data-visible-modes') || '')
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    const drawTokens = String(node.getAttribute('data-visible-draw-modes') || '')
      .trim()
      .split(/\s+/)
      .filter(Boolean);

    let visible = true;
    if (modeTokens.length) {
      visible = modeTokens.includes(mode);
    }
    if (visible && drawTokens.length) {
      visible = mode === 'split-manual' && drawTokens.includes(drawMode);
    }
    node.classList.toggle('mode-hidden', !visible);
  });
}

function updateModePanels() {
  const mode = moduleState.remove.mode;
  const autoWrap = document.getElementById('bg-auto-controls');
  const manualWrap = document.getElementById('bg-manual-controls');
  const aiWrap = document.getElementById('bg-ai-controls');
  const splitWrap = document.getElementById('bg-split-controls');
  const modePills = document.querySelectorAll('.bg-mode-pill');
  const overlay = document.getElementById('bg-overlay-canvas');
  const processCurrentBtn = document.getElementById('bg-process-current');
  const processAllBtn = document.getElementById('bg-process-all');
  const resetBtn = document.getElementById('bg-reset-current');
  const dlCurrentBtn = document.getElementById('bg-download-current');
  const dlAllBtn = document.getElementById('bg-download-all');
  const aiRequestLabel = document.querySelector('label[for="bg-ai-request-json"]');
  const aiResponseLabel = document.querySelector('label[for="bg-ai-response-json"]');
  const aiApplyBtn = document.getElementById('bg-ai-apply-json');
  const aiResponseArea = document.getElementById('bg-ai-response-json');

  const isSmartMode = mode === 'split-smart';
  const isAiMode = mode === 'split-ai';
  const isSplitMode = isSmartMode;
  const isLineSplitMode = mode === 'split-manual' && moduleState.remove.split.drawMode === 'line';
  const isObjectSplitMode = mode === 'split-manual' && moduleState.remove.split.drawMode === 'object';

  if (mode !== 'split-manual') {
    moduleState.remove.split.drawing = false;
    moduleState.remove.split.startPoint = null;
    moduleState.remove.split.tempRect = null;
    moduleState.remove.split.tempLine = null;
    moduleState.remove.split.objectPicking = false;
    moduleState.remove.split.interaction = null;
    moduleState.remove.split.interactionHit = null;
    moduleState.remove.split.selectedRectIndex = -1;
    moduleState.remove.split.selectedLineIndex = -1;
    moduleState.remove.split.selectedLineType = null;
  }

  modePills.forEach((pill) => {
    pill.classList.toggle('active', pill.dataset.mode === mode);
  });

  const modeSelect = document.getElementById('bg-mode-select');
  if (modeSelect && modeSelect.value !== mode) {
    modeSelect.value = mode;
  }

  updateModeConditionalVisibility(mode);

  if (autoWrap) autoWrap.style.display = 'none';
  if (manualWrap) manualWrap.style.display = 'none';
  if (aiWrap) aiWrap.style.display = isAiMode ? 'block' : 'none';
  if (splitWrap) splitWrap.style.display = isSmartMode ? 'block' : 'none';

  if (overlay) {
    overlay.style.pointerEvents = 'none';
    overlay.style.touchAction = 'auto';
    overlay.style.cursor = 'default';
  }

  const splitClearBtn = document.getElementById('bg-split-clear-rects');
  if (splitClearBtn) {
    splitClearBtn.textContent = '清空智慧結果';
  }

  if (processCurrentBtn) {
    if (isAiMode) {
      processCurrentBtn.textContent = '產生目前圖片 JSON';
    } else {
      processCurrentBtn.textContent = '智慧切割目前圖片';
    }
  }
  if (processAllBtn) {
    if (isAiMode) {
      processAllBtn.textContent = '產生批量 JSON';
    } else {
      processAllBtn.textContent = '智慧批量切割';
    }
  }

  if (resetBtn) {
    resetBtn.textContent = isSmartMode ? '清空智慧結果' : '重置目前狀態';
  }
  if (dlCurrentBtn) {
    dlCurrentBtn.textContent = isSmartMode ? '下載目前切割（ZIP）' : '下載目前 PNG';
  }
  if (dlAllBtn) {
    dlAllBtn.textContent = isSmartMode ? '下載全部切割（ZIP）' : '批量下載全部';
  }

  if (aiRequestLabel) {
    aiRequestLabel.textContent = '送外部 AI 的切割 JSON';
  }
  if (aiResponseLabel) {
    aiResponseLabel.textContent = '貼回外部 AI 切割結果 JSON';
  }
  if (aiApplyBtn) {
    aiApplyBtn.textContent = '套用 AI 切割結果';
  }
  if (aiResponseArea) {
    aiResponseArea.placeholder = '支援 results[].boxes / polygons / bbox（座標需對應原圖）';
  }

  const splitNote = document.getElementById('bg-split-mode-note');
  if (splitNote) {
    splitNote.textContent = '智慧模式：自動分離物件、優先判斷九宮格留白線，輸出主體置中正方形。';
  }
}

async function addRemoveFiles(files, options = {}) {
  return addRemoveFilesWithOptions(files, {
    silent: false,
    ...(options || {})
  });
}

async function addRemoveFilesWithOptions(files, options = {}) {
  const { silent = false } = options;
  const imageFiles = files.filter((file) => isLikelyImageFile(file));
  if (!imageFiles.length) {
    if (!silent) showToast('請選擇圖片檔案', 'warning');
    return;
  }

  const existingKeys = new Set(
    moduleState.remove.jobs.map((job) => `${job.fileName}::${job.sourceSize}`)
  );

  const failed = [];
  let addedCount = 0;
  for (const file of imageFiles) {
    const key = `${file.name}::${file.size}`;
    if (existingKeys.has(key)) {
      continue;
    }

    try {
      const job = await buildRemoveJob(file);
      moduleState.remove.jobs.push(job);
      existingKeys.add(key);
      if (!moduleState.remove.activeJobId) {
        moduleState.remove.activeJobId = job.id;
      }
      addedCount++;
    } catch (error) {
      console.error('載入圖片失敗:', error);
      failed.push(`${file.name}${error?.message ? `（${error.message}）` : ''}`);
    }
  }

  renderJobsList();
  renderActiveJobPreview();
  if (moduleState.remove.mode === 'auto') {
    scheduleAutoPreviewForActiveJob(true);
  } else if (moduleState.remove.mode === 'split-smart') {
    scheduleSmartSplitPreviewForActiveJob(true);
  }

  if (silent) return;

  if (failed.length) {
    showToast(`已加入 ${addedCount} 張，失敗 ${failed.length} 張`, 'warning');
    return;
  }
  if (addedCount) {
    showToast(`已加入 ${addedCount} 張圖片`, 'success');
  } else if (!failed.length) {
    showToast('全部圖片已存在於清單', 'warning');
  }
}

async function buildRemoveJob(file) {
  const normalized = await normalizeImageFileForBrowser(file);
  const workFile = normalized.file;
  const { image, dataUrl, width, height } = await loadImageForJob(workFile);
  const size = width * height;
  const id = `bg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  return {
    id,
    fileName: file.name,
    mimeType: workFile.type || file.type || 'image/png',
    sourceSize: file.size,
    width,
    height,
    imageDataUrl: dataUrl,
    image,
    mask: new Uint8ClampedArray(size).fill(255),
    sourceRgba: null,
    status: 'ready',
    statusLabel: '待處理',
    dirty: false,
    resultBlob: null,
    resultUrl: null,
    previewUrl: null,
    splitRects: [],
    splitLines: { vertical: [], horizontal: [] },
    splitOutputs: [],
    splitRectSource: 'none'
  };
}

async function loadImageForJob(file) {
  try {
    const decoded = await decodeImageFile(file);
    const width = decoded.width;
    const height = decoded.height;
    const source = decoded.source;

    if (source instanceof HTMLImageElement && source.src) {
      return {
        image: source,
        width,
        height,
        dataUrl: source.src
      };
    }

    const sourceDataUrl = await rasterizeImageSourceToDataUrl(source, width, height);
    const image = await loadImageFromDataUrl(sourceDataUrl);
    if (typeof source.close === 'function') {
      source.close();
    }
    return {
      image,
      width,
      height,
      dataUrl: sourceDataUrl,
    };
  } catch (error) {
    console.warn('decodeImageFile 失敗，嘗試 fallback', error);
    try {
      const fallbackDataUrl = await fileToDataUrl(file);
      const image = await loadImageFromDataUrl(fallbackDataUrl);
      return {
        image,
        width: image.width,
        height: image.height,
        dataUrl: fallbackDataUrl
      };
    } catch (dataUrlError) {
      const objectUrl = URL.createObjectURL(file);
      try {
        const objectImage = await loadImageFromDataUrl(objectUrl);
        const width = objectImage.naturalWidth || objectImage.width || 1;
        const height = objectImage.naturalHeight || objectImage.height || 1;
        const sourceDataUrl = await rasterizeImageSourceToDataUrl(objectImage, width, height);
        const image = await loadImageFromDataUrl(sourceDataUrl);
        return {
          image,
          width,
          height,
          dataUrl: sourceDataUrl
        };
      } catch (objectError) {
        throw new Error(`圖片解碼失敗（${(objectError?.message || dataUrlError?.message || error?.message || 'unknown')}）`);
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    }
  }
}

async function rasterizeImageSourceToDataUrl(source, width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('rasterize 失敗');
  ctx.drawImage(source, 0, 0, width, height);
  return canvas.toDataURL('image/png');
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function loadImageFromDataUrl(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('圖片解碼失敗'));
    img.src = dataUrl;
  });
}

function getJobById(id) {
  return moduleState.remove.jobs.find((job) => job.id === id) || null;
}

function getActiveJob() {
  return getJobById(moduleState.remove.activeJobId);
}

function setActiveJob(jobId) {
  if (!getJobById(jobId)) return;
  moduleState.remove.activeJobId = jobId;
  renderJobsList();
  renderActiveJobPreview();
  if (moduleState.remove.mode === 'auto') {
    scheduleAutoPreviewForActiveJob(true);
  } else if (moduleState.remove.mode === 'split-smart') {
    scheduleSmartSplitPreviewForActiveJob(true);
  }
}

function removeJobById(jobId) {
  const idx = moduleState.remove.jobs.findIndex((job) => job.id === jobId);
  if (idx < 0) return;

  const [removed] = moduleState.remove.jobs.splice(idx, 1);
  if (removed?.image?.close) {
    removed.image.close();
  }
  if (removed.resultUrl) revokeRemoveObjectUrl(removed.resultUrl);
  clearSplitOutputs(removed);

  if (moduleState.remove.activeJobId === jobId) {
    moduleState.remove.activeJobId = moduleState.remove.jobs[0]?.id || null;
  }

  renderJobsList();
  renderActiveJobPreview();
}

function clearAllRemoveJobs() {
  moduleState.remove.jobs.forEach((job) => {
    if (job?.image?.close) {
      job.image.close();
    }
    if (job.resultUrl) revokeRemoveObjectUrl(job.resultUrl);
    clearSplitOutputs(job);
  });
  moduleState.remove.jobs = [];
  moduleState.remove.activeJobId = null;
  renderJobsList();
  renderActiveJobPreview();
}

function clearSplitOutputs(job) {
  if (!job || !Array.isArray(job.splitOutputs)) return;
  job.splitOutputs.forEach((item) => {
    if (item?.url) revokeRemoveObjectUrl(item.url);
  });
  job.splitOutputs = [];
}

function renderJobsList() {
  const list = document.getElementById('bg-jobs-list');
  const empty = document.getElementById('bg-jobs-empty');
  const count = document.getElementById('bg-job-count');
  if (!list || !empty || !count) return;

  const jobs = moduleState.remove.jobs;
  count.textContent = `${jobs.length} 張`;
  empty.style.display = jobs.length ? 'none' : 'block';
  list.style.display = jobs.length ? 'flex' : 'none';

  if (!jobs.length) {
    list.innerHTML = '';
    return;
  }

  list.innerHTML = jobs.map((job) => {
    const activeClass = job.id === moduleState.remove.activeJobId ? 'active' : '';
    const statusClass = job.status || 'ready';
    return `
      <div class="bg-job-item ${activeClass}" data-id="${job.id}">
        <div class="bg-job-title">${escapeHtml(job.fileName)}</div>
        <div class="bg-job-meta">
          <span>${job.width}×${job.height}</span>
          <span>${formatFileSize(job.sourceSize)}</span>
        </div>
        <div class="bg-job-meta">
          <span class="bg-job-status ${statusClass}">${escapeHtml(job.statusLabel)}</span>
          <button class="bg-job-remove" data-action="remove" data-id="${job.id}" title="移除">刪除</button>
        </div>
      </div>
    `;
  }).join('');
}

function escapeHtml(text) {
  return String(text || '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function renderActiveJobPreview() {
  const empty = document.getElementById('bg-preview-empty');
  const content = document.getElementById('bg-preview-content');
  const meta = document.getElementById('bg-preview-meta');
  const originalInfo = document.getElementById('bg-original-info');
  const resultInfo = document.getElementById('bg-result-info');
  const resultImage = document.getElementById('bg-result-image');
  if (!empty || !content || !meta || !originalInfo || !resultInfo || !resultImage) return;

  const job = getActiveJob();
  const mode = moduleState.remove.mode;
  const isSplitMode = mode.startsWith('split');
  if (!job) {
    empty.style.display = 'block';
    content.style.display = 'none';
    clearCanvas('bg-original-canvas');
    clearCanvas('bg-overlay-canvas');
    renderSplitResults(null);
    return;
  }

  empty.style.display = 'none';
  content.style.display = 'block';

  meta.textContent = `檔名：${job.fileName} ｜ 尺寸：${job.width}×${job.height} ｜ 狀態：${job.statusLabel}`;
  originalInfo.textContent = `${job.width} × ${job.height} px`;

  if (isSplitMode) {
    if (job.splitOutputs && job.splitOutputs.length > 0) {
      resultImage.src = job.splitOutputs[0].url;
      resultInfo.textContent = `切割完成，共 ${job.splitOutputs.length} 張`;
    } else {
      resultImage.src = job.imageDataUrl;
      resultInfo.textContent = `切割預覽（尚未輸出）`;
    }
  } else {
    if (job.resultUrl && !job.dirty) {
      resultImage.src = job.resultUrl;
      resultInfo.textContent = `完成輸出（PNG）`;
    } else {
      const previewCanvas = buildMaskedCanvas(job, 860);
      job.previewUrl = previewCanvas.toDataURL('image/png');
      resultImage.src = job.previewUrl;
      resultInfo.textContent = job.dirty ? '預覽（未輸出成檔）' : '預覽';
    }
  }

  drawEditableCanvas(job);
  renderSplitResults(job);
}

function renderSplitResults(job) {
  const wrap = document.getElementById('bg-split-results-wrap');
  const grid = document.getElementById('bg-split-results-grid');
  if (!wrap || !grid) return;

  const isSplitMode = moduleState.remove.mode.startsWith('split');
  if (!isSplitMode || !job) {
    wrap.style.display = 'none';
    grid.innerHTML = '';
    return;
  }

  wrap.style.display = 'block';

  const outputs = Array.isArray(job.splitOutputs) ? job.splitOutputs : [];
  if (!outputs.length) {
    grid.innerHTML = `<div class="empty-tip" style="grid-column:1/-1;">尚未切割，請先按「切割目前圖片」或「批量切割全部」。</div>`;
    return;
  }

  const named = collectSplitDownloadItems(outputs, getSplitCustomNameList()).items;
  grid.innerHTML = named.map((item, idx) => `
    <div class="split-result-card">
      <img src="${item.url}" alt="切割 ${idx + 1}">
      <div class="split-result-meta">#${idx + 1} ｜ ${item.width}×${item.height}<br>${escapeHtml(item.name)}</div>
      <a class="btn btn-secondary" href="${item.url}" download="${item.name}" style="text-align:center;">下載</a>
    </div>
  `).join('');
}

function getSplitCustomNameList() {
  const enabled = !!document.getElementById('bg-split-use-custom-names')?.checked;
  if (!enabled) return [];
  const raw = document.getElementById('bg-split-custom-names')?.value || '';
  return raw
    .split(/\r?\n/)
    .map((line) => sanitizeCustomFileNameBase(line))
    .filter(Boolean);
}

function sanitizeCustomFileNameBase(name) {
  const text = String(name || '')
    .trim()
    .replace(/\.[^./\\]+$/, '')
    .replace(/[\\/:*?"<>|]+/g, '_')
    .replace(/\s+/g, ' ');
  return text.replace(/^\.+/, '').trim();
}

function collectSplitDownloadItems(outputs, customNames = [], startIndex = 0, usedNames = null) {
  const safeOutputs = Array.isArray(outputs) ? outputs : [];
  const names = Array.isArray(customNames) ? customNames : [];
  const used = usedNames || new Set();
  const items = [];
  let cursor = startIndex;

  safeOutputs.forEach((output) => {
    const customBase = names[cursor];
    const ext = getFileExt(output.name) || 'png';
    const desired = customBase ? `${customBase}.${ext}` : output.name;
    const name = makeUniqueFileName(desired, used);
    items.push({
      ...output,
      name
    });
    cursor++;
  });

  return {
    items,
    nextIndex: cursor,
    usedNames: used
  };
}

function clearCanvas(id) {
  const canvas = document.getElementById(id);
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
}

function drawEditableCanvas(job) {
  const baseCanvas = document.getElementById('bg-original-canvas');
  const overlayCanvas = document.getElementById('bg-overlay-canvas');
  if (!baseCanvas || !overlayCanvas) return;

  const maxWidth = 860;
  const maxHeight = 520;
  const scale = Math.min(1, maxWidth / job.width, maxHeight / job.height);
  const drawW = Math.max(1, Math.round(job.width * scale));
  const drawH = Math.max(1, Math.round(job.height * scale));

  baseCanvas.width = drawW;
  baseCanvas.height = drawH;
  overlayCanvas.width = drawW;
  overlayCanvas.height = drawH;

  const stack = baseCanvas.closest('.canvas-stack');
  if (stack) {
    stack.style.minHeight = `${Math.max(180, drawH)}px`;
  }

  const baseCtx = baseCanvas.getContext('2d');
  if (!baseCtx) return;
  baseCtx.clearRect(0, 0, drawW, drawH);
  baseCtx.drawImage(job.image, 0, 0, drawW, drawH);

  moduleState.remove.manual.display = {
    drawW,
    drawH,
    scaleX: job.width / drawW,
    scaleY: job.height / drawH
  };

  drawMaskOverlay(job);
}

function drawMaskOverlay(job) {
  const overlayCanvas = document.getElementById('bg-overlay-canvas');
  if (!overlayCanvas) return;
  const ctx = overlayCanvas.getContext('2d');
  if (!ctx) return;

  const mode = moduleState.remove.mode;
  ctx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);
  overlayCanvas.style.pointerEvents = (mode === 'manual' || mode === 'split-manual') ? 'auto' : 'none';
  if (!job) return;

  if (mode.startsWith('split')) {
    drawSplitOverlay(job, ctx, overlayCanvas.width, overlayCanvas.height);
    return;
  }
  if (mode !== 'manual') return;

  const drawW = overlayCanvas.width;
  const drawH = overlayCanvas.height;
  const srcW = job.width;
  const srcH = job.height;
  const mask = job.mask;
  const imageData = ctx.createImageData(drawW, drawH);
  const data = imageData.data;

  for (let y = 0; y < drawH; y++) {
    const sy = Math.min(srcH - 1, Math.floor((y / drawH) * srcH));
    for (let x = 0; x < drawW; x++) {
      const sx = Math.min(srcW - 1, Math.floor((x / drawW) * srcW));
      const srcIdx = sy * srcW + sx;
      const removed = 255 - mask[srcIdx];
      if (removed <= 0) continue;
      const idx = (y * drawW + x) * 4;
      data[idx] = 255;
      data[idx + 1] = 50;
      data[idx + 2] = 50;
      data[idx + 3] = Math.min(180, Math.round(removed * 0.55));
    }
  }

  ctx.putImageData(imageData, 0, 0);
}

function drawSplitOverlay(job, ctx, drawW, drawH) {
  const sx = drawW / job.width;
  const sy = drawH / job.height;
  const rects = Array.isArray(job.splitRects) ? job.splitRects : [];
  const lines = job.splitLines || { vertical: [], horizontal: [] };
  const splitState = moduleState.remove.split;
  const selectedIndex = splitState.selectedRectIndex;
  const selectedLine = splitState.selectedLineType && splitState.selectedLineIndex >= 0
    ? { type: splitState.selectedLineType, index: splitState.selectedLineIndex }
    : null;
  const canvasRect = ctx.canvas.getBoundingClientRect();
  const screenToCanvasX = canvasRect.width > 0 ? drawW / canvasRect.width : 1;
  const screenToCanvasY = canvasRect.height > 0 ? drawH / canvasRect.height : 1;
  const screenToCanvas = Math.max(1, (screenToCanvasX + screenToCanvasY) / 2);
  const handleSize = Math.max(6, Math.min(18, Math.round(8 * screenToCanvas)));
  const isLineMode = moduleState.remove.split.drawMode === 'line';
  const tmpLine = splitState.tempLine;

  ctx.save();
  ctx.lineWidth = 2;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = '12px sans-serif';

  if (moduleState.remove.split.centerSnap) {
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.65)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(drawW / 2, 0);
    ctx.lineTo(drawW / 2, drawH);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, drawH / 2);
    ctx.lineTo(drawW, drawH / 2);
    ctx.stroke();
    ctx.restore();
  }

  if (!isLineMode) {
    rects.forEach((r, index) => {
      const x = r.x * sx;
      const y = r.y * sy;
      const w = r.w * sx;
      const h = r.h * sy;
      const isActive = index === selectedIndex;
      ctx.strokeStyle = isActive ? 'rgba(16, 185, 129, 0.98)' : 'rgba(22, 163, 74, 0.95)';
      ctx.fillStyle = isActive ? 'rgba(16, 185, 129, 0.12)' : 'rgba(22, 163, 74, 0.14)';

      ctx.fillRect(x, y, w, h);
      ctx.strokeRect(x, y, w, h);
      ctx.fillStyle = isActive ? 'rgba(16, 185, 129, 0.95)' : 'rgba(22, 163, 74, 0.95)';
      ctx.fillText(String(index + 1), x + 6, y + 6);
      if (isActive) {
        drawSplitRectHandles(ctx, x, y, w, h, handleSize);
      }
    });
  } else {
    const xList = (lines.vertical || [])
      .map((x) => clamp(Math.round(x), 0, job.width))
      .filter((x) => x > 0 && x < job.width)
      .sort((a, b) => a - b);
    const yList = (lines.horizontal || [])
      .map((y) => clamp(Math.round(y), 0, job.height))
      .filter((y) => y > 0 && y < job.height)
      .sort((a, b) => a - b);

    xList.forEach((xPos, index) => {
      const x = xPos * sx;
      const isActive = selectedLine?.type === 'vertical' && index === selectedLine.index;
      ctx.strokeStyle = isActive ? 'rgba(16, 185, 129, 0.98)' : 'rgba(59, 130, 246, 0.95)';
      ctx.fillStyle = isActive ? 'rgba(16, 185, 129, 0.95)' : 'rgba(59, 130, 246, 0.95)';
      ctx.setLineDash([8, 4]);
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, drawH);
      ctx.stroke();
      ctx.fillText(`V${index + 1}`, x + 4, 6);
      if (isActive) {
        drawSplitLineHandle(ctx, x, 0, 'vertical', handleSize);
        drawSplitLineHandle(ctx, x, drawH, 'vertical', handleSize);
      }
    });

    yList.forEach((yPos, index) => {
      const y = yPos * sy;
      const isActive = selectedLine?.type === 'horizontal' && index === selectedLine.index;
      ctx.strokeStyle = isActive ? 'rgba(16, 185, 129, 0.98)' : 'rgba(59, 130, 246, 0.95)';
      ctx.fillStyle = isActive ? 'rgba(16, 185, 129, 0.95)' : 'rgba(59, 130, 246, 0.95)';
      ctx.setLineDash([8, 4]);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(drawW, y);
      ctx.stroke();
      ctx.fillText(`H${index + 1}`, 6, y + 4);
      if (isActive) {
        drawSplitLineHandle(ctx, 0, y, 'horizontal', handleSize);
        drawSplitLineHandle(ctx, drawW, y, 'horizontal', handleSize);
      }
    });
    ctx.setLineDash([]);
  }

  if (tmpLine) {
    const isVertical = tmpLine.type === 'vertical';
    const lineX = isVertical ? clamp(Math.round(tmpLine.x), 0, job.width) * sx : 0;
    const lineY = !isVertical ? clamp(Math.round(tmpLine.y), 0, job.height) * sy : 0;
    const isActive = true;
    ctx.strokeStyle = 'rgba(249, 115, 22, 0.95)';
    ctx.fillStyle = 'rgba(249, 115, 22, 0.95)';
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    if (isVertical) {
      ctx.moveTo(lineX, 0);
      ctx.lineTo(lineX, drawH);
      ctx.stroke();
      ctx.fillText('預覽', lineX + 4, 6);
      drawSplitLineHandle(ctx, lineX, 0, 'vertical', handleSize);
    } else {
      ctx.moveTo(0, lineY);
      ctx.lineTo(drawW, lineY);
      ctx.stroke();
      ctx.fillText('預覽', 6, lineY + 4);
      drawSplitLineHandle(ctx, 0, lineY, 'horizontal', handleSize);
    }
  }

  ctx.restore();
}

function drawSplitLineHandle(ctx, x, y, axis, size) {
  const half = size / 2;
  const px = Math.round(x);
  const py = Math.round(y);
  const yTop = 0;
  const yBottom = Math.max(0, Math.round(ctx.canvas.height - size));
  const xLeft = 0;
  const xRight = Math.max(0, Math.round(ctx.canvas.width - size));

  if (axis === 'vertical') {
    const hx = Math.round(px - half);
    ctx.fillRect(hx, yTop, size, size);
    ctx.fillRect(hx, yBottom, size, size);
    ctx.strokeRect(hx, yTop, size, size);
    ctx.strokeRect(hx, yBottom, size, size);
  } else {
    const hy = Math.round(py - half);
    ctx.fillRect(xLeft, hy, size, size);
    ctx.fillRect(xRight, hy, size, size);
    ctx.strokeRect(xLeft, hy, size, size);
    ctx.strokeRect(xRight, hy, size, size);
  }

  ctx.strokeStyle = 'rgba(255,255,255,0.8)';
  if (axis === 'vertical') {
    ctx.strokeRect(Math.round(px - half), yTop, size, size);
    ctx.strokeRect(Math.round(px - half), yBottom, size, size);
  } else {
    ctx.strokeRect(xLeft, Math.round(py - half), size, size);
    ctx.strokeRect(xRight, Math.round(py - half), size, size);
  }
}

function drawSplitRectHandles(ctx, x, y, w, h, size) {
  const cx = x + w / 2;
  const cy = y + h / 2;
  const points = [
    [x, y],
    [x + w, y],
    [x, y + h],
    [x + w, y + h],
    [cx, y],
    [cx, y + h],
    [x, cy],
    [x + w, cy]
  ];

  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = 'rgba(34, 197, 94, 0.95)';
  ctx.lineWidth = 1.5;
  points.forEach(([px, py]) => {
    ctx.fillRect(px - size / 2, py - size / 2, size, size);
    ctx.strokeRect(px - size / 2, py - size / 2, size, size);
  });
  ctx.restore();
}

function setupManualCanvasDrawing() {
  const overlay = document.getElementById('bg-overlay-canvas');
  if (!overlay) return;

  overlay.addEventListener('pointerdown', (e) => {
    const job = getActiveJob();
    if (!job) return;
    const mode = moduleState.remove.mode;

    if (mode === 'manual') {
      moduleState.remove.manual.drawing = true;
      moduleState.remove.manual.lastPoint = getSourcePointFromEvent(e, job);
      overlay.setPointerCapture(e.pointerId);
      paintManualStroke(job, moduleState.remove.manual.lastPoint, moduleState.remove.manual.lastPoint);
      scheduleManualPreview();
      return;
    }

    if (mode === 'split-manual') {
      const p = getSourcePointFromEvent(e, job);
      const splitState = moduleState.remove.split;
      const inLineMode = splitState.drawMode === 'line';
      const inObjectMode = splitState.drawMode === 'object';

      if (!inLineMode) {
        const rawHit = getSplitRectHitInfo(job, p);
        const canMoveSelectedRectInObjectMode = inObjectMode
          && rawHit?.type === 'move'
          && rawHit.rectIndex === splitState.selectedRectIndex;
        const hit = (inObjectMode && rawHit?.type === 'move' && !canMoveSelectedRectInObjectMode)
          ? null
          : rawHit;
        if (hit) {
          splitState.interaction = {
            type: hit.type,
            rectIndex: hit.rectIndex,
            startPoint: p,
            startRect: { ...(job.splitRects[hit.rectIndex] || {}) }
          };
          splitState.interactionHit = hit;
          splitState.selectedRectIndex = hit.rectIndex;
          splitState.selectedLineType = null;
          splitState.selectedLineIndex = -1;
          overlay.setPointerCapture(e.pointerId);
        } else if (inObjectMode) {
          splitState.interaction = null;
          splitState.interactionHit = null;
          splitState.selectedRectIndex = -1;
          splitState.selectedLineType = null;
          splitState.selectedLineIndex = -1;
          detectSplitObjectAtPoint(job, p);
          return;
        } else {
          splitState.interaction = null;
          splitState.interactionHit = null;
          splitState.drawing = true;
          splitState.startPoint = p;
          splitState.tempRect = { x: p.x, y: p.y, w: 0, h: 0 };
          splitState.selectedRectIndex = -1;
          splitState.selectedLineType = null;
          splitState.selectedLineIndex = -1;
          overlay.setPointerCapture(e.pointerId);
        }
      } else {
        const hit = getSplitLineHitInfo(job, p);
        if (hit) {
          splitState.interaction = {
            type: 'line-move',
            lineType: hit.lineType,
            lineIndex: hit.lineIndex,
            startPoint: p
          };
          splitState.interactionHit = hit;
          splitState.selectedLineType = hit.lineType;
          splitState.selectedLineIndex = hit.lineIndex;
          splitState.selectedRectIndex = -1;
        } else {
          splitState.interaction = null;
          splitState.interactionHit = null;
          splitState.drawing = true;
          splitState.startPoint = p;
          splitState.tempLine = { x: p.x, y: p.y, type: null };
          splitState.selectedLineType = null;
          splitState.selectedLineIndex = -1;
          overlay.setPointerCapture(e.pointerId);
        }
        overlay.setPointerCapture(e.pointerId);
      }
      drawMaskOverlay(job);
    }
  });

  overlay.addEventListener('pointermove', (e) => {
    const job = getActiveJob();
    if (!job) return;
    const mode = moduleState.remove.mode;

    if (mode === 'manual') {
      if (!moduleState.remove.manual.drawing) return;
      const point = getSourcePointFromEvent(e, job);
      paintManualStroke(job, moduleState.remove.manual.lastPoint, point);
      moduleState.remove.manual.lastPoint = point;
      scheduleManualPreview();
      return;
    }

    if (mode === 'split-manual') {
      const point = getSourcePointFromEvent(e, job);
      const splitState = moduleState.remove.split;
      const inLineMode = splitState.drawMode === 'line';
      const inObjectMode = splitState.drawMode === 'object';
      const splitLines = normalizeSplitLines(job.splitLines, job.width, job.height);
      job.splitLines = splitLines;

      if (!inLineMode) {
        if (!inObjectMode && splitState.drawing && splitState.startPoint) {
          splitState.tempRect = rectFromTwoPoints(splitState.startPoint, point);
        } else if (splitState.interaction) {
          updateSplitInteraction(splitState, point, job.width, job.height, job.splitRects);
          renderJobsList();
        } else {
          const hit = getSplitRectHitInfo(job, point);
          splitState.interactionHit = hit;
          applySplitCursor(overlay, hit);
        }
      } else {
        if (splitState.drawing && splitState.startPoint) {
          const dx = point.x - splitState.startPoint.x;
          const dy = point.y - splitState.startPoint.y;
          const lineType = resolveLineModeFromDelta(dx, dy, splitState.tempLine?.type || 'vertical');
          splitState.tempLine = {
            type: lineType,
            x: lineType === 'vertical' ? clamp(Math.round(point.x), 0, job.width) : clamp(Math.round(splitState.startPoint.x), 0, job.width),
            y: lineType === 'horizontal' ? clamp(Math.round(point.y), 0, job.height) : clamp(Math.round(splitState.startPoint.y), 0, job.height)
          };
        } else if (splitState.interaction) {
          updateSplitLineInteraction(splitState, point, splitLines, job);
          renderJobsList();
        } else {
          const hit = getSplitLineHitInfo(job, point);
          splitState.interactionHit = hit;
          applySplitCursor(overlay, hit);
        }
      }
      drawMaskOverlay(job);
      return;
    }
  });

  const endDrawing = (event) => {
    if (event && typeof event.pointerId === 'number' && overlay.hasPointerCapture(event.pointerId)) {
      overlay.releasePointerCapture(event.pointerId);
    }
    const job = getActiveJob();
    if (!job) return;
    const mode = moduleState.remove.mode;

    if (mode === 'manual' && moduleState.remove.manual.drawing) {
      moduleState.remove.manual.drawing = false;
      moduleState.remove.manual.lastPoint = null;
      scheduleManualPreview(true);
      return;
    }

    if (mode === 'split-manual' && moduleState.remove.split.drawing) {
      moduleState.remove.split.drawing = false;
      const splitState = moduleState.remove.split;
      const inLineMode = splitState.drawMode === 'line';
      const inObjectMode = splitState.drawMode === 'object';
      if (!inLineMode) {
        const rect = splitState.tempRect;
        if (!inObjectMode && rect && rect.w >= 4 && rect.h >= 4) {
          if (!Array.isArray(job.splitRects)) job.splitRects = [];
          const snappedRect = snapRectToIntBounds(rect, job.width, job.height, splitState.snapToPixel);
          job.splitRects.push(snapRectCenterIfNeeded(snappedRect, job.width, job.height, splitState.centerSnap));
          job.splitRectSource = 'manual';
          splitState.selectedRectIndex = job.splitRects.length - 1;
          splitState.selectedLineType = null;
          splitState.selectedLineIndex = -1;
          job.status = 'edited';
          job.statusLabel = `手動切割框 ${job.splitRects.length}`;
        }
      } else {
        const rawLine = splitState.tempLine || {};
        const hasLineMovement = splitState.startPoint && (
          Math.abs((rawLine.x || 0) - splitState.startPoint.x) >= 2 ||
          Math.abs((rawLine.y || 0) - splitState.startPoint.y) >= 2
        );
        if (hasLineMovement) {
          const lineType = rawLine.type || resolveLineModeFromDelta(
            rawLine.x - splitState.startPoint.x,
            rawLine.y - splitState.startPoint.y,
            splitState.selectedLineType || 'vertical'
          );
          if (lineType === 'vertical') {
            addSplitLine(job, 'vertical', rawLine.x, job.width);
          } else {
            addSplitLine(job, 'horizontal', rawLine.y, job.height);
          }
        }
      }
      splitState.tempRect = null;
      splitState.tempLine = null;
      splitState.startPoint = null;
      moduleState.remove.split.interactionHit = null;
      moduleState.remove.split.interaction = null;
      drawMaskOverlay(job);
      renderJobsList();
      renderActiveJobPreview();
      return;
    }

    if (mode === 'split-manual' && moduleState.remove.split.interaction) {
      moduleState.remove.split.interaction = null;
      drawMaskOverlay(job);
      moduleState.remove.split.interactionHit = null;
      renderJobsList();
      renderActiveJobPreview();
      return;
    }
  };
  overlay.addEventListener('pointerup', endDrawing);
  overlay.addEventListener('pointercancel', endDrawing);
  overlay.addEventListener('pointerleave', () => {
    if (moduleState.remove.manual.drawing) {
      scheduleManualPreview();
      endDrawing();
      return;
    }
    if (moduleState.remove.split.drawing || moduleState.remove.split.interaction) {
      endDrawing();
    }
  });
}

function applySplitCursor(overlay, hitInfo) {
  if (!overlay) return;
  if (!hitInfo) {
    if (moduleState.remove.mode === 'split-manual' && moduleState.remove.split.drawMode === 'object') {
      overlay.style.cursor = 'pointer';
    } else {
      overlay.style.cursor = 'crosshair';
    }
    return;
  }

  const cursorMap = {
    move: 'move',
    line: 'move',
    vertical: 'ew-resize',
    horizontal: 'ns-resize',
    'line-move': 'move',
    n: 'ns-resize',
    s: 'ns-resize',
    e: 'ew-resize',
    w: 'ew-resize',
    nw: 'nw-resize',
    ne: 'ne-resize',
    sw: 'sw-resize',
    se: 'se-resize'
  };
  overlay.style.cursor = cursorMap[hitInfo.type] || 'crosshair';
}

function getOverlaySourceScale(job) {
  const overlay = document.getElementById('bg-overlay-canvas');
  if (!overlay || !job) return null;
  const rect = overlay.getBoundingClientRect();
  if (!rect || rect.width <= 0 || rect.height <= 0) return null;
  return {
    rect,
    scaleX: job.width / rect.width,
    scaleY: job.height / rect.height
  };
}

function getHandleToleranceInSourcePixels(screenPx = 10) {
  const activeJob = getActiveJob();
  const overlayScale = getOverlaySourceScale(activeJob);
  if (overlayScale) {
    const scale = (overlayScale.scaleX + overlayScale.scaleY) / 2;
    return Math.max(2, Math.round(screenPx * scale));
  }

  const display = moduleState.remove.manual.display;
  if (!display) return Math.max(2, Math.round(screenPx));
  const scale = (display.scaleX + display.scaleY) / 2;
  return Math.max(2, Math.round(screenPx * scale));
}

function getSplitRectHitInfo(job, point) {
  const rects = Array.isArray(job.splitRects) ? job.splitRects : [];
  if (!rects.length) return null;

  const handle = getHandleToleranceInSourcePixels(10);

  for (let i = rects.length - 1; i >= 0; i--) {
    const r = rects[i];
    const x0 = r.x;
    const y0 = r.y;
    const x1 = r.x + r.w;
    const y1 = r.y + r.h;

    const overLeft = Math.abs(point.x - x0) <= handle;
    const overRight = Math.abs(point.x - x1) <= handle;
    const overTop = Math.abs(point.y - y0) <= handle;
    const overBottom = Math.abs(point.y - y1) <= handle;
    const insideX = point.x > x0 + handle && point.x < x1 - handle;
    const insideY = point.y > y0 + handle && point.y < y1 - handle;

    if (overLeft && overTop) return { rectIndex: i, type: 'nw' };
    if (overRight && overTop) return { rectIndex: i, type: 'ne' };
    if (overLeft && overBottom) return { rectIndex: i, type: 'sw' };
    if (overRight && overBottom) return { rectIndex: i, type: 'se' };
    if (overTop && insideX) return { rectIndex: i, type: 'n' };
    if (overBottom && insideX) return { rectIndex: i, type: 's' };
    if (overLeft && insideY) return { rectIndex: i, type: 'w' };
    if (overRight && insideY) return { rectIndex: i, type: 'e' };
    if (point.x > x0 && point.x < x1 && point.y > y0 && point.y < y1) {
      return { rectIndex: i, type: 'move' };
    }
  }

  return null;
}

function getSplitLineHitInfo(job, point) {
  const lines = normalizeSplitLines(job.splitLines, job.width, job.height);
  if (!lines.vertical.length && !lines.horizontal.length) return null;
  const tol = getHandleToleranceInSourcePixels(14);

  for (let i = 0; i < lines.vertical.length; i++) {
    const x = lines.vertical[i];
    if (Math.abs(point.x - x) <= tol) {
      return { lineType: 'vertical', lineIndex: i, type: 'vertical' };
    }
  }
  for (let i = 0; i < lines.horizontal.length; i++) {
    const y = lines.horizontal[i];
    if (Math.abs(point.y - y) <= tol) {
      return { lineType: 'horizontal', lineIndex: i, type: 'horizontal' };
    }
  }
  return null;
}

function snapRectCenterIfNeeded(rect, maxW, maxH, enabled) {
  if (!enabled) return rect;
  const tolerance = getHandleToleranceInSourcePixels(8);
  const cx = rect.x + (rect.w / 2);
  const cy = rect.y + (rect.h / 2);
  const centerX = maxW / 2;
  const centerY = maxH / 2;
  const next = { ...rect };
  if (Math.abs(cx - centerX) <= tolerance) {
    next.x = Math.round(centerX - (next.w / 2));
  }
  if (Math.abs(cy - centerY) <= tolerance) {
    next.y = Math.round(centerY - (next.h / 2));
  }
  return clampSplitRect(next, maxW, maxH);
}

function updateSplitInteraction(splitState, point, maxW, maxH, rects) {
  if (!splitState.interaction || !splitState.interaction.startRect) return;
  const { rectIndex, type, startPoint, startRect } = splitState.interaction;
  const current = rects?.[rectIndex];
  if (!current) return;

  const dx = point.x - startPoint.x;
  const dy = point.y - startPoint.y;
  const next = {
    x: startRect.x,
    y: startRect.y,
    w: startRect.w,
    h: startRect.h
  };

  if (type === 'move') {
    next.x = startRect.x + dx;
    next.y = startRect.y + dy;
  } else {
    if (type.includes('w')) {
      next.x = startRect.x + dx;
      next.w = startRect.w - dx;
    }
    if (type.includes('e')) {
      next.w = startRect.w + dx;
    }
    if (type.includes('n')) {
      next.y = startRect.y + dy;
      next.h = startRect.h - dy;
    }
    if (type.includes('s')) {
      next.h = startRect.h + dy;
    }
  }

  let snapped = snapRectToIntBounds(next, maxW, maxH, splitState.snapToPixel);
  snapped = snapRectCenterIfNeeded(snapped, maxW, maxH, splitState.centerSnap);
  rects[rectIndex] = snapped;
  const job = getActiveJob();
  if (job) {
    job.splitRectSource = 'manual';
    job.status = 'edited';
    job.statusLabel = `手動切割框 ${rects.length}`;
  }
}

function resolveLineModeFromDelta(dx, dy, fallback = 'vertical') {
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  if (ax <= 2 && ay <= 2) return fallback;
  if (Math.abs(ax - ay) <= 2) return fallback;
  return Math.abs(dx) >= Math.abs(dy) ? 'vertical' : 'horizontal';
}

function updateSplitLineInteraction(splitState, point, splitLines, job) {
  if (!splitState.interaction || splitState.interaction.type !== 'line-move') return;
  const { lineType, lineIndex, startPoint } = splitState.interaction;
  const list = lineType === 'vertical'
    ? splitLines.vertical
    : splitLines.horizontal;

  if (!Array.isArray(list) || lineIndex < 0 || lineIndex >= list.length) return;
  if (!startPoint) return;

  const max = lineType === 'vertical' ? job.width : job.height;
  const delta = lineType === 'vertical'
    ? point.x - startPoint.x
    : point.y - startPoint.y;
  const next = clamp(Math.round(list[lineIndex] + delta), 1, max - 1);
  if (!Number.isFinite(next)) return;

  const merged = list.slice();
  merged[lineIndex] = next;
  const nextList = normalizeSplitLines({
    ...splitLines,
    [lineType]: merged
  }, job.width, job.height)[lineType];

  splitLines[lineType] = nextList;
  job.splitRectSource = 'manual';
  splitState.selectedLineType = lineType;
  const nextLineIndex = nextList.indexOf(next);
  const stableLineIndex = nextLineIndex >= 0 ? nextLineIndex : Math.min(Math.max(0, lineIndex), Math.max(0, nextList.length - 1));
  splitState.selectedLineIndex = stableLineIndex;
  splitState.interaction = {
    ...splitState.interaction,
    lineIndex: stableLineIndex,
    startPoint: point
  };

  job.status = 'edited';
  job.statusLabel = `手動切割線 ${job.splitLines.vertical.length + job.splitLines.horizontal.length}`;
}

function normalizeSplitLines(splitLines, width, height) {
  const inLines = splitLines || {};
  const uniqueSorted = (values, max) => {
    if (!Array.isArray(values)) return [];
    const safeMax = Math.max(1, max - 1);
    const result = values
      .map((item) => Math.round(Number(item)))
      .filter((item) => Number.isFinite(item) && item > 0 && item < max);
    return Array.from(new Set(result)).sort((a, b) => a - b);
  };

  return {
    vertical: uniqueSorted(inLines.vertical, width),
    horizontal: uniqueSorted(inLines.horizontal, height)
  };
}

function addSplitLine(job, lineType, rawValue, max) {
  if (!job.splitLines) {
    job.splitLines = { vertical: [], horizontal: [] };
  }

  const safeMax = Math.max(1, max || 1);
  const value = clamp(Math.round(Number(rawValue) || 0), 1, safeMax - 1);
  if (!Number.isFinite(value) || value <= 0 || value >= safeMax) return;

  const key = lineType === 'vertical' ? 'vertical' : 'horizontal';
  const current = normalizeSplitLines(job.splitLines, job.width, job.height);
  const next = Array.from(new Set([...(current[key] || []), value])).sort((a, b) => a - b);
  if (lineType === 'vertical') {
    job.splitLines.vertical = next;
  } else {
    job.splitLines.horizontal = next;
  }
  job.splitLines = normalizeSplitLines(job.splitLines, job.width, job.height);
  job.splitRectSource = 'manual';

  const state = moduleState.remove.split;
  state.selectedLineType = key;
  state.selectedLineIndex = job.splitLines[key].indexOf(value);
  state.selectedRectIndex = -1;

  job.status = 'edited';
  job.statusLabel = `手動切割線 ${job.splitLines.vertical.length + job.splitLines.horizontal.length}`;
}

function getSourcePointFromEvent(event, job) {
  const overlay = document.getElementById('bg-overlay-canvas');
  if (!overlay || !job) {
    return { x: 0, y: 0 };
  }

  const rect = overlay.getBoundingClientRect();
  if (!rect || rect.width <= 0 || rect.height <= 0) {
    return { x: 0, y: 0 };
  }

  const localX = clamp(event.clientX - rect.left, 0, rect.width);
  const localY = clamp(event.clientY - rect.top, 0, rect.height);
  const scaleX = job.width / rect.width;
  const scaleY = job.height / rect.height;

  return {
    x: clamp(localX * scaleX, 0, job.width),
    y: clamp(localY * scaleY, 0, job.height)
  };
}

async function detectSplitObjectAtPoint(job, point) {
  const split = moduleState.remove.split;
  if (!job || split.objectPicking) return;
  split.objectPicking = true;

  try {
    const foreground = await buildSplitForegroundMap(job);
    if (!foreground) {
      showToast('無法建立物件偵測資料', 'error');
      return;
    }

    const nearest = findNearestForegroundPixel(
      foreground,
      job.width,
      job.height,
      Math.round(point.x),
      Math.round(point.y)
    );
    if (!nearest) {
      showToast('點擊位置附近找不到可保留物件，請改點主體區域', 'warning');
      return;
    }

    const bounds = computeConnectedComponentBounds(
      foreground,
      job.width,
      job.height,
      nearest.y * job.width + nearest.x
    );
    if (!bounds || bounds.count <= 0) {
      showToast('找不到可切割區塊', 'warning');
      return;
    }

    const padding = clamp(Number(split.objectPaddingPx) || 20, 0, 80);
    let rect = {
      x: bounds.minX,
      y: bounds.minY,
      w: Math.max(1, bounds.maxX - bounds.minX + 1),
      h: Math.max(1, bounds.maxY - bounds.minY + 1)
    };
    rect = expandRectWithSeamPad(rect, job.width, job.height, padding);
    rect = snapRectToIntBounds(rect, job.width, job.height, split.snapToPixel);
    rect = snapRectCenterIfNeeded(rect, job.width, job.height, split.centerSnap);

    if (!Array.isArray(job.splitRects)) job.splitRects = [];
    job.splitRects.push(rect);
    clearSplitOutputs(job);
    job.splitRectSource = 'object-manual';

    split.selectedRectIndex = job.splitRects.length - 1;
    split.selectedLineType = null;
    split.selectedLineIndex = -1;
    split.interaction = null;
    split.interactionHit = null;
    split.tempRect = null;
    split.tempLine = null;

    job.status = 'edited';
    job.statusLabel = `點擊框選 ${job.splitRects.length} 區`;
    renderJobsList();
    renderActiveJobPreview();
  } catch (error) {
    console.error('點擊物件框選失敗:', error);
    showToast(`點擊框選失敗：${error.message || 'unknown'}`, 'error');
  } finally {
    split.objectPicking = false;
  }
}

async function detectAllSplitObjectsForActiveJob(options = {}) {
  const job = getActiveJob();
  if (!job) {
    showToast('請先選擇圖片', 'warning');
    return 0;
  }
  return detectAllSplitObjectsInJob(job, options);
}

async function detectAllSplitObjectsInJob(job, options = {}) {
  const { silent = false, render = true } = options;
  const split = moduleState.remove.split;
  if (!job || split.objectPicking) return 0;
  split.objectPicking = true;

  try {
    const foreground = await buildSplitForegroundMap(job);
    if (!foreground) {
      if (!silent) showToast('無法建立物件偵測資料', 'error');
      return 0;
    }

    const minAreaPercent = clamp(Number(split.objectMinAreaPercent) || 0.25, 0.05, 8);
    const minPixels = Math.max(16, Math.round((job.width * job.height) * (minAreaPercent / 100)));
    const rawBoundsList = extractForegroundComponentBounds(foreground, job.width, job.height, minPixels);
    const boundsList = pruneDetectedObjectBounds(rawBoundsList, job.width, job.height, minPixels);
    const mergedBoundsList = mergeFragmentedObjectBounds(boundsList, job.width, job.height);
    const effectiveBoundsList = mergedBoundsList.length ? mergedBoundsList : boundsList;

    if (!effectiveBoundsList.length) {
      if (!silent) showToast('找不到可分離的物件，請降低最小物件面積或透明閾值', 'warning');
      return 0;
    }

    const padding = clamp(Number(split.objectPaddingPx) || 20, 0, 80);
    const rawRects = effectiveBoundsList
      .map((bounds) => ({
        x: bounds.minX,
        y: bounds.minY,
        w: Math.max(1, bounds.maxX - bounds.minX + 1),
        h: Math.max(1, bounds.maxY - bounds.minY + 1),
        cx: (bounds.minX + bounds.maxX) / 2,
        cy: (bounds.minY + bounds.maxY) / 2
      }))
      .sort((a, b) => {
        const dy = a.cy - b.cy;
        if (Math.abs(dy) > Math.max(12, job.height * 0.015)) return dy;
        return a.cx - b.cx;
      });

    const refinedRects = refineSmartSplitRects(rawRects, foreground, job.width, job.height);
    const sourceRects = refinedRects.length ? refinedRects : rawRects;
    const rects = sourceRects
      .map((raw) => ({
        ...raw,
        cx: raw.x + (raw.w / 2),
        cy: raw.y + (raw.h / 2)
      }))
      .sort((a, b) => {
        const dy = a.cy - b.cy;
        if (Math.abs(dy) > Math.max(12, job.height * 0.015)) return dy;
        return a.cx - b.cx;
      })
      .map((raw) => {
        let rect = expandRectWithSeamPad(raw, job.width, job.height, padding);
        rect = snapRectToIntBounds(rect, job.width, job.height, split.snapToPixel);
        rect = snapRectCenterIfNeeded(rect, job.width, job.height, split.centerSnap);
        return rect;
      });

    if (!rects.length) {
      if (!silent) showToast('沒有可分離輸出的物件', 'warning');
      return 0;
    }

    const maxSmartObjects = 28;
    if (rects.length > maxSmartObjects) {
      if (!silent) showToast('偵測到過多碎片，已改用智慧整體切割', 'warning');
      return 0;
    }
    if (isLikelyNoiseRectSet(rects, job.width, job.height)) {
      if (!silent) showToast('偵測結果偏向背景碎片，已改用智慧整體切割', 'warning');
      return 0;
    }

    job.splitRects = rects;
    job.splitLines = { vertical: [], horizontal: [] };
    clearSplitOutputs(job);
    job.splitRectSource = 'object-auto';

    split.selectedRectIndex = rects.length ? 0 : -1;
    split.selectedLineType = null;
    split.selectedLineIndex = -1;
    split.interaction = null;
    split.interactionHit = null;
    split.tempRect = null;
    split.tempLine = null;

    job.status = 'edited';
    job.statusLabel = `物件分離 ${rects.length} 區`;
    if (render) {
      renderJobsList();
      renderActiveJobPreview();
    }
    if (!silent) showToast(`已自動分離 ${rects.length} 個物件`, 'success');
    return rects.length;
  } catch (error) {
    console.error('自動分離全部物件失敗:', error);
    if (!silent) showToast(`自動分離失敗：${error.message || 'unknown'}`, 'error');
    return 0;
  } finally {
    split.objectPicking = false;
  }
}

function extractForegroundComponentBounds(map, width, height, minPixels = 1) {
  const size = width * height;
  if (!map || map.length !== size) return [];

  const visited = new Uint8Array(size);
  const queue = new Int32Array(size);
  const minCount = Math.max(1, Math.round(minPixels || 1));
  const out = [];

  for (let start = 0; start < size; start++) {
    if (!map[start] || visited[start]) continue;

    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    visited[start] = 1;

    let minX = width - 1;
    let minY = height - 1;
    let maxX = 0;
    let maxY = 0;
    let count = 0;

    while (head < tail) {
      const idx = queue[head++];
      const x = idx % width;
      const y = Math.floor(idx / width);
      count++;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;

      if (x > 0) {
        const n = idx - 1;
        if (!visited[n] && map[n]) {
          visited[n] = 1;
          queue[tail++] = n;
        }
      }
      if (x + 1 < width) {
        const n = idx + 1;
        if (!visited[n] && map[n]) {
          visited[n] = 1;
          queue[tail++] = n;
        }
      }
      if (y > 0) {
        const n = idx - width;
        if (!visited[n] && map[n]) {
          visited[n] = 1;
          queue[tail++] = n;
        }
      }
      if (y + 1 < height) {
        const n = idx + width;
        if (!visited[n] && map[n]) {
          visited[n] = 1;
          queue[tail++] = n;
        }
      }
    }

    if (count >= minCount) {
      out.push({ minX, minY, maxX, maxY, count });
    }
  }

  return out;
}

function pruneDetectedObjectBounds(boundsList, width, height, minPixels) {
  if (!Array.isArray(boundsList) || !boundsList.length) return [];

  const imageArea = Math.max(1, width * height);
  const minSide = Math.max(1, Math.min(width, height));
  const minDimension = clamp(Math.round(minSide * 0.015), 8, 30);
  const minimumPixels = Math.max(16, Math.round(minPixels || 16));

  const normalized = boundsList
    .map((b) => annotateSplitBoundsMetrics(b))
    .filter((b) => b.count >= minimumPixels && (b.w >= minDimension || b.h >= minDimension));

  const merged = mergeFragmentedObjectBounds(normalized, width, height);
  const base = merged.length
    ? merged
    : (normalized.length ? normalized : boundsList.map((b) => annotateSplitBoundsMetrics(b)));

  const sorted = base.slice().sort((a, b) => b.count - a.count);
  if (!sorted.length) return [];

  const largestCount = sorted[0].count || 1;
  const largestArea = sorted[0].area || 1;
  const countMedian = getArrayMedian(sorted.map((item) => Math.max(1, item.count || 1)));
  const spreadRatio = largestCount / Math.max(1, countMedian);
  const adaptiveCountRatio = spreadRatio >= 8 ? 0.032 : spreadRatio >= 4.5 ? 0.052 : 0.11;
  const adaptiveAreaRatio = spreadRatio >= 8 ? 0.014 : spreadRatio >= 4.5 ? 0.028 : 0.055;
  const relativePixelMin = Math.max(
    minimumPixels,
    Math.round(largestCount * adaptiveCountRatio),
    Math.round(imageArea * 0.00045)
  );
  const relativeAreaMin = Math.max(
    Math.round(largestArea * adaptiveAreaRatio),
    Math.round(imageArea * 0.00065)
  );

  let filtered = sorted.filter((b) => b.count >= relativePixelMin || b.area >= relativeAreaMin);
  if (!filtered.length) {
    filtered = sorted.slice(0, 1);
  }

  const withoutText = filtered.filter((b) => !isLikelyTextComponentBounds(b, width, height, largestCount));
  if (withoutText.length >= 2) {
    filtered = withoutText;
  }

  if (filtered.length <= 3 && sorted.length >= 6) {
    const rescue = sorted.filter((item) => {
      if (filtered.includes(item)) return true;
      if (isLikelyTextComponentBounds(item, width, height, largestCount)) return false;
      const countRatio = item.count / Math.max(1, largestCount);
      const areaRatio = item.area / imageArea;
      return countRatio >= 0.012 && areaRatio >= 0.001;
    });
    if (rescue.length > filtered.length) {
      filtered = rescue;
    }
  }

  const maxCount = 24;
  if (filtered.length > maxCount) {
    filtered = filtered.slice(0, maxCount);
  }

  if (isLikelyNoiseBoundsSet(filtered, width, height, imageArea)) {
    return [];
  }
  return filtered;
}

function mergeFragmentedObjectBounds(boundsList, width, height) {
  if (!Array.isArray(boundsList) || boundsList.length < 2) return Array.isArray(boundsList) ? boundsList : [];

  const minSide = Math.max(1, Math.min(width, height));
  const baseGap = Math.max(6, Math.round(minSide * 0.012));
  const groups = [];

  boundsList
    .map((item) => annotateSplitBoundsMetrics(item))
    .sort((a, b) => b.count - a.count)
    .forEach((item) => {
      let merged = false;
      for (let i = 0; i < groups.length; i++) {
        const group = groups[i];
        const gap = rectGapDistance(
          { x: group.minX, y: group.minY, w: group.w, h: group.h },
          { x: item.minX, y: item.minY, w: item.w, h: item.h }
        );
        const overlapX = axisOverlapRatio(group.minX, group.maxX, item.minX, item.maxX);
        const overlapY = axisOverlapRatio(group.minY, group.maxY, item.minY, item.maxY);
        const smallerArea = Math.min(group.area, item.area);
        const largerArea = Math.max(group.area, item.area);
        const areaRatio = smallerArea / Math.max(1, largerArea);
        const gapLimit = Math.max(
          baseGap,
          Math.round(Math.min(group.w, group.h, item.w, item.h) * 0.22)
        );
        const shouldMerge = (
          gap <= gapLimit &&
          (
            areaRatio <= 0.2 ||
            (
              areaRatio <= 0.35 &&
              gap <= Math.max(4, Math.round(gapLimit * 0.6)) &&
              (overlapX >= 0.6 || overlapY >= 0.6)
            ) ||
            (overlapX >= 0.72 && overlapY >= 0.72)
          )
        );

        if (!shouldMerge) continue;
        groups[i] = annotateSplitBoundsMetrics({
          minX: Math.min(group.minX, item.minX),
          minY: Math.min(group.minY, item.minY),
          maxX: Math.max(group.maxX, item.maxX),
          maxY: Math.max(group.maxY, item.maxY),
          count: (group.count || 0) + (item.count || 0)
        });
        merged = true;
        break;
      }
      if (!merged) {
        groups.push(item);
      }
    });

  return groups
    .map((item) => annotateSplitBoundsMetrics(item))
    .sort((a, b) => b.count - a.count);
}

function annotateSplitBoundsMetrics(bounds) {
  const minX = Number(bounds?.minX) || 0;
  const minY = Number(bounds?.minY) || 0;
  const maxX = Number(bounds?.maxX) || minX;
  const maxY = Number(bounds?.maxY) || minY;
  const count = Math.max(0, Number(bounds?.count) || 0);
  const w = Math.max(1, maxX - minX + 1);
  const h = Math.max(1, maxY - minY + 1);
  const area = Math.max(1, w * h);
  const fillRatio = count / area;
  return {
    ...bounds,
    minX,
    minY,
    maxX,
    maxY,
    count,
    w,
    h,
    area,
    fillRatio
  };
}

function isLikelyTextComponentBounds(bounds, imageW, imageH, largestCount = 1) {
  const h = bounds.h || 0;
  const w = bounds.w || 0;
  const count = bounds.count || 0;
  const fillRatio = Number(bounds.fillRatio) || 0;
  const aspect = w / Math.max(1, h);
  const nearTop = (bounds.minY || 0) <= Math.round(imageH * 0.2);
  const nearBottom = (bounds.maxY || 0) >= imageH - Math.round(imageH * 0.2);
  const tinyHeight = h <= Math.max(14, Math.round(imageH * 0.11));
  const tinyWidth = w <= Math.max(24, Math.round(imageW * 0.2));
  const tinyMass = count <= Math.max(120, Math.round(largestCount * 0.22), Math.round((imageW * imageH) * 0.003));
  const textLikeShape = aspect >= 1.8 || tinyWidth;
  return tinyHeight && tinyMass && fillRatio <= 0.45 && textLikeShape && (nearTop || nearBottom || tinyWidth);
}

function isLikelyNoiseBoundsSet(boundsList, width, height, imageArea = width * height) {
  if (!Array.isArray(boundsList) || !boundsList.length) return true;
  const sorted = boundsList.slice().sort((a, b) => b.count - a.count);
  const totalCountRatio = sorted.reduce((sum, item) => sum + (item.count || 0), 0) / Math.max(1, imageArea);
  const top3Ratio = sorted.slice(0, 3).reduce((sum, item) => sum + (item.count || 0), 0) / Math.max(1, imageArea);
  const largeCount = sorted.filter((item) => {
    const countRatio = (item.count || 0) / Math.max(1, imageArea);
    const areaRatio = (item.area || 0) / Math.max(1, imageArea);
    return countRatio >= 0.015 || areaRatio >= 0.025;
  }).length;
  const tinyCount = sorted.filter((item) => ((item.count || 0) / Math.max(1, imageArea)) <= 0.0035).length;
  const candidateCount = sorted.length;

  if (
    candidateCount >= 6 &&
    candidateCount <= 24 &&
    totalCountRatio >= 0.11 &&
    totalCountRatio <= 0.85 &&
    largeCount >= 2
  ) {
    return false;
  }

  if (largeCount === 0 && tinyCount >= Math.max(3, Math.round(sorted.length * 0.6))) return true;
  if (sorted.length >= 6 && sorted.length <= 12 && top3Ratio < 0.06) return true;
  if (sorted.length >= 8 && totalCountRatio < 0.09) return true;
  return false;
}

function axisOverlapRatio(aMin, aMax, bMin, bMax) {
  const overlap = Math.max(0, Math.min(aMax, bMax) - Math.max(aMin, bMin) + 1);
  const minSpan = Math.max(1, Math.min(aMax - aMin + 1, bMax - bMin + 1));
  return overlap / minSpan;
}

function rectGapDistance(a, b) {
  const left = Math.max(a.x, b.x);
  const right = Math.min(a.x + a.w, b.x + b.w);
  const top = Math.max(a.y, b.y);
  const bottom = Math.min(a.y + a.h, b.y + b.h);
  if (right >= left && bottom >= top) return 0;
  const dx = right < left ? (left - right) : 0;
  const dy = bottom < top ? (top - bottom) : 0;
  return Math.sqrt((dx * dx) + (dy * dy));
}

function collectForegroundComponentsInRect(map, width, height, rect, minPixels = 6, maxComponents = 120) {
  const safe = clampSplitRect(rect, width, height);
  if (!safe.w || !safe.h) return [];

  const rw = safe.w;
  const rh = safe.h;
  const size = rw * rh;
  const visited = new Uint8Array(size);
  const queue = new Int32Array(size);
  const minCount = Math.max(1, Math.round(minPixels || 1));
  const out = [];

  for (let ry = 0; ry < rh; ry++) {
    for (let rx = 0; rx < rw; rx++) {
      const localStart = ry * rw + rx;
      if (visited[localStart]) continue;
      const gx = safe.x + rx;
      const gy = safe.y + ry;
      const globalStart = gy * width + gx;
      if (!map[globalStart]) continue;

      let head = 0;
      let tail = 0;
      queue[tail++] = localStart;
      visited[localStart] = 1;

      let minX = gx;
      let minY = gy;
      let maxX = gx;
      let maxY = gy;
      let count = 0;

      while (head < tail) {
        const localIdx = queue[head++];
        const lx = localIdx % rw;
        const ly = Math.floor(localIdx / rw);
        const x = safe.x + lx;
        const y = safe.y + ly;
        count++;

        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;

        if (lx > 0) {
          const next = localIdx - 1;
          if (!visited[next] && map[y * width + (x - 1)]) {
            visited[next] = 1;
            queue[tail++] = next;
          }
        }
        if (lx + 1 < rw) {
          const next = localIdx + 1;
          if (!visited[next] && map[y * width + (x + 1)]) {
            visited[next] = 1;
            queue[tail++] = next;
          }
        }
        if (ly > 0) {
          const next = localIdx - rw;
          if (!visited[next] && map[(y - 1) * width + x]) {
            visited[next] = 1;
            queue[tail++] = next;
          }
        }
        if (ly + 1 < rh) {
          const next = localIdx + rw;
          if (!visited[next] && map[(y + 1) * width + x]) {
            visited[next] = 1;
            queue[tail++] = next;
          }
        }
      }

      if (count >= minCount) {
        out.push(annotateSplitBoundsMetrics({ minX, minY, maxX, maxY, count }));
        if (out.length >= maxComponents) {
          return out;
        }
      }
    }
  }

  return out;
}

function trimRectSparseEdgesByMap(rect, map, width, height) {
  const safe = clampSplitRect(rect, width, height);
  if (safe.w < 6 || safe.h < 6) return safe;

  const rowCounts = new Int32Array(safe.h);
  const colCounts = new Int32Array(safe.w);
  let foregroundPixels = 0;
  for (let y = 0; y < safe.h; y++) {
    const gy = safe.y + y;
    for (let x = 0; x < safe.w; x++) {
      const gx = safe.x + x;
      if (!map[gy * width + gx]) continue;
      foregroundPixels++;
      rowCounts[y]++;
      colCounts[x]++;
    }
  }
  if (!foregroundPixels) return safe;

  let maxRow = 0;
  let maxCol = 0;
  for (let i = 0; i < rowCounts.length; i++) maxRow = Math.max(maxRow, rowCounts[i]);
  for (let i = 0; i < colCounts.length; i++) maxCol = Math.max(maxCol, colCounts[i]);
  if (!maxRow || !maxCol) return safe;

  const rowThreshold = Math.max(1, Math.round(maxRow * 0.09));
  const colThreshold = Math.max(1, Math.round(maxCol * 0.08));
  const maxTrimY = Math.max(1, Math.round(safe.h * 0.26));
  const maxTrimX = Math.max(1, Math.round(safe.w * 0.22));

  let topTrim = 0;
  while (topTrim < Math.min(maxTrimY, safe.h - 1) && rowCounts[topTrim] < rowThreshold) topTrim++;

  let bottomTrim = 0;
  while (bottomTrim < Math.min(maxTrimY, safe.h - 1) && rowCounts[safe.h - 1 - bottomTrim] < rowThreshold) bottomTrim++;

  let leftTrim = 0;
  while (leftTrim < Math.min(maxTrimX, safe.w - 1) && colCounts[leftTrim] < colThreshold) leftTrim++;

  let rightTrim = 0;
  while (rightTrim < Math.min(maxTrimX, safe.w - 1) && colCounts[safe.w - 1 - rightTrim] < colThreshold) rightTrim++;

  if (!topTrim && !bottomTrim && !leftTrim && !rightTrim) return safe;

  const next = {
    x: safe.x + leftTrim,
    y: safe.y + topTrim,
    w: safe.w - leftTrim - rightTrim,
    h: safe.h - topTrim - bottomTrim
  };

  const minW = Math.max(8, Math.round(safe.w * 0.28));
  const minH = Math.max(8, Math.round(safe.h * 0.35));
  if (next.w < minW || next.h < minH) return safe;
  return clampSplitRect(next, width, height);
}

function refineRectToDominantForeground(rect, map, width, height) {
  const safe = clampSplitRect(rect, width, height);
  if (!safe.w || !safe.h) return safe;

  const minPixels = Math.max(6, Math.round((safe.w * safe.h) * 0.0006));
  const components = collectForegroundComponentsInRect(map, width, height, safe, minPixels, 120);
  if (!components.length) {
    return trimRectSparseEdgesByMap(safe, map, width, height);
  }

  components.sort((a, b) => b.count - a.count);
  const largest = components[0];
  const sourceArea = Math.max(1, safe.w * safe.h);
  const nearGap = Math.max(4, Math.round(Math.min(safe.w, safe.h) * 0.04));
  const keep = [];

  components.forEach((component, index) => {
    if (index === 0) {
      keep.push(component);
      return;
    }
    if (isLikelyTextComponentBounds(component, safe.w, safe.h, largest.count)) {
      return;
    }

    const countRatio = component.count / Math.max(1, largest.count);
    const areaRatio = component.area / Math.max(1, largest.area);
    const overlapX = axisOverlapRatio(component.minX, component.maxX, largest.minX, largest.maxX);
    const overlapY = axisOverlapRatio(component.minY, component.maxY, largest.minY, largest.maxY);
    const gap = rectGapDistance(
      { x: component.minX, y: component.minY, w: component.w, h: component.h },
      { x: largest.minX, y: largest.minY, w: largest.w, h: largest.h }
    );

    const shouldKeep = (
      countRatio >= 0.22 ||
      areaRatio >= 0.3 ||
      (countRatio >= 0.1 && overlapX >= 0.35 && overlapY >= 0.35) ||
      (countRatio >= 0.12 && gap <= nearGap)
    );
    if (shouldKeep) {
      keep.push(component);
    }
  });

  const sourceFill = largest.count / sourceArea;
  const useLargestOnly = keep.length <= 1 || sourceFill < 0.012;
  const picked = useLargestOnly ? [largest] : keep;

  let minX = width - 1;
  let minY = height - 1;
  let maxX = 0;
  let maxY = 0;
  picked.forEach((component) => {
    if (component.minX < minX) minX = component.minX;
    if (component.minY < minY) minY = component.minY;
    if (component.maxX > maxX) maxX = component.maxX;
    if (component.maxY > maxY) maxY = component.maxY;
  });

  let refined = clampSplitRect({
    x: minX,
    y: minY,
    w: maxX - minX + 1,
    h: maxY - minY + 1
  }, width, height);
  refined = trimRectSparseEdgesByMap(refined, map, width, height);
  return refined;
}

function refineSmartSplitRects(rects, map, width, height) {
  if (!Array.isArray(rects) || !rects.length || !map || !map.length) return [];

  const candidates = rects
    .map((rect) => refineRectToDominantForeground(rect, map, width, height))
    .map((rect) => clampSplitRect(rect, width, height))
    .filter((rect) => rect.w >= 8 && rect.h >= 8);

  if (!candidates.length) return [];

  const deduped = [];
  const getArea = (r) => Math.max(1, r.w * r.h);
  const getOverlapArea = (a, b) => {
    const x0 = Math.max(a.x, b.x);
    const y0 = Math.max(a.y, b.y);
    const x1 = Math.min(a.x + a.w, b.x + b.w);
    const y1 = Math.min(a.y + a.h, b.y + b.h);
    if (x1 <= x0 || y1 <= y0) return 0;
    return (x1 - x0) * (y1 - y0);
  };

  candidates
    .sort((a, b) => getArea(b) - getArea(a))
    .forEach((rect) => {
      const duplicated = deduped.some((existing) => {
        const overlap = getOverlapArea(existing, rect);
        if (!overlap) return false;
        const overlapRatio = overlap / Math.max(1, Math.min(getArea(existing), getArea(rect)));
        return overlapRatio >= 0.88;
      });
      if (!duplicated) deduped.push(rect);
    });

  deduped.sort((a, b) => {
    const ay = a.y + (a.h / 2);
    const by = b.y + (b.h / 2);
    if (Math.abs(ay - by) > Math.max(12, height * 0.015)) return ay - by;
    return (a.x + (a.w / 2)) - (b.x + (b.w / 2));
  });

  return deduped;
}

function isLikelyNoiseRectSet(rects, width, height) {
  if (!Array.isArray(rects) || !rects.length) return true;
  const imageArea = Math.max(1, width * height);
  const sorted = rects
    .map((r) => ({ ...r, area: Math.max(1, r.w * r.h) }))
    .sort((a, b) => b.area - a.area);

  const totalAreaRatio = sorted.reduce((sum, item) => sum + item.area, 0) / imageArea;
  const top3AreaRatio = sorted.slice(0, 3).reduce((sum, item) => sum + item.area, 0) / imageArea;
  const largeCount = sorted.filter((item) => (item.area / imageArea) >= 0.02).length;
  const tinyCount = sorted.filter((item) => (item.area / imageArea) <= 0.006).length;

  if (
    sorted.length >= 6 &&
    sorted.length <= 24 &&
    totalAreaRatio >= 0.14 &&
    totalAreaRatio <= 0.92 &&
    largeCount >= 2
  ) {
    return false;
  }

  if (sorted.length > 28) return true;
  if (largeCount === 0 && tinyCount >= Math.max(3, Math.round(sorted.length * 0.6))) return true;
  if (sorted.length >= 6 && sorted.length <= 14 && top3AreaRatio < 0.16) return true;
  return false;
}

async function buildSplitForegroundMap(job) {
  const width = job.width;
  const height = job.height;
  const size = width * height;
  const threshold = clamp(Number(moduleState.remove.split.objectAlphaThreshold) || 24, 1, 120);
  const map = new Uint8Array(size);
  let rgba = null;

  if (job.mask && job.mask.length === size) {
    let hasCutout = false;
    for (let i = 0; i < size; i++) {
      if (job.mask[i] < 250) {
        hasCutout = true;
        break;
      }
    }
    if (hasCutout) {
      for (let i = 0; i < size; i++) {
        map[i] = job.mask[i] >= threshold ? 1 : 0;
      }
      return map;
    }
  }

  rgba = await getSourceRgba(job);
  let hasTransparentEdge = false;
  for (let i = 0, p = 0; i < size; i++, p += 4) {
    if (rgba[p + 3] < 250) {
      hasTransparentEdge = true;
      break;
    }
  }

  if (hasTransparentEdge) {
    for (let i = 0, p = 0; i < size; i++, p += 4) {
      map[i] = rgba[p + 3] >= threshold ? 1 : 0;
    }
    return map;
  }

  const autoMask = computeAutoMask(rgba, width, height, moduleState.remove.auto);
  for (let i = 0; i < size; i++) {
    map[i] = autoMask[i] >= threshold ? 1 : 0;
  }

  const holeMode = String(moduleState.remove.auto.holeMode || 'auto');
  if (holeMode === 'keep-inner' || holeMode === 'remove-inner') {
    return map;
  }

  const candidates = [map];
  const paletteMap = buildForegroundMapFromBorderPalette(rgba, width, height, threshold);
  if (paletteMap) candidates.push(paletteMap);
  const distanceMap = buildForegroundMapByBorderDistance(rgba, width, height);
  if (distanceMap) candidates.push(distanceMap);

  if (candidates.length === 1) {
    return map;
  }
  return pickBestSplitForegroundMap(candidates, width, height);
}

function analyzeForegroundMap(map, width, height) {
  const size = width * height;
  if (!map || map.length !== size) {
    return null;
  }

  let foregroundPixels = 0;
  for (let i = 0; i < size; i++) {
    foregroundPixels += map[i] ? 1 : 0;
  }

  const coverage = foregroundPixels / Math.max(1, size);
  const minPixels = Math.max(24, Math.round(size * 0.00018));
  const components = extractForegroundComponentBounds(map, width, height, minPixels);
  const componentCount = components.length;
  let largestComponent = 0;
  components.forEach((item) => {
    largestComponent = Math.max(largestComponent, item.count || 0);
  });
  const largestImageRatio = largestComponent / Math.max(1, size);

  return {
    coverage,
    componentCount,
    largestImageRatio
  };
}

function shouldFallbackToBorderPalette(stats) {
  if (!stats) return true;
  if (stats.coverage <= 0.0004 || stats.coverage >= 0.9) return true;
  if (stats.componentCount === 0) return true;
  if (stats.componentCount <= 1 && stats.coverage >= 0.42) return true;
  if (stats.largestImageRatio >= 0.8) return true;
  return false;
}

function foregroundMapScore(stats) {
  if (!stats) return -Infinity;
  const componentReward = Math.min(12, stats.componentCount) * 2;
  const coveragePenalty = Math.abs(stats.coverage - 0.2) * 16;
  const giantPenalty = stats.largestImageRatio > 0.7 ? (stats.largestImageRatio - 0.7) * 30 : 0;
  const emptyPenalty = stats.componentCount <= 0 ? 40 : 0;
  return componentReward - coveragePenalty - giantPenalty - emptyPenalty;
}

function isForegroundFallbackBetter(primary, fallback) {
  if (!fallback) return false;
  if (fallback.componentCount <= 0 || fallback.coverage <= 0.0004) return false;
  if (!primary) return true;
  if (primary.componentCount <= 0 && fallback.componentCount > 0) return true;
  return foregroundMapScore(fallback) > (foregroundMapScore(primary) + 0.6);
}

function pickBestSplitForegroundMap(candidates, width, height) {
  const list = Array.isArray(candidates) ? candidates.filter(Boolean) : [];
  if (!list.length) return null;
  if (list.length === 1) return list[0];

  const imageArea = Math.max(1, width * height);
  const minPixels = Math.max(24, Math.round(imageArea * 0.0002));
  let best = {
    score: Number.NEGATIVE_INFINITY,
    map: list[0]
  };

  list.forEach((map) => {
    const stats = analyzeForegroundMap(map, width, height);
    if (!stats) return;
    const rawBounds = extractForegroundComponentBounds(map, width, height, minPixels);
    const prunedBounds = pruneDetectedObjectBounds(rawBounds, width, height, minPixels);
    const candidateCount = prunedBounds.length || rawBounds.length;
    const coverage = stats.coverage;

    let score = foregroundMapScore(stats);
    if (candidateCount >= 2 && candidateCount <= 24) score += 4.0;
    if (candidateCount <= 1) score -= 1.4;
    if (candidateCount > 24) score -= (candidateCount - 24) * 0.28;
    if (coverage >= 0.02 && coverage <= 0.78) score += 1.3;
    if (coverage < 0.01 || coverage > 0.92) score -= 2.2;
    if (stats.largestImageRatio <= 0.68) score += 0.8;

    if (score > best.score) {
      best = { score, map };
    }
  });

  return best.map || list[0];
}

function buildForegroundMapFromBorderPalette(rgba, width, height, alphaThreshold = 24) {
  const size = width * height;
  const { colors, thresholdSq } = sampleBorderColorPalette(rgba, width, height);
  if (!Array.isArray(colors) || !colors.length) return null;

  const bgCandidate = new Uint8Array(size);
  for (let i = 0, p = 0; i < size; i++, p += 4) {
    const alpha = rgba[p + 3];
    if (alpha < alphaThreshold) {
      bgCandidate[i] = 1;
      continue;
    }

    const distSq = nearestPaletteDistanceSq(rgba[p], rgba[p + 1], rgba[p + 2], colors);
    if (distSq <= thresholdSq) {
      bgCandidate[i] = 1;
    }
  }

  const background = floodFillBackgroundCandidates(bgCandidate, width, height);
  const map = new Uint8Array(size);
  for (let i = 0; i < size; i++) {
    map[i] = background[i] ? 0 : 1;
  }
  return map;
}

function sampleBorderColorPalette(rgba, width, height) {
  const minSide = Math.max(1, Math.min(width, height));
  const band = clamp(Math.round(minSide * 0.045), 1, Math.max(1, Math.floor(minSide / 4)));
  const step = clamp(Math.round(minSide / 280), 1, 8);
  const buckets = new Map();
  const samples = [];

  const addPixel = (x, y) => {
    const idx = (y * width + x) * 4;
    const a = rgba[idx + 3];
    if (a < 8) return;
    const r = rgba[idx];
    const g = rgba[idx + 1];
    const b = rgba[idx + 2];
    const qr = r >> 4;
    const qg = g >> 4;
    const qb = b >> 4;
    const key = `${qr},${qg},${qb}`;
    const bucket = buckets.get(key) || {
      count: 0,
      sumR: 0,
      sumG: 0,
      sumB: 0
    };
    bucket.count += 1;
    bucket.sumR += r;
    bucket.sumG += g;
    bucket.sumB += b;
    buckets.set(key, bucket);
    samples.push({ r, g, b });
  };

  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      if (x < band || y < band || x >= width - band || y >= height - band) {
        addPixel(x, y);
      }
    }
  }

  const sorted = Array.from(buckets.values())
    .filter((item) => item.count > 0)
    .sort((a, b) => b.count - a.count);
  if (!sorted.length) {
    return {
      colors: [],
      thresholdSq: 38 * 38
    };
  }

  const colors = sorted.slice(0, 18).map((item) => ({
    r: item.sumR / item.count,
    g: item.sumG / item.count,
    b: item.sumB / item.count
  }));

  let sumDist = 0;
  let sumDist2 = 0;
  let count = 0;
  const sampleStep = samples.length > 3200 ? 4 : 1;
  for (let i = 0; i < samples.length; i += sampleStep) {
    const sample = samples[i];
    const distSq = nearestPaletteDistanceSq(sample.r, sample.g, sample.b, colors);
    const dist = Math.sqrt(distSq);
    sumDist += dist;
    sumDist2 += dist * dist;
    count++;
  }

  const mean = count ? sumDist / count : 18;
  const variance = count ? Math.max(0, (sumDist2 / count) - (mean * mean)) : 36;
  const std = Math.sqrt(variance);
  const threshold = clamp(Math.round(mean + (std * 2) + 10), 18, 92);
  return {
    colors,
    thresholdSq: threshold * threshold
  };
}

function nearestPaletteDistanceSq(r, g, b, colors) {
  let best = Number.POSITIVE_INFINITY;
  for (let i = 0; i < colors.length; i++) {
    const c = colors[i];
    const dr = r - c.r;
    const dg = g - c.g;
    const db = b - c.b;
    const distSq = (dr * dr) + (dg * dg) + (db * db);
    if (distSq < best) best = distSq;
  }
  return best;
}

function floodFillBackgroundCandidates(candidateMap, width, height) {
  const size = width * height;
  const background = new Uint8Array(size);
  const queue = new Int32Array(size);
  let head = 0;
  let tail = 0;

  const push = (idx) => {
    if (idx < 0 || idx >= size) return;
    if (background[idx] || !candidateMap[idx]) return;
    background[idx] = 1;
    queue[tail++] = idx;
  };

  for (let x = 0; x < width; x++) {
    push(x);
    push((height - 1) * width + x);
  }
  for (let y = 0; y < height; y++) {
    push(y * width);
    push((y * width) + (width - 1));
  }

  while (head < tail) {
    const idx = queue[head++];
    const x = idx % width;
    const y = Math.floor(idx / width);

    if (x > 0) push(idx - 1);
    if (x + 1 < width) push(idx + 1);
    if (y > 0) push(idx - width);
    if (y + 1 < height) push(idx + width);
  }

  return background;
}

function findNearestForegroundPixel(map, width, height, x, y) {
  const px = clamp(Math.round(x), 0, width - 1);
  const py = clamp(Math.round(y), 0, height - 1);
  if (map[py * width + px]) return { x: px, y: py };

  const maxRadius = Math.min(Math.max(width, height), 260);
  for (let r = 1; r <= maxRadius; r++) {
    const left = Math.max(0, px - r);
    const right = Math.min(width - 1, px + r);
    const top = Math.max(0, py - r);
    const bottom = Math.min(height - 1, py + r);

    for (let xx = left; xx <= right; xx++) {
      if (map[top * width + xx]) return { x: xx, y: top };
      if (map[bottom * width + xx]) return { x: xx, y: bottom };
    }
    for (let yy = top + 1; yy < bottom; yy++) {
      if (map[yy * width + left]) return { x: left, y: yy };
      if (map[yy * width + right]) return { x: right, y: yy };
    }
  }
  return null;
}

function computeConnectedComponentBounds(map, width, height, startIdx) {
  if (!Number.isFinite(startIdx) || startIdx < 0 || startIdx >= map.length) return null;
  if (!map[startIdx]) return null;

  const visited = new Uint8Array(map.length);
  const queue = new Int32Array(map.length);
  let head = 0;
  let tail = 0;
  queue[tail++] = startIdx;
  visited[startIdx] = 1;

  let minX = width - 1;
  let minY = height - 1;
  let maxX = 0;
  let maxY = 0;
  let count = 0;

  while (head < tail) {
    const idx = queue[head++];
    const x = idx % width;
    const y = Math.floor(idx / width);
    count++;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;

    if (x > 0) {
      const n = idx - 1;
      if (!visited[n] && map[n]) {
        visited[n] = 1;
        queue[tail++] = n;
      }
    }
    if (x + 1 < width) {
      const n = idx + 1;
      if (!visited[n] && map[n]) {
        visited[n] = 1;
        queue[tail++] = n;
      }
    }
    if (y > 0) {
      const n = idx - width;
      if (!visited[n] && map[n]) {
        visited[n] = 1;
        queue[tail++] = n;
      }
    }
    if (y + 1 < height) {
      const n = idx + width;
      if (!visited[n] && map[n]) {
        visited[n] = 1;
        queue[tail++] = n;
      }
    }
  }

  if (!count) return null;
  return { minX, minY, maxX, maxY, count };
}

function rectFromTwoPoints(a, b) {
  const x0 = Math.min(a.x, b.x);
  const y0 = Math.min(a.y, b.y);
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  return {
    x: Math.floor(x0),
    y: Math.floor(y0),
    w: Math.max(1, Math.ceil(x1) - Math.floor(x0)),
    h: Math.max(1, Math.ceil(y1) - Math.floor(y0))
  };
}

function clampSplitRect(rect, width, height) {
  const x = clamp(Math.floor(rect.x), 0, width - 1);
  const y = clamp(Math.floor(rect.y), 0, height - 1);
  const w = clamp(Math.round(rect.w), 1, width - x);
  const h = clamp(Math.round(rect.h), 1, height - y);
  return { x, y, w, h };
}

function snapRectToIntBounds(rect, width, height, shouldSnap) {
  if (!rect) return { x: 0, y: 0, w: 1, h: 1 };
  const snap = shouldSnap === false ? false : true;
  if (!snap) {
    const base = clampSplitRect(rect, width, height);
    return base;
  }

  const x0 = clamp(Math.floor(rect.x), 0, width);
  const y0 = clamp(Math.floor(rect.y), 0, height);
  const x1 = clamp(Math.ceil(rect.x + rect.w), 0, width);
  const y1 = clamp(Math.ceil(rect.y + rect.h), 0, height);
  return {
    x: Math.min(x0, x1),
    y: Math.min(y0, y1),
    w: Math.max(1, Math.abs(x1 - x0)),
    h: Math.max(1, Math.abs(y1 - y0))
  };
}

function paintManualStroke(job, fromPoint, toPoint) {
  const mode = moduleState.remove.manual.tool;
  const value = mode === 'erase' ? 0 : 255;

  const overlayScale = getOverlaySourceScale(job);
  const display = moduleState.remove.manual.display;
  const scale = overlayScale
    ? (overlayScale.scaleX + overlayScale.scaleY) / 2
    : (display ? (display.scaleX + display.scaleY) / 2 : 1);
  const radius = Math.max(1, Math.round(moduleState.remove.manual.brushSize * scale));

  paintLine(job.mask, job.width, job.height, fromPoint, toPoint, radius, value);
  job.dirty = true;
  job.status = 'edited';
  job.statusLabel = mode === 'erase' ? '手動移除' : '手動保留';
}

function scheduleManualPreview(force = false) {
  if (moduleState.remove.manual.previewRaf && !force) return;

  if (force && moduleState.remove.manual.previewRaf) {
    cancelAnimationFrame(moduleState.remove.manual.previewRaf);
    moduleState.remove.manual.previewRaf = null;
  }

  moduleState.remove.manual.previewRaf = requestAnimationFrame(() => {
    moduleState.remove.manual.previewRaf = null;
    const job = getActiveJob();
    if (!job) return;
    renderJobsList();
    drawMaskOverlay(job);
    renderActiveJobPreview();
  });
}

function paintLine(mask, width, height, p0, p1, radius, value) {
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const dist = Math.sqrt(dx * dx + dy * dy);
  const steps = Math.max(1, Math.ceil(dist / Math.max(1, radius * 0.5)));

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = Math.round(p0.x + dx * t);
    const y = Math.round(p0.y + dy * t);
    paintCircle(mask, width, height, x, y, radius, value);
  }
}

function paintCircle(mask, width, height, cx, cy, radius, value) {
  const r2 = radius * radius;
  const minX = Math.max(0, cx - radius);
  const maxX = Math.min(width - 1, cx + radius);
  const minY = Math.max(0, cy - radius);
  const maxY = Math.min(height - 1, cy + radius);

  for (let y = minY; y <= maxY; y++) {
    const dy = y - cy;
    for (let x = minX; x <= maxX; x++) {
      const dx = x - cx;
      if ((dx * dx) + (dy * dy) <= r2) {
        mask[y * width + x] = value;
      }
    }
  }
}

async function processCurrentByMode() {
  const job = getActiveJob();
  if (!job) {
    showToast('請先載入圖片', 'warning');
    return;
  }

  const mode = moduleState.remove.mode;
  if (mode === 'ai' || mode === 'split-ai') {
    generateAiJsonByMode('current');
    return;
  }

  try {
    if (mode === 'split-smart') {
      job.status = 'processing';
      job.statusLabel = '智慧切割分析中';
      renderJobsList();
      const hasPreparedRects = Array.isArray(job.splitRects) && job.splitRects.length > 0;
      const keepPrepared = hasPreparedRects && (
        job.splitRectSource === 'object-auto' ||
        job.splitRectSource === 'object-manual' ||
        job.splitRectSource === 'manual'
      );
      if (!keepPrepared) {
        await applySmartSplit(job);
      }
      await finalizeSplitJob(job, 'split-smart');
      renderJobsList();
      renderActiveJobPreview();
      showToast('智慧切割完成', 'success');
      return;
    }

    if (mode === 'split-manual') {
      if (
        moduleState.remove.split.drawMode === 'object' &&
        (!Array.isArray(job.splitRects) || !job.splitRects.length)
      ) {
        await detectAllSplitObjectsInJob(job, { silent: true, render: false });
      }
      await finalizeSplitJob(job, 'split-manual');
      renderJobsList();
      renderActiveJobPreview();
      showToast('手動切割完成', 'success');
      return;
    }

    if (mode === 'auto') {
      job.status = 'processing';
      job.statusLabel = '自動分析中';
      renderJobsList();
      await applyAutoMask(job);
    }

    await finalizeJobResult(job, mode);
    renderJobsList();
    renderActiveJobPreview();
    showToast('目前圖片處理完成', 'success');
  } catch (error) {
    console.error('處理失敗:', error);
    job.status = 'error';
    job.statusLabel = '處理失敗';
    renderJobsList();
    showToast(`處理失敗: ${error.message}`, 'error');
  }
}

async function processAllByMode() {
  const jobs = moduleState.remove.jobs;
  if (!jobs.length) {
    showToast('請先載入圖片', 'warning');
    return;
  }

  const mode = moduleState.remove.mode;
  if (mode === 'ai' || mode === 'split-ai') {
    generateAiJsonByMode('all');
    return;
  }

  let okCount = 0;
  for (const job of jobs) {
    try {
      if (mode === 'split-smart') {
        job.status = 'processing';
        job.statusLabel = '智慧切割分析中';
        renderJobsList();
        const hasPreparedRects = Array.isArray(job.splitRects) && job.splitRects.length > 0;
        const keepPrepared = hasPreparedRects && (
          job.splitRectSource === 'object-auto' ||
          job.splitRectSource === 'object-manual' ||
          job.splitRectSource === 'manual'
        );
        if (!keepPrepared) {
          await applySmartSplit(job);
        }
        await finalizeSplitJob(job, 'split-smart');
        okCount++;
        renderJobsList();
        if (job.id === moduleState.remove.activeJobId) renderActiveJobPreview();
        continue;
      }

      if (mode === 'split-manual') {
        if (
          moduleState.remove.split.drawMode === 'object' &&
          (!Array.isArray(job.splitRects) || !job.splitRects.length)
        ) {
          await detectAllSplitObjectsInJob(job, { silent: true, render: false });
        }
        await finalizeSplitJob(job, 'split-manual');
        okCount++;
        renderJobsList();
        if (job.id === moduleState.remove.activeJobId) renderActiveJobPreview();
        continue;
      }

      if (mode === 'auto') {
        job.status = 'processing';
        job.statusLabel = '自動分析中';
        renderJobsList();
        await applyAutoMask(job);
      }

      await finalizeJobResult(job, mode);
      okCount++;
      renderJobsList();
      if (job.id === moduleState.remove.activeJobId) {
        renderActiveJobPreview();
      }
    } catch (error) {
      console.error('批量處理失敗:', job.fileName, error);
      job.status = 'error';
      job.statusLabel = '處理失敗';
      renderJobsList();
    }
  }

  showToast(`批量完成：${okCount}/${jobs.length}`, okCount === jobs.length ? 'success' : 'warning');
}

async function applyAutoMask(job) {
  const rgba = await getSourceRgba(job);
  const mask = computeAutoMask(rgba, job.width, job.height, moduleState.remove.auto);
  job.mask = mask;
  job.dirty = true;
  job.status = 'edited';
  job.statusLabel = '自動完成';
}

async function getSourceRgba(job) {
  if (job.sourceRgba) return job.sourceRgba;

  const canvas = document.createElement('canvas');
  canvas.width = job.width;
  canvas.height = job.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 初始化失敗');
  ctx.drawImage(job.image, 0, 0);
  job.sourceRgba = ctx.getImageData(0, 0, job.width, job.height).data;
  return job.sourceRgba;
}

function computeAutoMask(rgba, width, height, options) {
  const tolerance = clamp(Number(options.tolerance) || 28, 8, 80);
  const edgePercent = clamp(Number(options.edgePercent) || 4, 1, 20);
  const feather = clamp(Number(options.feather) || 1, 0, 6);
  const holeModeRaw = String(options?.holeMode || 'auto').trim().toLowerCase();

  const pixelCount = width * height;
  const mask = new Uint8ClampedArray(pixelCount).fill(255);
  const candidate = new Uint8Array(pixelCount);

  const edge = Math.max(1, Math.round(Math.min(width, height) * (edgePercent / 100)));
  const bgMean = sampleEdgeAverageColor(rgba, width, height, edge);
  const threshold = tolerance * 2.75;
  const threshold2 = threshold * threshold;

  for (let i = 0, p = 0; i < pixelCount; i++, p += 4) {
    const dr = rgba[p] - bgMean.r;
    const dg = rgba[p + 1] - bgMean.g;
    const db = rgba[p + 2] - bgMean.b;
    const dist2 = dr * dr + dg * dg + db * db;
    if (dist2 <= threshold2) {
      candidate[i] = 1;
    }
  }

  const edgeBackground = floodFillBackgroundCandidates(candidate, width, height);
  let removeInner = false;
  if (holeModeRaw === 'remove-inner') {
    removeInner = true;
  } else if (holeModeRaw === 'auto') {
    removeInner = shouldRemoveInnerHoles(candidate, edgeBackground, width, height);
  }

  for (let i = 0; i < pixelCount; i++) {
    const isOuterBg = edgeBackground[i] === 1;
    const isInnerBg = candidate[i] === 1 && edgeBackground[i] === 0;
    if (isOuterBg || (removeInner && isInnerBg)) {
      mask[i] = 0;
    }
  }

  if (feather > 0) {
    return blurAlphaMask(mask, width, height, feather);
  }
  return mask;
}

function shouldRemoveInnerHoles(candidateMap, edgeBackground, width, height) {
  const size = width * height;
  if (!candidateMap || !edgeBackground || candidateMap.length !== size || edgeBackground.length !== size) {
    return false;
  }

  const interior = new Uint8Array(size);
  let totalInterior = 0;
  for (let i = 0; i < size; i++) {
    if (candidateMap[i] && !edgeBackground[i]) {
      interior[i] = 1;
      totalInterior++;
    }
  }
  if (!totalInterior) return false;

  const interiorRatio = totalInterior / Math.max(1, size);
  if (interiorRatio < 0.004) return false;
  if (interiorRatio > 0.82) return true;

  const minPixels = Math.max(12, Math.round(size * 0.00025));
  const components = extractForegroundComponentBounds(interior, width, height, minPixels);
  if (!components.length) return false;

  let largest = 0;
  let mediumOrLarge = 0;
  components.forEach((item) => {
    largest = Math.max(largest, item.count || 0);
    if ((item.count || 0) >= Math.max(minPixels * 3, Math.round(size * 0.006))) {
      mediumOrLarge++;
    }
  });

  const largestRatio = largest / Math.max(1, size);
  if (largestRatio >= 0.018) return true;
  if (interiorRatio >= 0.025 && mediumOrLarge >= 2) return true;
  if (interiorRatio >= 0.04) return true;
  return false;
}

function sampleEdgeAverageColor(rgba, width, height, edgeWidth) {
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let count = 0;

  const addPixel = (x, y) => {
    const idx = (y * width + x) * 4;
    sumR += rgba[idx];
    sumG += rgba[idx + 1];
    sumB += rgba[idx + 2];
    count++;
  };

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (x < edgeWidth || y < edgeWidth || x >= width - edgeWidth || y >= height - edgeWidth) {
        addPixel(x, y);
      }
    }
  }

  if (!count) return { r: 255, g: 255, b: 255 };
  return {
    r: sumR / count,
    g: sumG / count,
    b: sumB / count
  };
}

function blurAlphaMask(mask, width, height, radius) {
  if (radius <= 0) return mask;

  const temp = new Float32Array(mask.length);
  const out = new Uint8ClampedArray(mask.length);
  const windowSize = radius * 2 + 1;

  for (let y = 0; y < height; y++) {
    let acc = 0;
    for (let x = -radius; x <= radius; x++) {
      const sx = clamp(x, 0, width - 1);
      acc += mask[y * width + sx];
    }
    for (let x = 0; x < width; x++) {
      temp[y * width + x] = acc / windowSize;
      const removeX = clamp(x - radius, 0, width - 1);
      const addX = clamp(x + radius + 1, 0, width - 1);
      acc += mask[y * width + addX] - mask[y * width + removeX];
    }
  }

  for (let x = 0; x < width; x++) {
    let acc = 0;
    for (let y = -radius; y <= radius; y++) {
      const sy = clamp(y, 0, height - 1);
      acc += temp[sy * width + x];
    }
    for (let y = 0; y < height; y++) {
      out[y * width + x] = clamp(Math.round(acc / windowSize), 0, 255);
      const removeY = clamp(y - radius, 0, height - 1);
      const addY = clamp(y + radius + 1, 0, height - 1);
      acc += temp[addY * width + x] - temp[removeY * width + x];
    }
  }

  return out;
}

function clearCurrentSplitRects() {
  const job = getActiveJob();
  if (!job) {
    showToast('請先選擇圖片', 'warning');
    return;
  }
  job.splitRects = [];
  job.splitLines = { vertical: [], horizontal: [] };
  clearSplitOutputs(job);
  job.splitRectSource = 'none';
  moduleState.remove.split.tempRect = null;
  moduleState.remove.split.tempLine = null;
  moduleState.remove.split.drawing = false;
  moduleState.remove.split.interaction = null;
  moduleState.remove.split.interactionHit = null;
  moduleState.remove.split.selectedRectIndex = -1;
  moduleState.remove.split.selectedLineIndex = -1;
  moduleState.remove.split.selectedLineType = null;
  moduleState.remove.split.startPoint = null;
  moduleState.remove.split.objectPicking = false;
  job.status = 'edited';
  job.statusLabel = '切割設定已清空';
  renderSplitResults(job);
  renderJobsList();
  renderActiveJobPreview();
}

async function applySmartSplit(job) {
  const rgba = await getSourceRgba(job);

  // 先嘗試「版面卡片偵測」：針對多張海報/縮圖排版（如 3x2）更穩定。
  const panelRects = detectStructuredPanelSplitRects(job, rgba);
  if (panelRects.length >= 2) {
    job.splitRects = panelRects;
    clearSplitOutputs(job);
    job.splitRectSource = 'layout-panels';
    job.status = 'edited';
    job.statusLabel = `版面切割 ${panelRects.length} 區`;
    return;
  }

  const objectCount = await detectAllSplitObjectsInJob(job, { silent: true, render: false });
  if (objectCount >= 2) {
    const objectRects = Array.isArray(job.splitRects) ? job.splitRects : [];
    const objectBounds = objectRects.map((rect) => {
      const safe = clampSplitRect(rect, job.width, job.height);
      return annotateSplitBoundsMetrics({
        minX: safe.x,
        minY: safe.y,
        maxX: safe.x + safe.w - 1,
        maxY: safe.y + safe.h - 1,
        count: safe.w * safe.h
      });
    });
    const objectRows = clusterPanelBoundsByRows(objectBounds, job.height);
    const objectLayout = evaluatePanelRows(objectRows, job.width, job.height, Math.max(1, job.width * job.height));
    if (objectLayout.score >= 5) {
      job.status = 'edited';
      job.statusLabel = `智慧物件分離 ${objectCount} 區`;
      return;
    }
  }

  const rects = detectSmartSplitRects(job, rgba);
  const foreground = await buildSplitForegroundMap(job);
  const refinedRects = foreground ? refineSmartSplitRects(rects, foreground, job.width, job.height) : [];
  job.splitRects = refinedRects.length ? refinedRects : rects;
  clearSplitOutputs(job);
  job.splitRectSource = 'smart-grid';
  job.status = 'edited';
  job.statusLabel = `智慧切割框 ${job.splitRects.length}`;
}

function detectStructuredPanelSplitRects(job, rgba) {
  if (!job || !rgba || !job.width || !job.height) return [];

  const width = job.width;
  const height = job.height;
  const imageArea = Math.max(1, width * height);
  const alphaThreshold = clamp(Number(moduleState.remove.split.objectAlphaThreshold) || 24, 1, 120);
  const candidateMaps = [];

  const paletteMap = buildForegroundMapFromBorderPalette(rgba, width, height, alphaThreshold);
  if (paletteMap) {
    candidateMaps.push({
      map: paletteMap,
      source: 'palette-flood'
    });
  }

  const distanceMap = buildForegroundMapByBorderDistance(rgba, width, height);
  if (distanceMap) {
    candidateMaps.push({
      map: distanceMap,
      source: 'border-distance'
    });
  }

  if (!candidateMaps.length) return [];

  let best = {
    score: Number.NEGATIVE_INFINITY,
    rects: []
  };

  candidateMaps.forEach((entry) => {
    const bounds = extractStructuredPanelBoundsFromMap(entry.map, width, height, imageArea);
    if (!bounds.length) return;

    const deduped = dedupePanelBounds(bounds);
    if (!deduped.length) return;

    const rows = clusterPanelBoundsByRows(deduped, height);
    const result = evaluatePanelRows(rows, width, height, imageArea);
    if (result.score > best.score) {
      best = result;
    }
  });

  if (best.score < 5.2 || best.rects.length < 2) {
    return [];
  }

  const widthCv = Number(best.widthCv) || 0;
  const heightCv = Number(best.heightCv) || 0;
  const rowCount = Number(best.rowCount) || 0;
  const singletonRows = Number(best.singletonRows) || 0;
  const mostlyUniform = widthCv <= 0.58 && heightCv <= 0.62;
  const twoPanelFallback = best.rects.length === 2 && widthCv <= 0.72 && heightCv <= 0.72;

  if (!mostlyUniform && !twoPanelFallback) {
    return [];
  }
  if (best.rects.length >= 6 && (widthCv > 0.52 || heightCv > 0.55)) {
    return [];
  }
  if (rowCount > 0 && singletonRows > Math.max(1, Math.floor(rowCount * 0.45))) {
    return [];
  }

  return best.rects.map((item) => clampSplitRect({
    x: item.minX,
    y: item.minY,
    w: item.w,
    h: item.h
  }, width, height));
}

function extractStructuredPanelBoundsFromMap(map, width, height, imageArea) {
  if (!map || !map.length || !width || !height) return [];

  const minPixels = Math.max(64, Math.round(imageArea * 0.0012));
  const components = extractForegroundComponentBounds(map, width, height, minPixels)
    .map((item) => annotateSplitBoundsMetrics(item));
  if (!components.length) return [];

  const largest = components.slice().sort((a, b) => b.count - a.count)[0] || null;
  const minW = Math.max(24, Math.round(width * 0.04));
  const minH = Math.max(24, Math.round(height * 0.06));

  return components.filter((item) => {
    const areaRatio = item.area / imageArea;
    const aspect = item.w / Math.max(1, item.h);
    if (item.w < minW || item.h < minH) return false;
    if (areaRatio < 0.004 || areaRatio > 0.5) return false;
    if (item.fillRatio < 0.42) return false;
    if (aspect < 0.2 || aspect > 5) return false;
    if (item.w > width * 0.95 || item.h > height * 0.95) return false;
    if (item.h < Math.max(22, Math.round(height * 0.055)) && item.w > width * 0.2) return false;
    if (largest && isLikelyTextComponentBounds(item, width, height, largest.count)) return false;
    return true;
  });
}

function dedupePanelBounds(bounds) {
  if (!Array.isArray(bounds) || !bounds.length) return [];
  const calcArea = (b) => Math.max(1, (b.w || 1) * (b.h || 1));
  const overlapRatio = (a, b) => {
    const left = Math.max(a.minX, b.minX);
    const right = Math.min(a.maxX, b.maxX);
    const top = Math.max(a.minY, b.minY);
    const bottom = Math.min(a.maxY, b.maxY);
    if (right < left || bottom < top) return 0;
    const overlap = (right - left + 1) * (bottom - top + 1);
    return overlap / Math.max(1, Math.min(calcArea(a), calcArea(b)));
  };

  const out = [];
  bounds
    .slice()
    .sort((a, b) => calcArea(b) - calcArea(a))
    .forEach((item) => {
      const duplicated = out.some((existing) => overlapRatio(existing, item) >= 0.9);
      if (!duplicated) out.push(item);
    });

  return out;
}

function clusterPanelBoundsByRows(bounds, imageHeight) {
  if (!Array.isArray(bounds) || !bounds.length) return [];
  const heights = bounds.map((item) => Math.max(1, item.h || 1));
  const medianHeight = getArrayMedian(heights);
  const rowTolerance = Math.max(
    16,
    Math.round(imageHeight * 0.06),
    Math.round(medianHeight * 0.55)
  );
  const sorted = bounds.slice().sort((a, b) => ((a.minY + a.maxY) / 2) - ((b.minY + b.maxY) / 2));
  const rows = [];

  sorted.forEach((item) => {
    const cy = (item.minY + item.maxY) / 2;
    let target = null;
    let bestDelta = Number.POSITIVE_INFINITY;

    rows.forEach((row) => {
      const delta = Math.abs(cy - row.cy);
      if (delta <= rowTolerance && delta < bestDelta) {
        bestDelta = delta;
        target = row;
      }
    });

    if (!target) {
      rows.push({ cy, items: [item] });
      return;
    }

    target.items.push(item);
    target.cy = target.items.reduce((sum, v) => sum + ((v.minY + v.maxY) / 2), 0) / target.items.length;
  });

  rows.forEach((row) => {
    row.items.sort((a, b) => ((a.minX + a.maxX) / 2) - ((b.minX + b.maxX) / 2));
  });
  rows.sort((a, b) => a.cy - b.cy);
  return rows;
}

function evaluatePanelRows(rows, width, height, imageArea) {
  if (!Array.isArray(rows) || !rows.length) {
    return {
      score: Number.NEGATIVE_INFINITY,
      rects: [],
      rowCount: 0,
      itemCount: 0,
      widthCv: Number.POSITIVE_INFINITY,
      heightCv: Number.POSITIVE_INFINITY,
      singletonRows: 0,
      rowCounts: []
    };
  }

  let items = rows.flatMap((row) => row.items || []);
  if (items.length < 2) {
    return {
      score: Number.NEGATIVE_INFINITY,
      rects: [],
      rowCount: rows.length,
      itemCount: items.length,
      widthCv: Number.POSITIVE_INFINITY,
      heightCv: Number.POSITIVE_INFINITY,
      singletonRows: rows.filter((row) => (row.items || []).length <= 1).length,
      rowCounts: rows.map((row) => (row.items || []).length)
    };
  }

  const rowCounts = rows.map((row) => (row.items || []).length);
  const singletonRows = rowCounts.filter((count) => count <= 1).length;

  if (items.length >= 4 && singletonRows > 0) {
    const filteredRows = rows.filter((row) => (row.items || []).length >= 2);
    const filteredItems = filteredRows.flatMap((row) => row.items || []);
    if (filteredItems.length >= 2) {
      items = filteredItems;
    }
  }

  const widths = items.map((item) => Math.max(1, item.w || 1));
  const heights = items.map((item) => Math.max(1, item.h || 1));
  const areas = items.map((item) => Math.max(1, item.area || ((item.w || 1) * (item.h || 1))));
  const areaRatios = areas.map((area) => area / Math.max(1, imageArea));

  const widthCv = calcCoefficientOfVariation(widths);
  const heightCv = calcCoefficientOfVariation(heights);
  const meanAreaRatio = areaRatios.reduce((sum, v) => sum + v, 0) / areaRatios.length;
  const itemCount = items.length;
  const rowCount = rows.length;

  let score = 0;
  score += Math.min(10, itemCount) * 0.8;
  if (rowCount >= 1 && rowCount <= 4) score += 1.2;
  if (singletonRows === 0) score += 1.2;
  score += Math.max(0, 1.8 - (widthCv * 3.6));
  score += Math.max(0, 1.8 - (heightCv * 3.6));
  if (meanAreaRatio >= 0.01) score += 0.8;

  const sortedCounts = rowCounts.slice().sort((a, b) => b - a);
  if (itemCount === 6 && sortedCounts.length === 2 && sortedCounts[0] === 3 && sortedCounts[1] === 3) {
    score += 3.5;
  }
  if (itemCount === 10 && sortedCounts.length === 2 && sortedCounts[0] === 5 && sortedCounts[1] === 5) {
    score += 3.2;
  }
  if (itemCount === 2 && sortedCounts[0] === 2) {
    score += 1.6;
  }

  return {
    score,
    rects: items,
    rowCount,
    itemCount,
    widthCv,
    heightCv,
    singletonRows,
    rowCounts
  };
}

function calcCoefficientOfVariation(values) {
  if (!Array.isArray(values) || !values.length) return 0;
  const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
  if (mean <= 0) return 0;
  const variance = values.reduce((sum, v) => {
    const d = v - mean;
    return sum + (d * d);
  }, 0) / values.length;
  return Math.sqrt(Math.max(0, variance)) / mean;
}

function getArrayMedian(values) {
  if (!Array.isArray(values) || !values.length) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

function buildForegroundMapByBorderDistance(rgba, width, height) {
  if (!rgba || !width || !height) return null;
  const palette = sampleBorderColorPalette(rgba, width, height);
  const colors = Array.isArray(palette.colors) ? palette.colors : [];
  if (!colors.length) return null;

  const size = width * height;
  const map = new Uint8Array(size);
  const adaptiveBase = Math.sqrt(Math.max(1, Number(palette.thresholdSq) || 1));
  const threshold = clamp(Math.round(adaptiveBase * 0.58), 16, 60);
  const thresholdSq = threshold * threshold;

  for (let i = 0, p = 0; i < size; i++, p += 4) {
    const alpha = rgba[p + 3];
    if (alpha < 8) continue;
    const distSq = nearestPaletteDistanceSq(rgba[p], rgba[p + 1], rgba[p + 2], colors);
    map[i] = distSq > thresholdSq ? 1 : 0;
  }

  return majorityFilterBinaryMap(map, width, height, 4);
}

function majorityFilterBinaryMap(map, width, height, minCount = 4) {
  const size = width * height;
  if (!map || map.length !== size) return map;
  const out = new Uint8Array(size);
  const need = clamp(Math.round(minCount), 1, 9);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let count = 0;
      for (let oy = -1; oy <= 1; oy++) {
        const yy = y + oy;
        if (yy < 0 || yy >= height) continue;
        for (let ox = -1; ox <= 1; ox++) {
          const xx = x + ox;
          if (xx < 0 || xx >= width) continue;
          if (map[yy * width + xx]) count++;
        }
      }
      if (count >= need) out[y * width + x] = 1;
    }
  }
  return out;
}

function detectSmartSplitRects(job, rgba) {
  const width = job.width;
  const height = job.height;
  const settings = moduleState.remove.split;
  const rows = clamp(Number(settings.rows) || 2, 1, 8);
  const cols = clamp(Number(settings.cols) || 2, 1, 8);
  const threshold = clamp(Number(settings.gapThreshold) || 10, 2, 40);
  const minPercent = clamp(Number(settings.minPiecePercent) || 5, 1, 20);
  const minW = Math.max(8, Math.round(width * (minPercent / 100)));
  const minH = Math.max(8, Math.round(height * (minPercent / 100)));

  let vCuts = [];
  let hCuts = [];
  if (settings.detectGaps && rgba) {
    vCuts = detectWhitespaceCutsAdaptive(rgba, width, height, 'v', threshold);
    hCuts = detectWhitespaceCutsAdaptive(rgba, width, height, 'h', threshold);
  } else if (cols > 1 || rows > 1) {
    for (let i = 1; i < cols; i++) {
      vCuts.push(Math.round((width * i) / cols));
    }
    for (let i = 1; i < rows; i++) {
      hCuts.push(Math.round((height * i) / rows));
    }
  }

  const xBounds = [0, ...vCuts.filter((x) => x > 0 && x < width), width].sort((a, b) => a - b);
  const yBounds = [0, ...hCuts.filter((y) => y > 0 && y < height), height].sort((a, b) => a - b);

  const rects = [];
  for (let yi = 0; yi < yBounds.length - 1; yi++) {
    for (let xi = 0; xi < xBounds.length - 1; xi++) {
      const x = xBounds[xi];
      const y = yBounds[yi];
      const w = xBounds[xi + 1] - x;
      const h = yBounds[yi + 1] - y;
      if (w >= minW && h >= minH) {
        rects.push({ x, y, w, h });
      }
    }
  }

  if (!rects.length) {
    rects.push({ x: 0, y: 0, w: width, h: height });
  }
  return rects.map((r) => clampSplitRect(r, width, height));
}

function detectWhitespaceCutsAdaptive(rgba, width, height, axis, baseThreshold) {
  const maxCutsPerAxis = 4;
  const levels = [
    clamp(baseThreshold, 2, 60),
    clamp(baseThreshold + 4, 2, 60),
    clamp(baseThreshold + 8, 2, 60),
    clamp(baseThreshold + 12, 2, 60)
  ];

  let best = [];
  for (const level of levels) {
    const cuts = detectWhitespaceCuts(rgba, width, height, axis, level);
    if (cuts.length > maxCutsPerAxis) continue;
    if (cuts.length > best.length) {
      best = cuts;
    }
    if (cuts.length >= 2) {
      return cuts;
    }
  }
  return best;
}

function detectWhitespaceCuts(rgba, width, height, axis, threshold) {
  const len = axis === 'v' ? width : height;
  const other = axis === 'v' ? height : width;
  const values = new Float32Array(len);

  for (let i = 0; i < len; i++) {
    let darkSum = 0;
    for (let j = 0; j < other; j++) {
      const x = axis === 'v' ? i : j;
      const y = axis === 'v' ? j : i;
      const idx = (y * width + x) * 4;
      const gray = (rgba[idx] + rgba[idx + 1] + rgba[idx + 2]) / 3;
      darkSum += (255 - gray);
    }
    values[i] = darkSum / other;
  }

  const minRun = Math.max(8, Math.round(len * 0.018));
  const cuts = [];
  let runStart = -1;
  for (let i = 0; i < len; i++) {
    const isBlank = values[i] <= threshold;
    if (isBlank && runStart < 0) runStart = i;
    if (!isBlank && runStart >= 0) {
      const runLen = i - runStart;
      if (runLen >= minRun && runStart > 1 && i < len - 1) {
        cuts.push(Math.round((runStart + i - 1) / 2));
      }
      runStart = -1;
    }
  }
  if (runStart >= 0) {
    const runLen = len - runStart;
    if (runLen >= minRun && runStart > 1 && runStart < len - 1) {
      cuts.push(Math.round((runStart + len - 1) / 2));
    }
  }
  const spacedCuts = [];
  const minSpacing = Math.max(16, Math.round(len * 0.1));
  cuts.sort((a, b) => a - b).forEach((cut) => {
    const prev = spacedCuts[spacedCuts.length - 1];
    if (typeof prev !== 'number' || Math.abs(cut - prev) >= minSpacing) {
      spacedCuts.push(cut);
    }
  });
  if (spacedCuts.length > 4) {
    return [];
  }
  return spacedCuts;
}

function buildSplitRectsFromLines(job) {
  if (!job) return [];
  const lines = normalizeSplitLines(job.splitLines, job.width, job.height);
  const hasAnyLine = lines.vertical.length > 0 || lines.horizontal.length > 0;
  if (!hasAnyLine) {
    return [];
  }

  const xBounds = [0, ...lines.vertical.filter((x) => x > 0 && x < job.width), job.width].sort((a, b) => a - b);
  const yBounds = [0, ...lines.horizontal.filter((y) => y > 0 && y < job.height), job.height].sort((a, b) => a - b);
  const rects = [];
  for (let yi = 0; yi < yBounds.length - 1; yi++) {
    for (let xi = 0; xi < xBounds.length - 1; xi++) {
      const x = xBounds[xi];
      const y = yBounds[yi];
      const w = xBounds[xi + 1] - x;
      const h = yBounds[yi + 1] - y;
      if (w >= 1 && h >= 1) {
        rects.push({ x, y, w, h });
      }
    }
  }
  return rects;
}

function getSplitUniformTargetSize(rects, mode) {
  if (!Array.isArray(rects) || !rects.length) return null;
  if (mode !== 'max-rect' && mode !== 'max-square') return null;

  let maxW = 1;
  let maxH = 1;
  let maxSide = 1;
  rects.forEach((r) => {
    maxW = Math.max(maxW, Math.max(1, Math.round(r.w || 1)));
    maxH = Math.max(maxH, Math.max(1, Math.round(r.h || 1)));
    maxSide = Math.max(maxSide, Math.max(1, Math.round(Math.max(r.w || 1, r.h || 1))));
  });

  if (mode === 'max-square') {
    return { w: maxSide, h: maxSide };
  }
  return { w: maxW, h: maxH };
}

function getPieceSquareTargetSize(rect) {
  if (!rect) return { w: 1, h: 1 };
  const side = Math.max(1, Math.round(Math.max(rect.w || 1, rect.h || 1)));
  return { w: side, h: side };
}

function buildUniformSplitDrawPlan(rect, targetW, targetH, imageW, imageH) {
  const w = Math.max(1, Math.round(targetW));
  const h = Math.max(1, Math.round(targetH));
  const safe = clampSplitRect(rect, imageW, imageH);

  let srcX = safe.x;
  let srcY = safe.y;
  let srcW = safe.w;
  let srcH = safe.h;
  let dstX = Math.round((w - srcW) / 2);
  let dstY = Math.round((h - srcH) / 2);

  // 只取原切割框內容，若框比目標畫布大，再以中心裁切，不往外擴抓到其他物件。
  if (srcW > w) {
    const overflow = srcW - w;
    srcX += Math.floor(overflow / 2);
    srcW = w;
    dstX = 0;
  }
  if (srcH > h) {
    const overflow = srcH - h;
    srcY += Math.floor(overflow / 2);
    srcH = h;
    dstY = 0;
  }

  srcX = clamp(Math.round(srcX), 0, Math.max(0, imageW - 1));
  srcY = clamp(Math.round(srcY), 0, Math.max(0, imageH - 1));
  srcW = clamp(Math.round(srcW), 1, Math.max(1, imageW - srcX));
  srcH = clamp(Math.round(srcH), 1, Math.max(1, imageH - srcY));
  dstX = clamp(Math.round(dstX), 0, Math.max(0, w - srcW));
  dstY = clamp(Math.round(dstY), 0, Math.max(0, h - srcH));

  return {
    canvasW: w,
    canvasH: h,
    srcX,
    srcY,
    srcW,
    srcH,
    dstX,
    dstY
  };
}

function expandRectWithSeamPad(rect, width, height, seamPad) {
  const pad = Math.max(0, Math.round(seamPad) || 0);
  if (pad <= 0) return rect;
  const left = clamp(rect.x - pad, 0, width);
  const top = clamp(rect.y - pad, 0, height);
  const right = clamp(rect.x + rect.w + pad, 0, width);
  const bottom = clamp(rect.y + rect.h + pad, 0, height);
  return {
    x: left,
    y: top,
    w: Math.max(1, right - left),
    h: Math.max(1, bottom - top)
  };
}

function trimDuplicateEdgeRowsAndCols(canvas, maxTrim = 6, tolerance = 10) {
  if (!canvas) return canvas;
  const width = canvas.width;
  const height = canvas.height;
  if (!width || !height || width < 3 || height < 3) return canvas;

  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  const source = ctx.getImageData(0, 0, width, height);
  const data = source.data;
  const channelTolerance = clamp(Math.round(Number(tolerance) || 10), 1, 40);
  const alphaTolerance = Math.max(8, channelTolerance * 2);
  const similarityThreshold = 0.94;

  const pixelsSimilar = (idxA, idxB) => {
    const aA = data[idxA + 3];
    const aB = data[idxB + 3];
    if (aA <= 3 && aB <= 3) return true;
    if (Math.abs(aA - aB) > alphaTolerance) return false;
    const dr = Math.abs(data[idxA] - data[idxB]);
    const dg = Math.abs(data[idxA + 1] - data[idxB + 1]);
    const db = Math.abs(data[idxA + 2] - data[idxB + 2]);
    return dr <= channelTolerance && dg <= channelTolerance && db <= channelTolerance;
  };

  const rowsMatch = (y0, y1) => {
    let similar = 0;
    let idx0 = y0 * width * 4;
    let idx1 = y1 * width * 4;
    for (let x = 0; x < width; x++) {
      if (pixelsSimilar(idx0, idx1)) similar++;
      idx0 += 4;
      idx1 += 4;
    }
    return (similar / width) >= similarityThreshold;
  };

  const colsMatch = (x0, x1) => {
    let similar = 0;
    for (let y = 0; y < height; y++) {
      const idx0 = (y * width + x0) * 4;
      const idx1 = (y * width + x1) * 4;
      if (pixelsSimilar(idx0, idx1)) similar++;
    }
    return (similar / height) >= similarityThreshold;
  };

  let top = 0;
  let bottom = height;
  let left = 0;
  let right = width;
  let trimCount = 0;

  while (trimCount < maxTrim && top + 2 <= bottom - 1 && rowsMatch(top, top + 1)) {
    top += 1;
    trimCount += 1;
  }

  trimCount = 0;
  while (trimCount < maxTrim && bottom - 2 >= top + 1 && rowsMatch(bottom - 1, bottom - 2)) {
    bottom -= 1;
    trimCount += 1;
  }

  trimCount = 0;
  while (trimCount < maxTrim && left + 2 <= right - 1 && colsMatch(left, left + 1)) {
    left += 1;
    trimCount += 1;
  }

  trimCount = 0;
  while (trimCount < maxTrim && right - 2 >= left + 1 && colsMatch(right - 1, right - 2)) {
    right -= 1;
    trimCount += 1;
  }

  const targetW = Math.max(1, right - left);
  const targetH = Math.max(1, bottom - top);
  if (targetW === width && targetH === height) return canvas;

  const trimmed = document.createElement('canvas');
  trimmed.width = targetW;
  trimmed.height = targetH;
  const tctx = trimmed.getContext('2d');
  if (!tctx) return canvas;
  tctx.drawImage(canvas, left, top, targetW, targetH, 0, 0, targetW, targetH);
  return trimmed;
}

function hasCutoutMask(job) {
  const size = Math.max(1, (job?.width || 0) * (job?.height || 0));
  if (!job?.mask || job.mask.length !== size) return false;
  for (let i = 0; i < size; i++) {
    if (job.mask[i] < 250) return true;
  }
  return false;
}

function shouldApplyMaskForSplitOutput(mask, width, height, threshold = 24) {
  if (!mask || !width || !height) return false;
  const size = width * height;
  if (mask.length !== size) return false;

  const map = new Uint8Array(size);
  for (let i = 0; i < size; i++) {
    map[i] = mask[i] >= threshold ? 1 : 0;
  }
  const stats = analyzeForegroundMap(map, width, height);
  if (!stats) return false;
  const coverage = stats.coverage;
  if (coverage <= 0.015 || coverage >= 0.9) return false;
  if (stats.componentCount <= 0) return false;
  if (stats.largestImageRatio >= 0.94) return false;
  return true;
}

async function resolveSplitSourceImage(job, mode) {
  let useMask = hasCutoutMask(job);
  const shouldTryAutoMask = mode === 'split-smart' || mode === 'split-ai' || mode === 'split-manual';

  if (!useMask && shouldTryAutoMask) {
    try {
      const size = Math.max(1, job.width * job.height);
      let candidateMask = null;

      const foregroundMap = await buildSplitForegroundMap(job);
      if (foregroundMap && foregroundMap.length === size) {
        candidateMask = new Uint8ClampedArray(size);
        for (let i = 0; i < size; i++) {
          candidateMask[i] = foregroundMap[i] ? 255 : 0;
        }
        const feather = clamp(Number(moduleState.remove.auto.feather) || 0, 0, 6);
        if (feather > 0) {
          candidateMask = blurAlphaMask(candidateMask, job.width, job.height, feather);
        }
      }

      if (!candidateMask) {
        const rgba = await getSourceRgba(job);
        candidateMask = computeAutoMask(rgba, job.width, job.height, moduleState.remove.auto);
      }

      if (shouldApplyMaskForSplitOutput(candidateMask, job.width, job.height, Number(moduleState.remove.split.objectAlphaThreshold) || 24)) {
        job.mask = candidateMask;
        job.dirty = true;
        useMask = true;
      }
    } catch (error) {
      console.warn('切割前自動去背判斷失敗，改用原圖裁切:', error);
    }
  }

  if (!useMask) {
    return job.image;
  }
  return buildMaskedCanvas(job, null);
}

async function finalizeSplitJob(job, mode) {
  const isLineMode = mode === 'split-manual' && moduleState.remove.split.drawMode === 'line';
  const lineRects = buildSplitRectsFromLines(job);
  const hasManualRects = Array.isArray(job.splitRects) && job.splitRects.length > 0;
  const baseRects = isLineMode
    ? lineRects
    : (hasManualRects ? job.splitRects : lineRects);
  const rects = baseRects.map((r) => clampSplitRect(r, job.width, job.height)).filter((r) => r.w >= 1 && r.h >= 1);

  if (!rects.length) {
    throw new Error('尚未設定切割框或切割線');
  }

  clearSplitOutputs(job);

  const base = toSafeBaseName(job.fileName);
  const seamPad = isLineMode ? 0 : (Number(moduleState.remove.split.seamPad) || 0);
  let refinedRects = rects;
  const shouldRefineByForeground = (
    mode === 'split-smart' ||
    mode === 'split-ai' ||
    job.splitRectSource !== 'manual'
  ) && job.splitRectSource !== 'layout-panels';
  if (shouldRefineByForeground) {
    try {
      const foreground = await buildSplitForegroundMap(job);
      if (foreground) {
        const nextRects = refineSmartSplitRects(rects, foreground, job.width, job.height);
        if (nextRects.length) {
          refinedRects = nextRects;
        }
      }
    } catch (error) {
      console.warn('智慧切割精修失敗，改用原框輸出:', error);
    }
  }
  job.splitRects = refinedRects.slice();

  const paddedRects = refinedRects.map((r) => expandRectWithSeamPad(r, job.width, job.height, seamPad));
  // 版面卡片切割保留原始長寬比，避免橫圖/直圖被統一成方圖。
  const uniformMode = job.splitRectSource === 'layout-panels'
    ? 'none'
    : String(moduleState.remove.split.uniformOutput || 'none');
  const usePieceSquare = uniformMode === 'piece-square';
  const uniformTarget = getSplitUniformTargetSize(paddedRects, uniformMode);
  const useUniform = !!uniformTarget || usePieceSquare;
  const splitSourceImage = await resolveSplitSourceImage(job, mode);
  const outputs = [];
  for (let i = 0; i < paddedRects.length; i++) {
    const padded = paddedRects[i];
    const canvas = document.createElement('canvas');
    if (useUniform) {
      const target = usePieceSquare ? getPieceSquareTargetSize(padded) : uniformTarget;
      const plan = buildUniformSplitDrawPlan(padded, target.w, target.h, job.width, job.height);
      canvas.width = plan.canvasW;
      canvas.height = plan.canvasH;
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (plan.srcW > 0 && plan.srcH > 0) {
        ctx.drawImage(
          splitSourceImage,
          plan.srcX,
          plan.srcY,
          plan.srcW,
          plan.srcH,
          plan.dstX,
          plan.dstY,
          plan.srcW,
          plan.srcH
        );
      }
    } else {
      canvas.width = padded.w;
      canvas.height = padded.h;
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;
      ctx.drawImage(splitSourceImage, padded.x, padded.y, padded.w, padded.h, 0, 0, padded.w, padded.h);
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) continue;
    const outputCanvas = (moduleState.remove.split.trimEdges && !useUniform)
      ? trimDuplicateEdgeRowsAndCols(canvas, 6, moduleState.remove.split.trimEdgeTolerance)
      : canvas;
    const blob = await canvasToBlob(outputCanvas, 'image/png');
    if (!blob) continue;
    const url = URL.createObjectURL(blob);
    registerRemoveObjectUrl(url);
    outputs.push({
      blob,
      url,
      width: outputCanvas.width,
      height: outputCanvas.height,
      name: `${base}_part_${String(i + 1).padStart(2, '0')}.png`
    });
  }

  if (!outputs.length) {
    throw new Error('切割輸出失敗');
  }

  job.splitOutputs = outputs;
  job.status = 'done';
  job.statusLabel = `切割完成 ${outputs.length} 張`;
  if (mode === 'split-smart') {
    job.dirty = false;
  }
}

async function downloadCurrentSplitZip() {
  const job = getActiveJob();
  if (!job) {
    showToast('請先選擇圖片', 'warning');
    return;
  }

  try {
    if (!job.splitOutputs || !job.splitOutputs.length) {
      await finalizeSplitJob(job, moduleState.remove.mode);
    }
    const customNames = getSplitCustomNameList();
    const namedOutputs = collectSplitDownloadItems(job.splitOutputs, customNames).items;

    const JSZipClass = await ensureJSZip();
    if (!JSZipClass) {
      namedOutputs.forEach((item, idx) => {
        setTimeout(() => downloadBlob(item.blob, item.name), idx * 200);
      });
      showToast(`已下載 ${namedOutputs.length} 張切割圖片`, 'success');
      return;
    }

    const zip = new JSZipClass();
    namedOutputs.forEach((item) => zip.file(item.name, item.blob));
    const zipBlob = await zip.generateAsync({ type: 'blob' });
    downloadBlob(zipBlob, `${toSafeBaseName(job.fileName)}_split.zip`);
    showToast(`已下載切割 ZIP（${namedOutputs.length} 張）`, 'success');
  } catch (error) {
    showToast(`下載切割失敗: ${error.message}`, 'error');
  }
}

async function downloadAllSplitZip() {
  const jobs = moduleState.remove.jobs;
  if (!jobs.length) {
    showToast('沒有可切割圖片', 'warning');
    return;
  }

  for (const job of jobs) {
    if (!job.splitOutputs || !job.splitOutputs.length) {
      try {
        await finalizeSplitJob(job, moduleState.remove.mode);
      } catch (error) {
        // ignore single job failure and continue packaging successful ones
      }
    }
  }

  const JSZipClass = await ensureJSZip();
  const customNames = getSplitCustomNameList();
  const useCustomNames = customNames.length > 0;
  if (!JSZipClass) {
    let delay = 0;
    let indexOffset = 0;
    const usedNames = new Set();
    for (const job of jobs) {
      if (!job.splitOutputs || !job.splitOutputs.length) continue;
      const namedItems = collectSplitDownloadItems(job.splitOutputs, customNames, indexOffset, usedNames);
      indexOffset = namedItems.nextIndex;
      namedItems.items.forEach((item) => {
        setTimeout(() => downloadBlob(item.blob, item.name), delay);
        delay += 180;
      });
    }
    if (!delay) showToast('尚未產生切割結果', 'warning');
    else showToast('已逐張下載所有切割圖片', 'success');
    return;
  }

  const zip = new JSZipClass();
  let count = 0;
  if (useCustomNames) {
    let indexOffset = 0;
    const usedNames = new Set();
    for (const job of jobs) {
      if (!job.splitOutputs || !job.splitOutputs.length) continue;
      const namedItems = collectSplitDownloadItems(job.splitOutputs, customNames, indexOffset, usedNames);
      indexOffset = namedItems.nextIndex;
      namedItems.items.forEach((item) => {
        zip.file(item.name, item.blob);
        count++;
      });
    }
  } else {
    for (const job of jobs) {
      if (!job.splitOutputs || !job.splitOutputs.length) continue;
      const folder = zip.folder(toSafeBaseName(job.fileName));
      job.splitOutputs.forEach((item) => {
        folder.file(item.name, item.blob);
        count++;
      });
    }
  }
  if (!count) {
    showToast('尚未產生切割結果', 'warning');
    return;
  }
  const zipBlob = await zip.generateAsync({ type: 'blob' });
  downloadBlob(zipBlob, `all_split_results_${Date.now()}.zip`);
  showToast(`已下載全部切割 ZIP（${count} 張）`, 'success');
}

async function finalizeJobResult(job, mode) {
  const canvas = buildMaskedCanvas(job, null);
  const blob = await canvasToBlob(canvas, 'image/png');
  if (!blob) throw new Error('輸出 PNG 失敗');

  if (job.resultUrl) revokeRemoveObjectUrl(job.resultUrl);
  const resultUrl = URL.createObjectURL(blob);
  registerRemoveObjectUrl(resultUrl);

  job.resultBlob = blob;
  job.resultUrl = resultUrl;
  job.dirty = false;
  job.status = 'done';
  job.statusLabel = mode === 'auto' ? '自動完成' : mode === 'manual' ? '手動完成' : 'AI 完成';
}

function buildMaskedCanvas(job, maxDim = null) {
  const srcW = job.width;
  const srcH = job.height;
  const scale = maxDim ? Math.min(1, maxDim / Math.max(srcW, srcH)) : 1;
  const outW = Math.max(1, Math.round(srcW * scale));
  const outH = Math.max(1, Math.round(srcH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const srcRgba = job.sourceRgba;
  if (!srcRgba) {
    const temp = document.createElement('canvas');
    temp.width = srcW;
    temp.height = srcH;
    const tctx = temp.getContext('2d');
    if (tctx) {
      tctx.drawImage(job.image, 0, 0);
      job.sourceRgba = tctx.getImageData(0, 0, srcW, srcH).data;
    }
  }

  const rgba = job.sourceRgba;
  const outImage = ctx.createImageData(outW, outH);
  const outData = outImage.data;

  for (let y = 0; y < outH; y++) {
    const sy = Math.min(srcH - 1, Math.floor((y / outH) * srcH));
    for (let x = 0; x < outW; x++) {
      const sx = Math.min(srcW - 1, Math.floor((x / outW) * srcW));
      const srcIdx = sy * srcW + sx;
      const srcPix = srcIdx * 4;
      const outPix = (y * outW + x) * 4;

      outData[outPix] = rgba[srcPix];
      outData[outPix + 1] = rgba[srcPix + 1];
      outData[outPix + 2] = rgba[srcPix + 2];
      outData[outPix + 3] = Math.round((rgba[srcPix + 3] * job.mask[srcIdx]) / 255);
    }
  }

  ctx.putImageData(outImage, 0, 0);
  return canvas;
}

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve) => {
    if (typeof quality === 'number') {
      canvas.toBlob((blob) => resolve(blob), type, quality);
      return;
    }
    canvas.toBlob((blob) => resolve(blob), type);
  });
}

function resetCurrentMask() {
  if (moduleState.remove.mode.startsWith('split')) {
    clearCurrentSplitRects();
    return;
  }
  const job = getActiveJob();
  if (!job) {
    showToast('請先選擇圖片', 'warning');
    return;
  }
  job.mask.fill(255);
  job.dirty = true;
  job.status = 'edited';
  job.statusLabel = '蒙版已重置';
  renderJobsList();
  renderActiveJobPreview();
}

async function downloadCurrentResult() {
  if (moduleState.remove.mode.startsWith('split')) {
    await downloadCurrentSplitZip();
    return;
  }
  const job = getActiveJob();
  if (!job) {
    showToast('請先選擇圖片', 'warning');
    return;
  }

  try {
    if (!job.resultBlob || job.dirty) {
      await finalizeJobResult(job, moduleState.remove.mode);
    }

    const fileName = toPngName(job.fileName);
    downloadBlob(job.resultBlob, fileName);
    renderJobsList();
    renderActiveJobPreview();
  } catch (error) {
    showToast(`下載失敗: ${error.message}`, 'error');
  }
}

async function downloadAllResults() {
  if (moduleState.remove.mode.startsWith('split')) {
    await downloadAllSplitZip();
    return;
  }
  const jobs = moduleState.remove.jobs;
  if (!jobs.length) {
    showToast('沒有可下載的圖片', 'warning');
    return;
  }

  const readyJobs = [];
  for (const job of jobs) {
    try {
      if (!job.resultBlob || job.dirty) {
        await finalizeJobResult(job, job.status === 'done' ? 'manual' : moduleState.remove.mode);
      }
      readyJobs.push(job);
    } catch (error) {
      console.error('輸出失敗:', job.fileName, error);
      job.status = 'error';
      job.statusLabel = '輸出失敗';
    }
  }

  renderJobsList();
  renderActiveJobPreview();

  if (!readyJobs.length) {
    showToast('沒有成功輸出的圖片', 'error');
    return;
  }

  const JSZipClass = await ensureJSZip();
  if (JSZipClass) {
    const zip = new JSZipClass();
    readyJobs.forEach((job) => {
      zip.file(toPngName(job.fileName), job.resultBlob);
    });
    const zipBlob = await zip.generateAsync({ type: 'blob' });
    downloadBlob(zipBlob, `background_removed_${Date.now()}.zip`);
    showToast(`已打包 ${readyJobs.length} 張圖片`, 'success');
    return;
  }

  // fallback: 逐張下載
  readyJobs.forEach((job, index) => {
    setTimeout(() => {
      downloadBlob(job.resultBlob, toPngName(job.fileName));
    }, index * 250);
  });
  showToast(`已逐張下載 ${readyJobs.length} 張圖片`, 'success');
}

async function ensureJSZip() {
  if (window.JSZip) return window.JSZip;

  try {
    await new Promise((resolve, reject) => {
      const existing = document.querySelector('script[data-lib="jszip"]');
      if (existing) {
        existing.addEventListener('load', resolve, { once: true });
        existing.addEventListener('error', reject, { once: true });
        return;
      }

      const script = document.createElement('script');
      script.src = 'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js';
      script.async = true;
      script.dataset.lib = 'jszip';
      script.onload = resolve;
      script.onerror = reject;
      document.head.appendChild(script);
    });
  } catch (error) {
    console.warn('JSZip 載入失敗，改用逐張下載');
  }

  return window.JSZip || null;
}

function toPngName(fileName) {
  const base = String(fileName || 'output')
    .replace(/\.[^/.]+$/, '')
    .replace(/[\\/:*?"<>|]+/g, '_');
  return `${base}_removed.png`;
}

function generateAiJsonByMode(scope) {
  if (moduleState.remove.mode === 'split-ai') {
    generateSplitAiJson(scope);
    return;
  }
  generateAiJson(scope);
}

async function applyAiResponseJsonByMode() {
  if (moduleState.remove.mode === 'split-ai') {
    await applySplitAiResponseJson();
    return;
  }
  await applyAiResponseJson();
}

function generateSplitAiJson(scope) {
  const jobs = scope === 'all' ? moduleState.remove.jobs : [getActiveJob()].filter(Boolean);
  if (!jobs.length) {
    showToast('請先載入圖片', 'warning');
    return;
  }

  const extraPrompt = (document.getElementById('bg-ai-extra-prompt')?.value || '').trim();
  const payload = buildSplitAiPayload(jobs, scope, extraPrompt);
  const json = JSON.stringify(payload, null, 2);
  moduleState.remove.ai.requestJson = json;
  moduleState.remove.ai.requestScope = scope;

  const requestArea = document.getElementById('bg-ai-request-json');
  if (requestArea) requestArea.value = json;
  showToast(scope === 'all' ? '已產生批量切割 JSON' : '已產生目前切割 JSON', 'success');
}

function buildSplitAiPayload(jobs, scope, extraPrompt) {
  const images = jobs.map((job) => ({
    id: job.id,
    fileName: job.fileName,
    width: job.width,
    height: job.height,
    imageDataUrl: job.imageDataUrl
  }));

  const baseInstruction = [
    '任務名稱：image-split-request',
    '你是影像處理模型，請直接對輸入圖片產生可切割區塊，不要詢問額外資訊。',
    '你是圖片切割模型。',
    '請對每張圖片回傳可切割區塊 boxes，座標需對應原圖像素。',
    'boxes 每項格式為 {x,y,w,h,label}，不得超出圖片邊界。',
    '只輸出 JSON，不要 markdown。',
    '若無法判斷，至少回傳 1 個覆蓋全圖的 box。'
  ].join(' ');

  return {
    task: 'image-split-request',
    version: '1.0',
    createdAt: new Date().toISOString(),
    scope: scope === 'all' ? 'batch' : 'single',
    requester: '115.2.10-image-tools',
    executionMode: 'direct-image-split',
    images,
    prompt: extraPrompt ? `${baseInstruction} 額外要求：${extraPrompt}` : baseInstruction,
    expectedResponseSchema: {
      task: 'image-split-result',
      version: '1.0',
      results: [
        {
          id: 'string',
          fileName: 'string',
          boxes: [
            { x: 'number', y: 'number', w: 'number', h: 'number', label: 'string(optional)' }
          ],
          notes: 'string(optional)'
        }
      ]
    },
    responseTemplate: {
      task: 'image-split-result',
      version: '1.0',
      results: images.map((item) => ({
        id: item.id,
        fileName: item.fileName,
        boxes: [
          { x: 0, y: 0, w: item.width, h: item.height, label: 'part-1' }
        ],
        notes: ''
      }))
    }
  };
}

async function applySplitAiResponseJson() {
  const textarea = document.getElementById('bg-ai-response-json');
  const raw = textarea?.value?.trim() || '';
  if (!raw) {
    showToast('請貼上 AI 回傳 JSON', 'warning');
    return;
  }

  const parsed = extractFirstJsonObject(raw);
  if (!parsed) {
    showToast('JSON 解析失敗', 'error');
    return;
  }

  const items = Array.isArray(parsed.results) ? parsed.results : extractAiResultItems(parsed);
  if (!items.length) {
    showToast('找不到切割結果資料', 'error');
    return;
  }

  let applied = 0;
  for (const item of items) {
    const job = findJobForAiItem(item);
    if (!job) continue;

    try {
      const rects = parseSplitRectsFromAiItem(item, job.width, job.height);
      if (!rects.length) continue;
      job.splitRects = rects;
      await finalizeSplitJob(job, 'split-ai');
      applied++;
    } catch (error) {
      console.error('套用 AI 切割失敗:', error);
      job.status = 'error';
      job.statusLabel = 'AI 切割失敗';
    }
  }

  renderJobsList();
  renderActiveJobPreview();
  if (applied > 0) {
    showToast(`已套用 ${applied} 張 AI 切割結果`, 'success');
  } else {
    showToast('沒有可套用的 AI 切割結果', 'warning');
  }
}

function parseSplitRectsFromAiItem(item, width, height) {
  let candidates = [];

  if (Array.isArray(item.boxes)) candidates = candidates.concat(item.boxes);
  if (Array.isArray(item.rects)) candidates = candidates.concat(item.rects);
  if (Array.isArray(item.regions)) candidates = candidates.concat(item.regions);
  if (item.bbox) candidates.push(item.bbox);

  if (Array.isArray(item.polygons)) {
    item.polygons.forEach((poly) => {
      const points = Array.isArray(poly) ? poly : poly?.points;
      if (!Array.isArray(points) || points.length < 3) return;
      const xs = [];
      const ys = [];
      points.forEach((p) => {
        const [x, y] = normalizePoint(p);
        xs.push(x);
        ys.push(y);
      });
      const x = Math.min(...xs);
      const y = Math.min(...ys);
      const w = Math.max(...xs) - x;
      const h = Math.max(...ys) - y;
      candidates.push({ x, y, w, h });
    });
  }

  const rects = candidates
    .map((box) => normalizeSplitBox(box))
    .filter(Boolean)
    .map((r) => clampSplitRect(r, width, height))
    .filter((r) => r.w >= 8 && r.h >= 8);

  if (!rects.length) {
    rects.push({ x: 0, y: 0, w: width, h: height });
  }
  return rects;
}

function normalizeSplitBox(box) {
  if (Array.isArray(box) && box.length >= 4) {
    const x = Number(box[0]) || 0;
    const y = Number(box[1]) || 0;
    const w = Number(box[2]) || 0;
    const h = Number(box[3]) || 0;
    return { x, y, w, h };
  }

  if (box && typeof box === 'object') {
    if ('x1' in box && 'y1' in box && 'x2' in box && 'y2' in box) {
      const x1 = Number(box.x1) || 0;
      const y1 = Number(box.y1) || 0;
      const x2 = Number(box.x2) || 0;
      const y2 = Number(box.y2) || 0;
      return {
        x: Math.min(x1, x2),
        y: Math.min(y1, y2),
        w: Math.abs(x2 - x1),
        h: Math.abs(y2 - y1)
      };
    }
    return {
      x: Number(box.x ?? box.left) || 0,
      y: Number(box.y ?? box.top) || 0,
      w: Number(box.w ?? box.width) || 0,
      h: Number(box.h ?? box.height) || 0
    };
  }

  return null;
}

/**
 * AI JSON 流程
 */
function generateAiJson(scope) {
  const jobs = scope === 'all' ? moduleState.remove.jobs : [getActiveJob()].filter(Boolean);
  if (!jobs.length) {
    showToast('請先載入圖片', 'warning');
    return;
  }

  const extraPrompt = (document.getElementById('bg-ai-extra-prompt')?.value || '').trim();
  const payload = buildAiPayload(jobs, scope, extraPrompt);
  const json = JSON.stringify(payload, null, 2);
  moduleState.remove.ai.requestJson = json;
  moduleState.remove.ai.requestScope = scope;

  const requestArea = document.getElementById('bg-ai-request-json');
  if (requestArea) requestArea.value = json;

  showToast(scope === 'all' ? '已產生批量 JSON' : '已產生目前圖片 JSON', 'success');
}

function buildAiPayload(jobs, scope, extraPrompt) {
  const images = jobs.map((job) => ({
    id: job.id,
    fileName: job.fileName,
    mimeType: job.mimeType,
    width: job.width,
    height: job.height,
    imageDataUrl: job.imageDataUrl,
    seedMaskDataUrl: maskToDataUrl(job.mask, job.width, job.height)
  }));

  const baseInstruction = [
    '你正在處理一個可直接執行的去背任務。',
    '收到此 JSON 後請直接開始處理，不要反問，不要要求額外資訊。',
    '請逐一讀取 images[].imageDataUrl 對每張圖做去背，保留主體，移除背景。',
    '優先處理頭髮、透明邊緣、半透明物體（如紗、玻璃）並避免鋸齒。',
    '請只輸出符合 expectedResponseSchema 的 JSON 物件，不能有 markdown、註解或前後綴文字。',
    'maskDataUrl 必須是 data:image/png;base64,... 且寬高需與原圖一致。',
    'alpha 規則：0=透明背景、255=不透明前景。',
    '若可直接給完成圖，請放在 cutoutDataUrl。'
  ].join(' ');

  const strictReturnRules = [
    '只回傳單一 JSON 物件',
    'JSON 根層必須包含 task, version, results',
    'results 長度必須等於輸入 images 長度',
    'results[i].id 必須對應 images[i].id',
    '若某張失敗仍要回傳該項目，並在 notes 說明失敗原因'
  ];

  const responseTemplate = {
    task: 'background-removal-result',
    version: '1.0',
    results: images.map((item) => ({
      id: item.id,
      fileName: item.fileName,
      maskDataUrl: 'data:image/png;base64,...',
      cutoutDataUrl: null,
      confidence: 0.98,
      notes: ''
    }))
  };

  return {
    task: 'background-removal-request',
    version: '1.0',
    createdAt: new Date().toISOString(),
    scope: scope === 'all' ? 'batch' : 'single',
    requester: '115.2.10-image-tools',
    executionMode: 'direct-background-removal',
    executionPlan: {
      startImmediately: true,
      askFollowUpQuestions: false,
      inputField: 'images[].imageDataUrl',
      perImageOperation: 'remove-background-keep-main-subject',
      outputFormat: 'json-only',
      outputLanguage: 'zh-TW'
    },
    options: {
      preferredOutput: 'maskDataUrl',
      allowCutoutDataUrl: true,
      alphaRange: [0, 255],
      preserveEdgeDetails: true,
      preserveSemiTransparentRegions: true
    },
    images,
    strictReturnRules,
    prompt: extraPrompt ? `${baseInstruction} 額外要求：${extraPrompt}` : baseInstruction,
    expectedResponseSchema: {
      task: 'background-removal-result',
      version: '1.0',
      results: [
        {
          id: 'string',
          fileName: 'string',
          maskDataUrl: 'data:image/png;base64,...',
          cutoutDataUrl: 'data:image/png;base64,... (optional)',
          alphaMask: '[0..255] array (optional)',
          polygons: 'array (optional)',
          boxes: 'array (optional)',
          confidence: 'number (optional)',
          notes: 'string (optional)'
        }
      ]
    },
    responseTemplate
  };
}

function maskToDataUrl(mask, width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const imageData = ctx.createImageData(width, height);
  const data = imageData.data;
  for (let i = 0; i < mask.length; i++) {
    const v = mask[i];
    const p = i * 4;
    data[p] = v;
    data[p + 1] = v;
    data[p + 2] = v;
    data[p + 3] = 255;
  }
  ctx.putImageData(imageData, 0, 0);
  return canvas.toDataURL('image/png');
}

async function copyAiJsonToClipboard() {
  const requestArea = document.getElementById('bg-ai-request-json');
  const text = requestArea?.value?.trim() || '';
  if (!text) {
    showToast('沒有可複製的 JSON', 'warning');
    return;
  }

  const ok = await copyTextToClipboard(text);
  showToast(ok ? 'JSON 已複製' : '複製失敗', ok ? 'success' : 'error');
}

function downloadAiRequestJsonFile() {
  const requestArea = document.getElementById('bg-ai-request-json');
  const text = requestArea?.value?.trim() || moduleState.remove.ai.requestJson || '';
  if (!text) {
    showToast('請先產生 JSON', 'warning');
    return;
  }

  const scope = moduleState.remove.ai.requestScope || 'single';
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const prefix = moduleState.remove.mode === 'split-ai' ? 'image_split_request' : 'bg_remove_request';
  const fileName = `${prefix}_${scope}_${stamp}.json`;
  const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
  downloadBlob(blob, fileName);
  showToast(`已下載 ${fileName}`, 'success');
}

async function loadAiResponseFile(event) {
  const input = event?.target;
  const file = input?.files?.[0];
  if (!file) return;

  try {
    const text = await file.text();
    const area = document.getElementById('bg-ai-response-json');
    if (area) area.value = text;
    showToast(`已載入 ${file.name}`, 'success');
  } catch (error) {
    console.error('讀取回傳 JSON 檔失敗:', error);
    showToast('讀取回傳 JSON 檔失敗', 'error');
  } finally {
    input.value = '';
  }
}

async function applyAiResponseJson() {
  const textarea = document.getElementById('bg-ai-response-json');
  const raw = textarea?.value?.trim() || '';
  if (!raw) {
    showToast('請貼上 AI 回傳 JSON', 'warning');
    return;
  }

  const parsed = extractFirstJsonObject(raw);
  if (!parsed) {
    showToast('JSON 解析失敗', 'error');
    return;
  }

  const items = extractAiResultItems(parsed);
  if (!items.length) {
    showToast('找不到 results 資料', 'error');
    return;
  }

  let applied = 0;
  for (const item of items) {
    const job = findJobForAiItem(item);
    if (!job) continue;

    try {
      if (item.cutoutDataUrl || item.resultImageDataUrl) {
        await applyCutoutDataToJob(job, item.cutoutDataUrl || item.resultImageDataUrl);
      } else {
        const mask = await parseMaskFromAiItem(item, job.width, job.height);
        if (!mask) continue;
        job.mask = mask;
        job.dirty = true;
        await finalizeJobResult(job, 'ai');
      }
      job.status = 'done';
      job.statusLabel = 'AI 完成';
      applied++;
    } catch (error) {
      console.error('套用 AI 失敗:', error);
      job.status = 'error';
      job.statusLabel = 'AI 失敗';
    }
  }

  renderJobsList();
  renderActiveJobPreview();

  if (applied > 0) {
    showToast(`已套用 ${applied} 張 AI 結果`, 'success');
  } else {
    showToast('沒有可套用的 AI 結果', 'warning');
  }
}

function extractAiResultItems(parsed) {
  if (Array.isArray(parsed.results)) return parsed.results;
  if (Array.isArray(parsed.images)) return parsed.images;
  if (Array.isArray(parsed.data)) return parsed.data;
  if (parsed.result && typeof parsed.result === 'object') return [parsed.result];

  if (
    parsed.maskDataUrl ||
    parsed.alphaMask ||
    parsed.polygons ||
    parsed.boxes ||
    parsed.rects ||
    parsed.regions ||
    parsed.bbox ||
    parsed.cutoutDataUrl ||
    parsed.resultImageDataUrl
  ) {
    return [parsed];
  }
  return [];
}

function findJobForAiItem(item) {
  const keys = [
    item.id,
    item.imageId,
    item.fileName,
    item.filename,
    item.name
  ].filter(Boolean);

  for (const key of keys) {
    const byId = moduleState.remove.jobs.find((job) => job.id === key);
    if (byId) return byId;
    const byName = moduleState.remove.jobs.find((job) => job.fileName === key);
    if (byName) return byName;
  }

  if (moduleState.remove.jobs.length === 1) return moduleState.remove.jobs[0];
  return null;
}

async function applyCutoutDataToJob(job, dataUrl) {
  const cutoutImage = await loadImageFromDataUrl(dataUrl);
  const mask = await maskFromImageAlpha(cutoutImage, job.width, job.height);
  job.mask = mask;
  job.dirty = true;

  const blob = dataUrlToBlob(dataUrl);
  if (blob) {
    if (job.resultUrl) revokeRemoveObjectUrl(job.resultUrl);
    const url = URL.createObjectURL(blob);
    registerRemoveObjectUrl(url);
    job.resultBlob = blob;
    job.resultUrl = url;
    job.dirty = false;
  } else {
    await finalizeJobResult(job, 'ai');
  }
}

function dataUrlToBlob(dataUrl) {
  try {
    const [header, content] = dataUrl.split(',');
    if (!header || !content) return null;
    const mimeMatch = header.match(/data:(.*?);base64/);
    const mime = mimeMatch ? mimeMatch[1] : 'application/octet-stream';
    const bytes = atob(content);
    const array = new Uint8Array(bytes.length);
    for (let i = 0; i < bytes.length; i++) {
      array[i] = bytes.charCodeAt(i);
    }
    return new Blob([array], { type: mime });
  } catch (error) {
    console.warn('dataUrlToBlob 失敗:', error);
    return null;
  }
}

async function parseMaskFromAiItem(item, targetW, targetH) {
  if (typeof item.maskDataUrl === 'string' && item.maskDataUrl.startsWith('data:image')) {
    return maskFromDataUrl(item.maskDataUrl, targetW, targetH);
  }

  if (item.alphaMask) {
    const mask = parseAlphaMask(item.alphaMask, targetW, targetH);
    if (mask) return mask;
  }

  if (item.mask && typeof item.mask === 'object') {
    if (item.mask.data) {
      const mask = parseAlphaMask(item.mask, targetW, targetH);
      if (mask) return mask;
    }
  }

  if (item.polygons || item.boxes || item.bbox) {
    return maskFromGeometry(item, targetW, targetH);
  }

  return null;
}

async function maskFromDataUrl(dataUrl, targetW, targetH) {
  const img = await loadImageFromDataUrl(dataUrl);
  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, targetW, targetH);
  const rgba = ctx.getImageData(0, 0, targetW, targetH).data;
  const mask = new Uint8ClampedArray(targetW * targetH);
  for (let i = 0; i < mask.length; i++) {
    const p = i * 4;
    const alpha = rgba[p + 3];
    const gray = Math.round((rgba[p] + rgba[p + 1] + rgba[p + 2]) / 3);
    mask[i] = alpha < 250 ? alpha : gray;
  }
  return mask;
}

function parseAlphaMask(raw, targetW, targetH) {
  let arr = null;
  let width = targetW;
  let height = targetH;

  if (Array.isArray(raw)) {
    arr = raw.flat(Infinity);
  } else if (raw && typeof raw === 'object' && Array.isArray(raw.data)) {
    arr = raw.data.flat(Infinity);
    width = Number(raw.width) || targetW;
    height = Number(raw.height) || targetH;
  }

  if (!arr || !arr.length) return null;
  const normalized = new Uint8ClampedArray(arr.length);
  for (let i = 0; i < arr.length; i++) {
    let v = Number(arr[i]);
    if (!Number.isFinite(v)) v = 0;
    if (v <= 1) v *= 255;
    normalized[i] = clamp(Math.round(v), 0, 255);
  }

  if (width === targetW && height === targetH && normalized.length === targetW * targetH) {
    return normalized;
  }

  if (normalized.length !== width * height) return null;
  return resizeMask(normalized, width, height, targetW, targetH);
}

function resizeMask(mask, srcW, srcH, dstW, dstH) {
  const out = new Uint8ClampedArray(dstW * dstH);
  for (let y = 0; y < dstH; y++) {
    const sy = Math.min(srcH - 1, Math.floor((y / dstH) * srcH));
    for (let x = 0; x < dstW; x++) {
      const sx = Math.min(srcW - 1, Math.floor((x / dstW) * srcW));
      out[y * dstW + x] = mask[sy * srcW + sx];
    }
  }
  return out;
}

function maskFromGeometry(item, width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = 'black';
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = 'white';

  const polygons = Array.isArray(item.polygons) ? item.polygons : [];
  polygons.forEach((poly) => {
    const points = Array.isArray(poly) ? poly : poly?.points;
    if (!Array.isArray(points) || points.length < 3) return;
    ctx.beginPath();
    points.forEach((pt, index) => {
      const [x, y] = normalizePoint(pt);
      if (index === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.closePath();
    ctx.fill();
  });

  const boxes = []
    .concat(Array.isArray(item.boxes) ? item.boxes : [])
    .concat(item.bbox ? [item.bbox] : []);
  boxes.forEach((box) => {
    const rect = normalizeBox(box);
    if (!rect) return;
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
  });

  const rgba = ctx.getImageData(0, 0, width, height).data;
  const out = new Uint8ClampedArray(width * height);
  for (let i = 0; i < out.length; i++) {
    out[i] = rgba[i * 4];
  }
  return out;
}

function normalizePoint(pt) {
  if (Array.isArray(pt)) {
    return [Number(pt[0]) || 0, Number(pt[1]) || 0];
  }
  if (pt && typeof pt === 'object') {
    return [Number(pt.x) || 0, Number(pt.y) || 0];
  }
  return [0, 0];
}

function normalizeBox(box) {
  if (Array.isArray(box) && box.length >= 4) {
    return {
      x: Number(box[0]) || 0,
      y: Number(box[1]) || 0,
      w: Math.max(0, Number(box[2]) || 0),
      h: Math.max(0, Number(box[3]) || 0)
    };
  }
  if (box && typeof box === 'object') {
    return {
      x: Number(box.x) || 0,
      y: Number(box.y) || 0,
      w: Math.max(0, Number(box.w ?? box.width) || 0),
      h: Math.max(0, Number(box.h ?? box.height) || 0)
    };
  }
  return null;
}

async function maskFromImageAlpha(img, targetW, targetH) {
  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return new Uint8ClampedArray(targetW * targetH).fill(255);
  ctx.drawImage(img, 0, 0, targetW, targetH);
  const data = ctx.getImageData(0, 0, targetW, targetH).data;
  const mask = new Uint8ClampedArray(targetW * targetH);
  for (let i = 0; i < mask.length; i++) {
    mask[i] = data[i * 4 + 3];
  }
  return mask;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}
