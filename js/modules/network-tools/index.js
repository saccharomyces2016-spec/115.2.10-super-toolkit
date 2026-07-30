import { copyTextToClipboard, showToast } from '../../core/utils.js';
import { getNetworkPageConfig, resolveNetworkRoute } from './router.js';
import {
  createScanState,
  createSortState,
  clamp,
  DEVICE_SORT_KEYS,
  loadSettings,
  normalizeSettings
} from './governance.js';
import {
  collectFormSettings,
  formatCsv,
  renderIdle,
  renderResults,
  renderSingleResult,
  renderStatus,
  renderToolPage,
  updateSortDom
} from './view.js';
import {
  ipv4ToInt,
  isValidIpv4,
  parsePorts,
  parseSubnetToHosts,
  probeHost
} from './scan-engine.js';
import { buildDeviceMetadata, getSortValue } from './device-intel.js';

let currentScan = null;
let currentSort = createSortState();
let currentRoute = 'locator';
let dom = null;

export async function init(container, context = {}) {
  const route = resolveNetworkRoute(context.tool);
  currentRoute = route;

  const settings = loadSettings();
  const pageConfig = getNetworkPageConfig(context.tool);
  dom = renderToolPage(container, pageConfig, settings);
  updateSortDom(currentSort, dom);

  dom.startBtn.addEventListener('click', handleStartScan);
  dom.stopBtn.addEventListener('click', stopScan);
  dom.copyBtn.addEventListener('click', copyResultIps);
  dom.exportBtn.addEventListener('click', exportCsv);
  dom.resetBtn.addEventListener('click', resetResults);
  dom.singleCheckBtn.addEventListener('click', handleSingleCheck);
  dom.sortKeySelect.addEventListener('change', (event) => {
    currentSort.key = event.target.value;
    if (currentScan?.found?.length) {
      renderSortedResults(currentScan.found);
    }
  });
  dom.sortDirSelect.addEventListener('change', (event) => {
    currentSort.direction = event.target.value;
    if (currentScan?.found?.length) {
      renderSortedResults(currentScan.found);
    }
  });

  renderIdle(dom);
  if (route === 'inventory') {
    renderStatus(dom, `已切換到：${pageConfig.title}`);
  } else {
    renderStatus(dom, '準備開始掃描。', 'info');
  }
}

export function destroy() {
  stopScan();
  if (dom?.root) {
    dom.root.innerHTML = '';
  }
  dom = null;
}

async function handleStartScan() {
  if (!dom || !dom.startBtn) return;
  if (currentScan?.running) return;

  const rawSettings = collectFormSettings(dom);
  const settings = normalizeSettings(rawSettings);

  let targets;
  try {
    targets = parseSubnetToHosts(settings.subnet);
  } catch (err) {
    showToast(`掃描參數錯誤：${err.message}`, 'error');
    return;
  }

  const ports = parsePorts(settings.ports);
  if (!ports.length) {
    showToast('請輸入正確的 ports', 'warning');
    return;
  }

  currentScan = createScanState();
  currentScan.route = currentRoute;
  currentScan.total = targets.length;
  currentScan.shouldProbeImage = settings.probeImage;
  currentScan.running = true;
  currentScan.stop = false;

  const limit = clamp(settings.concurrency, 6, 80);
  let index = 0;

  dom.startBtn.disabled = true;
  dom.stopBtn.disabled = false;
  dom.copyBtn.disabled = false;
  dom.exportBtn.disabled = false;
  renderStatus(dom, `掃描進行中：共 ${targets.length} 位址，並行 ${limit}`);

  const worker = async () => {
    while (!currentScan.stop && index < targets.length) {
      const currentIndex = index++;
      const ip = targets[currentIndex];
      currentScan.checked = currentIndex + 1;
      renderStatus(dom, `掃描中：${currentScan.checked} / ${currentScan.total}（已發現 ${currentScan.found.length}）`, 'info');

      try {
        const hit = await probeHost(ip, ports, settings.timeoutMs, currentScan.shouldProbeImage, currentScan);
        if (hit) {
          const metadata = buildDeviceMetadata(hit);
          if (!currentScan.found.some((item) => item.ip === hit.ip)) {
            currentScan.found.push({ ...hit, metadata, seenAt: Date.now() });
            renderSortedResults(currentScan.found);
          }
        }
      } catch (_err) {
        // Ignore isolated errors
      }
    }
  };

  const workerCount = Math.min(limit, targets.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  if (currentScan) {
    finalizeScan();
  }
}

function stopScan() {
  if (!currentScan || !currentScan.running) {
    return;
  }

  currentScan.stop = true;
  currentScan.running = false;
  if (currentScan.inflight && currentScan.inflight.size) {
    currentScan.inflight.forEach((controller) => controller.abort());
    currentScan.inflight.clear();
  }

  if (dom) {
    dom.stopBtn.disabled = true;
    dom.startBtn.disabled = false;
    renderStatus(dom, '已停止掃描。', 'warn');
  }

  showToast('已停止掃描', 'warning');
}

function finalizeScan() {
  if (!currentScan) return;

  const totalFound = currentScan.found.length;
  const totalScanned = Math.min(currentScan.total, currentScan.checked);
  currentScan.running = false;
  currentScan.stop = true;

  dom.startBtn.disabled = false;
  dom.stopBtn.disabled = true;

  renderStatus(dom, `掃描完成：已檢查 ${totalScanned}/${currentScan.total}，找到 ${totalFound} 台有回應設備。`, 'info');
  renderSortedResults(currentScan.found);

  if (!totalFound) {
    renderIdle(dom, '未發現可回應設備；若有 AP 隔離可先關閉後再試。');
  }
}

function renderSortedResults(found) {
  if (!found || !found.length) {
    return renderIdle(dom, '尚未找到可回應設備。');
  }

  const sorted = [...found].sort((a, b) => {
    const aValue = getSortValue(a, currentSort.key);
    const bValue = getSortValue(b, currentSort.key);

    let compare = 0;
    if (typeof aValue === 'number' && typeof bValue === 'number') {
      compare = aValue - bValue;
    } else {
      compare = String(aValue).localeCompare(String(bValue), 'zh-Hant');
    }

    if (compare === 0) {
      compare = ipv4ToInt(a.ip) - ipv4ToInt(b.ip);
    }

    return currentSort.direction === 'asc' ? compare : -compare;
  });

  const sortLabel = `${DEVICE_SORT_KEYS[currentSort.key] || '綜合推薦'}（${currentSort.direction === 'asc' ? '升冪' : '降冪'}）`;
  renderResults(sorted, dom, sortLabel);

  if (currentScan?.total) {
    renderStatus(
      dom,
      `掃描完成：已檢查 ${Math.min(currentScan.total, currentScan.checked)}/${currentScan.total}，找到 ${sorted.length} 台有回應設備。`,
      'info'
    );
  }
}

function resetResults() {
  if (currentScan?.running) {
    showToast('掃描中，請先停止後再清除', 'warning');
    return;
  }

  currentScan = null;
  currentSort = createSortState();
  renderIdle(dom, '尚未執行掃描。');
  updateSortDom(currentSort, dom);
  if (dom?.statusEl) {
    dom.statusEl.textContent = '已清除結果。';
  }
}

async function copyResultIps() {
  if (!currentScan?.found?.length) {
    showToast('還沒有可複製的結果', 'warning');
    return;
  }

  const ips = currentScan.found.map((item) => item.ip).join('\n');
  const ok = await copyTextToClipboard(ips);
  if (ok) {
    showToast('已複製 IP 清單', 'success');
  } else {
    showToast('複製失敗，請手動手選', 'error');
  }
}

function exportCsv() {
  if (!currentScan?.found?.length) {
    showToast('沒有可匯出的結果', 'warning');
    return;
  }

  const csv = formatCsv(currentScan.found);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const link = document.createElement('a');
  const path = URL.createObjectURL(blob);
  const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  link.href = path;
  link.download = `network_inventory_${ts}.tsv`;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  setTimeout(() => {
    URL.revokeObjectURL(path);
    link.remove();
  }, 0);

  showToast('已匯出設備盤點 CSV（TSV）', 'success');
}

async function handleSingleCheck() {
  if (!dom || !dom.singleIpInput) return;
  const ip = (dom.singleIpInput.value || '').trim();
  if (!isValidIpv4(ip)) {
    showToast('請輸入有效 IPv4，例如 192.168.1.12', 'warning');
    return;
  }

  const settings = normalizeSettings(collectFormSettings(dom));
  const ports = parsePorts((dom.portsInput.value || '').trim());
  if (!ports.length) {
    showToast('請輸入正確的 ports', 'warning');
    return;
  }

  dom.singleResultEl.textContent = '測試中...';
  const singleCtx = {
    running: true,
    stop: false,
    inflight: new Set()
  };

  const result = await probeHost(ip, ports, settings.timeoutMs, true, singleCtx);
  if (singleCtx.inflight && singleCtx.inflight.size) {
    singleCtx.inflight.forEach((controller) => controller.abort());
  }

  if (!result) {
    dom.singleResultEl.innerHTML = `<p style="color: var(--color-error);">未能連上 ${ip} 的指定 ports。</p>`;
    return;
  }

  result.metadata = buildDeviceMetadata(result);
  renderSingleResult(result, dom);
}
