const STORAGE_KEY = 'super-toolkit.network-tools.v2';

export const DEFAULT_SUBNET = '192.168.1.0/24';
export const DEFAULT_PORTS = '80,443,554,8080,8081,8554,1935,5000,5001,1883,8883,22';
export const DEFAULT_TIMEOUT_MS = 1200;
export const DEFAULT_CONCURRENCY = 24;

export const DEVICE_SORT_KEYS = {
  score: '綜合推薦',
  ip: 'IP',
  deviceName: '設備名稱',
  vendor: '廠牌',
  model: '型號',
  role: '功能/作用',
  ports: '回應 Port 數',
  traffic: '預估流量',
  confidence: '可信度',
  image: '影像可用'
};

export const DEVICE_SORT_DEFAULT = {
  key: 'score',
  direction: 'desc'
};

const DEFAULT_SETTINGS = {
  subnet: DEFAULT_SUBNET,
  ports: DEFAULT_PORTS,
  timeoutMs: DEFAULT_TIMEOUT_MS,
  concurrency: DEFAULT_CONCURRENCY,
  probeImage: true
};

export function loadSettings() {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) {
    return { ...DEFAULT_SETTINGS };
  }

  try {
    const parsed = JSON.parse(raw);
    return {
      subnet: parsed.subnet || DEFAULT_SETTINGS.subnet,
      ports: parsed.ports || DEFAULT_SETTINGS.ports,
      timeoutMs: Number(parsed.timeoutMs) || DEFAULT_SETTINGS.timeoutMs,
      concurrency: Number(parsed.concurrency) || DEFAULT_SETTINGS.concurrency,
      probeImage: Boolean(parsed.probeImage ?? true)
    };
  } catch (_err) {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
}

export function normalizeSettings(raw = {}) {
  const settings = {
    subnet: (raw.subnet || '').trim(),
    ports: (raw.ports || '').trim(),
    timeoutMs: Number(raw.timeoutMs) || DEFAULT_TIMEOUT_MS,
    concurrency: Number(raw.concurrency) || DEFAULT_CONCURRENCY,
    probeImage: Boolean(raw.probeImage)
  };
  saveSettings(settings);
  return settings;
}

export function createScanState() {
  return {
    running: false,
    stop: false,
    total: 0,
    checked: 0,
    found: [],
    inflight: new Set(),
    shouldProbeImage: true,
    route: 'locator'
  };
}

export function createSortState() {
  return { ...DEVICE_SORT_DEFAULT };
}

export function clamp(value, min, max) {
  const n = Number(value);
  if (Number.isNaN(n)) {
    return min;
  }
  return Math.max(min, Math.min(max, n));
}
