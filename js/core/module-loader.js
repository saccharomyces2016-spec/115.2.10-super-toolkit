/**
 * 115.2.10 超級工具包 - 模組載入系統
 * 動態載入和管理工具模組，支援CDN依賴管理
 */

import { showLoading, hideLoading, showToast } from './utils.js';

/**
 * 模組配置表
 * 定義每個模組的路徑和依賴
 */
export const MODULE_CONFIG = {
  'dev-tools': {
    path: '../modules/dev-tools.js',
    dependencies: [
      'https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js'
    ]
  },
  'image-tools': {
    path: '../modules/image-tools.js',
    dependencies: []
  },
  'media-intel-tools': {
    path: '../modules/media-intel-tools.js',
    dependencies: []
  },
  'pdf-tools': {
    path: '../modules/pdf-tools.js',
    dependencies: [
      'https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js',
      'https://unpkg.com/jspdf@latest/dist/jspdf.umd.min.js',
      'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js',
      'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js',
      'https://cdnjs.cloudflare.com/ajax/libs/FileSaver.js/2.0.5/FileSaver.min.js'
    ]
  },
  'text-tools': {
    path: '../modules/text-tools.js',
    dependencies: []
  },
  'network-tools': {
    path: '../modules/network-tools.js',
    dependencies: []
  },
  'network-auto-tools': {
    path: '../modules/network-auto-tools.js',
    dependencies: []
  },
  'design-tools': {
    path: '../modules/design-tools.js',
    dependencies: []
  },
  'ai-settings': {
    path: '../modules/ai-settings.js',
    dependencies: []
  }
};

/**
 * 模組載入器類
 */
export class ModuleLoader {
  constructor() {
    this.currentModule = null;
    this.currentModuleName = null;
    this.loadedScripts = new Set();
    this.moduleInstances = new Map();
  }

  /**
   * 載入模組
   * @param {string} moduleName - 模組名稱
   * @param {HTMLElement} container - 容器元素
   * @param {object} context - 上下文數據
   * @returns {Promise<object>} 載入的模組
   */
  async load(moduleName, container, context = {}) {
    try {
      showLoading();

      // 檢查模組配置
      const config = MODULE_CONFIG[moduleName];
      if (!config) {
        throw new Error(`Unknown module: ${moduleName}`);
      }

      // 卸載當前模組
      if (this.currentModule && this.currentModuleName !== moduleName) {
        await this.unload(this.currentModule);
      }

      // 檢查是否已載入
      if (this.moduleInstances.has(moduleName)) {
        const module = this.moduleInstances.get(moduleName);

        // 重新初始化
        if (typeof module.init === 'function') {
          await module.init(container, context);
        }

        this.currentModule = module;
        this.currentModuleName = moduleName;
        return module;
      }

      // 載入依賴的CDN腳本
      if (config.dependencies && config.dependencies.length > 0) {
        await this.ensureDependencies(config.dependencies);
      }

      // 動態 import 模組（多組路徑回退，盡量避開快取與路由差異造成的載入失敗）
      let module = null;
      const candidates = [];
      const now = Date.now();
      const addCandidate = (value) => {
        if (!value) {
          return;
        }
        const plain = String(value).trim();
        if (!plain || candidates.includes(plain)) {
          return;
        }
        candidates.push(plain);
        candidates.push(`${plain}?v=${now}`);
      };

      addCandidate(config.path);
      // 針對巢狀路徑與快取策略再加一組絕對位址候選
      try {
        addCandidate(new URL(config.path, import.meta.url).pathname);
      } catch (_err) {
        // 忽略 URL 轉換失敗
      }

      // 補充 wrapper fallback（若仍有舊版入口引用到資料夾 index 時）
      if (config.path.includes('network-tools/index.js')) {
        addCandidate('../modules/network-tools.js');
      }

      let importError = null;
      for (const candidate of candidates) {
        try {
          module = await import(candidate);
          break;
        } catch (err) {
          importError = err;
        }
      }

      if (!module) {
        console.warn(`Dynamic import failed for ${config.path}`, importError);
        throw importError || new Error(`Dynamic import failed: ${config.path}`);
      }

      // 初始化模組
      if (typeof module.init === 'function') {
        await module.init(container, context);
      } else {
        console.warn(`Module ${moduleName} has no init function`);
      }

      // 保存模組實例
      this.moduleInstances.set(moduleName, module);
      this.currentModule = module;
      this.currentModuleName = moduleName;

      return module;

    } catch (error) {
      console.error('Module loading error:', error);
      showToast(`模組載入失敗: ${error.message}`, 'error');
      throw error;
    } finally {
      hideLoading();
    }
  }

  /**
   * 卸載模組
   * @param {object} module - 要卸載的模組
   */
  async unload(module) {
    if (!module) return;

    try {
      // 調用模組的destroy方法（如果有）
      if (typeof module.destroy === 'function') {
        await module.destroy();
      }
    } catch (error) {
      console.error('Module unload error:', error);
    }
  }

  /**
   * 確保依賴已載入
   * @param {Array<string>} urls - CDN URL列表
   * @returns {Promise<void>}
   */
  async ensureDependencies(urls) {
    const promises = urls.map(url => this.loadScript(url));
    await Promise.all(promises);
  }

  /**
   * 載入外部腳本
   * @param {string} url - 腳本URL
   * @returns {Promise<void>}
   */
  loadScript(url) {
    // 如果已載入，直接返回
    if (this.loadedScripts.has(url)) {
      return Promise.resolve();
    }

    // 檢查是否已存在該腳本標籤
    if (document.querySelector(`script[src="${url}"]`)) {
      this.loadedScripts.add(url);
      return Promise.resolve();
    }

    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = url;
      script.defer = true;

      script.onload = () => {
        this.loadedScripts.add(url);
        resolve();
      };

      script.onerror = (error) => {
        console.error(`Failed to load script: ${url}`, error);
        reject(new Error(`Failed to load script: ${url}`));
      };

      document.head.appendChild(script);
    });
  }

  /**
   * 載入CSS文件
   * @param {string} url - CSS URL
   * @param {string} id - CSS link的ID（用於避免重複載入）
   * @returns {Promise<void>}
   */
  loadCSS(url, id = null) {
    return new Promise((resolve, reject) => {
      // 如果指定了ID，檢查是否已存在
      if (id && document.getElementById(id)) {
        resolve();
        return;
      }

      const link = document.createElement('link');
      if (id) link.id = id;
      link.rel = 'stylesheet';
      link.href = url;

      link.onload = () => resolve();
      link.onerror = (error) => {
        console.error(`Failed to load CSS: ${url}`, error);
        reject(new Error(`Failed to load CSS: ${url}`));
      };

      document.head.appendChild(link);
    });
  }

  /**
   * 預載入模組（提前載入以加快切換速度）
   * @param {string} moduleName - 模組名稱
   */
  async preload(moduleName) {
    try {
      const config = MODULE_CONFIG[moduleName];
      if (!config) return;

      // 只載入依賴，不初始化模組
      if (config.dependencies && config.dependencies.length > 0) {
        await this.ensureDependencies(config.dependencies);
      }

      // 預載入模組代碼（但不初始化）
      if (!this.moduleInstances.has(moduleName)) {
        await import(config.path);
      }
    } catch (error) {
      console.warn(`Preload failed for ${moduleName}:`, error);
    }
  }

  /**
   * 清除所有模組緩存（用於開發調試）
   */
  clearCache() {
    this.currentModule = null;
    this.currentModuleName = null;
    this.moduleInstances.clear();
    // 注意：loadedScripts不清除，因為腳本已經在DOM中
  }

  /**
   * 取得當前模組名稱
   * @returns {string|null}
   */
  getCurrentModuleName() {
    return this.currentModuleName;
  }

  /**
   * 檢查模組是否存在
   * @param {string} moduleName - 模組名稱
   * @returns {boolean}
   */
  hasModule(moduleName) {
    return MODULE_CONFIG.hasOwnProperty(moduleName);
  }

  /**
   * 取得所有可用模組名稱
   * @returns {Array<string>}
   */
  getAvailableModules() {
    return Object.keys(MODULE_CONFIG);
  }
}

// 創建單例實例
export const moduleLoader = new ModuleLoader();
