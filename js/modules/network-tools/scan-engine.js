import { clamp } from './governance.js';

export const IMAGE_PATH_HINTS = [
  '/snapshot.jpg',
  '/snapshot.cgi',
  '/cgi-bin/snapshot.cgi',
  '/api/v1/snapshot',
  '/api/camera.snapshot',
  '/camera/snapshot',
  '/stream',
  '/video',
  '/api/frame',
  '/images/snapshot.jpg',
  '/img/video.mjpeg',
  '/cgi-bin/hi3510/snapshot',
  '/cgi-bin/video/mjpeg',
  '/api/camera/snapshot',
  '/api/v1/stream',
  '/api/frame.jpg'
];

export const HTTP_FINGERPRINT_PATHS = [
  '/',
  '/status',
  '/status.cgi',
  '/device',
  '/api',
  '/api/system',
  '/api/v1/system',
  '/api/system/info',
  '/api/v2/system',
  '/api/v1/system/info',
  '/api/v1/info',
  '/api/device',
  '/api/device/info',
  '/api/describe',
  '/api/v1/describe',
  '/deviceinfo',
  '/cgi-bin/get_info',
  '/cgi-bin/multi_request',
  '/cgi-bin/luci',
  '/cgi-bin/config',
  '/info',
  '/json',
  '/json/config',
  '/config',
  '/config.json'
];

const HTTP_BODY_SAMPLE_SIZE = 6000;
const HTTP_BODY_TOKEN_SAMPLE = [
  'xiaomi',
  'miio',
  'miot',
  'mijia',
  'roborock',
  'rockrobo',
  'dreame',
  'hans',
  'hikvision',
  'dahua',
  'reolink',
  'tp-link',
  'tplink',
  'unifi',
  'mikrotik',
  'asus',
  'synology',
  'camera',
  'router',
  'stream',
  'snapshot',
  'rtsp',
  'mqtt',
  'home',
  'smart',
  'gateway',
  'internet',
  'nas',
  'storage',
  'printer',
  'scanner',
  'sonoff',
  'xiaomi',
  'android'
];

const FINGERPRINT_PATH_LIMIT = 7;

export function parsePorts(value) {
  return value
    .split(',')
    .map((p) => Number(p.trim()))
    .filter((p) => Number.isInteger(p) && p > 0 && p <= 65535)
    .filter((p, i, arr) => arr.indexOf(p) === i);
}

export function parseSubnetToHosts(subnet) {
  const raw = (subnet || '').trim();
  if (!raw) {
    throw new Error('請輸入 192.168.1.0/24 或 192.168.1.');
  }

  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(raw)) {
    if (!isValidIpv4(raw)) {
      throw new Error('IP 格式不正確');
    }
    return [raw];
  }

  const slashMatch = raw.match(/^(\d{1,3}(?:\.\d{1,3}){3})\/(\d{1,2})$/);
  if (slashMatch) {
    const network = slashMatch[1];
    const prefix = Number(slashMatch[2]);
    if (!isValidIpv4(network)) {
      throw new Error('IP 網段格式不正確');
    }
    if (prefix < 16 || prefix > 30) {
      throw new Error('先限制 16~30 位元才安全，建議用 /24');
    }

    const startMask = (0xFFFFFFFF << (32 - prefix)) >>> 0;
    const networkInt = ipv4ToInt(network) & startMask;
    const hostCount = 1 << (32 - prefix);
    if (hostCount > 4096) {
      throw new Error('子網過大，請縮小掃描範圍');
    }

    const start = networkInt + 1;
    const end = networkInt + hostCount - 2;
    const result = [];
    for (let i = start; i <= end; i += 1) {
      result.push(intToIpv4(i));
    }
    if (!result.length) {
      throw new Error('未計算到可掃描位址');
    }
    return result;
  }

  const prefixMatch = raw.match(/^(\d{1,3}(?:\.\d{1,3}){2})\.$/);
  if (prefixMatch) {
    const base = prefixMatch[1];
    const hosts = [];
    for (let i = 2; i <= 254; i += 1) {
      hosts.push(`${base}.${i}`);
    }
    return hosts;
  }

  throw new Error('不支援的格式，請用 192.168.1.0/24 或 192.168.1.');
}

export async function probeHost(ip, ports, timeoutMs, probeImage, scanContext) {
  const openPorts = [];
  for (const port of ports) {
    const candidates = port === 443 ? ['https', 'http'] : ['http'];
    for (const proto of candidates) {
      const ok = await probePort(ip, port, proto, timeoutMs, scanContext);
      if (ok) {
        openPorts.push({ port, proto });
        break;
      }
    }
  }

  if (!openPorts.length) {
    return null;
  }

  const imageHints = probeImage
    ? await probeImageEndpoints(ip, openPorts.slice(0, 2), timeoutMs, scanContext)
    : [];

  const fingerprints = await probeHttpFingerprints(ip, openPorts, timeoutMs, scanContext);

  return {
    ip,
    openPorts,
    imageHints,
    fingerprints
  };
}

export async function probePort(ip, port, proto, timeoutMs, scanContext) {
  if (!scanContext || !scanContext.running || scanContext.stop) {
    return false;
  }

  const url = `${proto}://${ip}:${port}/`;
  const controller = new AbortController();
  if (scanContext.inflight) {
    scanContext.inflight.add(controller);
  }
  const timer = setTimeout(() => controller.abort(), clamp(timeoutMs, 100, 5000));

  try {
    const res = await fetch(url, {
      method: 'GET',
      mode: 'no-cors',
      cache: 'no-store',
      signal: controller.signal
    });
    return !!res;
  } catch (_err) {
    return false;
  } finally {
    clearTimeout(timer);
    if (scanContext.inflight) {
      scanContext.inflight.delete(controller);
    }
  }
}

export async function probeImageEndpoints(ip, ports, timeoutMs, scanContext) {
  const hints = [];
  for (const { proto, port } of ports) {
    for (const path of IMAGE_PATH_HINTS) {
      const url = `${proto}://${ip}:${port}${path}?_=${Date.now()}`;
      const ok = await probeImageUrl(url, 1400, scanContext);
      if (ok) {
        hints.push({ port, proto, path, url });
      }
    }
  }

  return hints;
}

export function probeImageUrl(url, timeoutMs, scanContext) {
  if (!scanContext || !scanContext.running || scanContext.stop) {
    return Promise.resolve(false);
  }

  return new Promise((resolve) => {
    const img = new Image();
    const timer = setTimeout(() => {
      img.onload = null;
      img.onerror = null;
      resolve(false);
    }, clamp(timeoutMs, 100, 5000));

    img.onload = () => {
      clearTimeout(timer);
      resolve(true);
    };
    img.onerror = () => {
      clearTimeout(timer);
      resolve(false);
    };
    img.src = url;
  });
}

export async function probeHttpFingerprints(ip, openPorts, timeoutMs, scanContext) {
  const results = [];
  const seen = new Set();

  for (const { proto, port } of openPorts.slice(0, 2)) {
    let checkedCount = 0;
    for (const path of HTTP_FINGERPRINT_PATHS) {
      if (scanContext?.stop || (scanContext && !scanContext.running)) {
        return results;
      }
      checkedCount += 1;
      if (checkedCount > FINGERPRINT_PATH_LIMIT) {
        break;
      }

      const url = `${proto}://${ip}:${port}${path}`;
      if (seen.has(url)) {
        continue;
      }
      seen.add(url);

      const hit = await probeHttpFingerprint(url, timeoutMs, scanContext);
      if (hit) {
        results.push(hit);
      }
    }
  }

  return dedupeFingerprints(results);
}

export async function probeHttpFingerprint(url, timeoutMs, scanContext) {
  if (!scanContext || !scanContext.running || scanContext.stop) {
    return null;
  }

  const controller = new AbortController();
  if (scanContext.inflight) {
    scanContext.inflight.add(controller);
  }
  const timer = setTimeout(() => controller.abort(), clamp(timeoutMs, 300, 4000));

  try {
      const res = await fetch(url, {
        method: 'GET',
        mode: 'cors',
        cache: 'no-store',
        redirect: 'manual',
      signal: controller.signal
    });

    const status = Number(res.status) || 0;
    const contentType = String(res.headers.get('content-type') || '').toLowerCase();
    const canRead = res.type === 'basic' || res.type === 'cors' || res.type === 'default';
    const headers = {
      server: String(res.headers.get('server') || '').toLowerCase(),
      'www-authenticate': String(res.headers.get('www-authenticate') || '').toLowerCase(),
      'x-powered-by': String(res.headers.get('x-powered-by') || '').toLowerCase(),
      'x-frame-options': String(res.headers.get('x-frame-options') || '').toLowerCase(),
      'content-type': contentType
    };

    let title = '';
    let bodyText = '';
    let bodyTokens = [];
    const resolvedUrl = String(res.url || url);

    if (canRead && (contentType.includes('text') || contentType.includes('json') || contentType.includes('javascript') || contentType.includes('xml') || contentType.includes('html'))) {
      try {
        const rawText = await res.text();
        bodyText = (rawText || '').slice(0, HTTP_BODY_SAMPLE_SIZE);
        title = extractTitleFromHtml(bodyText);
        bodyTokens = extractBodySignals(bodyText);
        if (contentType.includes('json')) {
          const jsonTokens = mergeJsonTokens(rawText);
          bodyTokens = Array.from(new Set([...bodyTokens, ...extractBodySignals(jsonTokens)]));
        }
      } catch (_err) {
        // ignore read failure
      }
    }

    const metaName = extractMetaName(bodyText);
    const path = extractPath(resolvedUrl);

    if (!status && !headers.server && !title && !bodyTokens.length && !metaName) {
      return null;
    }

    return {
      url,
      status,
      canRead,
      path,
      headers,
      title,
      metaName,
      bodyTokens,
      bodySample: bodyText.slice(0, 300)
    };
  } catch (_err) {
    return null;
  } finally {
    clearTimeout(timer);
    if (scanContext.inflight) {
      scanContext.inflight.delete(controller);
    }
  }
}

function extractTitleFromHtml(html) {
  const match = String(html || '').match(/<title[^>]*>([^<]*)<\/title>/i);
  if (!match || !match[1]) {
    return '';
  }

  return match[1]
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 140);
}

function extractMetaName(html) {
  const match = String(html || '').match(/<meta[^>]+(?:name|property)=["'](?:application-name|apple-mobile-web-app-title|og:site_name)["'][^>]+content=["']([^"']+)["']/i);
  if (!match || !match[1]) {
    return '';
  }
  return String(match[1]).replace(/\s+/g, ' ').trim().slice(0, 64);
}

function extractPath(url) {
  const idx = url.indexOf('://');
  if (idx < 0) {
    return '/';
  }
  const slash = url.indexOf('/', idx + 3);
  return slash < 0 ? '/' : url.slice(slash);
}

function extractBodySignals(body) {
  const lower = String(body || '').toLowerCase();
  const matched = [];
  for (const token of HTTP_BODY_TOKEN_SAMPLE) {
    if (lower.includes(token)) {
      matched.push(token);
    }
  }
  return matched;
}

function mergeJsonTokens(rawText) {
  try {
    const json = JSON.parse(rawText);
    return collectJsonText(json).slice(0, 20);
  } catch (_err) {
    return [];
  }
}

function collectJsonText(value, depth = 0) {
  if (depth > 2) {
    return [];
  }

  if (value == null) {
    return [];
  }
  if (typeof value === 'string') {
    return [value.toLowerCase()];
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return [];
  }
  if (Array.isArray(value)) {
    return value.flatMap((item) => collectJsonText(item, depth + 1));
  }
  if (typeof value === 'object') {
    return Object.values(value).flatMap((item) => collectJsonText(item, depth + 1));
  }
  return [];
}

function dedupeFingerprints(hits) {
  const seen = new Set();
  const out = [];
  for (const item of hits) {
    const key = `${item.path}|${item.title || ''}|${item.metaName || ''}`;
    const scoreKey = `${item.path}|${(item.bodyTokens || []).join(',')}`;
    const finalKey = key + scoreKey;
    if (seen.has(finalKey)) {
      continue;
    }
    seen.add(finalKey);
    out.push(item);
  }
  return out;
}

export function isValidIpv4(value) {
  return /^(\d{1,3}\.){3}\d{1,3}$/.test(value) &&
    value.split('.').every((part) => {
      const num = Number(part);
      return Number.isInteger(num) && num >= 0 && num <= 255;
    });
}

export function ipv4ToInt(ip) {
  const p = ip.split('.').map((x) => Number(x));
  return ((p[0] << 24) >>> 0) + ((p[1] << 16) >>> 0) + ((p[2] << 8) >>> 0) + p[3];
}

export function intToIpv4(v) {
  return `${(v >>> 24) & 0xFF}.${(v >>> 16) & 0xFF}.${(v >>> 8) & 0xFF}.${v & 0xFF}`;
}
