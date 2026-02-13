/**
 * 115.2.10 超級工具包 - 文字工具模組
 * 包含字體畫廊功能 (原 Tab 1)
 */

import { showToast, stripPunctuation } from '../core/utils.js';
import { appState } from '../core/state.js';

const FONT_GALLERY_SCHEMA = 'super-toolkit.font-gallery-workbench';

/**
 * 初始化文字工具模組
 * @param {HTMLElement} container - 容器元素
 * @param {object} context - 上下文
 */
export async function init(container, context = {}) {
  // 確保字體數據已載入
  await appState.loadFonts();

  renderFontGallery(container);
  window.fontGalleryWorkbench = {
    getState: getFontState,
    getStateJson: getFontStateJson,
    getPromptText: getFontPromptText,
    importStateText: importFontStateText,
    importState: (payload) => setFontStateFromPayload(payload || {}),
  };
}

/**
 * 卸載模組
 */
export function destroy() {
  // 清理定時器
  if (window.renderTimer) {
    clearTimeout(window.renderTimer);
  }

  if (window.resizeTimer) {
    clearTimeout(window.resizeTimer);
  }

  window.fontGalleryWorkbench = null;
}

/**
 * 渲染字體畫廊
 */
function renderFontGallery(container) {
  container.innerHTML = `
    <div class="tool-page font-gallery-page">
      <div class="font-gallery-container">
        <!-- 左側畫廊區, 自帶滾動 -->
        <div class="gallery-scroll-area">
          <div class="tool-header">
            <h1>🎨 字體畫廊</h1>
            <p class="tool-desc">即時預覽所有可用字體效果</p>
          </div>
          <div id="gallery" class="font-gallery">
            <!-- 動態生成字體卡片 -->
          </div>
        </div>

        <!-- 右側控制面板, 固定/懸浮 -->
        <div class="font-controls-panel" id="font-controls-panel">
          <div class="font-controls-header">
            <span>✨ 樣式設定</span>
            <button class="btn-sm" id="toggle-controls-btn" style="display:none;">▼</button>
          </div>
          
          <div class="font-controls-body">
            <!-- 文字輸入 -->
            <div class="control-section">
              <label class="control-label">輸入文字</label>
              <textarea id="text-input" class="control-textarea" placeholder="請輸入文字...">在人海中相遇，
在時光裡相知，
也在歲月的陪伴裡，
確認了彼此的人生方向。</textarea>
            </div>

            <!-- 快速風格 -->
            <div class="control-section">
              <label class="control-label">快速風格</label>
              <div class="preset-buttons">
                <button class="btn btn-sm" onclick="window.applyPreset('poster')">電影海報</button>
                <button class="btn btn-sm" onclick="window.applyPreset('seal')">印章風格</button>
              </div>
            </div>

            <!-- 基本控制 -->
            <div class="control-section">
              <label class="control-label">基本設定:</label>
              <div class="controls-grid">
                <div class="control-group">
                  <label>大小 (px)</label>
                  <input type="number" id="font-size" value="40" min="10" max="200" class="control-input">
                </div>

                <div class="control-group">
                  <label>行距</label>
                  <input type="number" id="line-height" value="1.5" min="0.5" max="5.0" step="0.1" class="control-input">
                </div>

                <div class="control-group">
                  <label>字距 (px)</label>
                  <input type="number" id="letter-spacing" value="0" min="-10" max="50" step="1" class="control-input">
                </div>

                <div class="control-group">
                  <label>邊距 (px)</label>
                  <input type="number" id="padding-size" value="20" min="0" max="100" class="control-input">
                </div>
              </div>

              <!-- 顏色與對齊 -->
              <div class="controls-grid">
                <div class="control-group">
                  <label>文字色</label>
                  <div class="control-color-wrapper">
                    <input type="color" id="text-color" value="#000000" class="control-color">
                    <span>#000000</span>
                  </div>
                </div>

                <div class="control-group">
                  <label>背景色</label>
                  <div class="control-color-wrapper">
                    <input type="color" id="bg-color" value="#ffffff" class="control-color">
                    <span>#ffffff</span>
                  </div>
                </div>

                <div class="control-group">
                  <label>對齊方式</label>
                  <select id="text-align" class="control-select">
                    <option value="left">靠左</option>
                    <option value="center" selected>置中</option>
                    <option value="right">靠右</option>
                  </select>
                </div>

                <div class="control-group" style="display: flex; align-items: center; gap: 8px;">
                  <input type="checkbox" id="transparent-bg" checked>
                  <label style="margin: 0;">背景透明</label>
                </div>
              </div>
            </div>

            <!-- 特效控制 -->
            <div class="control-section">
              <label class="control-label">特效設定:</label>
              <div class="controls-grid">
                <div class="control-group">
                  <label>描邊寬度</label>
                  <input type="number" id="stroke-width" value="0" min="0" max="20" step="0.5" class="control-input">
                </div>

                <div class="control-group">
                  <label>描邊顏色</label>
                  <div class="control-color-wrapper">
                    <input type="color" id="stroke-color" value="#ffffff" class="control-color">
                    <span>#ffffff</span>
                  </div>
                </div>

                <div class="control-group">
                  <label>陰影模糊</label>
                  <input type="number" id="shadow-blur" value="0" min="0" max="50" class="control-input">
                </div>

                <div class="control-group">
                  <label>陰影顏色</label>
                  <div class="control-color-wrapper">
                    <input type="color" id="shadow-color" value="#888888" class="control-color">
                    <span>#888888</span>
                  </div>
                </div>
              </div>

              <div class="controls-grid">
                <div class="control-group">
                  <label>陰影 X</label>
                  <input type="number" id="shadow-x" value="2" min="-20" max="20" class="control-input">
                </div>

                <div class="control-group">
                  <label>陰影 Y</label>
                  <input type="number" id="shadow-y" value="2" min="-20" max="20" class="control-input">
                </div>

                <div class="control-group" style="display: flex; align-items: center; gap: 8px;">
                  <input type="checkbox" id="auto-beautify" checked>
                  <label style="margin: 0;">自動美化</label>
                </div>

                <div class="control-group" style="display: flex; align-items: center; gap: 8px;">
                  <input type="checkbox" id="remove-punctuation">
                  <label style="margin: 0;">去除標點</label>
                </div>
              </div>
            </div>
          </div>

          <!-- 操作按鈕 -->
          <div class="control-actions">
            <button class="btn btn-primary" id="render-btn">🎨 全部重新產生</button>
          </div>
        </div>
      </div>
    </div>

    <style>
      .font-gallery-page {
        max-width: 100%;
        margin: 0;
        height: calc(100vh - 80px); /* 扣除 header */
        display: flex;
        flex-direction: column;
      }

      .font-gallery-container {
        display: flex;
        gap: 24px;
        height: 100%;
        overflow: hidden;
        position: relative;
      }

      /* 左側畫廊區 */
      .gallery-scroll-area {
        flex: 1;
        overflow-y: auto;
        padding-right: 8px;
        /* 隱藏滾動條但保留功能 */
        scrollbar-width: thin;
      }

      .font-gallery {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
        gap: 20px;
        padding-bottom: 40px;
      }

      /* 右側控制面板 (懸浮/固定) */
      .font-controls-panel {
        width: 320px;
        flex-shrink: 0;
        background: var(--color-surface);
        border-left: 1px solid var(--color-border);
        display: flex;
        flex-direction: column;
        padding: 0;
        /* Glassmorphism if supported */
        backdrop-filter: blur(10px);
      }
      
      .font-controls-header {
        padding: 16px;
        border-bottom: 1px solid var(--color-border);
        font-weight: 600;
        display: flex;
        justify-content: space-between;
        align-items: center;
      }

      .font-controls-body {
        padding: 16px;
        overflow-y: auto;
        flex: 1;
      }

      .control-section {
        margin-bottom: 24px;
        padding-bottom: 16px;
        border-bottom: 1px solid var(--color-border);
      }

      .control-section:last-child {
        border-bottom: none;
      }

      .control-label {
        display: block;
        font-size: 13px;
        font-weight: 600;
        color: var(--color-text-secondary);
        margin-bottom: 8px;
        text-transform: uppercase;
        letter-spacing: 0.5px;
      }

      .control-textarea {
        width: 100%;
        min-height: 80px;
        padding: 10px;
        border: 1px solid var(--color-border);
        border-radius: var(--radius-sm);
        font-size: 14px;
        color: var(--color-text);
        background: var(--color-bg);
        resize: vertical;
        font-family: inherit;
        transition: border-color var(--transition-fast);
      }
      
      .control-textarea:focus {
        border-color: var(--color-primary);
        outline: none;
      }

      .preset-buttons {
        display: grid;
        grid-template-columns: repeat(2, 1fr);
        gap: 8px;
      }

      .btn-sm {
        padding: 6px 10px;
        font-size: 12px;
        background: var(--color-bg);
        border: 1px solid var(--color-border);
        color: var(--color-text);
        border-radius: var(--radius-sm);
        cursor: pointer;
        transition: all var(--transition-fast);
      }
      
      .btn-sm:hover {
        background: var(--color-surface-hover);
        border-color: var(--color-border-dark);
      }

      .controls-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 12px;
        margin-bottom: 12px;
      }

      .control-group {
        display: flex;
        flex-direction: column;
        gap: 4px;
      }

      .control-input,
      .control-select {
        width: 100%;
        padding: 6px 10px;
        border: 1px solid var(--color-border);
        border-radius: var(--radius-sm);
        font-size: 13px;
        color: var(--color-text);
        background: var(--color-bg);
      }

      .control-color-wrapper {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 4px;
        border: 1px solid var(--color-border);
        border-radius: var(--radius-sm);
        background: var(--color-bg);
      }

      .control-color {
        width: 24px;
        height: 24px;
        padding: 0;
        border: none;
        border-radius: 4px;
        cursor: pointer;
        background: none;
      }

      .font-card {
        background: var(--color-bg);
        border: 1px solid var(--color-border);
        border-radius: var(--radius-md);
        padding: 16px;
        display: flex;
        flex-direction: column;
        gap: 12px;
        transition: all var(--transition-base);
        position: relative;
      }

      .font-card:hover {
        box-shadow: var(--shadow-md);
        transform: translateY(-2px);
        border-color: var(--color-primary-light);
      }

      .font-card-header {
        display: flex;
        justify-content: space-between;
        align-items: center;
      }

      .font-card-title {
        font-size: 14px;
        font-weight: 600;
        color: var(--color-text);
        margin: 0;
      }
      
      .btn-icon {
        background: transparent;
        border: none;
        cursor: pointer;
        font-size: 16px;
        padding: 4px;
        border-radius: 4px;
      }
      
      .btn-icon:hover {
        background: var(--color-surface-hover);
      }

      .canvas-wrapper {
        background-image:
          linear-gradient(45deg, #f0f0f0 25%, transparent 25%),
          linear-gradient(-45deg, #f0f0f0 25%, transparent 25%),
          linear-gradient(45deg, transparent 75%, #f0f0f0 75%),
          linear-gradient(-45deg, transparent 75%, #f0f0f0 75%);
        background-size: 16px 16px;
        background-position: 0 0, 0 8px, 8px -8px, -8px 0px;
        border: 1px solid var(--color-border);
        border-radius: var(--radius-sm);
        overflow: hidden;
        display: flex;
        justify-content: center;
        align-items: center;
        padding: 8px;
        min-height: 100px;
      }

      [data-theme="dark"] .canvas-wrapper {
        background-image:
          linear-gradient(45deg, #333 25%, transparent 25%),
          linear-gradient(-45deg, #333 25%, transparent 25%),
          linear-gradient(45deg, transparent 75%, #333 75%),
          linear-gradient(-45deg, transparent 75%, #333 75%);
      }

      @media (max-width: 1024px) {
        .font-gallery-container {
          flex-direction: column;
          overflow: visible;
        }
        
        .font-gallery-page {
          height: auto;
        }
        
        .gallery-scroll-area {
          overflow: visible;
        }
        
        .font-controls-panel {
          width: 100%;
          border-left: none;
          border-bottom: 1px solid var(--color-border);
          order: -1; /* Controls on top for mobile */
        }
      }
    </style>
  `;

  // 初始化畫廊
  initGallery();

  // 綁定事件
  bindFontGalleryEvents();

  // 綁定全局函數
  window.applyPreset = applyPreset;
}

/**
 * 初始化畫廊
 */
function initGallery() {
  const gallery = document.getElementById('gallery');
  const fonts = appState.fonts;

  if (!fonts || fonts.length === 0) {
    gallery.innerHTML = '<p style="color: var(--color-error); text-align: center;">字體資料載入失敗</p>';
    return;
  }

  // 生成字體卡片
  gallery.innerHTML = '';
  fonts.forEach((font) => {
    const card = document.createElement('div');
    card.className = 'font-card';
    const canvasId = `canvas-${font.family.replace(/\s+/g, '-')}`;

    card.innerHTML = `
      <div class="font-card-header">
        <h3 class="font-card-title">${font.name}</h3>
        <button class="btn-icon" title="下載圖片" onclick="window.downloadFontImage('${canvasId}', '${font.filename}')">
          ⬇️
        </button>
      </div>
      <div class="canvas-wrapper">
        <canvas id="${canvasId}"></canvas>
      </div>
    `;

    gallery.appendChild(card);
  });

  // 立即渲染一次
  setTimeout(() => renderAllFonts(), 100);

  // 等待字體載入完成後再渲染
  if (document.fonts) {
    document.fonts.ready.then(() => {
      setTimeout(() => renderAllFonts(), 500); // 增加延遲確保容器已渲染
    });
  }

  // 監聽容器大小變化，自動重繪 (解決切換 Tab 或側邊欄伸縮時預覽消失的問題)
  const observer = new ResizeObserver(() => {
    clearTimeout(window.resizeTimer);
    window.resizeTimer = setTimeout(renderAllFonts, 200);
  });
  observer.observe(gallery);
}

/**
 * 綁定事件
 */
function bindFontGalleryEvents() {
  // 控制項變更事件
  const controlIds = [
    'text-input',
    'font-size',
    'line-height',
    'letter-spacing',
    'padding-size',
    'text-color',
    'bg-color',
    'text-align',
    'transparent-bg',
    'stroke-width',
    'stroke-color',
    'shadow-blur',
    'shadow-color',
    'shadow-x',
    'shadow-y',
    'auto-beautify',
    'remove-punctuation',
  ];

  controlIds.forEach((id) => {
    const el = document.getElementById(id);
    if (el) {
      el.addEventListener('input', () => {
        clearTimeout(window.renderTimer);
        window.renderTimer = setTimeout(renderAllFonts, 300);
      });
    }
  });

  // 字體大小變更時自動美化
  const fontSizeInput = document.getElementById('font-size');
  if (fontSizeInput) {
    fontSizeInput.addEventListener('change', autoBeautify);
  }

  // 重新產生按鈕
  const renderBtn = document.getElementById('render-btn');
  if (renderBtn) {
    renderBtn.addEventListener('click', renderAllFonts);
  }

  // 收起/展開控制面板
  const toggleBtn = document.getElementById('toggle-controls-btn');
  const panel = document.getElementById('font-controls-panel');

  if (toggleBtn && panel) {
    // 確保存放內容的容器存在，若無則動態建立，以免隱藏整個面板導致按鈕也不見
    let contentWrapper = panel.querySelector('.font-controls-content');
    if (!contentWrapper) {
      // 將面板內除了按鈕區以外的所有內容包裹起來
      const children = Array.from(panel.children).filter(child => !child.classList.contains('control-actions'));
      contentWrapper = document.createElement('div');
      contentWrapper.className = 'font-controls-content';
      children.forEach(child => contentWrapper.appendChild(child));
      panel.insertBefore(contentWrapper, panel.querySelector('.control-actions'));
    }

    toggleBtn.addEventListener('click', () => {
      contentWrapper.classList.toggle('collapsed');
      const isCollapsed = contentWrapper.classList.contains('collapsed');
      toggleBtn.textContent = isCollapsed ? '▼ 展開控制面板' : '▲ 收起控制面板';

      // 更新面板樣式以適應收起狀態
      if (isCollapsed) {
        panel.classList.add('panel-collapsed');
      } else {
        panel.classList.remove('panel-collapsed');
      }
    });
  }

  // 綁定全局下載函數
  window.downloadFontImage = downloadFontImage;
}

/**
 * 渲染所有字體
 */
function renderAllFonts() {
  const fonts = appState.fonts;
  if (!fonts || fonts.length === 0) return;

  try {
    // 獲取控制項值
    let text = document.getElementById('text-input').value;
    const size = parseInt(document.getElementById('font-size').value) || 40;
    const lineHeight = parseFloat(document.getElementById('line-height').value) || 1.5;
    const letterSpacing = parseInt(document.getElementById('letter-spacing').value) || 0;
    const padding = parseInt(document.getElementById('padding-size').value) || 20;
    const textAlign = document.getElementById('text-align').value || 'center';
    const color = document.getElementById('text-color').value || '#000000';
    const bgColor = document.getElementById('bg-color').value || '#ffffff';
    const transparent = document.getElementById('transparent-bg').checked;
    const strokeWidth = parseFloat(document.getElementById('stroke-width').value) || 0;
    const strokeColor = document.getElementById('stroke-color').value || '#ffffff';
    const shadowColor = document.getElementById('shadow-color').value || '#888888';
    const shadowBlur = parseInt(document.getElementById('shadow-blur').value) || 0;
    const shadowX = parseInt(document.getElementById('shadow-x').value) || 0;
    const shadowY = parseInt(document.getElementById('shadow-y').value) || 0;
    const removePunctuation = document.getElementById('remove-punctuation').checked;

    // 去除標點
    if (removePunctuation) {
      text = stripPunctuation(text);
    }

    // 渲染每個字體
    fonts.forEach((font) => {
      const canvasId = `canvas-${font.family.replace(/\s+/g, '-')}`;
      const canvas = document.getElementById(canvasId);
      if (!canvas) return;

      renderFont(canvas, font, {
        text,
        size,
        lineHeight,
        letterSpacing,
        padding,
        textAlign,
        color,
        bgColor,
        transparent,
        strokeWidth,
        strokeColor,
        shadowColor,
        shadowBlur,
        shadowX,
        shadowY,
      });
    });
  } catch (error) {
    console.error('渲染錯誤:', error);
  }
}

/**
 * 渲染單個字體
 */
function renderFont(canvas, font, params) {
  const ctx = canvas.getContext('2d');

  // 重置畫布
  canvas.width = canvas.width;

  // 設定字體以測量尺寸
  ctx.font = `${params.size}px "${font.family}"`;
  if (ctx.letterSpacing !== undefined) {
    ctx.letterSpacing = `${params.letterSpacing}px`;
  }

  const lines = params.text.split('\n');
  let maxLineWidth = 0;

  // 測量最大行寬
  lines.forEach((line) => {
    const metrics = ctx.measureText(line);
    maxLineWidth = Math.max(maxLineWidth, metrics.width);
  });

  // 計算畫布尺寸
  const strokePad = params.strokeWidth;
  const lineHeightPx = params.size * params.lineHeight;
  const contentWidth = maxLineWidth + strokePad * 2;
  const contentHeight = lines.length * lineHeightPx + strokePad * 2;

  canvas.width = contentWidth + params.padding * 2;
  canvas.height = contentHeight + params.padding * 2;

  // 背景
  if (params.transparent) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  } else {
    ctx.fillStyle = params.bgColor;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  // 設定文字樣式
  ctx.font = `${params.size}px "${font.family}"`;
  if (ctx.letterSpacing !== undefined) {
    ctx.letterSpacing = `${params.letterSpacing}px`;
  }
  ctx.textBaseline = 'top';
  ctx.textAlign = params.textAlign;

  // 陰影
  if (params.shadowBlur > 0 || params.shadowX !== 0 || params.shadowY !== 0) {
    ctx.shadowColor = params.shadowColor;
    ctx.shadowBlur = params.shadowBlur;
    ctx.shadowOffsetX = params.shadowX;
    ctx.shadowOffsetY = params.shadowY;
  }

  // 繪製文字
  let y = params.padding + strokePad;

  lines.forEach((line) => {
    let x = params.padding + strokePad;

    if (params.textAlign === 'center') {
      x = canvas.width / 2;
    } else if (params.textAlign === 'right') {
      x = canvas.width - params.padding - strokePad;
    }

    // 描邊
    if (params.strokeWidth > 0) {
      ctx.strokeStyle = params.strokeColor;
      ctx.lineWidth = params.strokeWidth;
      ctx.strokeText(line, x, y);
    }

    // 填充
    ctx.fillStyle = params.color;
    ctx.fillText(line, x, y);

    y += lineHeightPx;
  });
}

/**
 * 自動美化
 */
function autoBeautify() {
  const auto = document.getElementById('auto-beautify').checked;
  if (!auto) return;

  const size = parseInt(document.getElementById('font-size').value);

  let spacing = 0;
  let lh = 1.6;

  if (size > 60) {
    spacing = -2;
    lh = 1.2;
  } else if (size > 40) {
    spacing = -1;
    lh = 1.3;
  } else if (size < 20) {
    spacing = 1;
    lh = 1.8;
  }

  document.getElementById('letter-spacing').value = spacing;
  document.getElementById('line-height').value = lh;

  renderAllFonts();
}

function getInputNumberValue(id, fallback = 0) {
  const el = document.getElementById(id);
  if (!el) return fallback;
  const v = parseFloat(el.value);
  return Number.isFinite(v) ? v : fallback;
}

function getInputValue(id, fallback = '') {
  const el = document.getElementById(id);
  if (!el) return fallback;
  if (el.type === 'checkbox') return !!el.checked;
  return el.value ?? fallback;
}

function setInputValue(id, value, emitEvent = false) {
  const el = document.getElementById(id);
  if (!el) return;
  if (el.type === 'checkbox') {
    el.checked = !!value;
  } else {
    el.value = value;
  }
  if (emitEvent) {
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }
}

function getFontState() {
  return {
    text: getInputValue('text-input', ''),
    fontSize: getInputNumberValue('font-size', 40),
    lineHeight: getInputNumberValue('line-height', 1.5),
    letterSpacing: getInputNumberValue('letter-spacing', 0),
    paddingSize: getInputNumberValue('padding-size', 20),
    textAlign: getInputValue('text-align', 'center'),
    textColor: getInputValue('text-color', '#000000'),
    bgColor: getInputValue('bg-color', '#ffffff'),
    transparentBg: !!getInputValue('transparent-bg', true),
    strokeWidth: getInputNumberValue('stroke-width', 0),
    strokeColor: getInputValue('stroke-color', '#ffffff'),
    shadowBlur: getInputNumberValue('shadow-blur', 0),
    shadowColor: getInputValue('shadow-color', '#888888'),
    shadowX: getInputNumberValue('shadow-x', 0),
    shadowY: getInputNumberValue('shadow-y', 0),
    autoBeautify: !!getInputValue('auto-beautify', false),
    removePunctuation: !!getInputValue('remove-punctuation', false),
  };
}

function getFontStateJson() {
  return JSON.stringify({
    schema: FONT_GALLERY_SCHEMA,
    version: 1,
    createdAt: new Date().toISOString(),
    state: getFontState(),
  }, null, 2);
}

function getFontPromptText(task = '') {
  const state = getFontState();
  return [
    '你是平面字體排版助手，請依據以下字體畫廊工作台狀態直接回傳可用 JSON。',
    '請只回傳 JSON，不要加說明文字或 Markdown。',
    '',
    `schema: ${FONT_GALLERY_SCHEMA}`,
    '你可以更新 state 欄位，並保留 schema/version。',
    '',
    '目前狀態：',
    JSON.stringify({
      state,
      task: task || '優化畫廊可讀性並微調版面。',
    }, null, 2),
  ].join('\\n');
}

function setFontStateFromPayload(payload = {}) {
  const state = payload.state || payload;
  if (!state || typeof state !== 'object') return false;

  setInputValue('text-input', state.text || '', true);
  setInputValue('font-size', Number(state.fontSize ?? state.size ?? state['font-size']) || 40, true);
  setInputValue('line-height', Number(state.lineHeight ?? state['line-height']) || 1.5, true);
  setInputValue('letter-spacing', Number(state.letterSpacing ?? state['letter-spacing']) || 0, true);
  setInputValue('padding-size', Number(state.paddingSize ?? state['padding-size']) || 20, true);
  setInputValue('text-align', state.textAlign || state['text-align'] || 'center', true);
  setInputValue('text-color', state.textColor || state['text-color'] || '#000000', true);
  setInputValue('bg-color', state.bgColor || state['bg-color'] || '#ffffff', true);
  setInputValue('transparent-bg', state.transparentBg ?? state['transparent-bg'] ?? false, true);
  setInputValue('stroke-width', Number(state.strokeWidth ?? state['stroke-width']) || 0, true);
  setInputValue('stroke-color', state.strokeColor || state['stroke-color'] || '#ffffff', true);
  setInputValue('shadow-blur', Number(state.shadowBlur ?? state['shadow-blur']) || 0, true);
  setInputValue('shadow-color', state.shadowColor || state['shadow-color'] || '#888888', true);
  setInputValue('shadow-x', Number(state.shadowX ?? state['shadow-x']) || 0, true);
  setInputValue('shadow-y', Number(state.shadowY ?? state['shadow-y']) || 0, true);
  setInputValue('auto-beautify', !!(state.autoBeautify ?? state['auto-beautify'] ?? false), true);
  setInputValue('remove-punctuation', !!(state.removePunctuation ?? state['remove-punctuation'] ?? false), true);
  const renderBtn = document.getElementById('render-btn');
  if (renderBtn) renderBtn.click();
  return true;
}

function importFontStateText(raw) {
  const data = (() => {
    try {
      return JSON.parse(String(raw || '').trim());
    } catch (e) {
      return null;
    }
  })();
  if (!data) return false;
  const state = data.state || data;
  return setFontStateFromPayload(state);
}

/**
 * 應用預設風格
 */
function applyPreset(type) {
  const setVal = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.value = val;
  };
  const setCheck = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.checked = val;
  };

  if (type === 'default') {
    setVal('font-size', 40);
    setVal('line-height', 1.5);
    setVal('letter-spacing', 0);
    setVal('padding-size', 20);
    setVal('text-color', '#000000');
    setVal('bg-color', '#ffffff');
    setCheck('transparent-bg', true);
    setVal('stroke-width', 0);
    setVal('shadow-blur', 0);
    setVal('text-align', 'center');
  } else if (type === 'title') {
    // 大標題
    setVal('font-size', 80);
    setVal('line-height', 1.1);
    setVal('letter-spacing', -2);
    setVal('padding-size', 40);
    setVal('stroke-width', 0);
    setVal('text-align', 'center');
  } else if (type === 'content') {
    // 內文閱讀
    setVal('font-size', 24);
    setVal('line-height', 1.8);
    setVal('letter-spacing', 1);
    setVal('padding-size', 30);
    setVal('text-align', 'left');
  } else if (type === 'poster') {
    // 電影海報
    setVal('font-size', 60);
    setVal('line-height', 1.2);
    setVal('letter-spacing', 5);
    setVal('text-color', '#ffffff');
    setVal('stroke-width', 0);
    setCheck('transparent-bg', false);
    setVal('bg-color', '#000000');
    setVal('padding-size', 50);
    setVal('text-align', 'center');
  } else if (type === 'seal') {
    // 印章風格
    setVal('font-size', 100);
    setVal('line-height', 1.0);
    setVal('letter-spacing', -5);
    setVal('text-color', '#ffffff');
    setCheck('transparent-bg', false);
    setVal('bg-color', '#b22222');
    setVal('padding-size', 10);
    setVal('text-align', 'center');
  }

  renderAllFonts();
  showToast(`已套用「${getPresetName(type)}」風格`, 'success');
}

function getPresetName(type) {
  const names = {
    default: '預設',
    title: '大標題',
    content: '內文閱讀',
    poster: '電影海報',
    seal: '印章風格',
  };
  return names[type] || type;
}

/**
 * 下載字體圖片
 */
function downloadFontImage(canvasId, filename) {
  const canvas = document.getElementById(canvasId);
  if (!canvas) {
    showToast('找不到畫布', 'error');
    return;
  }

  const link = document.createElement('a');
  link.download = `img_${filename.split('.')[0]}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();

  showToast('圖片已下載', 'success');
}
