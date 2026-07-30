import { DEVICE_SORT_KEYS } from './governance.js';

export function renderToolPage(container, pageConfig, settings) {
  container.innerHTML = `
    <div class="tool-page network-tools-page">
      <div class="tool-header">
        <h1>${pageConfig.title}</h1>
        <p class="tool-desc">${pageConfig.description}</p>
      </div>

      <div class="tool-section">
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(220px, 1fr)); gap:12px;">
          <div>
            <label class="tool-label">掃描子網 / CIDR</label>
            <input id="scan-subnet" class="tool-input" type="text" value="${settings.subnet}" placeholder="192.168.1.0/24" style="width:100%; padding: 9px 10px; border:1px solid var(--color-border); border-radius: 8px; background: var(--color-surface); color: var(--color-text);">
          </div>
          <div>
            <label class="tool-label">要掃的 ports（逗號分隔）</label>
            <input id="scan-ports" class="tool-input" type="text" value="${settings.ports}" style="width:100%; padding: 9px 10px; border:1px solid var(--color-border); border-radius: 8px; background: var(--color-surface); color: var(--color-text);">
          </div>
          <div>
            <label class="tool-label">單次請求超時（毫秒）</label>
            <input id="scan-timeout" class="tool-input" type="number" min="500" max="5000" value="${settings.timeoutMs}" style="width:100%; padding: 9px 10px; border:1px solid var(--color-border); border-radius: 8px; background: var(--color-surface); color: var(--color-text);">
          </div>
          <div>
            <label class="tool-label">同時檢查數（高一點更快，但更吃資源）</label>
            <input id="scan-concurrency" class="tool-input" type="number" min="6" max="80" value="${settings.concurrency}" style="width:100%; padding: 9px 10px; border:1px solid var(--color-border); border-radius: 8px; background: var(--color-surface); color: var(--color-text);">
          </div>
        </div>
        <label style="display:flex; align-items:center; gap:8px; margin-top:12px;">
          <input id="scan-probe-image" type="checkbox" ${settings.probeImage ? 'checked' : ''}>
          <span>掃描時順便測試「快照/影像」常用路徑</span>
        </label>

        <div class="tool-actions" style="margin-top: 16px; display:flex; gap:8px; flex-wrap:wrap;">
          <button id="scan-start-btn" class="btn btn-primary">開始掃描</button>
          <button id="scan-stop-btn" class="btn btn-secondary" disabled>停止掃描</button>
          <button id="scan-copy-btn" class="btn">複製結果 IP</button>
          <button id="scan-reset-btn" class="btn">清除結果</button>
          <button id="scan-export-btn" class="btn">匯出 CSV</button>
        </div>

        <div style="margin-top: 10px; display:flex; flex-wrap:wrap; align-items:center; gap:8px;">
          <label class="tool-label" style="margin:0; min-width:auto;">結果排序</label>
          <select id="scan-sort-key" class="tool-input" style="width:auto; min-width: 150px; padding: 8px;">
            ${Object.entries(DEVICE_SORT_KEYS).map(([value, label]) => `<option value="${value}">${label}</option>`).join('')}
          </select>
          <select id="scan-sort-dir" class="tool-input" style="width:auto; min-width: 95px; padding: 8px;">
            <option value="desc">降冪</option>
            <option value="asc">升冪</option>
          </select>
          <span id="scan-sort-tip" style="color: var(--color-text-secondary); font-size: 13px;">預設優先顯示「綜合推薦」</span>
        </div>

        <p style="margin-top: 12px; color: var(--color-text-secondary); font-size: 13px; line-height: 1.6;">
          <strong>注意</strong>：瀏覽器版本的掃描受瀏覽器限制，能偵測到「有回應的設備/埠」即可，仍建議再配合路由器設備清單確認。
        </p>
        <div id="scan-status" style="margin-top: 12px; min-height: 24px; color: var(--color-text-secondary);"></div>
      </div>

      <div class="tool-section">
        <h2 style="margin-bottom:12px;">掃描結果</h2>
        <div id="scan-result"></div>
      </div>

      <div class="tool-section">
        <h3 style="margin-bottom:12px;">手動測試某個 IP</h3>
        <div style="display:flex; gap:12px; align-items:flex-end; flex-wrap:wrap;">
          <div style="flex: 1; min-width: 220px;">
            <label class="tool-label">目標 IP</label>
            <input id="single-ip" class="tool-input" type="text" placeholder="192.168.1.12" style="width:100%; padding: 9px 10px; border:1px solid var(--color-border); border-radius: 8px; background: var(--color-surface); color: var(--color-text);">
          </div>
          <button id="single-check-btn" class="btn btn-secondary">測試此 IP</button>
        </div>
        <div id="single-result" style="margin-top:12px; color: var(--color-text-secondary);"></div>
      </div>
    </div>
  `;

  return {
    root: container,
    subnetInput: container.querySelector('#scan-subnet'),
    portsInput: container.querySelector('#scan-ports'),
    timeoutInput: container.querySelector('#scan-timeout'),
    concurrencyInput: container.querySelector('#scan-concurrency'),
    probeImageCheckbox: container.querySelector('#scan-probe-image'),
    startBtn: container.querySelector('#scan-start-btn'),
    stopBtn: container.querySelector('#scan-stop-btn'),
    copyBtn: container.querySelector('#scan-copy-btn'),
    exportBtn: container.querySelector('#scan-export-btn'),
    resetBtn: container.querySelector('#scan-reset-btn'),
    sortKeySelect: container.querySelector('#scan-sort-key'),
    sortDirSelect: container.querySelector('#scan-sort-dir'),
    statusEl: container.querySelector('#scan-status'),
    resultEl: container.querySelector('#scan-result'),
    singleIpInput: container.querySelector('#single-ip'),
    singleCheckBtn: container.querySelector('#single-check-btn'),
    singleResultEl: container.querySelector('#single-result')
  };
}

export function updateSortDom(dom, sortState) {
  if (!dom) return;
  if (dom.sortKeySelect) dom.sortKeySelect.value = sortState.key;
  if (dom.sortDirSelect) dom.sortDirSelect.value = sortState.direction;
}

export function renderIdle(dom, label = '尚未執行掃描。') {
  if (!dom?.resultEl) return;
  dom.resultEl.innerHTML = `<p style="color: var(--color-text-secondary);">${label}</p>`;
}

export function renderResults(found, dom, sortLabel) {
  if (!dom?.resultEl) {
    return;
  }

  if (!found.length) {
    renderEmpty(dom);
    return;
  }

  const rows = found
    .map((item, idx) => {
      const portsText = item.openPorts
        .map((it) => `${it.proto.toUpperCase()} ${it.port}`)
        .join('、');
      const imageRows = item.imageHints.length
        ? item.imageHints
            .slice(0, 3)
            .map((hint) => `<li><a href="${hint.url}" target="_blank" rel="noreferrer">${hint.url}</a></li>`)
            .join('')
        : '<li>未在常見路徑命中</li>';
      const imageTag = item.imageHints.length
        ? `<div style="margin-top:10px;"><img src="${item.imageHints[0].url}" alt="${item.ip} 預覽" style="max-width:180px; max-height:110px; border:1px solid var(--color-border); border-radius: 6px; display:block; object-fit: contain; background:#000;"/></div>`
        : '';

      return `
          <tr>
            <td style="padding: 10px; border: 1px solid var(--color-border);">${idx + 1}</td>
            <td style="padding: 10px; border: 1px solid var(--color-border); color: #23c552;">🟢 線上</td>
            <td style="padding: 10px; border: 1px solid var(--color-border); font-family: Menlo, Consolas, monospace;">${item.ip}</td>
            <td style="padding: 10px; border: 1px solid var(--color-border);">${item.metadata.deviceName}</td>
            <td style="padding: 10px; border: 1px solid var(--color-border);">${item.metadata.vendor}</td>
            <td style="padding: 10px; border: 1px solid var(--color-border);">${item.metadata.model}</td>
          <td style="padding: 10px; border: 1px solid var(--color-border); line-height:1.5;">${item.metadata.roleSummary}</td>
          <td style="padding: 10px; border: 1px solid var(--color-border);">${portsText}</td>
          <td style="padding: 10px; border: 1px solid var(--color-border);">${item.metadata.traffic.level}（${item.metadata.traffic.estimate}）</td>
          <td style="padding: 10px; border: 1px solid var(--color-border);">
            <ul style="margin: 0; padding-left: 16px; line-height: 1.6; font-size: 13px; color: var(--color-text-secondary);">${imageRows}</ul>
            ${imageTag}
          </td>
          <td style="padding: 10px; border: 1px solid var(--color-border);">${item.metadata.confidence}%</td>
        </tr>
      `;
    })
    .join('');

  dom.resultEl.innerHTML = `
    <div style="overflow:auto;">
      <table style="width:100%; border-collapse: collapse; background: var(--color-bg); min-width: 1250px;">
        <thead>
          <tr>
            <th style="padding: 10px; text-align:left; border: 1px solid var(--color-border); background: var(--color-surface);">#</th>
            <th style="padding: 10px; text-align:left; border: 1px solid var(--color-border); background: var(--color-surface);">線上</th>
            <th style="padding: 10px; text-align:left; border: 1px solid var(--color-border); background: var(--color-surface);">IP</th>
            <th style="padding: 10px; text-align:left; border: 1px solid var(--color-border); background: var(--color-surface);">設備名稱</th>
            <th style="padding: 10px; text-align:left; border: 1px solid var(--color-border); background: var(--color-surface);">廠牌</th>
            <th style="padding: 10px; text-align:left; border: 1px solid var(--color-border); background: var(--color-surface);">型號</th>
            <th style="padding: 10px; text-align:left; border: 1px solid var(--color-border); background: var(--color-surface);">功能/作用</th>
            <th style="padding: 10px; text-align:left; border: 1px solid var(--color-border); background: var(--color-surface);">回應 Port</th>
            <th style="padding: 10px; text-align:left; border: 1px solid var(--color-border); background: var(--color-surface);">預估流量</th>
            <th style="padding: 10px; text-align:left; border: 1px solid var(--color-border); background: var(--color-surface);">影像端點</th>
            <th style="padding: 10px; text-align:left; border: 1px solid var(--color-border); background: var(--color-surface);">可信度</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
    <p style="margin-top:12px; font-size:13px; color: var(--color-text-secondary);">
      已偵測 ${found.length} 台有回應設備。排序方式：${sortLabel}。
      仍建議以路由器設備清單驗證廠牌、型號與實際流量。
    </p>
  `;
}

function renderEmpty(dom) {
  if (!dom?.resultEl) return;
  dom.resultEl.innerHTML = '<div style="padding: 12px; border: 1px solid var(--color-border); border-radius: 8px; background: var(--color-surface);"><p>沒有找到可回應設備（或被防火牆擋）。</p></div>';
}

export function renderSingleResult(result, dom, has) {
  if (!dom?.singleResultEl) return;
  const imageHints = result.imageHints.length
    ? result.imageHints
      .map((hint) => `<li><a href="${hint.url}" target="_blank" rel="noreferrer">${hint.url}</a></li>`)
      .join('')
    : '<li>未命中常見影像路徑</li>';

  const firstImage = result.imageHints.length
    ? `<img src="${result.imageHints[0].url}" alt="snapshot preview" style="max-width:300px; max-height:180px; margin-top:10px; border:1px solid var(--color-border); border-radius: 6px; object-fit: contain; background:#000;">`
    : '';

  dom.singleResultEl.innerHTML = `
    <div style="border:1px solid var(--color-border); border-radius:8px; padding:12px; background:var(--color-surface);">
      <p style="margin-top:0;"><strong>${result.ip}</strong>（${result.metadata.deviceName} / ${result.metadata.vendor} / ${result.metadata.model}）</p>
      <p>狀態：線上；可信度 ${result.metadata.confidence}%</p>
      <p>功能/作用：${result.metadata.roleSummary}</p>
      <p>預估流量：${result.metadata.traffic.level}（${result.metadata.traffic.estimate}）</p>
      <p>回應端口：${result.openPorts.map((p) => `${p.proto.toUpperCase()} ${p.port}`).join('、')}</p>
      <p style="margin-top:8px;">影像路徑嘗試：</p>
      <ul style="margin: 8px 0 0 18px; line-height:1.6;">
        ${imageHints}
      </ul>
      ${firstImage}
    </div>
  `;
}

export function renderStatus(dom, text, level = 'info') {
  if (!dom?.statusEl) return;
  const color = level === 'warn' ? 'var(--color-warning)' : 'var(--color-text-secondary)';
  dom.statusEl.style.color = color;
  dom.statusEl.textContent = text;
}

export function collectFormSettings(dom) {
  return {
    subnet: (dom.subnetInput.value || '').trim(),
    ports: (dom.portsInput.value || '').trim(),
    timeoutMs: Number(dom.timeoutInput.value) || 1200,
    concurrency: Number(dom.concurrencyInput.value) || 24,
    probeImage: !!dom.probeImageCheckbox.checked
  };
}

export function formatCsv(found) {
  const lines = [
    'IP\t設備名稱\t廠牌\t型號\t功能/作用\t預估流量\t消耗流量估算\t回應Port\t影像端點\t可信度\tIP數量',
    ...found.map((item) => {
      const ports = item.openPorts.map((it) => `${it.proto.toUpperCase()} ${it.port}`).join('、');
      const image = item.imageHints.slice(0, 2).map((it) => it.url).join('、') || '未命中';
      return [
        item.ip,
        item.metadata.deviceName,
        item.metadata.vendor,
        item.metadata.model,
        item.metadata.roleSummary,
        item.metadata.traffic.level,
        item.metadata.traffic.estimate,
        ports,
        image,
        `${item.metadata.confidence}%`,
        '1'
      ].join('\t');
    })
  ];
  return lines.join('\n');
}

export function applySortDomState(sortState, dom) {
  if (!dom) return;
  if (dom.sortKeySelect) dom.sortKeySelect.value = sortState.key;
  if (dom.sortDirSelect) dom.sortDirSelect.value = sortState.direction;
}
