/**
 * 115.2.10 超級工具包 - PDF 工具模組
 * 包含 PDF 合併、拆分、圖片轉 PDF 功能
 */

import { showToast, formatFileSize } from '../core/utils.js';
import { showLoading, hideLoading } from '../core/utils.js';

/**
 * 初始化 PDF 工具模組
 * @param {HTMLElement} container - 容器元素
 * @param {object} context - 上下文 { tool: 'merge' | 'split' | 'images-to-pdf' }
 */
export async function init(container, context = {}) {
  const tool = context.tool || 'merge';

  // 根據工具類型顯示對應的 UI
  if (tool === 'merge') {
    renderMergeTool(container);
  } else if (tool === 'split') {
    renderSplitTool(container);
  } else if (tool === 'images-to-pdf') {
    renderImagesToPDFTool(container);
  } else {
    // 顯示所有工具
    renderAllTools(container);
  }
}

/**
 * 卸載模組
 */
export function destroy() {
  // 清理事件監聽器
}

/**
 * 渲染所有 PDF 工具
 */
function renderAllTools(container) {
  container.innerHTML = `
    <div class="tools-overview">
      <h1 style="margin-bottom:24px; color:var(--color-text);">📄 PDF 工具</h1>

      <div class="tool-cards-grid">
        <a href="#pdf/merge" class="tool-card-link">
          <div class="tool-card">
            <div class="tool-card-icon">📑</div>
            <h3 class="tool-card-title">PDF 合併</h3>
            <p class="tool-card-desc">合併多個 PDF 為一個檔案</p>
          </div>
        </a>

        <a href="#pdf/split" class="tool-card-link">
          <div class="tool-card">
            <div class="tool-card-icon">✂️</div>
            <h3 class="tool-card-title">PDF 拆分</h3>
            <p class="tool-card-desc">將 PDF 拆分為多個單頁</p>
          </div>
        </a>

        <a href="#pdf/images-to-pdf" class="tool-card-link">
          <div class="tool-card">
            <div class="tool-card-icon">🖼️</div>
            <h3 class="tool-card-title">圖片轉 PDF</h3>
            <p class="tool-card-desc">將多張圖片合成為 PDF</p>
          </div>
        </a>
      </div>
    </div>
  `;
}

/**
 * 渲染 PDF 合併工具
 */
function renderMergeTool(container) {
  container.innerHTML = `
    <div class="tool-page">
      <div class="tool-header">
        <h1>📑 PDF 合併工具</h1>
        <p class="tool-desc">選擇多個 PDF 檔案,合併為一個完整的 PDF</p>
      </div>

      <div class="tool-section">
        <div class="file-upload-zone">
          <div class="upload-icon">📄</div>
          <div class="upload-text">選擇多個 PDF 檔案</div>
          <input
            type="file"
            id="pdf-merge-input"
            accept=".pdf,application/pdf"
            multiple
            style="display: none;"
          >
          <button class="btn btn-primary" onclick="document.getElementById('pdf-merge-input').click()" style="margin-top: 16px;">
            📂 選擇 PDF 檔案
          </button>
        </div>

        <div id="merge-file-list" style="margin-top: 24px; display: none;">
          <h3>已選擇的檔案</h3>
          <div id="merge-files" class="file-list"></div>
        </div>

        <div class="tool-actions" style="margin-top: 24px; display: none;" id="merge-actions">
          <button class="btn btn-success" onclick="window.mergePDFFiles()">
            🔗 開始合併
          </button>
          <button class="btn btn-secondary" onclick="location.reload()">
            🔄 重新選擇
          </button>
        </div>
      </div>

      <div class="tool-section" style="margin-top: 24px;">
        <h3>使用說明</h3>
        <ul style="line-height: 1.8; color: var(--color-text-secondary);">
          <li>選擇至少 2 個 PDF 檔案</li>
          <li>檔案將按選擇順序合併</li>
          <li>支援任意數量的頁面</li>
          <li>所有處理在瀏覽器本地完成,保護隱私</li>
        </ul>
      </div>
    </div>
  `;

  // 綁定事件
  const input = document.getElementById('pdf-merge-input');
  input.addEventListener('change', handleMergeFileSelect);

  // 綁定全局函數
  window.mergePDFFiles = mergePDFFiles;
}

/**
 * 渲染 PDF 拆分工具
 */
function renderSplitTool(container) {
  container.innerHTML = `
    <div class="tool-page">
      <div class="tool-header">
        <h1>✂️ PDF 拆分工具</h1>
        <p class="tool-desc">將 PDF 拆分為多個單頁檔案,打包為 ZIP</p>
      </div>

      <div class="tool-section">
        <div class="file-upload-zone">
          <div class="upload-icon">📄</div>
          <div class="upload-text">選擇一個 PDF 檔案</div>
          <input
            type="file"
            id="pdf-split-input"
            accept=".pdf,application/pdf"
            style="display: none;"
          >
          <button class="btn btn-primary" onclick="document.getElementById('pdf-split-input').click()" style="margin-top: 16px;">
            📂 選擇 PDF 檔案
          </button>
        </div>

        <div id="split-info" style="margin-top: 24px; display: none;">
          <div class="info-box">
            <div>檔案名稱: <strong id="split-filename">-</strong></div>
            <div style="margin-top: 8px;">總頁數: <strong id="split-pages">-</strong></div>
            <div style="margin-top: 8px;">檔案大小: <strong id="split-size">-</strong></div>
          </div>
        </div>

        <div class="tool-actions" style="margin-top: 24px; display: none;" id="split-actions">
          <button class="btn btn-success" onclick="window.splitPDFFile()">
            ✂️ 開始拆分
          </button>
          <button class="btn btn-secondary" onclick="location.reload()">
            🔄 選擇其他檔案
          </button>
        </div>
      </div>

      <div class="tool-section" style="margin-top: 24px;">
        <h3>使用說明</h3>
        <ul style="line-height: 1.8; color: var(--color-text-secondary);">
          <li>選擇一個 PDF 檔案</li>
          <li>每一頁將被拆分為獨立的 PDF</li>
          <li>所有頁面打包為 ZIP 檔案下載</li>
          <li>檔案命名格式: page_1.pdf, page_2.pdf...</li>
        </ul>
      </div>

      <style>
        .info-box {
          background: var(--color-surface);
          border: 1px solid var(--color-border);
          border-radius: 8px;
          padding: 20px;
          font-size: 15px;
          color: var(--color-text);
        }
      </style>
    </div>
  `;

  // 綁定事件
  const input = document.getElementById('pdf-split-input');
  input.addEventListener('change', handleSplitFileSelect);

  // 綁定全局函數
  window.splitPDFFile = splitPDFFile;
}

/**
 * 渲染圖片轉 PDF 工具
 */
function renderImagesToPDFTool(container) {
  container.innerHTML = `
    <div class="tool-page">
      <div class="tool-header">
        <h1>🖼️ 圖片轉 PDF</h1>
        <p class="tool-desc">將多張圖片合成為一個 PDF 檔案,每張圖片佔一頁</p>
      </div>

      <div class="tool-section">
        <div class="file-upload-zone">
          <div class="upload-icon">🖼️</div>
          <div class="upload-text">選擇多張圖片</div>
          <div class="upload-hint">支援 JPG、PNG、WebP 格式</div>
          <input
            type="file"
            id="img-to-pdf-input"
            accept="image/*"
            multiple
            style="display: none;"
          >
          <button class="btn btn-primary" onclick="document.getElementById('img-to-pdf-input').click()" style="margin-top: 16px;">
            📂 選擇圖片
          </button>
        </div>

        <div id="images-preview" style="margin-top: 24px; display: none;">
          <h3>已選擇的圖片 (<span id="image-count">0</span> 張)</h3>
          <div id="images-grid" class="images-grid"></div>
        </div>

        <div class="tool-actions" style="margin-top: 24px; display: none;" id="images-actions">
          <button class="btn btn-success" onclick="window.imagesToPDFConvert()">
            📑 生成 PDF
          </button>
          <button class="btn btn-secondary" onclick="location.reload()">
            🔄 重新選擇
          </button>
        </div>
      </div>

      <div class="tool-section" style="margin-top: 24px;">
        <h3>使用說明</h3>
        <ul style="line-height: 1.8; color: var(--color-text-secondary);">
          <li>選擇一張或多張圖片</li>
          <li>每張圖片佔一個 PDF 頁面</li>
          <li>圖片會自動縮放以適應 A4 頁面</li>
          <li>保持原始圖片比例,不會變形</li>
        </ul>
      </div>

      <style>
        .images-grid {
          display: grid;
          grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
          gap: 16px;
          margin-top: 16px;
        }

        .image-item {
          aspect-ratio: 1;
          border-radius: 8px;
          overflow: hidden;
          border: 2px solid var(--color-border);
          position: relative;
        }

        .image-item img {
          width: 100%;
          height: 100%;
          object-fit: cover;
        }

        .image-item-index {
          position: absolute;
          top: 4px;
          left: 4px;
          background: rgba(0, 0, 0, 0.7);
          color: white;
          padding: 2px 8px;
          border-radius: 4px;
          font-size: 12px;
          font-weight: 600;
        }
      </style>
    </div>
  `;

  // 綁定事件
  const input = document.getElementById('img-to-pdf-input');
  input.addEventListener('change', handleImageFileSelect);

  // 綁定全局函數
  window.imagesToPDFConvert = imagesToPDFConvert;
}

// ==========================================
// PDF 合併功能
// ==========================================

let mergeFiles = [];

function handleMergeFileSelect() {
  const input = document.getElementById('pdf-merge-input');
  mergeFiles = Array.from(input.files);

  if (mergeFiles.length < 2) {
    showToast('請至少選擇 2 個 PDF 檔案', 'warning');
    return;
  }

  // 顯示檔案列表
  const fileListDiv = document.getElementById('merge-files');
  fileListDiv.innerHTML = mergeFiles
    .map(
      (file, index) => `
    <div class="file-item">
      <span class="file-index">${index + 1}</span>
      <span class="file-name">${file.name}</span>
      <span class="file-size">${formatFileSize(file.size)}</span>
    </div>
  `
    )
    .join('');

  document.getElementById('merge-file-list').style.display = 'block';
  document.getElementById('merge-actions').style.display = 'flex';

  // 注入樣式
  injectFileListStyles();
}

async function mergePDFFiles() {
  if (typeof PDFLib === 'undefined') {
    showToast('PDF 庫載入中,請稍候...', 'warning');
    return;
  }

  const { PDFDocument } = PDFLib;

  try {
    showLoading();
    showToast('正在合併 PDF...', 'info');

    const mergedPdf = await PDFDocument.create();

    for (let i = 0; i < mergeFiles.length; i++) {
      const file = mergeFiles[i];
      const arrayBuffer = await file.arrayBuffer();
      const pdf = await PDFDocument.load(arrayBuffer);
      const copiedPages = await mergedPdf.copyPages(pdf, pdf.getPageIndices());
      copiedPages.forEach((page) => mergedPdf.addPage(page));

      showToast(`處理中... (${i + 1}/${mergeFiles.length})`, 'info');
    }

    const pdfBytes = await mergedPdf.save();
    const blob = new Blob([pdfBytes], { type: 'application/pdf' });

    // 下載
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'merged.pdf';
    a.click();
    URL.revokeObjectURL(url);

    hideLoading();
    showToast('合併完成!', 'success');
  } catch (error) {
    console.error('合併失敗:', error);
    hideLoading();
    showToast('合併失敗: ' + error.message, 'error');
  }
}

// ==========================================
// PDF 拆分功能
// ==========================================

let splitFile = null;
let splitPdfDoc = null;

async function handleSplitFileSelect() {
  const input = document.getElementById('pdf-split-input');

  if (input.files.length === 0) {
    return;
  }

  splitFile = input.files[0];

  if (typeof PDFLib === 'undefined') {
    showToast('PDF 庫載入中,請稍候...', 'warning');
    return;
  }

  try {
    showLoading();

    const { PDFDocument } = PDFLib;
    const arrayBuffer = await splitFile.arrayBuffer();
    splitPdfDoc = await PDFDocument.load(arrayBuffer);

    const pageCount = splitPdfDoc.getPageCount();

    document.getElementById('split-filename').textContent = splitFile.name;
    document.getElementById('split-pages').textContent = pageCount + ' 頁';
    document.getElementById('split-size').textContent = formatFileSize(splitFile.size);

    document.getElementById('split-info').style.display = 'block';
    document.getElementById('split-actions').style.display = 'flex';

    hideLoading();
    showToast('檔案載入成功', 'success');
  } catch (error) {
    console.error('載入失敗:', error);
    hideLoading();
    showToast('載入失敗: ' + error.message, 'error');
  }
}

async function splitPDFFile() {
  if (!splitPdfDoc || typeof JSZip === 'undefined') {
    showToast('準備中,請稍候...', 'warning');
    return;
  }

  try {
    showLoading();
    showToast('正在拆分 PDF...', 'info');

    const { PDFDocument } = PDFLib;
    const zip = new JSZip();
    const pageCount = splitPdfDoc.getPageCount();

    for (let i = 0; i < pageCount; i++) {
      const subDoc = await PDFDocument.create();
      const [copiedPage] = await subDoc.copyPages(splitPdfDoc, [i]);
      subDoc.addPage(copiedPage);
      const pdfBytes = await subDoc.save();
      zip.file(`page_${i + 1}.pdf`, pdfBytes);

      if (i % 10 === 0) {
        showToast(`處理中... (${i + 1}/${pageCount})`, 'info');
      }
    }

    const content = await zip.generateAsync({ type: 'blob' });

    // 下載
    const url = URL.createObjectURL(content);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'split_pages.zip';
    a.click();
    URL.revokeObjectURL(url);

    hideLoading();
    showToast('拆分完成!', 'success');
  } catch (error) {
    console.error('拆分失敗:', error);
    hideLoading();
    showToast('拆分失敗: ' + error.message, 'error');
  }
}

// ==========================================
// 圖片轉 PDF 功能
// ==========================================

let imageFiles = [];

function handleImageFileSelect() {
  const input = document.getElementById('img-to-pdf-input');
  imageFiles = Array.from(input.files);

  if (imageFiles.length === 0) {
    return;
  }

  // 顯示預覽
  const grid = document.getElementById('images-grid');
  grid.innerHTML = '';

  imageFiles.forEach((file, index) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const div = document.createElement('div');
      div.className = 'image-item';
      div.innerHTML = `
        <img src="${e.target.result}" alt="Image ${index + 1}">
        <div class="image-item-index">${index + 1}</div>
      `;
      grid.appendChild(div);
    };
    reader.readAsDataURL(file);
  });

  document.getElementById('image-count').textContent = imageFiles.length;
  document.getElementById('images-preview').style.display = 'block';
  document.getElementById('images-actions').style.display = 'flex';
}

async function imagesToPDFConvert() {
  if (typeof jspdf === 'undefined') {
    showToast('PDF 庫載入中,請稍候...', 'warning');
    return;
  }

  try {
    showLoading();
    showToast('正在生成 PDF...', 'info');

    const { jsPDF } = window.jspdf;
    const doc = new jsPDF();
    let processed = 0;

    for (let i = 0; i < imageFiles.length; i++) {
      const file = imageFiles[i];
      const dataUrl = await readFileAsDataURL(file);
      const img = await loadImage(dataUrl);

      if (i > 0) {
        doc.addPage();
      }

      // 適應 A4 頁面
      const pageWidth = doc.internal.pageSize.getWidth();
      const pageHeight = doc.internal.pageSize.getHeight();
      const ratio = Math.min(pageWidth / img.width, pageHeight / img.height);
      const w = img.width * ratio;
      const h = img.height * ratio;

      doc.addImage(img, 'JPEG', 0, 0, w, h);
      processed++;

      if (i % 5 === 0) {
        showToast(`處理中... (${processed}/${imageFiles.length})`, 'info');
      }
    }

    doc.save('images.pdf');

    hideLoading();
    showToast('PDF 生成完成!', 'success');
  } catch (error) {
    console.error('轉換失敗:', error);
    hideLoading();
    showToast('轉換失敗: ' + error.message, 'error');
  }
}

// 輔助函數
function readFileAsDataURL(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => resolve(e.target.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

// ==========================================
// 通用樣式
// ==========================================

function injectFileListStyles() {
  if (document.getElementById('pdf-file-list-styles')) return;

  const style = document.createElement('style');
  style.id = 'pdf-file-list-styles';
  style.textContent = `
    .file-list {
      display: flex;
      flex-direction: column;
      gap: 8px;
      margin-top: 12px;
    }

    .file-item {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 12px 16px;
      background: var(--color-surface);
      border: 1px solid var(--color-border);
      border-radius: 8px;
    }

    .file-index {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 28px;
      height: 28px;
      background: var(--color-primary);
      color: white;
      border-radius: 50%;
      font-size: 13px;
      font-weight: 600;
      flex-shrink: 0;
    }

    .file-name {
      flex: 1;
      font-size: 14px;
      color: var(--color-text);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .file-size {
      font-size: 13px;
      color: var(--color-text-secondary);
      flex-shrink: 0;
    }

    .file-upload-zone {
      border: 2px dashed var(--color-border);
      border-radius: 12px;
      padding: 48px 24px;
      text-align: center;
      background: var(--color-surface);
      transition: all 0.3s;
    }

    .file-upload-zone:hover {
      border-color: var(--color-primary);
      background: var(--color-bg);
    }

    .upload-icon {
      font-size: 48px;
      margin-bottom: 16px;
    }

    .upload-text {
      font-size: 18px;
      font-weight: 600;
      color: var(--color-text);
      margin-bottom: 8px;
    }

    .upload-hint {
      font-size: 14px;
      color: var(--color-text-secondary);
    }
  `;
  document.head.appendChild(style);
}
