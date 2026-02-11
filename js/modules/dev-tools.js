/**
 * 115.2.10 超級工具包 - 開發工具模組
 * 包含 JSON 格式化、QR 碼生成、字數統計
 */

import { showToast } from '../core/utils.js';

/**
 * 初始化開發工具模組
 * @param {HTMLElement} container - 容器元素
 * @param {object} context - 上下文 { tool: 'json' | 'qrcode' | 'counter' }
 */
export async function init(container, context = {}) {
  const tool = context.tool || 'json';

  // 根據工具類型顯示對應的 UI
  if (tool === 'json') {
    renderJSONTool(container);
  } else if (tool === 'qrcode') {
    renderQRCodeTool(container);
  } else if (tool === 'counter') {
    renderCounterTool(container);
  } else {
    // 顯示所有工具
    renderAllTools(container);
  }
}

/**
 * 卸載模組
 */
export function destroy() {
  // 清理事件監聽器(如果有)
  // 當前實現使用內聯事件處理,無需特別清理
}

/**
 * 渲染所有開發工具
 */
function renderAllTools(container) {
  container.innerHTML = `
    <div class="tools-overview">
      <h1 style="margin-bottom:24px; color:var(--color-text);">👨‍💻 開發工具</h1>

      <div class="tool-cards-grid">
        <a href="#dev/json" class="tool-card-link">
          <div class="tool-card">
            <div class="tool-card-icon">📝</div>
            <h3 class="tool-card-title">JSON 格式化</h3>
            <p class="tool-card-desc">格式化、壓縮、驗證 JSON 數據</p>
          </div>
        </a>

        <a href="#dev/qr-code" class="tool-card-link">
          <div class="tool-card">
            <div class="tool-card-icon">📱</div>
            <h3 class="tool-card-title">QR 碼生成</h3>
            <p class="tool-card-desc">快速生成二維碼</p>
          </div>
        </a>

        <a href="#dev/text-counter" class="tool-card-link">
          <div class="tool-card">
            <div class="tool-card-icon">🔢</div>
            <h3 class="tool-card-title">字數統計</h3>
            <p class="tool-card-desc">統計文字字元數和行數</p>
          </div>
        </a>
      </div>
    </div>
  `;
}

/**
 * 渲染 JSON 格式化工具
 */
function renderJSONTool(container) {
  container.innerHTML = `
    <div class="tool-page">
      <div class="tool-header">
        <h1>📝 JSON 格式化工具</h1>
        <p class="tool-desc">格式化、壓縮或驗證 JSON 數據</p>
      </div>

      <div class="tool-section">
        <label class="tool-label">輸入 JSON:</label>
        <textarea
          id="json-input"
          class="tool-textarea"
          placeholder='{"name":"張三","age":25}'
          style="height: 200px; font-family: monospace;"
        ></textarea>

        <div class="tool-actions" style="margin-top: 12px;">
          <button class="btn btn-primary" onclick="window.formatJSON()">
            ✨ 格式化 (美化)
          </button>
          <button class="btn btn-secondary" onclick="window.compressJSON()">
            📦 壓縮 (單行)
          </button>
          <button class="btn btn-secondary" onclick="window.clearJSON()">
            🗑️ 清空
          </button>
        </div>

        <div id="json-message" style="margin-top: 10px; min-height: 24px; color: var(--color-error);"></div>

        <label class="tool-label" style="margin-top: 20px;">輸出結果:</label>
        <textarea
          id="json-output"
          class="tool-textarea"
          placeholder="處理後的 JSON 會顯示在這裡..."
          style="height: 200px; font-family: monospace; background-color: var(--color-surface);"
          readonly
        ></textarea>

        <div class="tool-actions" style="margin-top: 12px;">
          <button class="btn" onclick="window.copyJSONResult()">
            📋 複製結果
          </button>
        </div>
      </div>

      <div class="tool-section" style="margin-top: 20px;">
        <h3>使用說明</h3>
        <ul style="line-height: 1.8; color: var(--color-text-secondary);">
          <li><strong>格式化</strong>: 將 JSON 美化為易讀格式 (4 空格縮排)</li>
          <li><strong>壓縮</strong>: 移除所有空白,壓縮為單行</li>
          <li>自動驗證 JSON 格式是否正確</li>
          <li>支援複雜的嵌套結構和 Unicode 字元</li>
        </ul>
      </div>
    </div>
  `;

  // 綁定全局函數
  window.formatJSON = formatJSON;
  window.compressJSON = compressJSON;
  window.clearJSON = clearJSON;
  window.copyJSONResult = copyJSONResult;
}

/**
 * 渲染 QR 碼生成工具
 */
function renderQRCodeTool(container) {
  container.innerHTML = `
    <div class="tool-page">
      <div class="tool-header">
        <h1>📱 QR 碼生成器</h1>
        <p class="tool-desc">輸入文字或網址,立即生成二維碼</p>
      </div>

      <div class="tool-section">
        <label class="tool-label">輸入內容:</label>
        <textarea
          id="qr-input"
          class="tool-textarea"
          placeholder="輸入網址或文字..."
          style="height: 120px;"
        >https://www.google.com</textarea>

        <div class="tool-actions" style="margin-top: 12px;">
          <button class="btn btn-primary" onclick="window.generateQRCode()">
            🎨 生成 QR Code
          </button>
        </div>

        <div style="margin-top: 24px; text-align: center;">
          <div
            id="qrcode-container"
            style="display: inline-block; padding: 20px; background: white; border-radius: 8px; border: 1px solid var(--color-border); min-height: 240px; min-width: 240px; display: flex; align-items: center; justify-content: center;"
          >
            <p style="color: #999;">二維碼會顯示在這裡</p>
          </div>
          <p style="margin-top: 10px; color: var(--color-text-secondary); font-size: 13px;">
            💡 提示: 右鍵點擊圖片可另存為 PNG 檔案
          </p>
        </div>
      </div>

      <div class="tool-section" style="margin-top: 20px;">
        <h3>使用說明</h3>
        <ul style="line-height: 1.8; color: var(--color-text-secondary);">
          <li>支援網址、文字、電話、郵箱等各種內容</li>
          <li>生成尺寸: 200x200 像素</li>
          <li>支援中文字元和特殊符號</li>
          <li>右鍵點擊二維碼可另存為圖片</li>
        </ul>
      </div>
    </div>
  `;

  // 綁定全局函數
  window.generateQRCode = generateQRCode;
}

/**
 * 渲染字數統計工具
 */
function renderCounterTool(container) {
  container.innerHTML = `
    <div class="tool-page">
      <div class="tool-header">
        <h1>🔢 字數統計工具</h1>
        <p class="tool-desc">即時統計文字的字元數和行數</p>
      </div>

      <div class="tool-section">
        <label class="tool-label">輸入文字:</label>
        <textarea
          id="counter-input"
          class="tool-textarea"
          placeholder="在此輸入或貼上文字..."
          style="height: 300px;"
          oninput="window.updateTextCount()"
        ></textarea>

        <div class="stats-grid" style="margin-top: 16px; display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 16px;">
          <div class="stat-card">
            <div class="stat-label">總字元數 (含空白)</div>
            <div class="stat-value" id="count-total">0</div>
          </div>

          <div class="stat-card">
            <div class="stat-label">字元數 (不含空白)</div>
            <div class="stat-value" id="count-no-space">0</div>
          </div>

          <div class="stat-card">
            <div class="stat-label">總行數</div>
            <div class="stat-value" id="count-lines">0</div>
          </div>

          <div class="stat-card">
            <div class="stat-label">中文字元數</div>
            <div class="stat-value" id="count-chinese">0</div>
          </div>

          <div class="stat-card">
            <div class="stat-label">英文字母數</div>
            <div class="stat-value" id="count-english">0</div>
          </div>

          <div class="stat-card">
            <div class="stat-label">數字個數</div>
            <div class="stat-value" id="count-numbers">0</div>
          </div>
        </div>

        <div class="tool-actions" style="margin-top: 16px;">
          <button class="btn btn-secondary" onclick="window.clearCounterText()">
            🗑️ 清空文字
          </button>
          <button class="btn" onclick="window.copyCounterStats()">
            📋 複製統計資訊
          </button>
        </div>
      </div>

      <style>
        .stat-card {
          background: var(--color-surface);
          border: 1px solid var(--color-border);
          border-radius: 8px;
          padding: 16px;
          text-align: center;
        }

        .stat-label {
          font-size: 13px;
          color: var(--color-text-secondary);
          margin-bottom: 8px;
        }

        .stat-value {
          font-size: 28px;
          font-weight: 700;
          color: var(--color-primary);
        }
      </style>
    </div>
  `;

  // 綁定全局函數
  window.updateTextCount = updateTextCount;
  window.clearCounterText = clearCounterText;
  window.copyCounterStats = copyCounterStats;

  // 初始化統計
  updateTextCount();
}

// ==========================================
// JSON 工具函數
// ==========================================

function formatJSON() {
  const input = document.getElementById('json-input');
  const output = document.getElementById('json-output');
  const message = document.getElementById('json-message');

  try {
    const text = input.value.trim();
    if (!text) {
      message.textContent = '⚠️ 請輸入 JSON 數據';
      message.style.color = 'var(--color-warning)';
      return;
    }

    const obj = JSON.parse(text);
    output.value = JSON.stringify(obj, null, 4);
    message.textContent = '✅ 格式化成功';
    message.style.color = 'var(--color-success)';

    showToast('JSON 格式化成功', 'success');
  } catch (error) {
    message.textContent = `❌ JSON 格式錯誤: ${error.message}`;
    message.style.color = 'var(--color-error)';
    output.value = '';
  }
}

function compressJSON() {
  const input = document.getElementById('json-input');
  const output = document.getElementById('json-output');
  const message = document.getElementById('json-message');

  try {
    const text = input.value.trim();
    if (!text) {
      message.textContent = '⚠️ 請輸入 JSON 數據';
      message.style.color = 'var(--color-warning)';
      return;
    }

    const obj = JSON.parse(text);
    output.value = JSON.stringify(obj);
    message.textContent = '✅ 壓縮成功';
    message.style.color = 'var(--color-success)';

    showToast('JSON 壓縮成功', 'success');
  } catch (error) {
    message.textContent = `❌ JSON 格式錯誤: ${error.message}`;
    message.style.color = 'var(--color-error)';
    output.value = '';
  }
}

function clearJSON() {
  document.getElementById('json-input').value = '';
  document.getElementById('json-output').value = '';
  document.getElementById('json-message').textContent = '';
  showToast('已清空', 'info');
}

async function copyJSONResult() {
  const output = document.getElementById('json-output');
  const text = output.value;

  if (!text) {
    showToast('沒有可複製的內容', 'warning');
    return;
  }

  try {
    await navigator.clipboard.writeText(text);
    showToast('已複製到剪貼簿', 'success');
  } catch (error) {
    // Fallback
    output.select();
    document.execCommand('copy');
    showToast('已複製到剪貼簿', 'success');
  }
}

// ==========================================
// QR Code 工具函數
// ==========================================

let qrCodeInstance = null;

function generateQRCode() {
  const input = document.getElementById('qr-input');
  const container = document.getElementById('qrcode-container');
  const text = input.value.trim();

  if (!text) {
    showToast('請輸入內容', 'warning');
    return;
  }

  // 檢查 QRCode 庫是否已載入
  if (typeof QRCode === 'undefined') {
    container.innerHTML = '<p style="color: var(--color-error);">載入 QRCode 庫失敗,請重新整理頁面</p>';
    showToast('QRCode 庫載入失敗', 'error');
    return;
  }

  try {
    // 清空容器
    container.innerHTML = '';

    // 生成新的 QR Code
    qrCodeInstance = new QRCode(container, {
      text: text,
      width: 200,
      height: 200,
      colorDark: '#000000',
      colorLight: '#ffffff',
      correctLevel: QRCode.CorrectLevel.H
    });

    showToast('QR Code 生成成功', 'success');
  } catch (error) {
    container.innerHTML = `<p style="color: var(--color-error);">生成失敗: ${error.message}</p>`;
    showToast('生成失敗', 'error');
  }
}

// ==========================================
// 字數統計工具函數
// ==========================================

function updateTextCount() {
  const input = document.getElementById('counter-input');
  const text = input?.value || '';

  // 總字元數 (含空白)
  const totalChars = text.length;

  // 字元數 (不含空白)
  const noSpaceChars = text.replace(/\s/g, '').length;

  // 總行數
  const lines = text ? text.split(/\r\n|\r|\n/).length : 0;

  // 中文字元數 (包含中日韓統一表意文字)
  const chineseChars = (text.match(/[\u4e00-\u9fa5]/g) || []).length;

  // 英文字母數
  const englishChars = (text.match(/[a-zA-Z]/g) || []).length;

  // 數字個數
  const numbers = (text.match(/[0-9]/g) || []).length;

  // 更新顯示
  document.getElementById('count-total').textContent = totalChars.toLocaleString();
  document.getElementById('count-no-space').textContent = noSpaceChars.toLocaleString();
  document.getElementById('count-lines').textContent = lines.toLocaleString();
  document.getElementById('count-chinese').textContent = chineseChars.toLocaleString();
  document.getElementById('count-english').textContent = englishChars.toLocaleString();
  document.getElementById('count-numbers').textContent = numbers.toLocaleString();
}

function clearCounterText() {
  document.getElementById('counter-input').value = '';
  updateTextCount();
  showToast('已清空', 'info');
}

async function copyCounterStats() {
  const total = document.getElementById('count-total').textContent;
  const noSpace = document.getElementById('count-no-space').textContent;
  const lines = document.getElementById('count-lines').textContent;
  const chinese = document.getElementById('count-chinese').textContent;
  const english = document.getElementById('count-english').textContent;
  const numbers = document.getElementById('count-numbers').textContent;

  const stats = `文字統計結果:
總字元數: ${total}
不含空白: ${noSpace}
總行數: ${lines}
中文字元: ${chinese}
英文字母: ${english}
數字個數: ${numbers}`;

  try {
    await navigator.clipboard.writeText(stats);
    showToast('統計資訊已複製', 'success');
  } catch (error) {
    showToast('複製失敗', 'error');
  }
}
