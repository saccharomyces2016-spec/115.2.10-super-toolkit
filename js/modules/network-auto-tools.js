import { copyTextToClipboard, showToast } from '../core/utils.js';

const RUN_COMMAND = 'node scripts/network-inventory-auto.js';
const RUN_BG_COMMAND = 'nohup node scripts/network-inventory-auto.js > network-scan-output/network_inventory_auto.log 2>&1 &';
const BG_COMMAND_FILE = 'scripts/run_network_inventory.command';
const LATEST_JSON_LINK = './network-scan-output/latest.json';
const LATEST_CSV_LINK = './network-scan-output/latest.csv';
const SORT_KEYS = [
  { key: 'ip', label: 'IP' },
  { key: 'vendor', label: '廠牌' },
  { key: 'model', label: '型號' },
  { key: 'deviceName', label: '設備名稱' },
  { key: 'onlineDuration', label: '上線多久' },
  { key: 'latency', label: '連線延遲(ms)' },
  { key: 'traffic', label: '預估流量' },
  { key: 'confidence', label: '可信度' },
  { key: 'score', label: '排序權重' }
];

const QUICK_STYLE = `
  .network-auto-tool pre {
    margin: 0;
    padding: 12px;
    background: var(--color-code-bg, #0f172a);
    color: #f8fafc;
    border: 1px solid var(--color-border);
    border-radius: 8px;
    font-size: 12px;
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    line-height: 1.5;
    overflow-x: auto;
    white-space: pre-wrap;
    word-break: break-all;
  }
  .network-auto-stats {
    display: grid;
    gap: 8px;
  }
  .network-auto-table-wrap {
    overflow-x: auto;
  }
  .network-auto-table {
    width: 100%;
    border-collapse: collapse;
    min-width: 1800px;
  }
  .network-auto-table th,
  .network-auto-table td {
    padding: 8px;
    border: 1px solid var(--color-border);
    text-align: left;
    vertical-align: top;
  }
  .network-auto-table th {
    background: var(--color-surface);
  }
`;

let latestSnapshot = null;
let currentSort = 'confidence';
let currentDir = 'desc';
let dom = null;

export async function init(container) {
  const root = document.createElement('div');
  root.className = 'tool-page network-auto-tool';

  root.innerHTML = `
    <div class="tool-header">
      <h1>📶 本機設備全自動盤點（CLI）</h1>
      <p class="tool-desc">
        全自動偵測本機子網、掃描所有回應設備、推估廠牌/型號/功能與流量，輸出 JSON/CSV。直接在工具中複製背景命令即可全量執行。
      </p>
    </div>

    <div class="tool-section">
      <h3>啟動方式（建議一次啟動）</h3>
      <p class="tool-desc">
        不需要輸入參數。腳本會自動偵測可用內網子網並直接開始掃描（預設 /24），掃完會輸出在 <code>network-scan-output/latest.json</code> 與 <code>latest.csv</code>。
      </p>

      <div class="tool-actions" style="margin-top: 12px; display: flex; gap: 8px; flex-wrap: wrap;">
        <button id="network-auto-copy" class="btn btn-primary">複製前景命令</button>
        <button id="network-auto-copy-bg" class="btn">複製背景命令（不顯示終端機）</button>
        <button id="network-auto-open" class="btn btn-secondary">打開背景 .command</button>
      </div>
    </div>

    <div class="tool-section">
      <label class="tool-label">前景命令</label>
      <pre id="network-auto-run-cmd">${RUN_COMMAND}</pre>
    </div>

    <div class="tool-section">
      <label class="tool-label">背景命令</label>
      <pre id="network-auto-run-bg-cmd">${RUN_BG_COMMAND}</pre>
      <p class="tool-desc" style="margin-top: 8px;">背景執行後可回到此工具「重新載入結果」。</p>
    </div>

    <div class="tool-section">
      <h3>結果中心（載入 latest.json）</h3>
      <div class="tool-actions" style="margin: 0 0 10px; display: flex; gap: 8px; flex-wrap: wrap;">
        <button id="network-auto-refresh" class="btn btn-primary">重新載入結果</button>
        <button id="network-auto-copy-ips" class="btn">複製 IP 清單</button>
        <label style="display:flex; align-items:center; gap:6px; color: var(--color-text-secondary);">
          排序：
          <select id="network-auto-sort-key" style="min-width: 170px; padding: 8px;" class="tool-input">
            ${SORT_KEYS.map((item) => `<option value="${item.key}">${item.label}</option>`).join('')}
          </select>
        </label>
        <label style="display:flex; align-items:center; gap:6px; color: var(--color-text-secondary);">
          方向：
          <select id="network-auto-sort-dir" style="min-width: 95px; padding: 8px;" class="tool-input">
            <option value="desc">降冪</option>
            <option value="asc">升冪</option>
          </select>
        </label>
        <a href="${LATEST_JSON_LINK}" class="btn btn-secondary" target="_blank" rel="noreferrer">查看 latest.json</a>
        <a href="${LATEST_CSV_LINK}" class="btn btn-secondary" target="_blank" rel="noreferrer">查看 latest.csv</a>
      </div>
      <div id="network-auto-summary" class="network-auto-stats"></div>
      <div id="network-auto-result-wrap" class="network-auto-table-wrap">尚未載入結果，請先執行掃描後按「重新載入結果」。</div>
    </div>

    <p class="tool-desc">
      你可先執行 <code>${RUN_BG_COMMAND}</code>，待跑完回到本頁按「重新載入結果」即可看到完整列表。
    </p>
    <p class="tool-desc" style="margin-top: 10px;">
      若要關閉 MAC 廠牌線上反查，可加參數：<code>node scripts/network-inventory-auto.js --no-vendor</code>
    </p>

    <style>${QUICK_STYLE}</style>
  `;
  container.innerHTML = '';
  container.appendChild(root);
  dom = {
    root,
    cmdEl: root.querySelector('#network-auto-run-cmd'),
    bgCmdEl: root.querySelector('#network-auto-run-bg-cmd'),
    refreshBtn: root.querySelector('#network-auto-refresh'),
    copyBtn: root.querySelector('#network-auto-copy'),
    copyBgBtn: root.querySelector('#network-auto-copy-bg'),
    openBgBtn: root.querySelector('#network-auto-open'),
    copyIpsBtn: root.querySelector('#network-auto-copy-ips'),
    summaryEl: root.querySelector('#network-auto-summary'),
    resultWrap: root.querySelector('#network-auto-result-wrap'),
    sortKeySelect: root.querySelector('#network-auto-sort-key'),
    sortDirSelect: root.querySelector('#network-auto-sort-dir')
  };

  dom.copyBtn.addEventListener('click', async () => {
    const ok = await copyTextToClipboard(RUN_COMMAND);
    showToast(ok ? '已複製前景命令' : '複製失敗，請手動複製', ok ? 'success' : 'error');
  });
  dom.copyBgBtn.addEventListener('click', async () => {
    const ok = await copyTextToClipboard(RUN_BG_COMMAND);
    showToast(ok ? '已複製背景命令' : '複製失敗，請手動複製', ok ? 'success' : 'error');
  });
  dom.openBgBtn.addEventListener('click', () => {
    window.open(BG_COMMAND_FILE, '_blank');
    showToast('已打開背景啟動腳本', 'info');
  });
  dom.refreshBtn.addEventListener('click', () => {
    loadLatestSnapshot(true);
  });
  dom.copyIpsBtn.addEventListener('click', copyIpList);
  dom.sortKeySelect?.addEventListener('change', () => {
    currentSort = dom.sortKeySelect.value || 'confidence';
    renderLatestSnapshot();
  });
  dom.sortDirSelect?.addEventListener('change', () => {
    currentDir = dom.sortDirSelect.value || 'desc';
    renderLatestSnapshot();
  });

  await loadLatestSnapshot(false);
}

function sortDevices(devices, key, dir) {
  const list = [...(devices || [])];
  const mul = dir === 'asc' ? 1 : -1;
  const getSortValue = (item, sortKey) => {
    switch (sortKey) {
      case 'ip':
        return Number(item.ip?.split('.').map((n) => Number(n).toString().padStart(3, '0')).join('')) || 0;
      case 'latency':
        return Number(item.latencyMs ?? item.latency ?? -1);
      case 'onlineDuration':
        return Number.isFinite(item.onlineDurationMs) ? item.onlineDurationMs : -1;
      case 'traffic':
        return Number(item.traffic?.rank || 0);
      case 'confidence':
        return Number(item.confidence || 0);
      case 'score':
        return Number(item.score || 0);
      case 'vendor':
        return String(item.vendor || 'zzz');
      case 'model':
        return String(item.model || '');
      case 'deviceName':
        return String(item.deviceName || '');
      default:
        return String(item[sortKey] || '');
    }
  };

  list.sort((a, b) => {
    const va = getSortValue(a, key);
    const vb = getSortValue(b, key);
    if (va === vb) {
      return Number(a.score || 0) - Number(b.score || 0);
    }
    if (typeof va === 'number' && typeof vb === 'number') {
      return (va - vb) * mul;
    }
    return String(va).localeCompare(String(vb), 'zh-Hant') * mul;
  });
  return list;
}

function formatPorts(ports) {
  if (!Array.isArray(ports) || !ports.length) {
    return 'N/A';
  }
  return ports.map((item) => `${item.port}`).map((p) => `HTTP ${p}`).join('、');
}

function formatTraffic(traffic = {}) {
  return `${traffic.level || '未知'}${traffic.estimate ? `（${traffic.estimate}）` : ''}`;
}

function formatConfidence(value) {
  return `${Number(value || 0)}%`;
}

function renderLatestSnapshot() {
  if (!dom || !dom.resultWrap || !latestSnapshot) {
    return;
  }

  const devices = latestSnapshot.devices || [];
  if (!devices.length) {
    dom.resultWrap.textContent = '目前 latest.json 未包含回應設備，請先完成掃描。';
    dom.summaryEl.innerHTML = '';
    return;
  }

  const sorted = sortDevices(devices, currentSort, currentDir);
  const rows = sorted
    .map((item, index) => {
      const firstImage = item.imageHints?.[0]?.url || '';
      const onlineDuration = item.onlineDurationText || '未提供';
      return `
      <tr>
        <td>${index + 1}</td>
        <td>🟢 線上</td>
        <td style="font-family: Menlo, Consolas, monospace;">${item.ip}</td>
        <td>${item.deviceName || '待確認'}</td>
        <td>${item.vendor || '未知'}</td>
        <td>${item.model || '待確認'}</td>
        <td>${item.roleSummary || '待確認'}</td>
        <td>${formatPorts(item.ports || item.openPorts)}</td>
        <td>${item.latencyMs ?? item.latency ?? ''}</td>
        <td>${onlineDuration}</td>
        <td>${formatTraffic(item.traffic)}</td>
        <td>${item.traffic?.minMbps ?? ''} ~ ${item.traffic?.maxMbps ?? ''} Mbps</td>
        <td>${item.imageHints?.slice(0, 2).map((item) => `<a href="${item.url}" target="_blank" rel="noreferrer">${item.url}</a>`).join('；') || '未命中'}</td>
        <td>${formatConfidence(item.confidence)}</td>
        <td>${item.leaseStart || '-'}</td>
        <td>${item.leaseEnd || '-'}</td>
        <td>${item.onlineDurationSource ? item.onlineDurationSource : '-'}</td>
        <td>${item.manufacturer || '-'}</td>
        <td>${item.mac || '-'}</td>
        <td><span title="${item.leaseObservedAt || ''}">${item.dhcpSource || '-'}</span></td>
        <td><img src="${firstImage}" alt="" style="max-width: 120px; max-height: 80px; object-fit: contain; background: #000; display:${firstImage ? 'block' : 'none'}"></td>
      </tr>
    `;
    })
    .join('');

  dom.resultWrap.innerHTML = `
    <table class="network-auto-table">
      <thead>
        <tr>
          <th>#</th>
          <th>線上</th>
          <th>IP</th>
          <th>設備名稱</th>
          <th>廠牌</th>
          <th>型號</th>
          <th>功能/作用</th>
          <th>回應 Port</th>
          <th>連線延遲(ms)</th>
          <th>上線多久</th>
          <th>預估流量</th>
          <th>流量區間</th>
          <th>影像端點</th>
          <th>可信度</th>
          <th>DHCP 開始</th>
          <th>DHCP 結束</th>
          <th>連線來源</th>
          <th>MAC 廠牌</th>
          <th>MAC</th>
          <th>DHCP 來源</th>
          <th>預覽</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
  `;

  dom.summaryEl.innerHTML = `
    <p style="margin: 0 0 6px; color: var(--color-text-secondary);">
      已掃描：${latestSnapshot.summary?.scannedHosts || latestSnapshot.devices?.length || 0}，發現：${sorted.length} 台
      （掃描時間：${latestSnapshot.generatedAt || '-' }）
    </p>
    <p style="margin: 0; color: var(--color-text-secondary);">
      已按「${SORT_KEYS.find((item) => item.key === currentSort)?.label || currentSort}」${currentDir === 'desc' ? '降冪' : '升冪'} 排序
    </p>
  `;
}

async function loadLatestSnapshot(showToastAfter = false) {
  if (!dom || !dom.resultWrap) return;
  dom.resultWrap.textContent = '讀取中...';
  try {
    const res = await fetch(`${LATEST_JSON_LINK}?_=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) {
      throw new Error(`讀取失敗：${res.status}`);
    }
    latestSnapshot = await res.json();
    renderLatestSnapshot();
    if (showToastAfter) {
      showToast('已重新載入 latest.json', 'success');
    }
  } catch (err) {
    dom.resultWrap.textContent = `載入結果失敗：${err?.message || err}`;
    dom.summaryEl.innerHTML = '';
    if (showToastAfter) {
      showToast('載入結果失敗', 'error');
    }
  }
}

async function copyIpList() {
  if (!latestSnapshot?.devices?.length) {
    showToast('目前沒有可複製的設備清單', 'warning');
    return;
  }
  const ipText = latestSnapshot.devices.map((item) => item.ip).join('\n');
  const ok = await copyTextToClipboard(ipText);
  showToast(ok ? '已複製 IP 清單' : '複製失敗，請手動複製', ok ? 'success' : 'error');
}

export function destroy() {
  latestSnapshot = null;
  currentSort = 'confidence';
  currentDir = 'desc';
  dom = null;
}
