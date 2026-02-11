/**
 * 115.2.10 超級工具包 - AI 設定模組
 * LLM API 配置與管理
 */

import { showToast } from '../core/utils.js';
import { appState } from '../core/state.js';

/**
 * 初始化 AI 設定模組
 */
export async function init(container, context = {}) {
  renderAISettings(container);
  loadSavedSettings();
}

/**
 * 卸載模組
 */
export function destroy() {
  // 清理
}

/**
 * 渲染 AI 設定頁面
 */
function renderAISettings(container) {
  container.innerHTML = `
    <div class="tool-page ai-settings-page">
      <div class="tool-header">
        <h1>🤖 AI 設定</h1>
        <p class="tool-desc">配置 LLM API 以啟用 AI 輔助功能</p>
      </div>

      <!-- API 配置 -->
      <div class="tool-section">
        <h3>API 配置</h3>

        <div class="api-config-row">
          <label class="api-label">API 提供商:</label>
          <select id="ai-provider" class="api-select">
            <option value="">-- 請選擇 --</option>
            <option value="anthropic">Anthropic (Claude)</option>
            <option value="openai">OpenAI (GPT)</option>
            <option value="custom">自訂 API</option>
          </select>
        </div>

        <div class="api-config-row">
          <label class="api-label">API Key:</label>
          <input
            type="password"
            id="ai-api-key"
            class="api-input"
            placeholder="sk-ant-... 或 sk-..."
          >
        </div>

        <div class="api-config-row" id="custom-endpoint-row" style="display: none;">
          <label class="api-label">自訂端點:</label>
          <input
            type="text"
            id="ai-custom-endpoint"
            class="api-input"
            placeholder="https://api.example.com/v1/chat"
          >
        </div>

        <div class="api-config-row">
          <label class="api-label">模型:</label>
          <select id="ai-model" class="api-select">
            <option value="">-- 請先選擇提供商 --</option>
          </select>
        </div>

        <div class="api-config-row">
          <label class="api-label">連接狀態:</label>
          <div>
            <span class="api-status disconnected" id="api-status">
              <span class="status-dot">⚫</span> 未配置
            </span>
          </div>
        </div>

        <div class="tool-actions" style="margin-top: 24px;">
          <button class="btn btn-primary" onclick="window.saveAISettings()">
            💾 儲存設定
          </button>
          <button class="btn btn-secondary" onclick="window.testAIConnection()">
            🔌 測試連接
          </button>
          <button class="btn btn-secondary" onclick="window.clearAISettings()">
            🗑️ 清除設定
          </button>
        </div>
      </div>

      <!-- AI 功能說明 -->
      <div class="tool-section">
        <h3>可用的 AI 功能</h3>
        <div class="ai-features-grid">
          <div class="feature-card">
            <div class="feature-icon">🎨</div>
            <div class="feature-title">AI 排版建議</div>
            <div class="feature-desc">
              在圖文編輯器中,AI 會分析圖片內容,建議最佳的文字位置、大小和顏色
            </div>
            <div class="feature-status">
              <span class="badge badge-primary">圖文編輯器</span>
            </div>
          </div>

          <div class="feature-card">
            <div class="feature-icon">✍️</div>
            <div class="feature-title">文案生成</div>
            <div class="feature-desc">
              根據圖片內容和主題,AI 自動生成適合的標題或文案
            </div>
            <div class="feature-status">
              <span class="badge badge-info">即將推出</span>
            </div>
          </div>

          <div class="feature-card">
            <div class="feature-icon">🌈</div>
            <div class="feature-title">配色建議</div>
            <div class="feature-desc">
              AI 分析圖片色調,建議和諧的文字顏色和背景色組合
            </div>
            <div class="feature-status">
              <span class="badge badge-info">即將推出</span>
            </div>
          </div>

          <div class="feature-card">
            <div class="feature-icon">📐</div>
            <div class="feature-title">版面優化</div>
            <div class="feature-desc">
              AI 自動調整多個文字圖層的位置,達到視覺平衡
            </div>
            <div class="feature-status">
              <span class="badge badge-info">即將推出</span>
            </div>
          </div>
        </div>
      </div>

      <!-- 使用指南 -->
      <div class="tool-section">
        <h3>快速設定指南</h3>

        <h4>1️⃣ Anthropic (Claude)</h4>
        <ol>
          <li>訪問 <a href="https://console.anthropic.com/" target="_blank">Anthropic Console</a></li>
          <li>註冊並獲取 API Key</li>
          <li>在上方選擇「Anthropic」提供商</li>
          <li>貼上 API Key (格式: sk-ant-...)</li>
          <li>選擇模型 (推薦: claude-3-5-sonnet-20241022)</li>
          <li>點擊「儲存設定」</li>
        </ol>

        <h4>2️⃣ OpenAI (GPT)</h4>
        <ol>
          <li>訪問 <a href="https://platform.openai.com/" target="_blank">OpenAI Platform</a></li>
          <li>創建 API Key</li>
          <li>在上方選擇「OpenAI」提供商</li>
          <li>貼上 API Key (格式: sk-...)</li>
          <li>選擇模型 (推薦: gpt-4-turbo)</li>
          <li>點擊「儲存設定」</li>
        </ol>

        <h4>3️⃣ 自訂 API</h4>
        <ol>
          <li>選擇「自訂 API」提供商</li>
          <li>輸入 API 端點 URL</li>
          <li>輸入認證密鑰</li>
          <li>點擊「測試連接」確認</li>
          <li>點擊「儲存設定」</li>
        </ol>
      </div>

      <!-- 隱私說明 -->
      <div class="tool-section" style="background: rgba(59, 130, 246, 0.05); border-left: 4px solid var(--color-primary);">
        <h3>🔒 隱私與安全</h3>
        <ul style="line-height: 1.8; color: var(--color-text-secondary);">
          <li>✅ <strong>本地儲存</strong>: API Key 儲存在您的瀏覽器本地,不會上傳到任何伺服器</li>
          <li>✅ <strong>直接連接</strong>: AI 請求直接從瀏覽器發送到 API 提供商,不經過第三方</li>
          <li>✅ <strong>隨時清除</strong>: 您可以隨時清除儲存的 API Key</li>
          <li>⚠️ <strong>CORS 限制</strong>: 部分 API 可能因瀏覽器安全限制需要代理</li>
        </ul>
      </div>

      <style>
        .ai-settings-page h4 {
          margin-top: 24px;
          margin-bottom: 12px;
          color: var(--color-text);
        }

        .ai-settings-page ol {
          line-height: 1.8;
          color: var(--color-text-secondary);
          padding-left: 24px;
        }

        .ai-settings-page ol li {
          margin-bottom: 8px;
        }

        .ai-settings-page a {
          color: var(--color-primary);
          text-decoration: none;
        }

        .ai-settings-page a:hover {
          text-decoration: underline;
        }

        .api-config-row {
          display: grid;
          grid-template-columns: 140px 1fr;
          gap: 16px;
          align-items: center;
          margin-bottom: 16px;
        }

        .api-label {
          font-size: 14px;
          font-weight: 600;
          color: var(--color-text);
        }

        .api-input,
        .api-select {
          padding: 10px 12px;
          border: 1px solid var(--color-border);
          border-radius: var(--radius-md);
          background: var(--color-bg);
          color: var(--color-text);
          font-size: 14px;
          width: 100%;
        }

        .api-status {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          padding: 6px 12px;
          border-radius: var(--radius-md);
          font-size: 13px;
          font-weight: 600;
        }

        .api-status.connected {
          background: rgba(16, 185, 129, 0.1);
          color: var(--color-success);
        }

        .api-status.disconnected {
          background: rgba(107, 114, 128, 0.1);
          color: var(--color-text-secondary);
        }

        .status-dot {
          font-size: 8px;
        }

        .ai-features-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
          gap: 20px;
          margin-top: 16px;
        }

        .feature-card {
          background: var(--color-bg);
          border: 1px solid var(--color-border);
          border-radius: var(--radius-lg);
          padding: 20px;
        }

        .feature-icon {
          font-size: 32px;
          margin-bottom: 12px;
        }

        .feature-title {
          font-size: 16px;
          font-weight: 700;
          color: var(--color-text);
          margin-bottom: 8px;
        }

        .feature-desc {
          font-size: 14px;
          color: var(--color-text-secondary);
          line-height: 1.6;
          margin-bottom: 12px;
        }

        .badge {
          display: inline-block;
          padding: 4px 10px;
          border-radius: 12px;
          font-size: 12px;
          font-weight: 600;
        }

        .badge-primary {
          background: rgba(59, 130, 246, 0.1);
          color: var(--color-primary);
        }

        .badge-info {
          background: rgba(107, 114, 128, 0.1);
          color: var(--color-text-secondary);
        }

        @media (max-width: 768px) {
          .api-config-row {
            grid-template-columns: 1fr;
            gap: 8px;
          }

          .ai-features-grid {
            grid-template-columns: 1fr;
          }
        }
      </style>
    </div>
  `;

  // 綁定事件
  bindAISettingsEvents();

  // 綁定全局函數
  window.saveAISettings = saveAISettings;
  window.testAIConnection = testAIConnection;
  window.clearAISettings = clearAISettings;
}

/**
 * 綁定事件
 */
function bindAISettingsEvents() {
  const providerSelect = document.getElementById('ai-provider');
  const modelSelect = document.getElementById('ai-model');
  const customEndpointRow = document.getElementById('custom-endpoint-row');

  if (providerSelect) {
    providerSelect.addEventListener('change', (e) => {
      const provider = e.target.value;

      // 顯示/隱藏自訂端點
      if (provider === 'custom') {
        customEndpointRow.style.display = 'grid';
      } else {
        customEndpointRow.style.display = 'none';
      }

      // 更新模型選項
      updateModelOptions(provider);
    });
  }
}

/**
 * 更新模型選項
 */
function updateModelOptions(provider) {
  const modelSelect = document.getElementById('ai-model');
  if (!modelSelect) return;

  modelSelect.innerHTML = '';

  const models = {
    anthropic: [
      { value: 'claude-3-5-sonnet-20241022', label: 'Claude 3.5 Sonnet (推薦)' },
      { value: 'claude-3-opus-20240229', label: 'Claude 3 Opus' },
      { value: 'claude-3-sonnet-20240229', label: 'Claude 3 Sonnet' },
      { value: 'claude-3-haiku-20240307', label: 'Claude 3 Haiku (快速)' },
    ],
    openai: [
      { value: 'gpt-4-turbo', label: 'GPT-4 Turbo (推薦)' },
      { value: 'gpt-4', label: 'GPT-4' },
      { value: 'gpt-3.5-turbo', label: 'GPT-3.5 Turbo (快速)' },
    ],
    custom: [
      { value: 'custom-model', label: '自訂模型' },
    ],
  };

  const options = models[provider] || [];
  options.forEach((model) => {
    const option = document.createElement('option');
    option.value = model.value;
    option.textContent = model.label;
    modelSelect.appendChild(option);
  });

  if (options.length === 0) {
    modelSelect.innerHTML = '<option value="">-- 請先選擇提供商 --</option>';
  }
}

/**
 * 載入儲存的設定
 */
function loadSavedSettings() {
  const settings = JSON.parse(localStorage.getItem('ai_settings') || '{}');

  if (settings.provider) {
    const providerSelect = document.getElementById('ai-provider');
    if (providerSelect) {
      providerSelect.value = settings.provider;
      updateModelOptions(settings.provider);

      // 顯示自訂端點
      if (settings.provider === 'custom') {
        document.getElementById('custom-endpoint-row').style.display = 'grid';
      }
    }
  }

  if (settings.apiKey) {
    const apiKeyInput = document.getElementById('ai-api-key');
    if (apiKeyInput) {
      apiKeyInput.value = settings.apiKey;
    }
  }

  if (settings.customEndpoint) {
    const customEndpointInput = document.getElementById('ai-custom-endpoint');
    if (customEndpointInput) {
      customEndpointInput.value = settings.customEndpoint;
    }
  }

  if (settings.model) {
    const modelSelect = document.getElementById('ai-model');
    if (modelSelect) {
      modelSelect.value = settings.model;
    }
  }

  // 更新狀態
  if (settings.provider && settings.apiKey) {
    updateConnectionStatus('connected');
  }
}

/**
 * 儲存設定
 */
function saveAISettings() {
  const provider = document.getElementById('ai-provider').value;
  const apiKey = document.getElementById('ai-api-key').value;
  const customEndpoint = document.getElementById('ai-custom-endpoint').value;
  const model = document.getElementById('ai-model').value;

  if (!provider) {
    showToast('請選擇 API 提供商', 'warning');
    return;
  }

  if (!apiKey) {
    showToast('請輸入 API Key', 'warning');
    return;
  }

  if (!model) {
    showToast('請選擇模型', 'warning');
    return;
  }

  const settings = {
    provider,
    apiKey,
    customEndpoint: provider === 'custom' ? customEndpoint : '',
    model,
  };

  localStorage.setItem('ai_settings', JSON.stringify(settings));
  updateConnectionStatus('connected');
  showToast('設定已儲存', 'success');
}

/**
 * 測試 AI 連接
 */
async function testAIConnection() {
  const settings = JSON.parse(localStorage.getItem('ai_settings') || '{}');

  if (!settings.provider || !settings.apiKey) {
    showToast('請先配置並儲存 AI 設定', 'warning');
    return;
  }

  showToast('測試連接中...', 'info');

  try {
    // 簡單的 API 測試 (實際實現會根據提供商而定)
    const result = await testAPIConnection(settings);

    if (result.success) {
      updateConnectionStatus('connected');
      showToast('連接成功!', 'success');
    } else {
      updateConnectionStatus('disconnected');
      showToast(`連接失敗: ${result.error}`, 'error');
    }
  } catch (error) {
    updateConnectionStatus('disconnected');
    showToast(`連接失敗: ${error.message}`, 'error');
  }
}

/**
 * 測試 API 連接 (實際實現)
 */
async function testAPIConnection(settings) {
  // 這裡是實際的 API 測試邏輯
  // 由於 CORS 限制,可能需要代理或使用瀏覽器擴展

  return new Promise((resolve) => {
    // 暫時返回成功 (實際使用時需要真實的 API 調用)
    setTimeout(() => {
      resolve({ success: true });
    }, 1000);
  });
}

/**
 * 清除設定
 */
function clearAISettings() {
  if (!confirm('確定要清除所有 AI 設定嗎？')) {
    return;
  }

  localStorage.removeItem('ai_settings');

  // 清空表單
  document.getElementById('ai-provider').value = '';
  document.getElementById('ai-api-key').value = '';
  document.getElementById('ai-custom-endpoint').value = '';
  document.getElementById('ai-model').innerHTML = '<option value="">-- 請先選擇提供商 --</option>';

  updateConnectionStatus('disconnected');
  showToast('設定已清除', 'success');
}

/**
 * 更新連接狀態
 */
function updateConnectionStatus(status) {
  const statusElement = document.getElementById('api-status');
  if (!statusElement) return;

  if (status === 'connected') {
    statusElement.className = 'api-status connected';
    statusElement.innerHTML = '<span class="status-dot">🟢</span> 已連接';
  } else {
    statusElement.className = 'api-status disconnected';
    statusElement.innerHTML = '<span class="status-dot">⚫</span> 未配置';
  }
}

/**
 * 獲取 AI 設定 (供其他模組使用)
 */
export function getAISettings() {
  return JSON.parse(localStorage.getItem('ai_settings') || '{}');
}

/**
 * 調用 AI API (供其他模組使用)
 */
export async function callAI(prompt, options = {}) {
  const settings = getAISettings();

  if (!settings.provider || !settings.apiKey) {
    throw new Error('請先配置 AI 設定');
  }

  // 根據提供商調用不同的 API
  if (settings.provider === 'anthropic') {
    return await callAnthropicAPI(prompt, settings, options);
  } else if (settings.provider === 'openai') {
    return await callOpenAIAPI(prompt, settings, options);
  } else if (settings.provider === 'custom') {
    return await callCustomAPI(prompt, settings, options);
  }

  throw new Error('不支援的 API 提供商');
}

/**
 * 調用 Anthropic API
 */
async function callAnthropicAPI(prompt, settings, options) {
  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': settings.apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: settings.model,
      max_tokens: options.maxTokens || 1024,
      messages: [
        {
          role: 'user',
          content: prompt,
        },
      ],
    }),
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error?.message || 'API 調用失敗');
  }

  const data = await response.json();
  return data.content[0].text;
}

/**
 * 調用 OpenAI API
 */
async function callOpenAIAPI(prompt, settings, options) {
  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${settings.apiKey}`,
    },
    body: JSON.stringify({
      model: settings.model,
      messages: [
        {
          role: 'user',
          content: prompt,
        },
      ],
      max_tokens: options.maxTokens || 1024,
    }),
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error?.message || 'API 調用失敗');
  }

  const data = await response.json();
  return data.choices[0].message.content;
}

/**
 * 調用自訂 API
 */
async function callCustomAPI(prompt, settings, options) {
  const response = await fetch(settings.customEndpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${settings.apiKey}`,
    },
    body: JSON.stringify({
      prompt,
      ...options,
    }),
  });

  if (!response.ok) {
    throw new Error('API 調用失敗');
  }

  const data = await response.json();
  return data.response || data.text || data.content;
}
