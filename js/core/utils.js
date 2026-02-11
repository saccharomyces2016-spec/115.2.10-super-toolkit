/**
 * 115.2.10 超級工具包 - 公共工具函數庫
 * 提供跨模組共用的基礎工具函數
 */

/**
 * 防抖函數
 * @param {Function} fn - 需要防抖的函數
 * @param {number} delay - 延遲時間（毫秒）
 * @returns {Function} 防抖後的函數
 */
export function debounce(fn, delay = 300) {
  let timer = null;
  return function (...args) {
    clearTimeout(timer);
    timer = setTimeout(() => fn.apply(this, args), delay);
  };
}

/**
 * 下載 Blob 為文件
 * @param {Blob} blob - 要下載的 Blob
 * @param {string} filename - 文件名
 */
export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, 1500);
}

/**
 * 移除標點符號
 * @param {string} text - 輸入文字
 * @returns {string} 去除標點後的文字
 */
export function stripPunctuation(text) {
  return String(text || '').replace(
    /[!"#$%&'()*+,\-./:;<=>?@[\]^_`{|}~，。、；：？！「」『』【】（）—…]/g,
    ''
  );
}

/**
 * 顯示 Toast 通知
 * @param {string} message - 通知訊息
 * @param {string} type - 通知類型（info/success/error/warning）
 */
export function showToast(message, type = 'info') {
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.textContent = message;
  toast.style.cssText = `
    position: fixed;
    bottom: 32px;
    right: 32px;
    padding: 16px 24px;
    border-radius: 8px;
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    box-shadow: var(--shadow-lg);
    z-index: 9998;
    animation: slideIn 0.3s ease-out;
    max-width: 400px;
  `;

  // 根據類型添加顏色標記
  const colors = {
    info: 'var(--color-info)',
    success: 'var(--color-success)',
    error: 'var(--color-error)',
    warning: 'var(--color-warning)'
  };
  toast.style.borderLeftWidth = '4px';
  toast.style.borderLeftColor = colors[type] || colors.info;

  document.body.appendChild(toast);

  setTimeout(() => {
    toast.style.animation = 'slideOut 0.3s ease-out';
    setTimeout(() => toast.remove(), 300);
  }, 3000);
}

/**
 * 顯示載入動畫
 */
export function showLoading() {
  const overlay = document.getElementById('loadingOverlay');
  if (overlay) {
    overlay.classList.add('show');
  }
}

/**
 * 隱藏載入動畫
 */
export function hideLoading() {
  const overlay = document.getElementById('loadingOverlay');
  if (overlay) {
    overlay.classList.remove('show');
  }
}

/**
 * 複製文字到剪貼簿
 * @param {string} text - 要複製的文字
 * @returns {Promise<boolean>} 是否成功複製
 */
export async function copyTextToClipboard(text) {
  const s = String(text ?? '');
  if (!s) return false;

  try {
    // 現代瀏覽器
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(s);
      return true;
    }
  } catch (e) {
    console.warn('Clipboard API failed:', e);
  }

  // Fallback: 使用 execCommand
  try {
    const ta = document.createElement('textarea');
    ta.value = s;
    ta.setAttribute('readonly', 'true');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return !!ok;
  } catch (e) {
    console.error('Fallback copy failed:', e);
    return false;
  }
}

/**
 * 格式化文件大小
 * @param {number} bytes - 位元組數
 * @returns {string} 格式化後的大小（如 "1.5 MB"）
 */
export function formatFileSize(bytes) {
  if (bytes === 0) return '0 Bytes';
  const k = 1024;
  const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

/**
 * 安全的 JSON 克隆
 * @param {any} obj - 要克隆的對象
 * @returns {any} 克隆後的對象
 */
export function safeJsonClone(obj) {
  try {
    if (typeof structuredClone === 'function') {
      return structuredClone(obj);
    }
  } catch (e) {
    console.warn('structuredClone not available');
  }
  return JSON.parse(JSON.stringify(obj));
}

/**
 * 提取第一個 JSON 對象（支持嵌套和轉義）
 * @param {string} text - 包含 JSON 的文字
 * @returns {object|null} 提取的 JSON 對象，失敗返回 null
 */
export function extractFirstJsonObject(text) {
  const src = String(text || '');

  // 嘗試直接解析
  try {
    const obj = JSON.parse(src);
    if (obj && typeof obj === 'object') return obj;
  } catch (e) {
    // 繼續使用手動提取
  }

  // 查找第一個 {
  const start = src.indexOf('{');
  if (start < 0) return null;

  let depth = 0;
  let inStr = false;
  let esc = false;

  for (let i = start; i < src.length; i++) {
    const ch = src[i];

    if (inStr) {
      if (esc) {
        esc = false;
      } else if (ch === '\\') {
        esc = true;
      } else if (ch === '"') {
        inStr = false;
      }
      continue;
    }

    if (ch === '"') {
      inStr = true;
      continue;
    }

    if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        try {
          const obj = JSON.parse(src.slice(start, i + 1));
          if (obj && typeof obj === 'object') return obj;
        } catch (e) {
          return null;
        }
      }
    }
  }

  return null;
}

/**
 * 解析 HEX 顏色為 RGB
 * @param {string} hex - HEX 顏色（如 "#ff0000" 或 "#ff0000ff"）
 * @returns {object|null} { r, g, b, a } 或 null
 */
export function parseHexToRgb(hex) {
  const s = String(hex || '').trim();
  if (s.length === 7 || s.length === 9) {
    const r = parseInt(s.slice(1, 3), 16);
    const g = parseInt(s.slice(3, 5), 16);
    const b = parseInt(s.slice(5, 7), 16);
    const a = s.length === 9 ? parseInt(s.slice(7, 9), 16) / 255 : 1;
    if (!isNaN(r) && !isNaN(g) && !isNaN(b)) {
      return { r, g, b, a };
    }
  }
  return null;
}

/**
 * RGB 轉 HEX
 * @param {number} r - Red (0-255)
 * @param {number} g - Green (0-255)
 * @param {number} b - Blue (0-255)
 * @returns {string} HEX 顏色（如 "#ff0000"）
 */
export function rgbToHex(r, g, b) {
  const clamp = (n) => Math.max(0, Math.min(255, Math.round(n)));
  const to2 = (n) => clamp(n).toString(16).padStart(2, '0');
  return `#${to2(r)}${to2(g)}${to2(b)}`;
}

/**
 * HEX + Alpha 轉 RGBA 字串
 * @param {string} hex - HEX 顏色
 * @param {number} alpha - 透明度 (0-1)
 * @returns {string} RGBA 字串（如 "rgba(255,0,0,0.5)"）
 */
export function rgbaFromHexAndAlpha(hex, alpha = 1) {
  const rgb = parseHexToRgb(hex) || { r: 0, g: 0, b: 0, a: 1 };
  const a = Math.max(0, Math.min(1, Number(alpha ?? rgb.a) || 0));
  return `rgba(${Math.round(rgb.r)},${Math.round(rgb.g)},${Math.round(rgb.b)},${a})`;
}

/**
 * 等待指定時間
 * @param {number} ms - 毫秒數
 * @returns {Promise}
 */
export function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * 檢測是否為移動裝置
 * @returns {boolean}
 */
export function isMobile() {
  return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
    navigator.userAgent
  );
}

/**
 * 取得 DPI 比例（用於 Canvas 高清渲染）
 * @returns {number} DPI 比例
 */
export function getDPIRatio() {
  return window.devicePixelRatio || 1;
}

/**
 * 限制數值範圍
 * @param {number} value - 數值
 * @param {number} min - 最小值
 * @param {number} max - 最大值
 * @returns {number} 限制後的數值
 */
export function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

/**
 * 產生唯一 ID
 * @returns {string} 唯一 ID
 */
export function generateId() {
  return `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
}

/**
 * 深度合併對象
 * @param {object} target - 目標對象
 * @param {object} source - 來源對象
 * @returns {object} 合併後的對象
 */
export function deepMerge(target, source) {
  const output = Object.assign({}, target);
  if (isObject(target) && isObject(source)) {
    Object.keys(source).forEach(key => {
      if (isObject(source[key])) {
        if (!(key in target)) {
          Object.assign(output, { [key]: source[key] });
        } else {
          output[key] = deepMerge(target[key], source[key]);
        }
      } else {
        Object.assign(output, { [key]: source[key] });
      }
    });
  }
  return output;
}

function isObject(item) {
  return item && typeof item === 'object' && !Array.isArray(item);
}

/**
 * 從 localStorage 取得項目（帶預設值）
 * @param {string} key - 鍵名
 * @param {any} defaultValue - 預設值
 * @returns {any} 取得的值或預設值
 */
export function getLocalStorage(key, defaultValue = null) {
  try {
    const item = localStorage.getItem(key);
    return item !== null ? JSON.parse(item) : defaultValue;
  } catch (e) {
    return defaultValue;
  }
}

/**
 * 設定 localStorage 項目
 * @param {string} key - 鍵名
 * @param {any} value - 值
 */
export function setLocalStorage(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {
    console.error('localStorage.setItem failed:', e);
  }
}
