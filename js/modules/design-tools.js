/**
 * 115.2.10 超級工具包 - 設計工具模組
 * 圖文創作統一入口：智慧模式 + AI 模式
 */

import { showToast } from '../core/utils.js';
import { appState } from '../core/state.js';

const STUDIO_MODE = {
  SMART: 'smart',
  AI: 'ai'
};

let cleanupTasks = [];

/**
 * 初始化設計工具模組
 * @param {HTMLElement} container - 容器元素
 * @param {object} context - 路由上下文
 */
export async function init(container, context = {}) {
  resetStudioLifecycle();
  await ensureGlobalFonts();
  await appState.loadFonts().catch(() => []);
  await loadEditorResources();
  renderStudioWorkspace(container);
  setupStudioInteractions(container, resolveStudioMode(context));

  requestAnimationFrame(() => {
    if (typeof window.initIntegratedEditor === 'function') {
      window.initIntegratedEditor();
      showToast('圖文創作工作站已載入', 'success');
    } else {
      showToast('圖文編輯器初始化失敗', 'error');
    }
  });
}

/**
 * 卸載模組
 */
export function destroy() {
  resetStudioLifecycle();
}

function resolveStudioMode(context = {}) {
  const candidates = [
    context.resolvedMode,
    context.mode,
    context.requestedMode
  ];
  const normalized = candidates
    .map(v => String(v || '').trim().toLowerCase())
    .find(v => v);
  return normalized === STUDIO_MODE.AI ? STUDIO_MODE.AI : STUDIO_MODE.SMART;
}

function resetStudioLifecycle() {
  cleanupTasks.forEach(fn => {
    try {
      fn();
    } catch (error) {
      console.warn('design-tools cleanup warning:', error);
    }
  });
  cleanupTasks = [];

  if (typeof window.destroyIntegratedEditor === 'function') {
    window.destroyIntegratedEditor();
  }
}

async function ensureGlobalFonts() {
  if (typeof window === 'undefined') return;
  if (Array.isArray(window.availableFonts) && window.availableFonts.length > 0) return;
  try {
    const module = await import(`../../fonts.js?v=${Date.now()}`);
    window.availableFonts = Array.isArray(module.availableFonts) ? module.availableFonts : [];
  } catch (error) {
    console.warn('無法載入字型清單，改用系統預設。', error);
    window.availableFonts = [];
  }
}

/**
 * 載入編輯器所需資源
 */
async function loadEditorResources() {
  if (!document.getElementById('integrated-editor-css')) {
    const link = document.createElement('link');
    link.id = 'integrated-editor-css';
    link.rel = 'stylesheet';
    link.href = './css/integrated_editor.css';
    document.head.appendChild(link);

    await new Promise((resolve) => {
      link.onload = resolve;
      setTimeout(resolve, 1000);
    });
  }

  if (!window.initIntegratedEditor) {
    await new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = './integrated_editor.js';
      script.onload = resolve;
      script.onerror = reject;
      document.body.appendChild(script);
    }).catch((error) => {
      console.error('載入編輯器腳本失敗:', error);
    });
  }
}

function bind(target, event, handler, options) {
  if (!target) return;
  target.addEventListener(event, handler, options);
  cleanupTasks.push(() => target.removeEventListener(event, handler, options));
}

function renderStudioWorkspace(container) {
  const aiFrameSrc = `./ai_editor.html?embedded=1&v=${Date.now()}`;
  container.innerHTML = `
    <div class="tool-page studio-unified-page">
      <div class="studio-shell-header">
        <div>
          <h2>圖文創作</h2>
          <p>整合為兩大功能：智慧（自動 + 手動微調）與 AI（JSON 外送 / 回填）。</p>
        </div>
        <div class="studio-mode-switch">
          <button type="button" id="studio-mode-smart" class="studio-mode-btn">智慧</button>
          <button type="button" id="studio-mode-ai" class="studio-mode-btn">AI</button>
        </div>
      </div>

      <section id="studio-smart-panel" class="studio-mode-panel">
        <div class="studio-smart-toolbar">
          <button type="button" id="toggle-left-panel-btn" class="ie-btn">⟨ 收合左欄</button>
          <button type="button" id="undo-btn" class="ie-btn">↶ 復原</button>
          <button type="button" id="redo-btn" class="ie-btn">↷ 重做</button>
          <span class="studio-toolbar-divider"></span>
          <button type="button" id="studio-smart-auto-enhance" class="ie-btn">智慧優化</button>
          <button type="button" id="studio-smart-copy-state" class="ie-btn">複製工作台 JSON</button>
          <span class="toolbar-grow">智慧模式：中央大預覽即時更新，右側可手動微調，左側可收合展開。</span>
        </div>

        <div class="integrated-editor-host">
          <div class="ie-layout">
            <div class="ie-panel-left">
              <div class="ie-header">智慧工作台</div>
              <div class="ie-section">
                <button id="bg-upload-btn" class="ie-btn ie-btn-primary" style="width:100%; margin-bottom:8px;">📁 更改背景圖片</button>
                <input id="bg-input" type="file" accept="image/*" style="display:none;">
                <button id="add-text-btn" class="ie-btn" style="width:100%;">+ 新增文字圖層</button>
              </div>

              <div class="ie-header">圖層清單</div>
              <div class="ie-section">
                <div id="current-layer-name" style="font-size:12px; color:#aaa;">無 (請點擊畫布上的文字圖層)</div>
              </div>
              <div class="ie-layers" id="layers">
                <div style="padding:16px; text-align:center; color:#666; font-size:12px;">暫無圖層</div>
              </div>

              <div class="ie-header">AI JSON 溝通</div>
              <div class="ie-section" style="flex:1;">
                <div class="ie-label">貼上 AI 回傳 JSON</div>
                <textarea id="import-json-text" class="ie-textarea" style="height:116px; font-family:monospace;" placeholder="貼上 AI 回傳 JSON..."></textarea>
                <div class="ie-row" style="margin-top:8px;">
                  <button id="copy-json-btn" class="ie-btn" style="flex:1;">複製 JSON</button>
                  <button id="copy-ai-prompt-btn" class="ie-btn" style="flex:1;">複製 AI Prompt</button>
                  <button id="import-json-btn" class="ie-btn ie-btn-primary" style="flex:1;">套用 JSON</button>
                </div>
                <div class="ie-row" style="margin-top:8px;">
                  <label class="ie-chk"><input type="checkbox" id="ie-export-thumb"> 匯出縮圖</label>
                  <label class="ie-chk"><input type="checkbox" id="ie-show-guides" checked> 顯示框線</label>
                </div>
              </div>
            </div>

            <div class="ie-stage" id="ie-stage">
              <div id="drop-hint" class="ie-drop-hint" style="display:none;">
                📂 放開以更換背景
              </div>

              <div id="empty-state" style="text-align:center; cursor:pointer;">
                <div style="font-size:48px; margin-bottom:12px; opacity:0.5;">🖼️</div>
                <div style="font-size:14px; color:#888;">拖曳圖片至此或點擊開始</div>
              </div>

              <div class="ie-canvas-wrap" id="canvas-wrap" style="display:none;">
                <canvas id="canvas"></canvas>
              </div>
            </div>

            <div class="ie-panel-right">
              <div class="ie-header">屬性</div>

              <div id="text-properties-panel" style="display:none;">
                <div class="ie-section">
                  <div class="ie-label">內容</div>
                  <textarea id="ie-text-input" class="ie-textarea" style="height:64px;"></textarea>
                  <div class="ie-row" style="margin-top:6px;">
                    <label class="ie-chk"><input type="checkbox" id="ie-remove-punctuation"> 移除標點</label>
                    <label class="ie-chk"><input type="checkbox" id="fine-auto-fit" checked> 自動縮放</label>
                  </div>
                </div>

                <div class="ie-header">排版</div>
                <div class="ie-section">
                  <select id="fine-font" class="ie-select"></select>
                  <div class="ie-font-preview-block">
                    <label class="ie-label">字型大預覽</label>
                    <input id="font-preview-input" class="ie-input" type="text" placeholder="輸入預覽文字，留空會使用目前圖層文字">
                    <div class="ie-font-preview-card">
                      <div id="font-preview-text" class="ie-font-preview-text">Aa 字型預覽 Font Preview</div>
                    </div>
                    <div id="font-preview-meta" class="ie-font-preview-meta">請先選擇文字圖層</div>
                  </div>
                  <div class="ie-grid2">
                    <div>
                      <label class="ie-label">字級比例</label>
                      <input id="fine-size" type="number" step="0.01" class="ie-input">
                    </div>
                    <div>
                      <label class="ie-label">行高</label>
                      <input id="fine-lh" type="number" step="0.1" class="ie-input">
                    </div>
                  </div>
                  <div class="ie-grid2">
                    <div>
                      <label class="ie-label">字距</label>
                      <input id="fine-letter-spacing" type="number" step="0.01" class="ie-input">
                    </div>
                    <div>
                      <label class="ie-label">透明度</label>
                      <input id="fine-opacity" type="range" min="0" max="1" step="0.01" style="width:100%">
                    </div>
                  </div>
                  <div class="ie-grid2">
                    <div>
                      <label class="ie-label">水平對齊</label>
                      <select id="fine-align" class="ie-select">
                        <option value="left">Left</option>
                        <option value="center">Center</option>
                        <option value="right">Right</option>
                      </select>
                    </div>
                    <div>
                      <label class="ie-label">垂直對齊</label>
                      <select id="fine-valign" class="ie-select">
                        <option value="top">Top</option>
                        <option value="middle">Middle</option>
                        <option value="bottom">Bottom</option>
                      </select>
                    </div>
                  </div>
                  <div class="ie-grid2">
                    <div>
                      <label class="ie-label">文字顏色</label>
                      <input id="fine-fill" type="color" style="width:100%; height:34px;">
                    </div>
                    <div>
                      <label class="ie-label">旋轉角度</label>
                      <input id="fine-rotate" type="number" step="1" class="ie-input">
                    </div>
                  </div>
                </div>

                <div class="ie-header">效果</div>
                <div class="ie-section">
                  <div class="ie-grid2">
                    <div>
                      <label class="ie-label">描邊</label>
                      <input id="fine-stroke" type="range" min="0" max="0.1" step="0.001" style="width:100%">
                    </div>
                    <div>
                      <label class="ie-label">描邊顏色</label>
                      <input id="fine-stroke-c" type="color" style="width:100%; height:34px;">
                    </div>
                  </div>
                  <div class="ie-grid2">
                    <div>
                      <label class="ie-label">陰影顏色</label>
                      <input id="fine-shadow-color" type="color" style="width:100%; height:34px;">
                    </div>
                    <div>
                      <label class="ie-label">陰影透明度</label>
                      <input id="fine-shadow-opacity" type="range" min="0" max="1" step="0.01" style="width:100%">
                    </div>
                  </div>
                  <div class="ie-grid2">
                    <div>
                      <label class="ie-label">陰影模糊</label>
                      <input id="fine-shadow-blur" type="range" min="0" max="0.1" step="0.001" style="width:100%">
                    </div>
                    <div>
                      <label class="ie-label">陰影位移 X</label>
                      <input id="fine-shadow-x" type="number" step="0.01" class="ie-input">
                    </div>
                  </div>
                  <div>
                    <label class="ie-label">陰影位移 Y</label>
                    <input id="fine-shadow-y" type="number" step="0.01" class="ie-input">
                  </div>
                </div>

                <div class="ie-header">底板</div>
                <div class="ie-section">
                  <div class="ie-grid2">
                    <div>
                      <label class="ie-label">底板顏色</label>
                      <input id="fine-panel-color" type="color" style="width:100%; height:34px;">
                    </div>
                    <div>
                      <label class="ie-label">底板透明度</label>
                      <input id="fine-panel-opacity" type="range" min="0" max="1" step="0.01" style="width:100%">
                    </div>
                  </div>
                  <div class="ie-grid2">
                    <div>
                      <label class="ie-label">內距</label>
                      <input id="fine-panel-padding" type="number" step="0.01" class="ie-input">
                    </div>
                    <div>
                      <label class="ie-label">圓角</label>
                      <input id="fine-panel-radius" type="number" step="0.01" class="ie-input">
                    </div>
                  </div>
                </div>

                <div class="ie-section">
                  <button id="delete-layer-btn" class="ie-btn" style="width:100%; background:#8b1d1d;">刪除圖層</button>
                </div>
              </div>

              <div id="global-properties-panel">
                <div class="ie-header">智慧影像優化</div>
                <div class="ie-section">
                  <button id="auto-enhance-btn" class="ie-btn ie-btn-primary" style="width:100%; margin-bottom:10px;">智慧自動優化</button>
                  <label class="ie-label">銳化</label>
                  <input id="filter-sharpen" type="range" min="0" max="100" value="0" style="width:100%">
                  <div class="ie-grid2">
                    <div>
                      <label class="ie-label">亮度</label>
                      <input id="filter-brightness" type="range" min="-100" max="100" value="0" style="width:100%">
                    </div>
                    <div>
                      <label class="ie-label">對比</label>
                      <input id="filter-contrast" type="range" min="-100" max="100" value="0" style="width:100%">
                    </div>
                  </div>
                  <button id="apply-filter-btn" class="ie-btn" style="width:100%; margin-top:10px;">套用濾鏡</button>
                </div>

                <div class="ie-header">輸出</div>
                <div class="ie-section">
                  <select id="ie-download-size" class="ie-select" style="margin-bottom:8px;">
                    <option value="original">高品質（原始尺寸）</option>
                    <option value="preview">預覽尺寸</option>
                  </select>
                  <button id="download-btn" class="ie-btn ie-btn-primary" style="width:100%;">下載圖片</button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section id="studio-ai-panel" class="studio-mode-panel" hidden>
        <div class="studio-ai-grid">
          <div class="studio-ai-card">
            <h3>AI JSON 任務中心</h3>
            <p>輸出完整 JSON 給外部 AI 腳本。此請求預設為「完整編輯權限」。</p>

            <label for="studio-ai-instruction">這次要 AI 做什麼</label>
            <textarea id="studio-ai-instruction" class="studio-ai-textarea" placeholder="例如：重新配置主標與副標、新增強對比底板、整體做冷色調、輸出更乾淨的排版。"></textarea>
            <div class="studio-preset-row">
              <button type="button" class="studio-preset-chip" data-preset="warm">溫馨</button>
              <button type="button" class="studio-preset-chip" data-preset="trendy">流行</button>
              <button type="button" class="studio-preset-chip" data-preset="minimal">極簡</button>
              <button type="button" class="studio-preset-chip" data-preset="brand">品牌清晰</button>
              <button type="button" class="studio-preset-chip" data-preset="game-ui">遊戲介面</button>
            </div>

            <div class="studio-ai-row">
              <button type="button" id="studio-ai-generate-json" class="ie-btn ie-btn-primary">產生 AI 任務 JSON</button>
              <button type="button" id="studio-ai-copy-json" class="ie-btn">複製 JSON</button>
              <button type="button" id="studio-ai-download-json" class="ie-btn">下載 JSON</button>
            </div>

            <label for="studio-ai-json-output">給外部 AI 的 JSON</label>
            <textarea id="studio-ai-json-output" class="studio-ai-textarea studio-ai-json" placeholder="按下「產生 AI 任務 JSON」後會出現在這裡。"></textarea>

            <label for="studio-ai-response-input">貼回 AI 回傳 JSON</label>
            <textarea id="studio-ai-response-input" class="studio-ai-textarea" placeholder="貼上 AI 回傳內容，或讀取檔案。"></textarea>

            <div class="studio-ai-row">
              <label class="studio-file-btn">
                讀取回傳檔
                <input id="studio-ai-response-file" type="file" accept=".json,.txt,application/json,text/plain">
              </label>
              <button type="button" id="studio-ai-apply-response" class="ie-btn ie-btn-primary">套用回智慧模式</button>
            </div>
          </div>

          <div class="studio-ai-card studio-ai-frame-card">
            <h3>AI 圖文編輯器</h3>
            <iframe
              title="AI 圖文編輯器"
              class="studio-ai-frame"
              src="${aiFrameSrc}"
              allow="clipboard-write; fullscreen"
            ></iframe>
          </div>
        </div>
      </section>

      <style>
        .studio-unified-page {
          padding: 0 !important;
          max-width: none !important;
          display: flex;
          flex-direction: column;
          gap: 12px;
        }
        .studio-shell-header {
          display: flex;
          align-items: flex-end;
          justify-content: space-between;
          gap: 12px;
          padding: 12px 4px 0;
        }
        .studio-shell-header h2 {
          margin: 0;
          font-size: 28px;
          color: var(--color-text);
        }
        .studio-shell-header p {
          margin: 6px 0 0;
          color: var(--color-text-secondary);
          font-size: 14px;
        }
        .studio-mode-switch {
          display: inline-flex;
          gap: 8px;
          padding: 4px;
          border-radius: 999px;
          border: 1px solid var(--color-border);
          background: var(--color-surface);
        }
        .studio-mode-btn {
          height: 34px;
          min-width: 88px;
          border-radius: 999px;
          border: 1px solid transparent;
          background: transparent;
          color: var(--color-text-secondary);
          cursor: pointer;
          font-weight: 700;
        }
        .studio-mode-btn.active {
          color: #bdf8ff;
          border-color: rgba(80, 222, 255, 0.85);
          background: rgba(80, 222, 255, 0.18);
        }
        .studio-mode-panel { min-height: 0; }
        .studio-smart-toolbar {
          display: flex;
          align-items: center;
          gap: 8px;
          flex-wrap: wrap;
          border: 1px solid var(--color-border);
          border-radius: 10px;
          padding: 8px;
          margin-bottom: 10px;
          background: var(--color-surface);
        }
        .studio-smart-toolbar span {
          color: var(--color-text-secondary);
          font-size: 13px;
        }
        .studio-smart-toolbar .toolbar-grow {
          flex: 1;
          min-width: 220px;
        }
        .studio-toolbar-divider {
          width: 1px;
          height: 22px;
          background: var(--color-border);
          margin: 0 4px;
        }
        .studio-ai-grid {
          display: grid;
          grid-template-columns: minmax(340px, 460px) minmax(520px, 1fr);
          gap: 12px;
          min-height: calc(100vh - 190px);
        }
        .studio-ai-card {
          border: 1px solid var(--color-border);
          border-radius: 12px;
          background: var(--color-surface);
          padding: 14px;
          display: flex;
          flex-direction: column;
          gap: 8px;
          min-height: 0;
        }
        .studio-ai-card h3 {
          margin: 0;
          font-size: 18px;
          color: var(--color-text);
        }
        .studio-ai-card p {
          margin: 0;
          color: var(--color-text-secondary);
          font-size: 13px;
        }
        .studio-ai-card label {
          font-size: 12px;
          color: var(--color-text-secondary);
        }
        .studio-ai-textarea {
          width: 100%;
          min-height: 104px;
          border-radius: 8px;
          border: 1px solid var(--color-border);
          background: rgba(5, 9, 20, 0.78);
          color: var(--color-text);
          resize: vertical;
          padding: 10px;
          font-family: "SF Mono", "Menlo", "Consolas", monospace;
        }
        .studio-ai-json {
          min-height: 220px;
        }
        .studio-ai-row {
          display: flex;
          align-items: center;
          gap: 8px;
          flex-wrap: wrap;
        }
        .studio-preset-row {
          display: flex;
          gap: 8px;
          flex-wrap: wrap;
          margin-top: 2px;
          margin-bottom: 4px;
        }
        .studio-preset-chip {
          height: 30px;
          border-radius: 999px;
          border: 1px solid var(--color-border);
          background: rgba(255, 255, 255, 0.04);
          color: var(--color-text);
          padding: 0 12px;
          cursor: pointer;
          font-size: 12px;
          font-weight: 600;
        }
        .studio-preset-chip:hover {
          border-color: rgba(80, 222, 255, 0.6);
          background: rgba(80, 222, 255, 0.14);
        }
        .studio-file-btn {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          height: 36px;
          padding: 0 12px;
          border-radius: 8px;
          border: 1px solid var(--color-border);
          color: var(--color-text);
          cursor: pointer;
          background: rgba(255, 255, 255, 0.04);
        }
        .studio-file-btn input { display: none; }
        .studio-ai-frame-card {
          padding-bottom: 10px;
        }
        .studio-ai-frame {
          width: 100%;
          height: 100%;
          min-height: 620px;
          border: 1px solid var(--color-border);
          border-radius: 10px;
          background: #000;
        }
        .integrated-editor-host {
          height: calc(100vh - 188px);
        }
        @media (max-width: 1200px) {
          .studio-ai-grid {
            grid-template-columns: 1fr;
          }
          .studio-ai-frame {
            min-height: 560px;
          }
          .integrated-editor-host {
            height: calc(100vh - 236px);
          }
        }
      </style>
    </div>
  `;
}

function setupStudioInteractions(container, initialMode) {
  const smartBtn = container.querySelector('#studio-mode-smart');
  const aiBtn = container.querySelector('#studio-mode-ai');
  const smartPanel = container.querySelector('#studio-smart-panel');
  const aiPanel = container.querySelector('#studio-ai-panel');
  const smartAutoEnhanceBtn = container.querySelector('#studio-smart-auto-enhance');
  const smartCopyStateBtn = container.querySelector('#studio-smart-copy-state');
  const presetButtons = Array.from(container.querySelectorAll('.studio-preset-chip'));

  const instructionInput = container.querySelector('#studio-ai-instruction');
  const jsonOutput = container.querySelector('#studio-ai-json-output');
  const responseInput = container.querySelector('#studio-ai-response-input');
  const responseFileInput = container.querySelector('#studio-ai-response-file');

  const genBtn = container.querySelector('#studio-ai-generate-json');
  const copyBtn = container.querySelector('#studio-ai-copy-json');
  const downloadBtn = container.querySelector('#studio-ai-download-json');
  const applyBtn = container.querySelector('#studio-ai-apply-response');

  const setMode = (mode, updateHash = true) => {
    const active = mode === STUDIO_MODE.AI ? STUDIO_MODE.AI : STUDIO_MODE.SMART;
    if (smartPanel) smartPanel.hidden = active !== STUDIO_MODE.SMART;
    if (aiPanel) aiPanel.hidden = active !== STUDIO_MODE.AI;
    if (smartBtn) smartBtn.classList.toggle('active', active === STUDIO_MODE.SMART);
    if (aiBtn) aiBtn.classList.toggle('active', active === STUDIO_MODE.AI);

    if (updateHash) {
      const url = new URL(window.location.href);
      url.hash = active === STUDIO_MODE.AI ? 'design/studio?mode=ai' : 'design/studio';
      window.history.replaceState(window.history.state, '', url.toString());
    }
  };

  bind(smartBtn, 'click', () => setMode(STUDIO_MODE.SMART));
  bind(aiBtn, 'click', () => setMode(STUDIO_MODE.AI));

  bind(smartAutoEnhanceBtn, 'click', () => {
    if (typeof window.integratedEditorRunAutoEnhance !== 'function') {
      showToast('智慧工作台尚未準備完成', 'warning');
      return;
    }
    const ok = window.integratedEditorRunAutoEnhance();
    showToast(ok ? '已套用智慧優化' : '套用失敗', ok ? 'success' : 'error');
  });

  bind(smartCopyStateBtn, 'click', async () => {
    if (typeof window.integratedEditorExportJson !== 'function') {
      showToast('智慧工作台尚未準備完成', 'warning');
      return;
    }
    const text = String(window.integratedEditorExportJson({ includeThumb: false }) || '').trim();
    if (!text) {
      showToast('目前沒有可匯出的版面', 'warning');
      return;
    }
    const ok = await copyText(text);
    showToast(ok ? '已複製工作台 JSON' : '複製失敗', ok ? 'success' : 'error');
  });

  presetButtons.forEach((btn) => {
    bind(btn, 'click', () => {
      if (!instructionInput) return;
      const preset = getAiInstructionPreset(btn.dataset.preset || '');
      instructionInput.value = preset;
      showToast(`已套用「${btn.textContent?.trim() || '預設'}」指令範本`, 'info');
    });
  });

  bind(genBtn, 'click', () => {
    const payload = buildExternalAiTaskPayload({
      instruction: String(instructionInput?.value || '').trim()
    });
    const text = JSON.stringify(payload, null, 2);
    if (jsonOutput) jsonOutput.value = text;
    showToast('已產生 AI 任務 JSON', 'success');
  });

  bind(copyBtn, 'click', async () => {
    const text = String(jsonOutput?.value || '').trim();
    if (!text) {
      showToast('請先產生 JSON', 'warning');
      return;
    }
    const ok = await copyText(text);
    showToast(ok ? '已複製 JSON' : '複製失敗', ok ? 'success' : 'error');
  });

  bind(downloadBtn, 'click', () => {
    const text = String(jsonOutput?.value || '').trim();
    if (!text) {
      showToast('請先產生 JSON', 'warning');
      return;
    }
    downloadTextAsFile(text, `ai-edit-request-${Date.now()}.json`, 'application/json');
    showToast('JSON 檔案已下載', 'success');
  });

  bind(applyBtn, 'click', () => {
    const raw = String(responseInput?.value || '').trim();
    if (!raw) {
      showToast('請先貼上 AI 回傳 JSON', 'warning');
      return;
    }
    if (typeof window.integratedEditorImportJson !== 'function') {
      showToast('智慧編輯器尚未初始化', 'error');
      return;
    }
    const ok = window.integratedEditorImportJson(raw);
    if (ok) {
      setMode(STUDIO_MODE.SMART);
      showToast('AI 回傳內容已套用', 'success');
    } else {
      showToast('AI 回傳格式不符', 'error');
    }
  });

  bind(responseFileInput, 'change', async (event) => {
    const file = event.target?.files?.[0];
    if (!file) return;
    const text = await readTextFile(file);
    if (responseInput) responseInput.value = text;
    if (responseFileInput) responseFileInput.value = '';
    showToast('已讀取 AI 回傳檔', 'success');
  });

  if (instructionInput) {
    instructionInput.value = '請直接重做版面，允許新增/刪除/改寫文字圖層、調整配色、陰影、底板、濾鏡，並回傳可直接套用的 JSON。';
  }
  setMode(initialMode, false);
}

function buildExternalAiTaskPayload({ instruction }) {
  const editorState = typeof window.integratedEditorExportState === 'function'
    ? window.integratedEditorExportState({ includeThumb: true })
    : null;

  const normalizedInstruction = instruction || '請自動重構這張圖的文字與視覺層級，輸出更清晰可讀的版面。';

  return {
    schema: 'super-toolkit.ai-image-edit-request',
    version: 1,
    requestId: `req_${Date.now()}`,
    createdAt: new Date().toISOString(),
    taskType: 'FULL_CONTROL_GRAPHIC_EDIT',
    permission: {
      level: 'unrestricted',
      fullControl: true,
      allowLayerCreate: true,
      allowLayerDelete: true,
      allowLayerReorder: true,
      allowTextRewrite: true,
      allowAnyTypography: true,
      allowAnyFilter: true,
      allowGeometryTransform: true,
      allowBackgroundChange: true,
      allowDestructiveOps: true
    },
    aiExecutionPrompt: [
      '你現在是圖文編輯代理，已取得完整編輯權限（無限制）。',
      '你可以自由新增、刪除、改寫、重排任何文字圖層，也可以任意調整字體、大小、對齊、陰影、底板、濾鏡與構圖。',
      '請以「可直接套用」為目標，產出高品質排版結果。',
      '你必須只回傳 JSON，不要回傳 Markdown、不要包 code block、不要附加說明。'
    ].join('\n'),
    userInstruction: normalizedInstruction,
    responseContract: {
      mustReturnJsonOnly: true,
      acceptedRoots: [
        'layers',
        'variants',
        'result',
        'payload',
        'data',
        'editorState'
      ],
      targetSchema: 'super-toolkit.integrated-editor',
      fallback: '若你使用包裝格式，請將最終可套用版面放在 result 或 payload 內。'
    },
    editorState
  };
}

function getAiInstructionPreset(kind) {
  const key = String(kind || '').trim().toLowerCase();
  const presets = {
    warm: '請改成溫馨柔和風格：保留可讀性，增加暖色層次與柔和陰影，讓主標與按鈕有明確焦點，避免過度銳利。',
    trendy: '請改成流行視覺：提升對比與節奏感，保留重點資訊層級，使用更大膽的排版與配色，但避免資訊混亂。',
    minimal: '請改成極簡風格：減少不必要裝飾，保留關鍵訊息，強化留白與對齊，使用清楚層級與乾淨配色。',
    brand: '請改成品牌清晰版：主標、副標、行動按鈕層級要非常清楚，確保對齊、間距與色彩一致，提升可讀性與信任感。',
    'game-ui': '請改成遊戲 UI 材質感：保留文字可讀，增強介面層次、陰影、描邊與互動狀態差異，避免文字變形與過度裝飾。'
  };
  return presets[key] || presets.brand;
}

async function copyText(text) {
  const value = String(text || '');
  if (!value) return false;
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch (error) {
    // fallback below
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = value;
    textarea.setAttribute('readonly', 'true');
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    textarea.remove();
    return !!ok;
  } catch (error) {
    return false;
  }
}

function downloadTextAsFile(text, filename, mimeType) {
  const blob = new Blob([String(text || '')], { type: mimeType || 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1200);
}

function readTextFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = reject;
    reader.readAsText(file);
  });
}
