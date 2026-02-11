/**
 * 115.2.10 超級工具包 - 設計工具模組
 * 包含圖文編輯器 (原 Tab 5 的 integrated_editor.js)
 */

import { showToast } from '../core/utils.js';

/**
 * 初始化設計工具模組
 * @param {HTMLElement} container - 容器元素
 * @param {object} context - 上下文
 */
export async function init(container, context = {}) {
  // 載入編輯器資源
  await loadEditorResources();

  // 渲染編輯器界面
  renderIntegratedEditor(container);

  // 初始化編輯器
  setTimeout(() => {
    if (window.initIntegratedEditor) {
      window.initIntegratedEditor();
      showToast('圖文編輯器已載入', 'success');
    } else {
      showToast('編輯器初始化失敗', 'error');
    }
  }, 100);
}

/**
 * 卸載模組
 */
export function destroy() {
  // 清理編輯器狀態
  if (window.integratedEditorInited) {
    window.integratedEditorInited = false;
  }
}

/**
 * 載入編輯器所需的資源
 */
async function loadEditorResources() {
  // 檢查 CSS 是否已載入
  if (!document.getElementById('integrated-editor-css')) {
    const link = document.createElement('link');
    link.id = 'integrated-editor-css';
    link.rel = 'stylesheet';
    link.href = './css/integrated_editor.css';
    document.head.appendChild(link);

    // 等待 CSS 載入
    await new Promise((resolve) => {
      link.onload = resolve;
      setTimeout(resolve, 1000); // 超時保護
    });
  }

  // 檢查 JS 是否已載入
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

/**
 * 渲染圖文編輯器界面
 */
function renderIntegratedEditor(container) {
  container.innerHTML = `
    <div class="tool-page integrated-editor-wrapper">
      <!-- 編輯器主體 -->
      <div class="integrated-editor-host">
        <div class="ie-layout">
          
          <!-- 左側面板：資產與圖層 -->
          <div class="ie-panel-left">
            <div class="ie-header">LAYERS & ASSETS</div>
            <div class="ie-section">
               <button id="bg-upload-btn" class="ie-btn ie-btn-primary" style="width:100%; margin-bottom:8px;">📁 更改背景圖片</button>
               <input id="bg-input" type="file" accept="image/*" style="display:none;">
               
               <button id="add-text-btn" class="ie-btn" style="width:100%">+ 新增文字圖層</button>
            </div>

            <div class="ie-header">LAYER LIST</div>
            <div class="ie-layers" id="layers">
              <!-- 圖層列表動態生成 -->
              <div style="padding:16px; text-align:center; color:#666; font-size:12px;">暫無圖層</div>
            </div>

            <div class="ie-header">AI CO-PILOT</div>
            <div class="ie-section" style="flex:1;">
               <div class="ie-label">AI Prompt / JSON</div>
               <textarea id="import-json-text" class="ie-textarea" style="height:100px; font-family:monospace;" placeholder="貼上 AI 回傳的 JSON..."></textarea>
               <div class="ie-row" style="margin-top:8px;">
                 <button id="copy-ai-prompt-btn" class="ie-btn" style="flex:1;" title="複製包含當前設計狀態的 Prompt">🤖 複製 Prompt</button>
                 <button id="import-json-btn" class="ie-btn ie-btn-primary" style="flex:1;">📥 匯入 JSON</button>
               </div>
               <div style="font-size:10px; color:#666; margin-top:4px; line-height:1.2;">
                 複製 Prompt -> 貼給 AI -> AI 回傳 JSON -> 貼上 JSON -> 匯入
               </div>
            </div>
          </div>

          <!-- 中間：畫布舞台 -->
          <div class="ie-stage" id="ie-stage">
            <div id="drop-hint" class="ie-drop-hint" style="display:none;">
              📂 放開以更換背景
            </div>

            <div id="empty-state" style="text-align:center; cursor:pointer;">
              <div style="font-size:48px; margin-bottom:12px; opacity:0.5;">🖼️</div>
              <div style="font-size:14px; color:#888;">拖曳圖片 至此 或 點擊此處 開始</div>
            </div>

            <div class="ie-canvas-wrap" id="canvas-wrap" style="display:none;">
              <canvas id="canvas"></canvas>
            </div>
          </div>

          <!-- 右側面板：屬性 -->
          <div class="ie-panel-right">
            <div class="ie-header">PROPERTIES</div>
            
            <!-- 文字屬性 (選中文字時顯示) -->
            <div id="text-properties-panel" style="display:none;">
              <div class="ie-section">
                <div class="ie-label">CONTENT</div>
                <textarea id="ie-text-input" class="ie-textarea" style="height:60px;"></textarea>
                <div class="ie-row" style="margin-top:6px;">
                  <label class="ie-label" style="display:flex; align-items:center; gap:6px;"><input type="checkbox" id="ie-remove-punctuation"> 移除標點</label>
                  <label class="ie-label" style="display:flex; align-items:center; gap:6px;"><input type="checkbox" id="fine-auto-fit" checked> 自動縮放</label>
                </div>
              </div>

              <div class="ie-header">TYPOGRAPHY</div>
              <div class="ie-section">
                <div class="ie-row">
                  <select id="fine-font" class="ie-select" style="flex:1"></select>
                </div>
                <div class="ie-grid2">
                  <div>
                    <label class="ie-label">Size</label>
                    <input id="fine-size" type="number" step="0.01" class="ie-input">
                  </div>
                  <div>
                    <label class="ie-label">Line Height</label>
                    <input id="fine-lh" type="number" step="0.1" class="ie-input">
                  </div>
                </div>
                <div class="ie-grid2">
                  <div>
                    <label class="ie-label">Spacing</label>
                    <input id="fine-letter-spacing" type="number" step="1" class="ie-input">
                  </div>
                  <div>
                    <label class="ie-label">Align</label>
                    <div class="ie-row" style="background:#3c3c3c; border-radius:2px; padding:2px; gap:0;">
                      <button class="ie-btn" style="flex:1; padding:2px;" onclick="applyAlign('left')">⇤</button>
                      <button class="ie-btn" style="flex:1; padding:2px;" onclick="applyAlign('center')">⇹</button>
                      <button class="ie-btn" style="flex:1; padding:2px;" onclick="applyAlign('right')">⇥</button>
                    </div>
                  </div>
                </div>
                <div class="ie-grid2">
                   <div>
                     <label class="ie-label">Color</label>
                     <div class="ie-row" style="margin:0;">
                       <input id="fine-fill" type="color" style="width:24px; height:24px; border:none; padding:0;">
                       <span style="font-size:11px; color:#888;">Fill</span>
                     </div>
                   </div>
                   <div>
                     <label class="ie-label">Opacity</label>
                     <input id="fine-opacity" type="range" min="0" max="1" step="0.01" style="width:100%">
                   </div>
                </div>
              </div>

              <div class="ie-header">EFFECTS</div>
              <div class="ie-section">
                <div class="ie-grid2">
                  <div>
                    <label class="ie-label">Stroke</label>
                    <input id="fine-stroke" type="range" min="0" max="0.1" step="0.001" style="width:100%">
                  </div>
                  <input id="fine-stroke-c" type="color" style="width:20px; height:20px; border:none; margin-top:14px;">
                </div>
                <div class="ie-grid2">
                   <div>
                     <label class="ie-label">Shadow</label>
                     <input id="fine-shadow-blur" type="range" min="0" max="0.1" step="0.001" style="width:100%">
                   </div>
                   <input id="fine-shadow-color" type="color" style="width:20px; height:20px; border:none; margin-top:14px;">
                </div>
              </div>
              
              <div class="ie-section">
                 <button id="delete-layer-btn" class="ie-btn" style="width:100%; background:#c53030;">🗑 Delete Layer</button>
              </div>
            </div>
            
            <!-- 全局屬性 (未選中或背景選中) -->
            <div id="global-properties-panel">
               <div class="ie-header">IMAGE ADJUST</div>
               <div class="ie-section">
                  <label class="ie-label">Sharpen</label>
                  <input id="filter-sharpen" type="range" min="0" max="100" value="0" style="width:100%">
                  
                  <div class="ie-grid2">
                    <div>
                      <label class="ie-label">Brightness</label>
                      <input id="filter-brightness" type="range" min="-100" max="100" value="0" style="width:100%">
                    </div>
                    <div>
                      <label class="ie-label">Contrast</label>
                      <input id="filter-contrast" type="range" min="-100" max="100" value="0" style="width:100%">
                    </div>
                  </div>
                  <button id="apply-filter-btn" class="ie-btn" style="width:100%; margin-top:8px;">✨ Apply Filters</button>
               </div>
               
               <div class="ie-header">EXPORT</div>
               <div class="ie-section">
                  <select id="ie-download-size" class="ie-select" style="margin-bottom:8px;">
                    <option value="original">High Quality (Original)</option>
                    <option value="preview">Preview Size</option>
                  </select>
                  <button id="download-btn" class="ie-btn ie-btn-primary" style="width:100%;">⬇ Download Image</button>
               </div>
            </div>

          </div>

        </div>
      </div>
      <style>
        .integrated-editor-wrapper {
          padding: 0 !important;
          max-width: none !important;
          height: calc(100vh - 56px);
          overflow: hidden;
        }
        .tool-header { display: none; } /* Hide default header for full immersion */
      </style>
    </div>
  `;
}
