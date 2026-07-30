/**
 * 115.2.10 超級工具包 - 全局狀態管理
 * 管理應用級別的共享狀態和事件系統
 */

import { getLocalStorage, setLocalStorage } from './utils.js';

/**
 * 應用狀態管理類
 */
class AppState {
  constructor() {
    this._fonts = null;
    this._theme = getLocalStorage('theme', 'light');
    this._recentTools = getLocalStorage('recentTools', []);
    this._listeners = {};

    // 應用狀態
    this._currentModule = null;
    this._currentRoute = null;
  }

  /**
   * 載入字體數據
   * @returns {Promise<Array>} 字體列表
   */
  async loadFonts() {
    if (!this._fonts) {
      try {
        const module = await import('../../fonts.js');
        this._fonts = module.availableFonts || [];
        if (typeof window !== 'undefined') {
          window.availableFonts = this._fonts;
        }
        this.emit('fonts:loaded', this._fonts);
      } catch (error) {
        console.error('Failed to load fonts:', error);
        this._fonts = [];
        if (typeof window !== 'undefined') {
          window.availableFonts = [];
        }
      }
    } else if (typeof window !== 'undefined' && !Array.isArray(window.availableFonts)) {
      window.availableFonts = this._fonts;
    }
    return this._fonts;
  }

  /**
   * 取得字體列表
   * @returns {Array|null} 字體列表或 null
   */
  get fonts() {
    return this._fonts;
  }

  /**
   * 取得當前主題
   * @returns {string} 'light' 或 'dark'
   */
  get theme() {
    return this._theme;
  }

  /**
   * 設定主題
   * @param {string} theme - 'light' 或 'dark'
   */
  setTheme(theme) {
    if (theme !== 'light' && theme !== 'dark') {
      console.warn('Invalid theme:', theme);
      return;
    }

    this._theme = theme;
    setLocalStorage('theme', theme);
    document.documentElement.dataset.theme = theme;
    this.emit('theme:changed', theme);
  }

  /**
   * 切換主題
   */
  toggleTheme() {
    this.setTheme(this._theme === 'light' ? 'dark' : 'light');
  }

  /**
   * 取得最近使用的工具
   * @returns {Array} 工具列表（最多10個）
   */
  get recentTools() {
    return this._recentTools;
  }

  /**
   * 添加到最近使用
   * @param {object} tool - 工具信息 { id, name, route }
   */
  addRecentTool(tool) {
    // 移除重複項
    this._recentTools = this._recentTools.filter(t => t.id !== tool.id);

    // 添加到開頭
    this._recentTools.unshift(tool);

    // 保持最多10個
    if (this._recentTools.length > 10) {
      this._recentTools = this._recentTools.slice(0, 10);
    }

    setLocalStorage('recentTools', this._recentTools);
    this.emit('recentTools:updated', this._recentTools);
  }

  /**
   * 取得當前模組
   * @returns {string|null} 模組名稱
   */
  get currentModule() {
    return this._currentModule;
  }

  /**
   * 設定當前模組
   * @param {string} moduleName - 模組名稱
   */
  setCurrentModule(moduleName) {
    this._currentModule = moduleName;
    this.emit('module:changed', moduleName);
  }

  /**
   * 取得當前路由
   * @returns {string|null} 路由
   */
  get currentRoute() {
    return this._currentRoute;
  }

  /**
   * 設定當前路由
   * @param {string} route - 路由字串
   */
  setCurrentRoute(route) {
    this._currentRoute = route;
    this.emit('route:changed', route);
  }

  /**
   * 註冊事件監聽器
   * @param {string} event - 事件名稱
   * @param {Function} callback - 回調函數
   */
  on(event, callback) {
    if (!this._listeners[event]) {
      this._listeners[event] = [];
    }
    this._listeners[event].push(callback);
  }

  /**
   * 移除事件監聽器
   * @param {string} event - 事件名稱
   * @param {Function} callback - 回調函數
   */
  off(event, callback) {
    if (!this._listeners[event]) return;

    this._listeners[event] = this._listeners[event].filter(
      cb => cb !== callback
    );
  }

  /**
   * 觸發事件
   * @param {string} event - 事件名稱
   * @param {any} data - 事件數據
   */
  emit(event, data) {
    if (!this._listeners[event]) return;

    this._listeners[event].forEach(callback => {
      try {
        callback(data);
      } catch (error) {
        console.error(`Error in event listener for ${event}:`, error);
      }
    });
  }

  /**
   * 重置所有狀態（用於測試或登出）
   */
  reset() {
    this._fonts = null;
    this._currentModule = null;
    this._currentRoute = null;
    this.emit('state:reset');
  }
}

// 創建單例實例
export const appState = new AppState();

// 初始化時設定主題
document.documentElement.dataset.theme = appState.theme;
