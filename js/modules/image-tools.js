/**
 * 115.2.10 超級工具包 - 圖片工具模組
 * 內容：圖片壓縮 + 單張/批量去背（自動/手動/AI JSON）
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
    autoRun: true
  },
  remove: createRemoveState()
};

function createRemoveState() {
  return {
    jobs: [],
    activeJobId: null,
    mode: 'auto',
    auto: {
      tolerance: 28,
      edgePercent: 4,
      feather: 1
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
      rows: 2,
      cols: 2,
      detectGaps: true,
      gapThreshold: 10,
      minPiecePercent: 5,
      drawing: false,
      startPoint: null,
      tempRect: null
    },
    objectUrls: new Set()
  };
}

function resetRemoveState() {
  clearRemoveObjectUrls();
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
  setupToolTabs(context.tool);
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
        <p class="tool-desc">圖片壓縮、去背、切割流程整合：單張、批量、自動、手動、AI JSON 外送/回填</p>
      </div>

      <div class="image-tool-tabs">
        <button class="image-tab-btn active" data-image-tab="compress">圖片壓縮</button>
        <button class="image-tab-btn" data-image-tab="remove-bg">圖片去背</button>
      </div>

      <section id="image-tab-compress" class="image-tab-panel active">
        <div class="tool-section">
          <div class="result-header">
            <h3>一站式整合：去背 + 壓縮 + 轉檔</h3>
          </div>

          <div class="upload-area" id="unified-upload-area" style="margin-top: 12px;">
            <div class="upload-icon">整合</div>
            <div class="upload-text">同一個區域丟檔：單張或批量都可</div>
            <div class="upload-hint">可一次勾選去背、壓縮、轉檔；支援 JPG/PNG/WebP/HEIC/HEIF</div>
            <input type="file" id="img-unified-input" accept="image/*,.heic,.heif,.hif" multiple style="display:none;">
            <button class="btn btn-primary" id="btn-unified-select" style="margin-top: 16px;">
              選擇圖片
            </button>
          </div>

          <div class="compress-controls-grid" style="margin-top: 14px;">
            <div class="bg-control-item">
              <label>處理功能（可複選）</label>
              <div class="unified-check-list">
                <label class="unified-check-row">
                  <input type="checkbox" id="unified-op-remove-bg">
                  自動去背
                </label>
                <label class="unified-check-row">
                  <input type="checkbox" id="unified-op-compress" checked>
                  壓縮 / 縮圖
                </label>
                <label class="unified-check-row">
                  <input type="checkbox" id="unified-op-convert" checked>
                  轉檔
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
                  <input type="radio" name="unified-output-mode" value="zip" checked>
                  輸出 ZIP 壓縮檔
                </label>
                <label class="unified-check-row">
                  <input type="radio" name="unified-output-mode" value="single">
                  逐張單檔下載
                </label>
                <label class="unified-check-row">
                  <input type="checkbox" id="unified-auto-run" checked>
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
            <h3>壓縮轉檔（舊版區塊）</h3>
          </div>
          <div class="upload-area" id="upload-area">
            <div class="upload-icon">檔案</div>
            <div class="upload-text">點擊或拖曳圖片至此</div>
            <div class="upload-hint">支援 JPG、PNG、WebP、HEIC/HEIF（HEIC 會自動轉換），單檔最大 10MB</div>
            <input type="file" id="img-compress-input" accept="image/*,.heic,.heif,.hif" style="display:none;">
            <button class="btn btn-primary" id="btn-compress-select" style="margin-top: 16px;">
              選擇圖片
            </button>
          </div>

          <div class="compress-controls-grid" style="margin-top: 16px;">
            <div class="bg-control-item">
              <label for="compress-output-format">輸出格式（轉檔）</label>
              <select id="compress-output-format" class="bg-control-input">
                <option value="auto">自動（沿用來源，無法沿用則 JPG）</option>
                <option value="image/jpeg">JPG</option>
                <option value="image/png">PNG</option>
                <option value="image/webp">WebP</option>
              </select>
            </div>
            <div class="bg-control-item">
              <label for="compress-quality">壓縮品質：<span id="compress-quality-val">82</span>%</label>
              <input id="compress-quality" class="bg-control-input" type="range" min="40" max="100" step="1" value="82">
            </div>
            <div class="bg-control-item">
              <label for="compress-max-dim">最大邊長</label>
              <select id="compress-max-dim" class="bg-control-input">
                <option value="2048">2048 px（預設）</option>
                <option value="1600">1600 px</option>
                <option value="1280">1280 px</option>
                <option value="0">不縮放（保留原尺寸）</option>
              </select>
            </div>
            <div class="bg-control-item">
              <label style="display:flex; gap:8px; align-items:center; margin-bottom:0;">
                <input type="checkbox" id="compress-jpeg-white-bg" checked>
                JPG 輸出時填白底（避免透明變黑）
              </label>
            </div>
          </div>

          <div class="tool-section" style="margin-top: 16px;">
            <div class="result-header">
              <h3>批量壓縮轉檔</h3>
            </div>

            <div class="upload-area" id="upload-area-batch" style="margin-top: 12px;">
              <div class="upload-icon">批量</div>
              <div class="upload-text">拖曳多張圖片到這裡</div>
              <div class="upload-hint">會套用上方設定逐張轉檔，完成後自動下載</div>
              <input type="file" id="img-compress-batch-input" accept="image/*,.heic,.heif,.hif" multiple style="display:none;">
              <button class="btn btn-primary" id="btn-compress-batch-select" style="margin-top: 16px;">
                選擇多張圖片
              </button>
            </div>

            <div class="tool-actions" style="margin-top: 10px;">
              <label style="display:flex; align-items:center; gap:8px;">
                <input type="checkbox" id="compress-batch-auto-download" checked>
                完成後自動下載（ZIP）
              </label>
              <button class="btn btn-secondary" id="btn-compress-batch-clear">清空批量清單</button>
            </div>

            <div id="compress-batch-status" class="batch-status">尚未加入批量任務</div>
            <div id="compress-batch-list" class="batch-list"></div>
          </div>

          <div id="compress-result" style="display:none; margin-top: 24px;">
            <div class="result-header">
              <h3>壓縮 + 轉檔結果</h3>
            </div>

            <div class="result-stats">
              <div class="stat-item">
                <div class="stat-label">原始大小</div>
                <div class="stat-value" id="size-original">-</div>
              </div>
              <div class="stat-arrow">→</div>
              <div class="stat-item">
                <div class="stat-label">壓縮後</div>
                <div class="stat-value" id="size-compressed">-</div>
              </div>
              <div class="stat-item stat-highlight">
                <div class="stat-label">節省空間</div>
                <div class="stat-value" id="size-saved">-</div>
              </div>
            </div>

            <div class="image-comparison" style="margin-top: 24px;">
              <div class="comparison-item">
                <div class="comparison-label">原始圖片</div>
                <div class="image-wrapper">
                  <img id="img-original" class="preview-image" alt="原始圖片">
                </div>
                <div class="image-info" id="info-original">-</div>
              </div>

              <div class="comparison-item">
                <div class="comparison-label">壓縮後</div>
                <div class="image-wrapper">
                  <img id="img-preview" class="preview-image" alt="壓縮後">
                </div>
                <div class="image-info" id="info-compressed">-</div>
              </div>
            </div>

            <div class="tool-actions" style="margin-top: 24px;">
              <a id="download-compress" class="btn btn-success" download="compressed.jpg">下載壓縮圖片</a>
              <button class="btn btn-secondary" id="btn-compress-reset">重新選擇</button>
            </div>
          </div>
        </div>
      </section>

      <section id="image-tab-remove-bg" class="image-tab-panel">
        <div class="tool-section">
          <div class="upload-area" id="bg-upload-area">
            <div class="upload-icon">去背</div>
            <div class="upload-text">上傳要去背的圖片（可多選）</div>
            <div class="upload-hint">支援單張與批量，建議 PNG/JPG/WebP</div>
            <input type="file" id="bg-remove-input" accept="image/*" multiple style="display:none;">
            <button class="btn btn-primary" id="btn-bg-select" style="margin-top:16px;">選擇圖片</button>
          </div>
        </div>

        <div class="tool-section">
          <div class="bg-controls-grid">
            <div class="bg-control-item">
              <label for="bg-mode-select">模式</label>
              <select id="bg-mode-select" class="bg-control-input">
                <option value="auto">自動去背（本地演算法）</option>
                <option value="manual">手動去背（筆刷保留/移除）</option>
                <option value="ai">AI 去背（輸出 JSON 給外部 AI）</option>
                <option value="split-manual">手動切割（拖曳框選）</option>
                <option value="split-smart">智慧切割（留白 + 網格）</option>
                <option value="split-ai">AI 切割（輸出 JSON 給外部 AI）</option>
              </select>
            </div>
            <div class="bg-control-item">
              <label for="bg-auto-tolerance">色差容差：<span id="bg-auto-tolerance-val">28</span></label>
              <input id="bg-auto-tolerance" class="bg-control-input" type="range" min="8" max="80" step="1" value="28">
            </div>
            <div class="bg-control-item">
              <label for="bg-auto-edge">邊緣採樣：<span id="bg-auto-edge-val">4</span>%</label>
              <input id="bg-auto-edge" class="bg-control-input" type="range" min="1" max="20" step="1" value="4">
            </div>
            <div class="bg-control-item">
              <label for="bg-auto-feather">羽化：<span id="bg-auto-feather-val">1</span></label>
              <input id="bg-auto-feather" class="bg-control-input" type="range" min="0" max="6" step="1" value="1">
            </div>
          </div>

          <div id="bg-manual-controls" class="mode-controls" style="display:none;">
            <div class="manual-tool-row">
              <button id="bg-tool-erase" class="btn btn-primary manual-tool-btn active">筆刷移除</button>
              <button id="bg-tool-keep" class="btn btn-secondary manual-tool-btn">筆刷保留</button>
              <label class="manual-range-label">筆刷大小：<span id="bg-brush-size-val">26</span></label>
              <input id="bg-brush-size" type="range" min="6" max="120" step="1" value="26">
            </div>
            <p class="mode-note">手動模式：在左側原圖直接塗抹。移除=變透明，保留=恢復不透明。</p>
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
            <div class="bg-controls-grid">
              <div class="bg-control-item">
                <label for="bg-split-rows">智慧切割列數</label>
                <input id="bg-split-rows" class="bg-control-input" type="number" min="1" max="8" step="1" value="2">
              </div>
              <div class="bg-control-item">
                <label for="bg-split-cols">智慧切割欄數</label>
                <input id="bg-split-cols" class="bg-control-input" type="number" min="1" max="8" step="1" value="2">
              </div>
              <div class="bg-control-item">
                <label for="bg-split-gap-threshold">留白偵測閾值：<span id="bg-split-gap-threshold-val">10</span></label>
                <input id="bg-split-gap-threshold" class="bg-control-input" type="range" min="2" max="40" step="1" value="10">
              </div>
              <div class="bg-control-item">
                <label for="bg-split-min-piece">最小碎片：<span id="bg-split-min-piece-val">5</span>%</label>
                <input id="bg-split-min-piece" class="bg-control-input" type="range" min="1" max="20" step="1" value="5">
              </div>
              <div class="bg-control-item">
                <label style="display:flex; align-items:center; gap:8px; margin-bottom:0;">
                  <input id="bg-split-detect-gaps" type="checkbox" checked>
                  智慧模式優先偵測留白分隔線
                </label>
              </div>
            </div>
            <div class="tool-actions" style="margin-top:10px;">
              <button id="bg-split-clear-rects" class="btn btn-secondary">清空切割框</button>
              <button id="bg-split-download-current" class="btn btn-success">下載目前切割（ZIP）</button>
              <button id="bg-split-download-all" class="btn btn-secondary">下載全部切割（ZIP）</button>
            </div>
            <p id="bg-split-mode-note" class="mode-note">手動切割：在左側原圖拖曳建立切割框。智慧切割：可自動偵測留白區域並切塊。</p>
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
                    <div class="comparison-label">原圖 / 手動編輯區</div>
                    <div class="canvas-stack">
                      <canvas id="bg-original-canvas"></canvas>
                      <canvas id="bg-overlay-canvas"></canvas>
                    </div>
                    <div id="bg-original-info" class="image-info">-</div>
                  </div>

                  <div class="comparison-item">
                    <div class="comparison-label">去背結果</div>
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

        .image-tool-tabs {
          display: flex;
          gap: 8px;
          margin-bottom: 16px;
          flex-wrap: wrap;
        }

        .image-tab-btn {
          border: 1px solid var(--color-border);
          background: var(--color-surface);
          color: var(--color-text);
          padding: 10px 14px;
          border-radius: 8px;
          font-size: 14px;
          cursor: pointer;
        }

        .image-tab-btn.active {
          border-color: var(--color-primary);
          color: var(--color-primary);
          background: rgba(59, 130, 246, 0.08);
        }

        .image-tab-panel { display: none; }
        .image-tab-panel.active { display: block; }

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
          grid-template-columns: minmax(220px, 280px) 1fr;
          gap: 14px;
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
          .bg-main-layout {
            grid-template-columns: 1fr;
          }
        }
      </style>
    </div>
  `;
}

/**
 * 分頁切換
 */
function setupToolTabs(initialTab = 'compress') {
  const tabButtons = Array.from(document.querySelectorAll('.image-tab-btn'));
  const panels = {
    compress: document.getElementById('image-tab-compress'),
    'remove-bg': document.getElementById('image-tab-remove-bg')
  };

  const activateTab = (tab) => {
    const target = panels[tab] ? tab : 'compress';
    tabButtons.forEach((item) => {
      item.classList.toggle('active', item.dataset.imageTab === target);
    });
    Object.entries(panels).forEach(([key, panel]) => {
      if (!panel) return;
      panel.classList.toggle('active', key === target);
    });
  };

  tabButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      activateTab(btn.dataset.imageTab);
    });
  });

  activateTab(initialTab);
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
  const removeBgToggle = document.getElementById('unified-op-remove-bg');
  const compressToggle = document.getElementById('unified-op-compress');
  const convertToggle = document.getElementById('unified-op-convert');
  const qualityInput = document.getElementById('unified-quality');
  const qualityVal = document.getElementById('unified-quality-val');
  const toleranceInput = document.getElementById('unified-bg-tolerance');
  const toleranceVal = document.getElementById('unified-bg-tolerance-val');
  const edgeInput = document.getElementById('unified-bg-edge');
  const edgeVal = document.getElementById('unified-bg-edge-val');
  const featherInput = document.getElementById('unified-bg-feather');
  const featherVal = document.getElementById('unified-bg-feather-val');
  const autoRunInput = document.getElementById('unified-auto-run');

  if (
    !input ||
    !uploadArea ||
    !selectBtn ||
    !runBtn ||
    !clearBtn ||
    !removeBgToggle ||
    !compressToggle ||
    !convertToggle ||
    !qualityInput ||
    !qualityVal ||
    !toleranceInput ||
    !toleranceVal ||
    !edgeInput ||
    !edgeVal ||
    !featherInput ||
    !featherVal ||
    !autoRunInput
  ) return;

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

  autoRunInput.addEventListener('change', () => {
    moduleState.unified.autoRun = !!autoRunInput.checked;
  });
  moduleState.unified.autoRun = !!autoRunInput.checked;

  qualityInput.addEventListener('input', () => {
    qualityVal.textContent = String(qualityInput.value);
  });
  toleranceInput.addEventListener('input', () => {
    toleranceVal.textContent = String(toleranceInput.value);
  });
  edgeInput.addEventListener('input', () => {
    edgeVal.textContent = String(edgeInput.value);
  });
  featherInput.addEventListener('input', () => {
    featherVal.textContent = String(featherInput.value);
  });

  removeBgToggle.addEventListener('change', updateUnifiedControlState);
  compressToggle.addEventListener('change', updateUnifiedControlState);
  convertToggle.addEventListener('change', updateUnifiedControlState);

  qualityVal.textContent = String(qualityInput.value);
  toleranceVal.textContent = String(toleranceInput.value);
  edgeVal.textContent = String(edgeInput.value);
  featherVal.textContent = String(featherInput.value);

  updateUnifiedControlState();
  renderUnifiedList();
}

function updateUnifiedControlState() {
  const removeBg = !!document.getElementById('unified-op-remove-bg')?.checked;
  const compress = !!document.getElementById('unified-op-compress')?.checked;
  const convert = !!document.getElementById('unified-op-convert')?.checked;

  const removeSettings = document.getElementById('unified-remove-settings');
  const outputFormat = document.getElementById('unified-output-format');
  const quality = document.getElementById('unified-quality');
  const maxDim = document.getElementById('unified-max-dim');
  const qualityLabel = document.querySelector('label[for="unified-quality"]');
  const maxDimLabel = document.querySelector('label[for="unified-max-dim"]');

  if (removeSettings) removeSettings.style.display = removeBg ? 'block' : 'none';

  if (outputFormat) {
    outputFormat.disabled = !convert;
    if (!convert) outputFormat.classList.add('disabled');
    else outputFormat.classList.remove('disabled');
  }

  if (quality) quality.disabled = !compress;
  if (maxDim) maxDim.disabled = !compress;
  if (qualityLabel) qualityLabel.style.opacity = compress ? '1' : '0.55';
  if (maxDimLabel) maxDimLabel.style.opacity = compress ? '1' : '0.55';

  const statusEl = document.getElementById('unified-status');
  if (!statusEl || moduleState.unified.jobs.length) return;
  if (!removeBg && !compress && !convert) {
    statusEl.textContent = '請至少勾選 1 種處理功能';
    return;
  }
  statusEl.textContent = '尚未加入任務';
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
  renderUnifiedList();
}

function getUnifiedSettings() {
  const removeBg = !!document.getElementById('unified-op-remove-bg')?.checked;
  const compress = !!document.getElementById('unified-op-compress')?.checked;
  const convert = !!document.getElementById('unified-op-convert')?.checked;
  const outputFormat = document.getElementById('unified-output-format')?.value || 'auto';
  const qualityRaw = Number(document.getElementById('unified-quality')?.value || 82);
  const quality = clamp(qualityRaw / 100, 0.4, 1);
  const maxDimRaw = Number(document.getElementById('unified-max-dim')?.value || 2048);
  const maxDim = maxDimRaw > 0 ? maxDimRaw : 0;
  const jpegWhiteBg = !!document.getElementById('unified-jpeg-white-bg')?.checked;
  const outputMode = document.querySelector('input[name="unified-output-mode"]:checked')?.value === 'single'
    ? 'single'
    : 'zip';
  const auto = {
    tolerance: clamp(Number(document.getElementById('unified-bg-tolerance')?.value || 28), 8, 80),
    edgePercent: clamp(Number(document.getElementById('unified-bg-edge')?.value || 4), 1, 20),
    feather: clamp(Number(document.getElementById('unified-bg-feather')?.value || 1), 0, 6)
  };

  return {
    removeBg,
    compress,
    convert,
    outputFormat,
    quality,
    maxDim,
    jpegWhiteBg,
    outputMode,
    auto
  };
}

function hasUnifiedOperation(settings) {
  return !!(settings.removeBg || settings.compress || settings.convert);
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

  if (!input || !uploadArea || !selectBtn) return;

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
    await addRemoveFiles(Array.from(files));
  });

  input.addEventListener('change', async () => {
    await addRemoveFiles(Array.from(input.files || []));
    input.value = '';
  });

  const modeSelect = document.getElementById('bg-mode-select');
  const tolerance = document.getElementById('bg-auto-tolerance');
  const edge = document.getElementById('bg-auto-edge');
  const feather = document.getElementById('bg-auto-feather');
  const brush = document.getElementById('bg-brush-size');
  const splitRows = document.getElementById('bg-split-rows');
  const splitCols = document.getElementById('bg-split-cols');
  const splitGapThreshold = document.getElementById('bg-split-gap-threshold');
  const splitMinPiece = document.getElementById('bg-split-min-piece');
  const splitDetectGaps = document.getElementById('bg-split-detect-gaps');

  modeSelect.addEventListener('change', () => {
    moduleState.remove.mode = modeSelect.value;
    updateModePanels();
    renderActiveJobPreview();
  });

  tolerance.addEventListener('input', () => {
    moduleState.remove.auto.tolerance = Number(tolerance.value);
    setText('bg-auto-tolerance-val', String(moduleState.remove.auto.tolerance));
  });
  edge.addEventListener('input', () => {
    moduleState.remove.auto.edgePercent = Number(edge.value);
    setText('bg-auto-edge-val', String(moduleState.remove.auto.edgePercent));
  });
  feather.addEventListener('input', () => {
    moduleState.remove.auto.feather = Number(feather.value);
    setText('bg-auto-feather-val', String(moduleState.remove.auto.feather));
  });
  brush.addEventListener('input', () => {
    moduleState.remove.manual.brushSize = Number(brush.value);
    setText('bg-brush-size-val', String(moduleState.remove.manual.brushSize));
  });
  splitRows.addEventListener('input', () => {
    moduleState.remove.split.rows = clamp(Number(splitRows.value) || 2, 1, 8);
  });
  splitCols.addEventListener('input', () => {
    moduleState.remove.split.cols = clamp(Number(splitCols.value) || 2, 1, 8);
  });
  splitGapThreshold.addEventListener('input', () => {
    moduleState.remove.split.gapThreshold = clamp(Number(splitGapThreshold.value) || 10, 2, 40);
    setText('bg-split-gap-threshold-val', String(moduleState.remove.split.gapThreshold));
  });
  splitMinPiece.addEventListener('input', () => {
    moduleState.remove.split.minPiecePercent = clamp(Number(splitMinPiece.value) || 5, 1, 20);
    setText('bg-split-min-piece-val', String(moduleState.remove.split.minPiecePercent));
  });
  splitDetectGaps.addEventListener('change', () => {
    moduleState.remove.split.detectGaps = !!splitDetectGaps.checked;
  });

  const toolErase = document.getElementById('bg-tool-erase');
  const toolKeep = document.getElementById('bg-tool-keep');
  toolErase.addEventListener('click', () => setManualTool('erase'));
  toolKeep.addEventListener('click', () => setManualTool('keep'));

  const jobsList = document.getElementById('bg-jobs-list');
  jobsList.addEventListener('click', (e) => {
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

  document.getElementById('bg-process-current').addEventListener('click', () => processCurrentByMode());
  document.getElementById('bg-process-all').addEventListener('click', () => processAllByMode());
  document.getElementById('bg-reset-current').addEventListener('click', () => resetCurrentMask());
  document.getElementById('bg-clear-all').addEventListener('click', () => clearAllRemoveJobs());
  document.getElementById('bg-download-current').addEventListener('click', () => downloadCurrentResult());
  document.getElementById('bg-download-all').addEventListener('click', () => downloadAllResults());

  document.getElementById('bg-ai-generate-current').addEventListener('click', () => generateAiJsonByMode('current'));
  document.getElementById('bg-ai-generate-all').addEventListener('click', () => generateAiJsonByMode('all'));
  document.getElementById('bg-ai-copy-json').addEventListener('click', copyAiJsonToClipboard);
  document.getElementById('bg-ai-download-json').addEventListener('click', downloadAiRequestJsonFile);
  document.getElementById('bg-ai-load-response-file').addEventListener('click', () => {
    const inputFile = document.getElementById('bg-ai-response-file');
    if (inputFile) inputFile.click();
  });
  document.getElementById('bg-ai-response-file').addEventListener('change', loadAiResponseFile);
  document.getElementById('bg-ai-apply-json').addEventListener('click', applyAiResponseJsonByMode);
  document.getElementById('bg-split-clear-rects').addEventListener('click', clearCurrentSplitRects);
  document.getElementById('bg-split-download-current').addEventListener('click', downloadCurrentSplitZip);
  document.getElementById('bg-split-download-all').addEventListener('click', downloadAllSplitZip);

  setupManualCanvasDrawing();
  updateModePanels();
  renderJobsList();
  renderActiveJobPreview();
}

function setText(id, text) {
  const el = document.getElementById(id);
  if (el) el.textContent = text;
}

function setManualTool(tool) {
  moduleState.remove.manual.tool = tool === 'keep' ? 'keep' : 'erase';
  const eraseBtn = document.getElementById('bg-tool-erase');
  const keepBtn = document.getElementById('bg-tool-keep');
  eraseBtn.classList.toggle('active', moduleState.remove.manual.tool === 'erase');
  keepBtn.classList.toggle('active', moduleState.remove.manual.tool === 'keep');
}

function updateModePanels() {
  const mode = moduleState.remove.mode;
  const manualWrap = document.getElementById('bg-manual-controls');
  const aiWrap = document.getElementById('bg-ai-controls');
  const splitWrap = document.getElementById('bg-split-controls');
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

  const isSplitMode = mode.startsWith('split');
  const isAiMode = mode === 'ai' || mode === 'split-ai';

  if (mode !== 'split-manual') {
    moduleState.remove.split.drawing = false;
    moduleState.remove.split.startPoint = null;
    moduleState.remove.split.tempRect = null;
  }

  if (manualWrap) manualWrap.style.display = mode === 'manual' ? 'block' : 'none';
  if (aiWrap) aiWrap.style.display = isAiMode ? 'block' : 'none';
  if (splitWrap) splitWrap.style.display = isSplitMode ? 'block' : 'none';

  if (overlay) {
    overlay.style.pointerEvents = (mode === 'manual' || mode === 'split-manual') ? 'auto' : 'none';
    overlay.style.cursor = (mode === 'manual' || mode === 'split-manual') ? 'crosshair' : 'default';
  }

  if (processCurrentBtn) {
    if (mode === 'ai' || mode === 'split-ai') {
      processCurrentBtn.textContent = '產生目前圖片 JSON';
    } else if (isSplitMode) {
      processCurrentBtn.textContent = '切割目前圖片';
    } else {
      processCurrentBtn.textContent = '套用到目前圖片';
    }
  }
  if (processAllBtn) {
    if (mode === 'ai' || mode === 'split-ai') {
      processAllBtn.textContent = '產生批量 JSON';
    } else if (isSplitMode) {
      processAllBtn.textContent = '批量切割全部';
    } else {
      processAllBtn.textContent = '批量套用全部';
    }
  }

  if (resetBtn) {
    resetBtn.textContent = isSplitMode ? '清空目前切割框' : '重置目前蒙版';
  }
  if (dlCurrentBtn) {
    dlCurrentBtn.textContent = isSplitMode ? '下載目前切割（ZIP）' : '下載目前 PNG';
  }
  if (dlAllBtn) {
    dlAllBtn.textContent = isSplitMode ? '下載全部切割（ZIP）' : '批量下載全部';
  }

  if (aiRequestLabel) {
    aiRequestLabel.textContent = mode === 'split-ai' ? '送外部 AI 的切割 JSON' : '送外部 AI 的完整 JSON';
  }
  if (aiResponseLabel) {
    aiResponseLabel.textContent = mode === 'split-ai' ? '貼回外部 AI 切割結果 JSON' : '貼回外部 AI 回傳 JSON';
  }
  if (aiApplyBtn) {
    aiApplyBtn.textContent = mode === 'split-ai' ? '套用 AI 切割結果' : '套用 AI 回傳結果';
  }
  if (aiResponseArea) {
    aiResponseArea.placeholder = mode === 'split-ai'
      ? '支援 results[].boxes / polygons / bbox（座標需對應原圖）'
      : '支援 results[].maskDataUrl / alphaMask / polygons / cutoutDataUrl';
  }
}

async function addRemoveFiles(files) {
  const imageFiles = files.filter((file) => isLikelyImageFile(file));
  if (!imageFiles.length) {
    showToast('請選擇圖片檔案', 'warning');
    return;
  }

  for (const file of imageFiles) {
    try {
      const job = await buildRemoveJob(file);
      moduleState.remove.jobs.push(job);
      if (!moduleState.remove.activeJobId) {
        moduleState.remove.activeJobId = job.id;
      }
    } catch (error) {
      console.error('載入圖片失敗:', error);
      showToast(`圖片載入失敗: ${file.name}`, 'error');
    }
  }

  renderJobsList();
  renderActiveJobPreview();
  showToast(`已加入 ${imageFiles.length} 張圖片`, 'success');
}

async function buildRemoveJob(file) {
  const normalized = await normalizeImageFileForBrowser(file);
  const workFile = normalized.file;
  const dataUrl = await fileToDataUrl(workFile);
  const image = await loadImageFromDataUrl(dataUrl);
  const id = `bg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const size = image.width * image.height;

  return {
    id,
    fileName: file.name,
    mimeType: workFile.type || file.type || 'image/png',
    sourceSize: file.size,
    width: image.width,
    height: image.height,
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
    splitOutputs: []
  };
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
}

function removeJobById(jobId) {
  const idx = moduleState.remove.jobs.findIndex((job) => job.id === jobId);
  if (idx < 0) return;

  const [removed] = moduleState.remove.jobs.splice(idx, 1);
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

  grid.innerHTML = outputs.map((item, idx) => `
    <div class="split-result-card">
      <img src="${item.url}" alt="切割 ${idx + 1}">
      <div class="split-result-meta">#${idx + 1} ｜ ${item.width}×${item.height}</div>
      <a class="btn btn-secondary" href="${item.url}" download="${item.name}" style="text-align:center;">下載</a>
    </div>
  `).join('');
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

  ctx.save();
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(22, 163, 74, 0.95)';
  ctx.fillStyle = 'rgba(22, 163, 74, 0.14)';
  ctx.font = '12px sans-serif';

  rects.forEach((r, index) => {
    const x = r.x * sx;
    const y = r.y * sy;
    const w = r.w * sx;
    const h = r.h * sy;
    ctx.fillRect(x, y, w, h);
    ctx.strokeRect(x, y, w, h);
    ctx.fillStyle = 'rgba(22, 163, 74, 0.95)';
    ctx.fillText(String(index + 1), x + 6, y + 16);
    ctx.fillStyle = 'rgba(22, 163, 74, 0.14)';
  });

  const tmp = moduleState.remove.split.tempRect;
  if (tmp) {
    const x = tmp.x * sx;
    const y = tmp.y * sy;
    const w = tmp.w * sx;
    const h = tmp.h * sy;
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = 'rgba(249, 115, 22, 0.95)';
    ctx.fillStyle = 'rgba(249, 115, 22, 0.12)';
    ctx.fillRect(x, y, w, h);
    ctx.strokeRect(x, y, w, h);
  }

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
      moduleState.remove.split.drawing = true;
      moduleState.remove.split.startPoint = p;
      moduleState.remove.split.tempRect = { x: p.x, y: p.y, w: 1, h: 1 };
      overlay.setPointerCapture(e.pointerId);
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
      if (!moduleState.remove.split.drawing) return;
      const point = getSourcePointFromEvent(e, job);
      moduleState.remove.split.tempRect = rectFromTwoPoints(moduleState.remove.split.startPoint, point);
      drawMaskOverlay(job);
    }
  });

  const endDrawing = () => {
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
      const rect = moduleState.remove.split.tempRect;
      moduleState.remove.split.tempRect = null;
      moduleState.remove.split.startPoint = null;
      if (rect && rect.w >= 8 && rect.h >= 8) {
        if (!Array.isArray(job.splitRects)) job.splitRects = [];
        job.splitRects.push(clampSplitRect(rect, job.width, job.height));
        job.status = 'edited';
        job.statusLabel = `手動切割框 ${job.splitRects.length}`;
      }
      drawMaskOverlay(job);
      renderJobsList();
      renderActiveJobPreview();
    }
  };
  overlay.addEventListener('pointerup', endDrawing);
  overlay.addEventListener('pointercancel', endDrawing);
  overlay.addEventListener('pointerleave', () => {
    if (moduleState.remove.manual.drawing) {
      scheduleManualPreview();
    }
  });
}

function getSourcePointFromEvent(event, job) {
  const overlay = document.getElementById('bg-overlay-canvas');
  const rect = overlay.getBoundingClientRect();
  const x = event.clientX - rect.left;
  const y = event.clientY - rect.top;

  const display = moduleState.remove.manual.display;
  if (!display) {
    return { x: 0, y: 0 };
  }

  return {
    x: clamp(Math.round(x * display.scaleX), 0, job.width - 1),
    y: clamp(Math.round(y * display.scaleY), 0, job.height - 1)
  };
}

function rectFromTwoPoints(a, b) {
  const x0 = Math.min(a.x, b.x);
  const y0 = Math.min(a.y, b.y);
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  return {
    x: x0,
    y: y0,
    w: Math.max(1, x1 - x0),
    h: Math.max(1, y1 - y0)
  };
}

function clampSplitRect(rect, width, height) {
  const x = clamp(Math.round(rect.x), 0, width - 1);
  const y = clamp(Math.round(rect.y), 0, height - 1);
  const w = clamp(Math.round(rect.w), 1, width - x);
  const h = clamp(Math.round(rect.h), 1, height - y);
  return { x, y, w, h };
}

function paintManualStroke(job, fromPoint, toPoint) {
  const mode = moduleState.remove.manual.tool;
  const value = mode === 'erase' ? 0 : 255;

  const display = moduleState.remove.manual.display;
  const scale = display ? (display.scaleX + display.scaleY) / 2 : 1;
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
      await applySmartSplit(job);
      await finalizeSplitJob(job, 'split-smart');
      renderJobsList();
      renderActiveJobPreview();
      showToast('智慧切割完成', 'success');
      return;
    }

    if (mode === 'split-manual') {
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
        await applySmartSplit(job);
        await finalizeSplitJob(job, 'split-smart');
        okCount++;
        renderJobsList();
        if (job.id === moduleState.remove.activeJobId) renderActiveJobPreview();
        continue;
      }

      if (mode === 'split-manual') {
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

  const pixelCount = width * height;
  const mask = new Uint8ClampedArray(pixelCount).fill(255);
  const candidate = new Uint8Array(pixelCount);
  const visited = new Uint8Array(pixelCount);
  const queue = new Int32Array(pixelCount);
  let qHead = 0;
  let qTail = 0;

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

  const pushIfCandidate = (x, y) => {
    const idx = y * width + x;
    if (!candidate[idx] || visited[idx]) return;
    visited[idx] = 1;
    queue[qTail++] = idx;
  };

  for (let x = 0; x < width; x++) {
    pushIfCandidate(x, 0);
    pushIfCandidate(x, height - 1);
  }
  for (let y = 0; y < height; y++) {
    pushIfCandidate(0, y);
    pushIfCandidate(width - 1, y);
  }

  while (qHead < qTail) {
    const idx = queue[qHead++];
    const x = idx % width;
    const y = Math.floor(idx / width);
    mask[idx] = 0;

    if (x > 0) pushIfCandidate(x - 1, y);
    if (x + 1 < width) pushIfCandidate(x + 1, y);
    if (y > 0) pushIfCandidate(x, y - 1);
    if (y + 1 < height) pushIfCandidate(x, y + 1);
  }

  if (feather > 0) {
    return blurAlphaMask(mask, width, height, feather);
  }
  return mask;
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
  clearSplitOutputs(job);
  moduleState.remove.split.tempRect = null;
  job.status = 'edited';
  job.statusLabel = '切割框已清空';
  renderJobsList();
  renderActiveJobPreview();
}

async function applySmartSplit(job) {
  const rgba = await getSourceRgba(job);
  const rects = detectSmartSplitRects(job, rgba);
  job.splitRects = rects;
  clearSplitOutputs(job);
  job.status = 'edited';
  job.statusLabel = `智慧切割框 ${rects.length}`;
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
    vCuts = detectWhitespaceCuts(rgba, width, height, 'v', threshold);
    hCuts = detectWhitespaceCuts(rgba, width, height, 'h', threshold);
  }

  if (!vCuts.length && cols > 1) {
    for (let i = 1; i < cols; i++) {
      vCuts.push(Math.round((width * i) / cols));
    }
  }
  if (!hCuts.length && rows > 1) {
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

  const minRun = Math.max(2, Math.round(len * 0.006));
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
  return cuts;
}

async function finalizeSplitJob(job, mode) {
  const rects = (job.splitRects || []).map((r) => clampSplitRect(r, job.width, job.height))
    .filter((r) => r.w >= 2 && r.h >= 2);
  if (!rects.length) {
    throw new Error('尚未設定切割框');
  }

  clearSplitOutputs(job);

  const base = toSafeBaseName(job.fileName);
  const outputs = [];
  for (let i = 0; i < rects.length; i++) {
    const r = rects[i];
    const canvas = document.createElement('canvas');
    canvas.width = r.w;
    canvas.height = r.h;
    const ctx = canvas.getContext('2d');
    if (!ctx) continue;
    ctx.drawImage(job.image, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
    const blob = await canvasToBlob(canvas, 'image/png');
    if (!blob) continue;
    const url = URL.createObjectURL(blob);
    registerRemoveObjectUrl(url);
    outputs.push({
      blob,
      url,
      width: r.w,
      height: r.h,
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

    const JSZipClass = await ensureJSZip();
    if (!JSZipClass) {
      job.splitOutputs.forEach((item, idx) => {
        setTimeout(() => downloadBlob(item.blob, item.name), idx * 200);
      });
      showToast(`已下載 ${job.splitOutputs.length} 張切割圖片`, 'success');
      return;
    }

    const zip = new JSZipClass();
    job.splitOutputs.forEach((item) => zip.file(item.name, item.blob));
    const zipBlob = await zip.generateAsync({ type: 'blob' });
    downloadBlob(zipBlob, `${toSafeBaseName(job.fileName)}_split.zip`);
    showToast(`已下載切割 ZIP（${job.splitOutputs.length} 張）`, 'success');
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
    if ((!job.splitOutputs || !job.splitOutputs.length) && Array.isArray(job.splitRects) && job.splitRects.length) {
      try {
        await finalizeSplitJob(job, moduleState.remove.mode);
      } catch (error) {
        // ignore single job failure and continue packaging successful ones
      }
    }
  }

  const JSZipClass = await ensureJSZip();
  if (!JSZipClass) {
    let delay = 0;
    for (const job of jobs) {
      if (!job.splitOutputs || !job.splitOutputs.length) continue;
      job.splitOutputs.forEach((item) => {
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
  for (const job of jobs) {
    if (!job.splitOutputs || !job.splitOutputs.length) continue;
    const folder = zip.folder(toSafeBaseName(job.fileName));
    job.splitOutputs.forEach((item) => {
      folder.file(item.name, item.blob);
      count++;
    });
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
