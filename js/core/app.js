/**
 * 115.2.10 超級工具包 - 主應用控制器
 * 負責應用初始化、路由管理、導航和UI交互
 */

import { moduleLoader } from './module-loader.js';
import { appState } from './state.js';
import { getLocalStorage, isMobile, setLocalStorage, showToast } from './utils.js';

/**
 * 工具分類配置
 */
const TOOL_CATEGORIES = [
  {
    id: 'design',
    icon: '🎨',
    name: '創作工作站',
    tools: [
      { id: 'studio', name: '創作工作站', module: 'design-tools' }
    ]
  },
  {
    id: 'image',
    icon: '📷',
    name: '圖片工具',
    tools: [
      { id: 'processor', name: '圖片處理', module: 'image-tools', context: { tool: 'processor' } },
      { id: 'media-intel', name: '媒體智慧分析', module: 'media-intel-tools', context: { tool: 'media-intel' } }
    ]
  },
  {
    id: 'text',
    icon: '🅰️',
    name: '文字工具',
    tools: [
      { id: 'font-workbench', name: '字體畫廊', module: 'text-tools', context: { tool: 'font-gallery' } }
    ]
  },
  {
    id: 'network',
    icon: '📶',
    name: '網路工具',
    tools: [
      { id: 'network-auto-inventory', name: '本機全自動盤點（CLI）', module: 'network-auto-tools', context: { tool: 'network-auto-inventory' } }
    ]
  },
  {
    id: 'dev',
    icon: '👨‍💻',
    name: '開發工具',
    tools: [
      { id: 'json', name: 'JSON 格式化', module: 'dev-tools', context: { tool: 'json' } },
      { id: 'qr-code', name: 'QR 碼生成', module: 'dev-tools', context: { tool: 'qrcode' } },
      { id: 'text-counter', name: '字數統計', module: 'dev-tools', context: { tool: 'counter' } }
    ]
  },
  {
    id: 'pdf',
    icon: '📄',
    name: 'PDF 工具',
    tools: [
      { id: 'merge', name: 'PDF 合併', module: 'pdf-tools', context: { tool: 'merge' } },
      { id: 'split', name: 'PDF 拆分', module: 'pdf-tools', context: { tool: 'split' } },
      { id: 'images-to-pdf', name: '圖片轉 PDF', module: 'pdf-tools', context: { tool: 'images-to-pdf' } }
    ]
  },
  {
    id: 'system',
    icon: '⚙️',
    name: '系統設定',
    tools: [
      { id: 'ai-settings', name: 'AI 設定', module: 'ai-settings', context: { tool: 'ai-settings' } }
    ]
  }
];

/**
 * 主應用類
 */
class App {
  constructor() {
    this.container = null;
    this.currentRoute = null;
    this.sidebarOverlay = null;
  }

  /**
   * 初始化應用
   */
  async init() {
    // 等待 DOM 載入
    if (document.readyState === 'loading') {
      await new Promise(resolve => {
        document.addEventListener('DOMContentLoaded', resolve);
      });
    }

    // 取得容器元素
    this.container = document.getElementById('toolContainer');
    if (!this.container) {
      console.error('Tool container not found');
      return;
    }

    // 設置各種功能
    this.setupNavigation();
    this.setupTheme();
    this.setupSearch();
    this.setupRouting();
    this.setupMobileMenu();
    this.setupSidebarCollapse();

    // 預載入字體數據
    appState.loadFonts().catch(err => {
      console.warn('Failed to preload fonts:', err);
    });

    console.log('✅ 115.2.10 超級工具包已啟動');
  }

  /**
   * 設置導航功能
   */
  setupNavigation() {
    const sidebarNav = document.getElementById('sidebarNav');
    if (!sidebarNav) return;

    // 動態生成側邊欄
    sidebarNav.innerHTML = TOOL_CATEGORIES.map(category => `
      <div class="nav-category">
        <div class="nav-category-title" data-category="${category.id}">
          <span>${category.icon} ${category.name}</span>
          <span class="nav-category-toggle">▼</span>
        </div>
        <div class="nav-category-items">
          ${category.tools.map(tool => `
            <a href="#${category.id}/${tool.id}"
               class="nav-item"
               data-module="${tool.module}"
               data-tool="${tool.id}">
              <span class="nav-item-text">${tool.name}</span>
            </a>
          `).join('')}
        </div>
      </div>
    `).join('');

    // 綁定分類折疊事件
    sidebarNav.querySelectorAll('.nav-category-title').forEach(title => {
      title.addEventListener('click', (e) => {
        const category = title.parentElement;
        category.classList.toggle('collapsed');
      });
    });

    // 綁定導航項點擊事件
    sidebarNav.querySelectorAll('.nav-item').forEach(item => {
      item.addEventListener('click', (e) => {
        e.preventDefault();
        const hash = item.getAttribute('href');
        window.location.hash = hash;

        // 在移動裝置上關閉側邊欄
        if (isMobile()) {
          this.closeMobileMenu();
        }
      });
    });
  }

  /**
   * 設置主題切換
   */
  setupTheme() {
    const themeToggle = document.getElementById('themeToggle');
    if (!themeToggle) return;

    // 更新按鈕圖標
    const updateIcon = () => {
      themeToggle.textContent = appState.theme === 'dark' ? '☀️' : '🌙';
    };

    updateIcon();

    // 綁定點擊事件
    themeToggle.addEventListener('click', () => {
      appState.toggleTheme();
      updateIcon();
    });

    // 監聽主題變化
    appState.on('theme:changed', updateIcon);
  }

  /**
   * 設置搜索功能
   */
  setupSearch() {
    const searchInput = document.getElementById('toolSearch');
    if (!searchInput) return;

    searchInput.addEventListener('input', (e) => {
      const query = e.target.value.toLowerCase().trim();
      const navItems = document.querySelectorAll('.nav-item');

      navItems.forEach(item => {
        const text = item.textContent.toLowerCase();
        const matches = !query || text.includes(query);
        item.style.display = matches ? 'flex' : 'none';
      });

      // 自動展開有匹配結果的分類
      if (query) {
        document.querySelectorAll('.nav-category').forEach(category => {
          const hasVisibleItems = Array.from(
            category.querySelectorAll('.nav-item')
          ).some(item => item.style.display !== 'none');

          if (hasVisibleItems) {
            category.classList.remove('collapsed');
          }
        });
      }
    });

    // 快捷鍵支持 (Ctrl/Cmd + K)
    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault();
        searchInput.focus();
        searchInput.select();
      }
    });
  }

  /**
   * 設置路由系統
   */
  setupRouting() {
    // 監聽 hash 變化
    window.addEventListener('hashchange', () => this.handleRoute());

    // 處理初始路由
    this.handleRoute();
  }

  /**
   * 處理路由變化
   */
  async handleRoute() {
    const hash = window.location.hash.slice(1); // 移除 #

    // 如果沒有 hash，顯示首頁
    if (!hash) {
      this.showHome();
      this.updateActiveNav(null);
      return;
    }

    // 解析路由: category/tool?mode=...
    const [path, rawQuery] = hash.split('?');
    const query = new URLSearchParams(String(rawQuery || '').replace(/^\?/, ''));
    const requestedMode = (query.get('mode') || '').trim();
    const [category, toolId] = path.split('/');

    const toolAlias = category === 'design' ? {
      'font-gallery': 'studio',
      'image-editor': 'studio'
    } : {};
    const legacyModeAlias = category === 'design' ? {
      'font-gallery': 'font',
      'image-editor': 'editor'
    } : {};
    const resolvedToolId = toolAlias[toolId] || toolId;
    const resolvedMode = requestedMode || legacyModeAlias[toolId] || (this.contextToolMode(toolId) || 'editor');
    const normalizedMode = this.normalizeMode(resolvedMode);
    const canonicalQuery = normalizedMode === 'editor' ? '' : `?mode=${encodeURIComponent(normalizedMode)}`;

    // 兼容舊網址：保留直接點擊同一個工作站，避免兩個分類看起來分裂
    if (resolvedToolId !== toolId || (requestedMode && normalizedMode === 'editor') || (requestedMode && requestedMode !== normalizedMode)) {
      window.location.hash = `#${category}/${resolvedToolId}${canonicalQuery}`;
      return;
    }

    // 舊路由相容：統一導向圖片處理單一入口
    if (category === 'image' && (toolId === 'compress' || toolId === 'remove-bg')) {
      window.location.hash = '#image/processor';
      return;
    }

    // 查找對應的工具配置
    const categoryConfig = TOOL_CATEGORIES.find(c => c.id === category);
    if (!categoryConfig) {
      this.show404();
      return;
    }

    const toolConfig = categoryConfig.tools.find(t => t.id === resolvedToolId);
    if (!toolConfig) {
      this.show404();
      return;
    }

    // 更新當前路由
    const canonicalHash = `${category}/${resolvedToolId}${canonicalQuery}`;
    this.currentRoute = canonicalHash;
    appState.setCurrentRoute(canonicalHash);

    // 載入模組
    try {
      const context = {
        category: category,
        tool: resolvedToolId,
        mode: resolvedMode,
        requestedMode,
        resolvedMode: normalizedMode,
        ...(toolConfig.context || {})
      };

      await moduleLoader.load(toolConfig.module, this.container, context);

      // 更新側邊欄高亮
      this.updateActiveNav(canonicalHash);

      // 更新頁面標題
      document.title = `${toolConfig.name} - 115.2.10 超級工具包`;

      // 添加到最近使用
      appState.addRecentTool({
        id: canonicalHash,
        name: toolConfig.name,
        route: canonicalHash
      });

    } catch (error) {
      console.error('Route handling error:', error);
      showToast('載入工具失敗', 'error');
      this.showError(error);
    }
  }

  /**
   * 解析工具模式
   * @param {string} toolId - 子工具 ID
   * @returns {string}
   */
  contextToolMode(toolId) {
    if (toolId === 'font-gallery') return 'font';
    if (toolId === 'studio-font') return 'font';
    if (toolId === 'image-editor') return 'editor';
    return 'editor';
  }

  normalizeMode(mode) {
    const normalized = String(mode || '').trim().toLowerCase();
    if (normalized === 'font') return 'font';
    if (normalized === 'editor') return 'editor';
    if (normalized === 'ai') return 'ai';
    return 'editor';
  }

  getCurrentRoutePath() {
    const hash = window.location.hash.slice(1);
    if (!hash) return '';
    return hash.split('?')[0];
  }

  /**
   * 更新側邊欄高亮
   */
  updateActiveNav(hash) {
    const activePath = this.getCurrentRoutePath() || hash;
    document.querySelectorAll('.nav-item').forEach(item => {
      const itemHash = item.getAttribute('href').slice(1).split('?')[0];
      if (itemHash === activePath) {
        item.classList.add('active');
      } else {
        item.classList.remove('active');
      }
    });
  }

  /**
   * 顯示首頁
   */
  showHome() {
    this.container.innerHTML = `
      <div style="text-align:center; padding:80px 20px;">
        <div style="font-size:64px; margin-bottom:24px;">🛠️</div>
        <h1 style="font-size:36px; margin-bottom:16px; color:var(--color-text);">
          115.2.10 超級工具包
        </h1>
        <p style="font-size:18px; color:var(--color-text-secondary); margin-bottom:32px;">
          選擇左側工具開始使用
        </p>

        ${this.getRecentToolsHTML()}
      </div>
    `;

    document.title = '115.2.10 超級工具包';
  }

  /**
   * 取得最近使用工具的 HTML
   */
  getRecentToolsHTML() {
    const recentTools = appState.recentTools;
    if (recentTools.length === 0) return '';

    return `
      <div style="max-width:600px; margin:0 auto;">
        <h3 style="font-size:18px; margin-bottom:16px; color:var(--color-text);">
          最近使用
        </h3>
        <div class="tools-grid" style="display:grid; grid-template-columns:repeat(auto-fill, minmax(200px, 1fr)); gap:16px;">
          ${recentTools.slice(0, 6).map(tool => `
            <a href="#${tool.route}"
               class="tool-card"
               style="text-decoration:none; cursor:pointer;">
              <div style="font-size:16px; font-weight:600; color:var(--color-text);">
                ${tool.name}
              </div>
            </a>
          `).join('')}
        </div>
      </div>
    `;
  }

  /**
   * 顯示 404 頁面
   */
  show404() {
    this.container.innerHTML = `
      <div style="text-align:center; padding:80px 20px;">
        <div style="font-size:72px; margin-bottom:24px;">😕</div>
        <h2 style="font-size:28px; margin-bottom:16px; color:var(--color-text);">
          找不到工具
        </h2>
        <p style="font-size:16px; color:var(--color-text-secondary); margin-bottom:32px;">
          您訪問的工具不存在
        </p>
        <a href="#"
           class="btn btn-primary"
           style="display:inline-block; padding:12px 24px; text-decoration:none;">
          返回首頁
        </a>
      </div>
    `;
  }

  /**
   * 顯示錯誤頁面
   */
  showError(error) {
    this.container.innerHTML = `
      <div style="text-align:center; padding:80px 20px;">
        <div style="font-size:72px; margin-bottom:24px;">⚠️</div>
        <h2 style="font-size:28px; margin-bottom:16px; color:var(--color-text);">
          載入失敗
        </h2>
        <p style="font-size:16px; color:var(--color-text-secondary); margin-bottom:16px;">
          ${error.message || '發生未知錯誤'}
        </p>
        <button class="btn btn-primary" onclick="location.reload()">
          重新載入
        </button>
      </div>
    `;
  }

  /**
   * 設置移動端選單
   */
  setupMobileMenu() {
    if (!isMobile()) return;

    const sidebar = document.getElementById('sidebar');
    if (!sidebar) return;

    // 創建遮罩層
    this.sidebarOverlay = document.createElement('div');
    this.sidebarOverlay.className = 'sidebar-overlay';
    document.body.appendChild(this.sidebarOverlay);

    // 創建移動端選單按鈕
    const mobileHeader = document.createElement('div');
    mobileHeader.className = 'mobile-header';
    mobileHeader.innerHTML = `
      <button class="mobile-menu-btn" id="mobileMenuBtn">☰</button>
      <div class="mobile-header-title">超級工具包</div>
    `;
    document.querySelector('.app-container').prepend(mobileHeader);

    // 綁定選單按鈕
    const menuBtn = document.getElementById('mobileMenuBtn');
    menuBtn.addEventListener('click', () => this.toggleMobileMenu());

    // 點擊遮罩關閉選單
    this.sidebarOverlay.addEventListener('click', () => this.closeMobileMenu());
  }

  /**
   * 切換移動端選單
   */
  toggleMobileMenu() {
    const sidebar = document.getElementById('sidebar');
    sidebar.classList.toggle('open');
    this.sidebarOverlay.classList.toggle('show');
  }

  /**
   * 關閉移動端選單
   */
  closeMobileMenu() {
    const sidebar = document.getElementById('sidebar');
    sidebar.classList.remove('open');
    this.sidebarOverlay.classList.remove('show');
  }

  /**
   * 設置側邊欄縮放功能
   */
  setupSidebarCollapse() {
    const collapseBtn = document.getElementById('sidebarCollapseBtn');
    const sidebar = document.getElementById('sidebar');
    const appContainer = document.querySelector('.app-container');

    if (collapseBtn && sidebar) {
      const persistedCollapsed = !!getLocalStorage('sidebarCollapsed', false);
      sidebar.classList.toggle('collapsed', persistedCollapsed);
      if (appContainer) appContainer.classList.toggle('sidebar-collapsed', persistedCollapsed);
      collapseBtn.textContent = persistedCollapsed ? '▶' : '◀';
      collapseBtn.title = persistedCollapsed ? '展開側邊欄' : '縮小側邊欄';

      collapseBtn.addEventListener('click', () => {
        sidebar.classList.toggle('collapsed');
        const isCollapsed = sidebar.classList.contains('collapsed');
        if (appContainer) appContainer.classList.toggle('sidebar-collapsed', isCollapsed);
        collapseBtn.textContent = isCollapsed ? '▶' : '◀';
        collapseBtn.title = isCollapsed ? '展開側邊欄' : '縮小側邊欄';

        setLocalStorage('sidebarCollapsed', isCollapsed);
      });
    }
  }
}

// 創建並初始化應用
const app = new App();
app.init();

// 導出供外部使用
export { app };
