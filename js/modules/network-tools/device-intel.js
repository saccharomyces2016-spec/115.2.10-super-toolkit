import { ipv4ToInt } from './scan-engine.js';

const VENDOR_SIGNATURES = [
  {
    vendor: '小米',
    modelHint: '小米影像/IoT 設備',
    minScore: 34,
    minEvidence: 2,
    requiredSignals: ['xiaomi', 'miio', 'miot', 'mijia', 'roborock', 'rockrobo', 'dreame'],
    portSignals: [80, 443, 554, 8080, 8081, 8554],
    pathSignals: ['miot', 'miio', 'xiaomi', '/api/v1/snapshot', '/camera/snapshot', '/api/camera', '/cgi-bin/mirror'],
    bodyTokens: ['xiaomi', 'miio', 'miot', 'mijia', '小米', 'roborock', 'rockrobo', 'dreame'],
    serverTokens: ['xiaomi', 'miio', 'miot', 'xiaomi-mi'],
    modelRules: [
      { tokens: ['roborock', 'rockrobo'], model: '小米生態掃地機器人（Roborock）' },
      { tokens: ['dreame'], model: '小米生態掃地機器人（Dreame）' },
      { tokens: ['mijia', '米家'], model: '小米米家攝影/家居設備' },
      { tokens: ['xiaomi'], model: '小米影像/掃地機器人生態設備' }
    ],
    baseScore: 20
  },
  {
    vendor: 'Hikvision',
    modelHint: '海康威視攝影機/監控設備',
    minScore: 28,
    minEvidence: 2,
    requiredSignals: ['hikvision', 'hik', '海康', 'isapi', '/streaming'],
    portSignals: [80, 443, 554, 8000, 8554, 8080],
    pathSignals: ['/ISAPI', '/Streaming/Channels', '/cgi-bin', '/onvif', '/Streaming/channels'],
    bodyTokens: ['hikvision', 'hik', '海康'],
    serverTokens: ['hikvision', 'dh', 'dss'],
    modelRules: [
      { tokens: ['isapi', 'streaming', 'hikvision'], model: '海康威視影像設備' },
      { tokens: ['hikvision'], model: '海康威視攝影機' }
    ],
    baseScore: 14
  },
  {
    vendor: 'Dahua',
    modelHint: '大華攝影機',
    minScore: 28,
    minEvidence: 2,
    requiredSignals: ['dahua', '大華', 'main-cgi', 'magicbox'],
    portSignals: [80, 554, 8554, 8080, 37777],
    pathSignals: ['/cgi-bin/mjpg', '/cgi-bin/snapshot.cgi', '/cgi-bin/video', '/cgi-bin/magicBox.cgi', '/RPC2', '/cgi-bin/main-cgi'],
    bodyTokens: ['dahua', 'dahua', '大華'],
    serverTokens: ['dahua', 'dhn', 'dss'],
    modelRules: [
      { tokens: ['dahua', '大華'], model: '大華攝影機' }
    ],
    baseScore: 14
  },
  {
    vendor: 'TP-Link',
    modelHint: 'TP-Link 攝影機/網關',
    minScore: 28,
    minEvidence: 2,
    requiredSignals: ['tplink', 'tp-link', 'luci', 'tencent'],
    portSignals: [80, 443, 8080],
    pathSignals: ['/cgi-bin', '/cgi-bin/api', '/snap.cgi', '/cgi-bin/luci', '/api/info'],
    bodyTokens: ['tp-link', 'tplink', 'tplink'],
    serverTokens: ['tp-link', 'tplink'],
    modelRules: [
      { tokens: ['tp-link', 'tplink', 'tencent'], model: 'TP-Link 攝影機或 AP 網路設備' },
      { tokens: ['luci', 'openwrt'], model: 'TP-Link/OpenWrt 路由網關' }
    ],
    baseScore: 12
  },
  {
    vendor: 'Reolink',
    modelHint: 'Reolink 攝影機',
    minScore: 28,
    minEvidence: 2,
    requiredSignals: ['reolink'],
    portSignals: [80, 443, 554, 8080],
    pathSignals: ['/cgi-bin/api.cgi', '/cgi-bin/mjpeg', '/api.cgi', '/snap', '/api/v1/motion'],
    bodyTokens: ['reolink'],
    serverTokens: ['reolink'],
    modelRules: [
      { tokens: ['reolink'], model: 'Reolink 攝影機' }
    ],
    baseScore: 12
  },
  {
    vendor: 'Synology',
    modelHint: 'Synology NAS',
    minScore: 28,
    minEvidence: 2,
    requiredSignals: ['synology', 'diskstation', 'nas'],
    portSignals: [80, 443, 5000, 5001],
    pathSignals: ['/webapi', '/webman', '/photo', '/download'],
    bodyTokens: ['synology', 'diskstation', 'nas'],
    serverTokens: ['synology'],
    modelRules: [
      { tokens: ['synology', 'diskstation'], model: 'Synology NAS' }
    ],
    baseScore: 10
  },
  {
    vendor: 'UniFi',
    modelHint: 'UniFi 監控/網路設備',
    minScore: 24,
    minEvidence: 2,
    requiredSignals: ['unifi', 'ubiquiti'],
    portSignals: [80, 443, 8080, 8081],
    pathSignals: ['/manage', '/api/s/default', '/api/system', '/status'],
    bodyTokens: ['ubiquiti', 'unifi', 'cloud key'],
    serverTokens: ['ubiquiti'],
    modelRules: [
      { tokens: ['unifi', 'ubiquiti'], model: 'UniFi 網路設備' }
    ],
    baseScore: 10
  },
  {
    vendor: 'MikroTik',
    modelHint: 'MikroTik 路由設備',
    minScore: 24,
    minEvidence: 2,
    requiredSignals: ['mikrotik', 'routeros'],
    portSignals: [80, 443, 8080, 8728, 8729],
    pathSignals: ['/status', '/webfig', '/interface', '/rs'],
    bodyTokens: ['mikrotik', 'routeros', 'router board'],
    serverTokens: ['mikrotik', 'routeros'],
    modelRules: [
      { tokens: ['mikrotik', 'routeros'], model: 'MikroTik 路由設備' }
    ],
    baseScore: 11
  },
  {
    vendor: 'Sonoff',
    modelHint: 'Sonoff IoT 設備',
    minScore: 22,
    minEvidence: 2,
    requiredSignals: ['sonoff', 'ewelink'],
    portSignals: [80, 8081, 1883, 8883],
    pathSignals: ['/zeroconf', '/config', '/action'],
    bodyTokens: ['sonoff', 'eWeLink'],
    serverTokens: ['sonoff'],
    modelRules: [
      { tokens: ['sonoff', 'ewelink', 'sonoff'], model: 'Sonoff 智能插座/燈控設備' }
    ],
    baseScore: 8
  }
];

const TRAFFIC_SCALE = [
  { level: '低', estimate: '< 0.1 Mbps', detail: '僅偶發控制/維持連線請求', rank: 1, minMbps: 0, maxMbps: 0.1 },
  { level: '中低', estimate: '0.1 ~ 0.6 Mbps', detail: '周期性快照或短時管理頁面/控制', rank: 2, minMbps: 0.1, maxMbps: 0.6 },
  { level: '中', estimate: '0.6 ~ 2 Mbps', detail: '影像快照較密集、UI 操作頻繁', rank: 3, minMbps: 0.6, maxMbps: 2 },
  { level: '高', estimate: '2 ~ 6 Mbps', detail: '疑似持續串流或高頻影像傳輸', rank: 4, minMbps: 2, maxMbps: 6 },
  { level: '偏高', estimate: '6+ Mbps', detail: '明顯持續影片/多路串流傳輸', rank: 5, minMbps: 6, maxMbps: 12 }
];

function sanitizeSignal(value) {
  return String(value || '').toLowerCase().trim();
}

export function buildDeviceMetadata({ ip, openPorts, imageHints, fingerprints }) {
  const openSet = new Set(openPorts.map((item) => item.port));
  const paths = imageHints.map((item) => sanitizeSignal(item.path || ''));
  const pathSet = new Set(paths);
  const fingerprintSignals = flattenFingerprintSignals(fingerprints || []);
  const vendor = inferVendor(openSet, paths, pathSet, fingerprintSignals);
  const model = inferModel(vendor, pathSet, fingerprintSignals, paths);
  const roleSummary = inferFunctionSummary(openSet, pathSet, paths, imageHints, fingerprintSignals);
  const traffic = inferTraffic({ openSet, imageHints, paths, fingerprints: fingerprintSignals, vendorName: vendor.name });

  const deviceName = inferDeviceName(fingerprintSignals, pathSet, openSet);
  const imageHintScore = Math.min(imageHints.length * 14, 30);
  const hasRobotHint = inferRobotLikelihood(openSet, pathSet, fingerprintSignals);
  const manufacturerHint = pathSet.has('robot') || pathSet.has('miot') || pathSet.has('miio')
    || pathSet.has('/miot') || pathSet.has('/miio')
    || fingerprintSignals.nameHintSet.has('mijia')
    || fingerprintSignals.bodyTokenSet.has('xiaomi')
    || fingerprintSignals.bodyTokenSet.has('miot')
    || fingerprintSignals.bodyTokenSet.has('miio')
    || fingerprintSignals.bodyTokenSet.has('roborock')
    || fingerprintSignals.bodyTokenSet.has('rockrobo');

  const confidence = Math.min(
    10
      + Math.min(openPorts.length * 12, 36)
      + imageHintScore
      + vendor.scoreBoost
      + (hasRobotHint ? 20 : 0)
      + (manufacturerHint ? 10 : 0)
      + (deviceName !== '待確認' ? 5 : 0),
    99
  );

  const score =
    confidence * 190
    + imageHints.length * 250
    + openPorts.length * 15
    + (hasRobotHint ? 280 : 0)
    + (roleSummary.includes('掃地') ? 120 : 0)
    + vendor.extra;

  return {
    ip,
    vendor: vendor.name,
    model,
    deviceName,
    roleSummary,
    traffic,
    confidence,
    score,
    imageHintCount: imageHints.length,
    fingerprints: fingerprintSignals.summary
  };
}

function flattenFingerprintSignals(fingerprints) {
  const source = {
    titleSet: new Set(),
    metaNameSet: new Set(),
    bodyTokenSet: new Set(),
    serverSet: new Set(),
    pathSet: new Set(),
    signatureSet: new Set(),
    nameHintSet: new Set()
  };

  for (const fp of fingerprints) {
    if (!fp) {
      continue;
    }

    if (fp.title) {
      const title = sanitizeSignal(fp.title);
      if (title) {
        source.titleSet.add(title);
        source.signatureSet.add(title);
      }
    }

    if (fp.metaName) {
      const name = sanitizeSignal(fp.metaName);
      if (name) {
        source.metaNameSet.add(name);
        source.nameHintSet.add(name);
      }
    }

    if (Array.isArray(fp.bodyTokens)) {
      for (const token of fp.bodyTokens) {
        const next = sanitizeSignal(token);
        if (next) {
          source.bodyTokenSet.add(next);
          source.signatureSet.add(next);
        }
      }
    }

    const path = sanitizeSignal(fp.path || '');
    if (path) {
      source.pathSet.add(path);
      source.signatureSet.add(path);
    }

    if (fp.headers && fp.headers.server) {
      const server = sanitizeSignal(fp.headers.server);
      if (server) {
        source.serverSet.add(server);
        source.signatureSet.add(server);
      }
    }
    if (fp.headers && fp.headers['x-powered-by']) {
      const xpb = sanitizeSignal(fp.headers['x-powered-by']);
      if (xpb) {
        source.signatureSet.add(xpb);
      }
    }
  }

  source.summary = [
    ...source.titleSet,
    ...source.metaNameSet,
    ...Array.from(source.bodyTokenSet).slice(0, 12),
    ...source.serverSet
  ];

  return source;
}

function inferVendor(openSet, paths, pathSet, signals) {
  const signalPathSet = new Set([
    ...paths,
    ...Array.from(signals.pathSet || [])
  ]);
  const pathBlob = Array.from(signalPathSet).join(' ');
  let best = {
    name: '未識別',
    model: '待確認',
    scoreBoost: 2,
    score: 0,
    extra: 0,
    reasons: ['fallback'],
    matchedSignals: 0
  };

  for (const rule of VENDOR_SIGNATURES) {
    let s = rule.baseScore || 0;
    let matchedSignals = 0;
    let requiredHit = !Array.isArray(rule.requiredSignals) || rule.requiredSignals.length === 0;

    for (const port of rule.portSignals) {
      if (openSet.has(port)) {
        s += 7;
        matchedSignals += 1;
      }
    }

    for (const path of rule.pathSignals) {
      const normalizedPath = path.toLowerCase();
      if (pathBlob.includes(normalizedPath) || pathSet.has(normalizedPath) || signalPathSet.has(normalizedPath)) {
        s += 12;
        matchedSignals += 1;
      }
    }

    for (const token of rule.bodyTokens) {
      const lt = token.toLowerCase();
      if (signals.signatureSet.has(lt) || pathBlob.includes(lt)) {
        s += 10;
        matchedSignals += 1;
      }
    }

    for (const token of rule.serverTokens) {
      const lt = token.toLowerCase();
      if (signals.serverSet.has(lt)) {
        s += 14;
        matchedSignals += 1;
        requiredHit = true;
      }
    }

    for (const title of signals.titleSet) {
      if (title && title.includes(rule.vendor.toLowerCase())) {
        s += 16;
        matchedSignals += 1;
        requiredHit = true;
      }
    }

    if (Array.isArray(rule.requiredSignals) && !requiredHit) {
      for (const requiredSignal of rule.requiredSignals) {
        const rt = requiredSignal.toLowerCase();
        if (signals.signatureSet.has(rt) || pathBlob.includes(rt) || (signals.pathSet && signals.pathSet.has(rt))) {
          requiredHit = true;
          break;
        }
      }
    }

    if (!requiredHit) {
      continue;
    }

    const minScore = rule.minScore ?? 24;
    const minEvidence = rule.minEvidence ?? 1;
    if (s < minScore || matchedSignals < minEvidence) {
      continue;
    }

    if (s > (best.extra || 0)) {
      best = {
        name: rule.vendor,
        model: rule.modelHint,
        scoreBoost: Math.min(s, 40),
        extra: s,
        reasons: rule,
        score: s,
        matchedSignals
      };
    }
  }

  if (best.name === '未識別') {
    const snapshotPathHit = pathSet.has('/snapshot') || pathSet.has('snapshot') || paths.includes('snapshot');
    const streamPathHit = pathSet.has('/stream') || paths.includes('stream');
    const videoPathHit = pathSet.has('/video');
    const signalPathSet = new Set([
      ...paths,
      ...Array.from(signals.pathSet || [])
    ]);
    const signalSnapshotHit = signalPathSet.has('/snapshot') || signalPathSet.has('snapshot');
    const signalStreamHit = signalPathSet.has('/stream') || signalPathSet.has('stream') || signalPathSet.has('streaming');
    const signalVideoHit = signalPathSet.has('/video') || signalPathSet.has('video') || signalPathSet.has('mjpeg');

    if (snapshotPathHit || streamPathHit || videoPathHit || signalSnapshotHit || signalStreamHit || signalVideoHit) {
      return {
        name: '通用影像設備',
        model: '未識別攝影機/影像設備',
        scoreBoost: 8,
        extra: 8,
        reasons: ['snapshot']
      };
    }

    if (openSet.has(554) || openSet.has(8554) || openSet.has(1935)) {
      return {
        name: '通用影像設備',
        model: '未識別攝影機/影像設備',
        scoreBoost: 8,
        extra: 8,
        reasons: ['rtsp']
      };
    }

    if (openSet.has(1883) || openSet.has(8883) || signals.pathSet.has('/mqtt')) {
      return {
        name: 'IoT/家居設備',
        model: '物聯網設備',
        scoreBoost: 8,
        extra: 8,
        reasons: ['mqtt']
      };
    }

    if (openSet.has(22) || signals.pathSet.has('/ssh')) {
      return {
        name: '服務設備',
        model: '管理介面設備',
        scoreBoost: 6,
        extra: 6,
        reasons: ['ssh']
      };
    }

    return best;
  }

  return best;
}

function inferModel(vendor, pathSet, signals, paths) {
  const modelRule = (vendor.reasons && vendor.reasons.modelRules) ? vendor.reasons.modelRules : [];
  if (!modelRule || !modelRule.length) {
    return vendor.model || '待確認';
  }

  for (const rule of modelRule) {
    for (const token of rule.tokens) {
      const lt = token.toLowerCase();
      if (paths.includes(lt) || signals.signatureSet.has(lt) || signals.bodyTokenSet.has(lt)) {
        return rule.model;
      }
    }
  }

  return vendor.model;
}

function inferFunctionSummary(openSet, pathSet, paths, imageHints, signals) {
  const rows = [];

  if (openSet.has(554) || openSet.has(8554) || openSet.has(1935)) {
    rows.push('RTSP 串流輸出（可能影像）');
  }

  if (imageHints.length > 0) {
    rows.push('快照/影像端點可取得');
  }

  if ((openSet.has(80) || openSet.has(443)) && (openSet.has(8080) || openSet.has(8081) || openSet.has(8000)) {
    rows.push('Web 控制面板與 API 介面並存');
  } else if (openSet.has(80) || openSet.has(443)) {
    rows.push('Web 管理/控制入口');
  }

  if (openSet.has(22)) {
    rows.push('SSH 管理介面');
  }

  if (openSet.has(1883) || openSet.has(8883)) {
    rows.push('MQTT/物聯網訊息通道');
  }

  if (signals.pathSet.has('/cgi-bin') || paths.includes('/cgi-bin/luci') || paths.includes('/cgi-bin/api')) {
    rows.push('CGI/API 管理介面');
  }

  if (signals.pathSet.has('/api') || signals.pathSet.has('/status') || signals.pathSet.has('/info')) {
    rows.push('狀態/資訊查詢介面');
  }

  if (signals.pathSet.has('/stream') || signals.pathSet.has('/video') || signals.pathSet.has('/mjpeg')) {
    rows.push('影像或串流服務');
  }

  if (!rows.length) {
    return '網路回應設備（用途待確認）';
  }

  const snapLike = paths.some((path) => path.includes('snapshot') || path.includes('frame'));
  const videoLike = paths.some((path) => path.includes('stream') || path.includes('video') || path.includes('mjpeg'));
  if (snapLike && videoLike) {
    rows.push('掃地機器人/監控影像設備機率高');
  }

  return rows.join('；');
}

function inferTraffic({ openSet, imageHints, paths, fingerprints, vendorName }) {
  let rank = 1;

  const pathBlob = paths.join(' ');
  const vendorLower = sanitizeSignal(vendorName || '');

  if (openSet.has(554) || openSet.has(8554) || pathBlob.includes('stream') || pathBlob.includes('mjpeg')) {
    rank = 4;
  }

  if (imageHints.length >= 2) {
    rank = Math.max(rank, 4);
  }

  if (pathBlob.includes('snapshot') || imageHints.length > 0 || fingerprints.serverSet?.size) {
    rank = Math.max(rank, 3);
  }

  if (openSet.has(80) || openSet.has(443) || openSet.has(8080) || openSet.has(8081)) {
    rank = Math.max(rank, 2);
  }

  if (openSet.has(554) && (openSet.has(80) || openSet.has(443)) && imageHints.length >= 1) {
    rank = 5;
  }

  if (vendorLower.includes('xiaomi') && (openSet.has(80) || openSet.has(8080)) && pathBlob.includes('snapshot')) {
    rank = Math.max(rank, 4);
  }

  if (vendorLower.includes('hikvision') && imageHints.length >= 1) {
    rank = Math.max(rank, 5);
  }

  if (openSet.has(1883) || openSet.has(8883)) {
    rank = Math.min(rank, 2);
  }

  const clamped = Math.min(Math.max(rank, 1), 5);
  return TRAFFIC_SCALE[clamped - 1] || TRAFFIC_SCALE[1];
}

function inferRobotLikelihood(openSet, paths, signals) {
  const robotPathHit = paths.some((path) =>
    path.includes('snapshot') ||
    path.includes('miot') ||
    path.includes('map') ||
    path.includes('ai')
  );

  const streamLike = openSet.has(8554) || openSet.has(554);
  const webApiCombo = (openSet.has(8081) || openSet.has(8080)) && (openSet.has(80) || openSet.has(443));
  const vacuumHints = signals.bodyTokenSet.has('roborock') || signals.bodyTokenSet.has('rockrobo') || signals.serverSet.has('xiaomi');

  return robotPathHit || vacuumHints || (streamLike && webApiCombo);
}

function inferDeviceName(signals, pathSet, openSet) {
  const candidates = [
    ...Array.from(signals.metaNameSet),
    ...Array.from(signals.titleSet),
    ...Array.from(signals.bodyTokenSet),
    ...Array.from(signals.serverSet)
  ].map((value) => String(value || '').trim()).filter(Boolean);

  for (const value of candidates) {
    const cleaned = sanitizeNameCandidate(value);
    if (!cleaned || isGenericName(cleaned)) {
      continue;
    }
    return cleaned;
  }

  if (pathSet.has('camera')) {
    return '攝影機設備';
  }

  if (pathSet.has('/cgi-bin/luci') || pathSet.has('/cgi-bin')) {
    return openSet.has(554) || openSet.has(8554)
      ? '攝影/監控設備'
      : '路由/管理設備';
  }

  if (openSet.has(1883) || openSet.has(8883)) {
    return 'IoT/智能設備';
  }

  return '待確認';
}

function sanitizeNameCandidate(value) {
  const text = String(value || '').trim();
  if (!text) {
    return '';
  }

  return text
    .replace(/[<>`"']/g, '')
    .replace(/\s+/g, ' ')
    .slice(0, 50)
    .trim();
}

function isGenericName(name) {
  const n = sanitizeSignal(name);
  return !n || n === 'index' || n === 'home' || n === 'ok' || n === 'index of' || n === 'error' || n === '401 unauthorized' || n === '404 not found' || n === '403 forbidden' || n.length < 3;
}

export function getSortValue(item, key) {
  switch (key) {
    case 'ip':
      return ipv4ToInt(item.ip);
    case 'deviceName':
      return item.metadata.deviceName;
    case 'vendor':
      return item.metadata.vendor;
    case 'model':
      return item.metadata.model;
    case 'role':
      return item.metadata.roleSummary;
    case 'traffic':
      return item.metadata.traffic.rank;
    case 'ports':
      return item.openPorts.length;
    case 'confidence':
      return item.metadata.confidence;
    case 'image':
      return item.imageHints.length;
    case 'score':
    default:
      return item.metadata.score;
  }
}
