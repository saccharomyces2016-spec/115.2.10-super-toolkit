#!/usr/bin/env node
'use strict';

const fs = require('fs');
const http = require('http');
const https = require('https');
const net = require('net');
const os = require('os');
const path = require('path');
const dns = require('dns').promises;
const { execSync } = require('child_process');

const DEFAULT_TIMEOUT_MS = 1200;
const DEFAULT_CONCURRENCY = 24;
const DEFAULT_PORTS = '80,443,554,8080,8081,8554,1935,5000,5001,1883,8883,22';
const MAC_LOOKUP_TIMEOUT_MS = 2500;
const IMAGE_PATH_HINTS = [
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
  '/api/frame.jpg',
  '/snapshot',
  '/cgi-bin/snapshot',
  '/snap',
  '/mjpeg'
];
const FINGERPRINT_PATHS = [
  '/',
  '/status',
  '/api',
  '/api/system',
  '/api/v1/system',
  '/api/system/info',
  '/api/device',
  '/status.cgi',
  '/cgi-bin/config',
  '/cgi-bin/api',
  '/info',
  '/json',
  '/config',
  '/config.json',
  '/web',
  '/cgi-bin/status',
  '/api/v1/info',
  '/description.xml',
  '/device.xml',
  '/api/device/info',
  '/api/info.json',
  '/upnp/desc.xml',
  '/cgi-bin/info',
  '/cgi-bin/system',
  '/api/v1/device',
  '/api/v1/identity',
  '/api/v1/health',
  '/identity',
  '/home'
];
const BODY_SIGNATURES = [
  'xiaomi',
  'xiaomi-mi',
  'miio',
  'miot',
  'mijia',
  'roborock',
  'rockrobo',
  'dreame',
  'hikvision',
  'hik',
  'dahua',
  'reolink',
  'tplink',
  'tplink',
  'unifi',
  'ubiquiti',
  'mikrotik',
  'synology',
  'stream',
  'snapshot',
  'mjpeg',
  'onvif',
  'homeassistant',
  'esphome',
  'sonoff',
  'ewelink',
  'router',
  'nas',
  'smart',
  'camera',
  'iot',
  'asus',
  'tplink',
  'tp-link',
  'amazon',
  'roku',
  'google',
  'tuya',
  'hue',
  'axis',
  'amcrest',
  'ring',
  'netgear',
  'dlink',
  'xiaofang',
  'dlink'
];
const HTTP_TIMEOUT_MS = 1800;
const OUTPUT_DIR = path.join(process.cwd(), 'network-scan-output');
const MAX_TCP_TIMEOUT = 4000;
const MAX_HOST_PER_SCAN = 1800;
const MAX_HOSTS_PER_SUBNET = 254;
const ONLINE_DURATION_UNKNOWN = '未提供';
const DHCP_LEASE_PATHS = [
  '/var/db/dhcpd_leases',
  '/var/lib/dhcpcd5/dhcpcd.leases',
  '/var/lib/dhcp/dhcpd.leases',
  '/var/lib/misc/dnsmasq.leases',
  '/var/lib/dnsmasq/dnsmasq.leases',
  '/var/db/dnsmasq.leases',
  '/var/db/NetworkManager/NetworkManager-internal-leases'
];
const LOCAL_OUI_HINTS = new Map([
  ['B4:5E:20', 'Xiaomi'],
  ['70:56:81', 'Xiaomi'],
  ['A0:02:DC', 'Xiaomi'],
  ['CC:4B:6A', 'Xiaomi'],
  ['D8:5D:4C', 'Xiaomi'],
  ['74:C6:3B', 'Xiaomi'],
  ['C4:5D:BE', 'Xiaomi'],
  ['10:27:F5', 'Xiaomi'],
  ['34:A3:95', 'Xiaomi'],
  ['D8:9D:67', 'Xiaomi']
]);

const VENDOR_SIGNATURES = [
  {
    vendor: '小米',
    modelHint: '小米生態設備',
    minScore: 34,
    minEvidence: 2,
    requiredSignals: ['xiaomi', 'miio', 'miot', 'xiaomi-mi', 'mijia', 'roborock', 'rockrobo', 'dreame'],
    portSignals: [80, 443, 554, 8080, 8081, 8554],
    pathSignals: ['/snapshot', '/api/v1/snapshot', '/camera/snapshot', '/api/camera', '/cgi-bin'],
    bodyTokens: ['xiaomi', 'miio', 'miot', 'mijia', 'roborock', 'rockrobo', 'dreame'],
    serverTokens: ['xiaomi', 'miio', 'miot', 'xiaomi-mi'],
    modelRules: [
      { tokens: ['roborock', 'rockrobo'], model: '小米掃地機器人（Roborock）' },
      { tokens: ['dreame'], model: '小米掃地機器人（Dreame）' },
      { tokens: ['mijia'], model: '小米米家設備' },
      { tokens: ['xiaomi'], model: '小米智慧家居設備' }
    ],
    baseScore: 20
  },
  {
    vendor: 'TP-Link',
    modelHint: 'TP-Link 攝影機/網關',
    minScore: 28,
    minEvidence: 2,
    requiredSignals: ['tplink', 'tp-link', 'luci'],
    portSignals: [80, 443, 8080],
    pathSignals: ['/cgi-bin', '/cgi-bin/luci', '/api/info', '/snap.cgi'],
    bodyTokens: ['tp-link', 'tplink'],
    serverTokens: ['tp-link', 'tplink'],
    modelRules: [
      { tokens: ['tp-link', 'tplink', 'tencent'], model: 'TP-Link 攝影機/網關' },
      { tokens: ['luci'], model: 'OpenWrt 路由設備' }
    ],
    baseScore: 12
  },
  {
    vendor: '海康威視',
    modelHint: '海康影像設備',
    minScore: 28,
    minEvidence: 2,
    requiredSignals: ['hikvision', 'hik', 'streaming', 'isapi'],
    portSignals: [80, 443, 554, 8554, 8080],
    pathSignals: ['/ISAPI', '/Streaming/Channels', '/cgi-bin', '/onvif'],
    bodyTokens: ['hikvision', 'hik', '海康'],
    serverTokens: ['hikvision'],
    modelRules: [
      { tokens: ['hikvision', 'isapi'], model: '海康攝影機' }
    ],
    baseScore: 14
  },
  {
    vendor: 'Reolink',
    modelHint: 'Reolink 影像設備',
    minScore: 28,
    minEvidence: 2,
    requiredSignals: ['reolink'],
    portSignals: [80, 443, 554, 8080],
    pathSignals: ['/cgi-bin', '/cgi-bin/api.cgi', '/cgi-bin/mjpeg', '/api/frame'],
    bodyTokens: ['reolink'],
    serverTokens: ['reolink'],
    modelRules: [{ tokens: ['reolink'], model: 'Reolink 攝影機' }],
    baseScore: 12
  },
  {
    vendor: 'Synology',
    modelHint: 'Synology NAS',
    minScore: 28,
    minEvidence: 2,
    requiredSignals: ['synology', 'diskstation', 'nas'],
    portSignals: [80, 443, 5000, 5001],
    pathSignals: ['/webman', '/webapi', '/photo', '/download'],
    bodyTokens: ['synology', 'diskstation', 'nas'],
    serverTokens: ['synology'],
    modelRules: [{ tokens: ['synology', 'diskstation'], model: 'Synology NAS' }],
    baseScore: 10
  },
  {
    vendor: 'Unifi',
    modelHint: 'UniFi 網路設備',
    minScore: 24,
    minEvidence: 2,
    requiredSignals: ['unifi', 'ubiquiti'],
    portSignals: [80, 443, 8080, 8081],
    pathSignals: ['/manage', '/api/s/default', '/api/system', '/status'],
    bodyTokens: ['unifi', 'ubiquiti', 'cloud key'],
    serverTokens: ['ubiquiti'],
    modelRules: [{ tokens: ['unifi', 'ubiquiti'], model: 'UniFi 控制設備' }],
    baseScore: 10
  },
  {
    vendor: 'MikroTik',
    modelHint: 'MikroTik 路由器',
    minScore: 24,
    minEvidence: 2,
    requiredSignals: ['mikrotik', 'routeros'],
    portSignals: [80, 443, 8080, 8728, 8729],
    pathSignals: ['/status', '/webfig', '/interface', '/rs'],
    bodyTokens: ['mikrotik', 'routeros', 'router board'],
    serverTokens: ['routeros'],
    modelRules: [{ tokens: ['mikrotik', 'routeros'], model: 'MikroTik 路由設備' }],
    baseScore: 11
  },
  {
    vendor: 'Dahua',
    modelHint: '大華攝影機',
    minScore: 28,
    minEvidence: 2,
    requiredSignals: ['dahua', '大華', 'magicbox'],
    portSignals: [80, 554, 8554, 8080, 37777],
    pathSignals: ['/cgi-bin', '/magicbox', '/cgi-bin/main-cgi', '/cgi-bin/snap'],
    bodyTokens: ['dahua', '大華'],
    serverTokens: ['dahua'],
    modelRules: [{ tokens: ['dahua', '大華'], model: '大華攝影機' }],
    baseScore: 14
  },
  {
    vendor: 'Sonoff',
    modelHint: 'Sonoff IoT',
    minScore: 22,
    minEvidence: 2,
    requiredSignals: ['sonoff', 'ewelink'],
    portSignals: [80, 8081, 1883, 8883],
    pathSignals: ['/zeroconf', '/config', '/action'],
    bodyTokens: ['sonoff', 'ewelink'],
    serverTokens: ['sonoff'],
    modelRules: [{ tokens: ['sonoff', 'ewelink'], model: 'Sonoff 智能設備' }],
    baseScore: 8
  },
  {
    vendor: 'Ubiquiti',
    modelHint: 'UniFi/網路設備',
    minScore: 24,
    minEvidence: 2,
    requiredSignals: ['ubiquiti', 'unifi'],
    portSignals: [80, 443, 8080, 8880, 8081],
    pathSignals: ['/manage', '/api/s/default', '/api/self', '/network'],
    bodyTokens: ['ubiquiti', 'unifi'],
    serverTokens: ['ubiquiti'],
    modelRules: [{ tokens: ['unifi', 'ubiquiti'], model: 'UniFi 網路設備' }],
    baseScore: 12
  },
  {
    vendor: 'ASUS',
    modelHint: 'ASUS 路由/IoT',
    minScore: 24,
    minEvidence: 2,
    requiredSignals: ['asus', 'rt-ac'],
    portSignals: [80, 443, 8080],
    pathSignals: ['/app', '/Tools', '/Info.version'],
    bodyTokens: ['asus', 'rt-ac', 'ai-mesh'],
    serverTokens: ['asus'],
    modelRules: [{ tokens: ['asus', 'rt-ac', 'rt-n'], model: 'ASUS 網路設備' }],
    baseScore: 10
  },
  {
    vendor: 'D-Link',
    modelHint: 'D-Link 攝影機/路由設備',
    minScore: 24,
    minEvidence: 2,
    requiredSignals: ['dlink', 'd-link'],
    portSignals: [80, 443, 8080, 5000],
    pathSignals: ['/cgi-bin', '/dlink', '/api', '/device_info'],
    bodyTokens: ['dlink', 'd-link'],
    serverTokens: ['dlink'],
    modelRules: [{ tokens: ['dlink', 'd-link'], model: 'D-Link 攝影機或路由設備' }],
    baseScore: 10
  }
];

const TRAFFIC_SCALE = [
  { level: '低', estimate: '< 0.1 Mbps', detail: '僅偶發控制/維持連線請求', rank: 1, minMbps: 0.0, maxMbps: 0.1 },
  { level: '中低', estimate: '0.1 ~ 0.6 Mbps', detail: '定時控制/快照請求', rank: 2, minMbps: 0.1, maxMbps: 0.6 },
  { level: '中', estimate: '0.6 ~ 2 Mbps', detail: '快照頻度高、UI 管理常駐', rank: 3, minMbps: 0.6, maxMbps: 2.0 },
  { level: '高', estimate: '2 ~ 6 Mbps', detail: '可能有持續影像輸出或多端控制', rank: 4, minMbps: 2.0, maxMbps: 6.0 },
  { level: '偏高', estimate: '6+ Mbps', detail: '明顯可持續影像串流/連線', rank: 5, minMbps: 6.0, maxMbps: 12.0 }
];

function formatTs() {
  const now = new Date();
  return now.toISOString().replace(/[:.]/g, '-').slice(0, 19);
}

function normalizeMac(mac) {
  if (!mac) return '';
  return String(mac).toUpperCase().replace(/[^0-9A-F]/g, ':').replace(/:+/g, ':').replace(/^:|:$/g, '');
}

function sanitizeSignal(text) {
  return String(text || '').toLowerCase();
}

function isPrivateIp(ip) {
  const parts = String(ip || '').split('.').map((x) => Number(x));
  if (parts.length !== 4 || parts.some((x) => Number.isNaN(x))) {
    return false;
  }

  return (
    (parts[0] === 10) ||
    (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) ||
    (parts[0] === 192 && parts[1] === 168)
  );
}

function ipv4ToInt(ip) {
  return ip
    .split('.')
    .reduce((acc, octet) => (acc << 8) + Number(octet), 0) >>> 0;
}

function intToIpv4(n) {
  return [
    (n >>> 24) & 0xff,
    (n >>> 16) & 0xff,
    (n >>> 8) & 0xff,
    n & 0xff
  ].join('.');
}

function parsePorts(value) {
  const raw = String(value || '').trim();
  return raw.split(',')
    .map((p) => Number(p.trim()))
    .filter((p) => Number.isInteger(p) && p > 0 && p <= 65535)
    .filter((p, i, arr) => arr.indexOf(p) === i);
}

function parseSubnets(rawSubnets) {
  if (!rawSubnets) return [];
  return String(rawSubnets)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .flatMap((entry) => {
      if (entry.includes('/')) {
        return [entry];
      }
      if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(entry)) {
        const base = entry.split('.');
        base[3] = '0';
        return [`${base.join('.')}/24`];
      }
      return [];
    });
}

function parseSubnetToHosts(subnet) {
  const [, maskStr] = subnet.split('/');
  const cidr = Number(maskStr || 32);
  if (!subnet.includes('/') || Number.isNaN(cidr)) {
    throw new Error(`CIDR 格式錯誤：${subnet}`);
  }
  if (cidr < 16 || cidr > 30) {
    throw new Error(`建議 CIDR 介於 16~30：${subnet}`);
  }

  const baseIp = subnet.split('/')[0];
  const hostCount = 1 << (32 - cidr);
  const limit = Math.min(hostCount - 2, MAX_HOSTS_PER_SUBNET);
  if (limit <= 0) {
    return [];
  }

  const start = ipv4ToInt(baseIp) + 1;
  const max = Math.min(hostCount - 2, MAX_HOSTS_PER_SUBNET);
  return Array.from({ length: max }, (_, i) => intToIpv4(start + i));
}

function safeReadFile(filePath) {
  try {
    return fs.readFileSync(filePath, 'utf8');
  } catch (_e) {
    return '';
  }
}

function parseLeaseTimestamp(value) {
  const raw = String(value || '').trim();
  if (!raw) {
    return NaN;
  }

  const num = Number(raw);
  if (Number.isFinite(num)) {
    if (num > 1e12) {
      return num;
    }
    if (num > 1e9) {
      return num * 1000;
    }
  }

  const normalized = raw.replace(/\//g, '-').trim();
  const parsed = Date.parse(normalized);
  return Number.isNaN(parsed) ? NaN : parsed;
}

function formatDurationMs(ms) {
  if (!Number.isFinite(ms) || ms < 0) {
    return ONLINE_DURATION_UNKNOWN;
  }

  const totalSec = Math.floor(ms / 1000);
  const sec = totalSec % 60;
  const min = Math.floor(totalSec / 60) % 60;
  const hr = Math.floor(totalSec / 3600) % 24;
  const day = Math.floor(totalSec / 86400);

  if (!day && !hr && !min) {
    return `${sec} 秒`;
  }
  if (!day && !hr) {
    return `${min} 分 ${sec} 秒`;
  }
  if (!day) {
    return `${hr} 小時 ${min} 分`;
  }
  return `${day} 天 ${hr} 小時 ${min} 分`;
}

function buildOnlineTiming(dhcpRecord, observedAt) {
  const nowTs = Number.isFinite(Date.parse(observedAt)) ? Date.parse(observedAt) : Date.now();
  const startTs = parseLeaseTimestamp(dhcpRecord?.leaseStart || dhcpRecord?.leaseStartIso || '');
  const endTs = parseLeaseTimestamp(dhcpRecord?.leaseEnd || dhcpRecord?.leaseEndIso || '');
  const remainingSec = Number.isFinite(dhcpRecord?.leaseRemainingSec) ? dhcpRecord.leaseRemainingSec : null;

  let durationMs = null;
  let durationText = ONLINE_DURATION_UNKNOWN;
  let durationSource = '';

  if (Number.isFinite(startTs)) {
    durationMs = Math.max(nowTs - startTs, 0);
    durationText = formatDurationMs(durationMs);
    durationSource = 'dhcp-start';
  } else if (Number.isFinite(endTs) && Number.isFinite(remainingSec) && remainingSec > 0) {
    const estimatedStart = endTs - remainingSec * 1000;
    if (estimatedStart > 0) {
      durationMs = Math.max(nowTs - estimatedStart, 0);
      durationText = `${formatDurationMs(durationMs)}（估算）`;
      durationSource = 'dhcp-end-guess';
    }
  } else if (dhcpRecord?.observedAt) {
    const observedTs = parseLeaseTimestamp(dhcpRecord.observedAt);
    if (Number.isFinite(observedTs)) {
      durationMs = Math.max(nowTs - observedTs, 0);
      durationText = `${formatDurationMs(durationMs)}（僅本次觀測）`;
      durationSource = 'scan-window';
    }
  }

  return {
    leaseStart: parseLeaseTimestamp(dhcpRecord?.leaseStart || dhcpRecord?.leaseStartIso || '') ? new Date(parseLeaseTimestamp(dhcpRecord?.leaseStart || dhcpRecord?.leaseStartIso || '')).toISOString() : '',
    leaseEnd: parseLeaseTimestamp(dhcpRecord?.leaseEnd || dhcpRecord?.leaseEndIso || '') ? new Date(parseLeaseTimestamp(dhcpRecord?.leaseEnd || dhcpRecord?.leaseEndIso || '')).toISOString() : '',
    leaseRemainingSec: Number.isFinite(remainingSec) ? Math.max(0, Math.floor(remainingSec)) : null,
    leaseRemainingText: Number.isFinite(remainingSec) ? `${Math.max(0, Math.floor(remainingSec / 60))} 分鐘` : '',
    onlineDurationMs: durationMs,
    onlineDurationText: durationText,
    onlineDurationSource: durationSource,
    dhcpSource: dhcpRecord?.source || '',
    leaseObservedAt: dhcpRecord?.observedAt || ''
  };
}

function parseDhcpLeases() {
  const observedAt = new Date().toISOString();
  const hosts = new Map();
  const isPrivateIpv4 = (ip) => {
    const parts = String(ip || '').split('.').map((item) => Number(item));
    return parts.length === 4 && parts.every((item) => Number.isInteger(item) && item >= 0 && item <= 255);
  };

  const addHost = (ip, name, source, leaseStart = '', leaseEnd = '', leaseRemainingSec = null) => {
    const cleanIp = String(ip || '').trim();
    const cleanName = String(name || '').trim();
    if (!cleanIp || !cleanName || cleanName === '*' || !isPrivateIpv4(cleanIp)) {
      return;
    }
    const existing = hosts.get(cleanIp);
    const shouldReplace = !existing || existing.source !== 'dhcpd';
    if (!existing || shouldReplace) {
      hosts.set(cleanIp, {
        name: cleanName,
        source,
        leaseStart: parseLeaseTimestamp(leaseStart) ? new Date(parseLeaseTimestamp(leaseStart)).toISOString() : '',
        leaseEnd: parseLeaseTimestamp(leaseEnd) ? new Date(parseLeaseTimestamp(leaseEnd)).toISOString() : '',
        leaseRemainingSec: Number.isFinite(leaseRemainingSec) ? Math.max(0, Math.floor(leaseRemainingSec)) : null,
        observedAt
      });
    }
  };

  const parseDnsmasqLine = (line) => {
    const tokens = String(line || '').trim().split(/\s+/);
    if (tokens.length < 4) {
      return;
    }
    const ip = tokens[2];
    const name = tokens[3];
    const leaseEnd = parseLeaseTimestamp(tokens[0]);
    const leaseRemainingSec = Number.isFinite(leaseEnd) ? Math.max(0, Math.floor((leaseEnd - Date.parse(observedAt)) / 1000)) : null;
    addHost(ip, name, 'dnsmasq', '', leaseEnd, leaseRemainingSec);
  };

  const parseDhcpdBlock = (block) => {
    const ipMatch = block.match(/lease\s+([0-9]+\.[0-9]+\.[0-9]+\.[0-9]+)/i);
    const hostMatch = block.match(/client-hostname\s+"([^"]+)"/i);
    if (!ipMatch || !hostMatch) {
      return;
    }
    const ip = ipMatch[1];
    const name = hostMatch[1];
    const starts = block.match(/starts\s+\S+\s+([^;]+);/i)?.[1];
    const cltt = block.match(/cltt\s+\S+\s+([^;]+);/i)?.[1];
    const ends = block.match(/ends\s+\S+\s+([^;]+);/i)?.[1];
    addHost(ip, name, 'dhcpd', starts || cltt || '', ends || '');
  };

  for (const filePath of DHCP_LEASE_PATHS) {
    const raw = safeReadFile(filePath);
    if (!raw) {
      continue;
    }

    const text = raw.replace(/\r/g, '\n');
    if (!text.trim()) {
      continue;
    }

    if (path.basename(filePath).includes('dnsmasq')) {
      text.split('\n').forEach(parseDnsmasqLine);
      continue;
    }

    text.split('lease').forEach((chunk) => {
      if (!chunk.trim()) {
        return;
      }
      parseDhcpdBlock(`lease${chunk}`);
    });
  }

  return hosts;
}

function inferVendorByOui(mac) {
  const cleaned = String(mac || '').replace(/[^0-9A-Fa-f]/g, '').toUpperCase();
  const raw = cleaned.length >= 6 ? `${cleaned.slice(0, 2)}:${cleaned.slice(2, 4)}:${cleaned.slice(4, 6)}` : '';
  if (!raw || raw.length < 8) {
    return '';
  }
  return LOCAL_OUI_HINTS.get(raw) || '';
}

function detectSubnets() {
  const nets = os.networkInterfaces();
  const candidates = [];
  const seen = new Set();

  Object.entries(nets).forEach(([name, entries]) => {
    (entries || []).forEach((entry) => {
      if (!entry || entry.family !== 'IPv4' || entry.internal) {
        return;
      }
      if (!isPrivateIp(entry.address)) {
        return;
      }

      const cidr = (() => {
        if (typeof entry.cidr === 'string' && entry.cidr.includes('/')) {
          return Number(entry.cidr.split('/')[1]);
        }
        return 24;
      })();
      const scanCidr = Math.min(cidr, 24);
      const mask = 0xFFFFFFFF << (32 - scanCidr);
      const network = intToIpv4((ipv4ToInt(entry.address) & (mask >>> 0)));
      const subnet = `${network}/${scanCidr}`;
      const key = `${name}|${subnet}`;
      if (!seen.has(key)) {
        seen.add(key);
        candidates.push({
          interface: name,
          ip: entry.address,
          subnet,
          cidr: scanCidr,
          mac: entry.mac
        });
      }
    });
  });

  if (candidates.length) {
    return candidates;
  }

  // 後備方案：若無法偵測到介面，回到常見家庭路由常用子網
  return [{
    interface: 'fallback-private',
    ip: '192.168.1.1',
    subnet: '192.168.1.0/24',
    cidr: 24
  }];
}

function parseCliArgs(argv = process.argv.slice(2)) {
  const options = {
    timeoutMs: DEFAULT_TIMEOUT_MS,
    concurrency: DEFAULT_CONCURRENCY,
    subnets: [],
    ports: parsePorts(DEFAULT_PORTS),
    lookupVendor: true
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      return { ...options, help: true };
    }
    if (arg === '--no-vendor') {
      options.lookupVendor = false;
      continue;
    }
    if (arg === '--lookup-vendor') {
      options.lookupVendor = true;
      continue;
    }
    if (arg.startsWith('--timeout=')) {
      options.timeoutMs = Number(arg.split('=')[1]);
      continue;
    }
    if (arg === '--timeout' && i + 1 < argv.length) {
      options.timeoutMs = Number(argv[i + 1]);
      i += 1;
      continue;
    }
    if (arg.startsWith('--concurrency=')) {
      options.concurrency = Number(arg.split('=')[1]);
      continue;
    }
    if (arg === '--concurrency' && i + 1 < argv.length) {
      options.concurrency = Number(argv[i + 1]);
      i += 1;
      continue;
    }
    if (arg.startsWith('--ports=')) {
      options.ports = parsePorts(arg.split('=')[1]);
      continue;
    }
    if (arg === '--ports' && i + 1 < argv.length) {
      options.ports = parsePorts(argv[i + 1]);
      i += 1;
      continue;
    }
    if (arg.startsWith('--subnet=')) {
      options.subnets = parseSubnets(arg.split('=')[1]);
      continue;
    }
    if (arg === '--subnet' && i + 1 < argv.length) {
      options.subnets = parseSubnets(argv[i + 1]);
      i += 1;
      continue;
    }

    if (/^\d{1,3}(?:\.\d{1,3}){3}(?:\/\d{1,2})?$/.test(arg)) {
      options.subnets = parseSubnets(arg);
      continue;
    }
  }

  options.timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : DEFAULT_TIMEOUT_MS;
  options.concurrency = Number.isFinite(options.concurrency) ? options.concurrency : DEFAULT_CONCURRENCY;

  return options;
}

function showHelp() {
  console.log(`
全自動本機設備盤點（無需輸入）
用法：
  node scripts/network-inventory-auto.js [--subnet=192.168.1.0/24] [--ports=80,443,554,8080] [--timeout=1200] [--concurrency=24]

參數：
  --subnet         目標子網（可指定多個，逗號分隔）
  --ports          要測試的 ports（逗號分隔）
  --timeout        單次連線逾時（毫秒）
  --concurrency    同時掃描主機數
  --no-vendor      關閉 MAC OUI（廠牌）線上查詢
  --help           顯示此說明

預設行為：
  自動偵測本機內網位址，預設掃描/24，輸出 network-scan-output/latest.json 與 latest.csv
`);
}

function tcpProbe(ip, port, timeoutMs, signal) {
  const t = Math.max(120, Math.min(MAX_TCP_TIMEOUT, Number(timeoutMs) || DEFAULT_TIMEOUT_MS));
  const start = Date.now();
  return new Promise((resolve) => {
    let done = false;
    const socket = new net.Socket();

    const finish = (ok) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      socket.removeAllListeners();
      socket.destroy();
      signal?.remove && signal.remove();
      resolve({
        ok,
        latencyMs: ok ? Date.now() - start : null
      });
    };

    const timer = setTimeout(() => {
      finish(false);
    }, t);

    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
    socket.connect({ host: ip, port, timeout: t });
  });
}

async function httpProbe(url, timeoutMs, useHttps, signalHeader = {}) {
  return new Promise((resolve) => {
    const t = Math.max(200, Math.min(4000, Number(timeoutMs) || HTTP_TIMEOUT_MS));
    const requestStart = Date.now();
    const proto = useHttps ? https : http;
    const req = proto.request(
      url,
      {
        method: 'GET',
        headers: {
          'User-Agent': 'Super-Toolset-Network-Scanner/1.0',
          ...signalHeader
        },
        rejectUnauthorized: false,
        timeout: t
      },
      (res) => {
        const chunks = [];
        let collected = 0;
        const maxCollect = 8000;
        res.on('data', (chunk) => {
          if (collected < maxCollect) {
            chunks.push(chunk);
            collected += chunk.length;
          }
        });
        res.on('end', () => {
          const body = Buffer.concat(chunks).toString('utf8', 0, Math.min(maxCollect, collected));
          const headers = res.headers || {};
          const bodyLower = body.toLowerCase();
          const bodyTokens = BODY_SIGNATURES.filter((token) => bodyLower.includes(token));
          const titleMatch = body.match(/<title[^>]*>([^<]*)<\/title>/i);
          const metaMatch = body.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["'][^>]*>/i) ||
            body.match(/<meta[^>]+content=["']([^"']+)["'][^>]+name=["']description["'][^>]*>/i);
          const structuredSignals = extractStructuredSignals(body, String(headers['content-type'] || ''));
          resolve({
            ok: true,
            status: res.statusCode || 0,
            server: String(headers.server || '').toLowerCase(),
            contentType: String(headers['content-type'] || ''),
            headers,
            title: titleMatch ? titleMatch[1].trim() : '',
            metaName: metaMatch ? metaMatch[1].trim() : '',
            manufacturerHints: structuredSignals.manufacturerHints,
            modelHints: structuredSignals.modelHints,
            nameHints: structuredSignals.nameHints,
            serialHints: structuredSignals.serialHints,
            bodyTokens,
            bodyTokenSet: new Set(bodyTokens),
            path: new URL(url).pathname,
            latencyMs: Date.now() - requestStart,
            finalUrl: res.headers.location ? res.headers.location : url
          });
        });
      }
    );

    req.on('timeout', () => {
      req.destroy();
      resolve({ ok: false });
    });
    req.on('error', () => {
      resolve({ ok: false });
    });
    req.end();
  });
}

function extractStructuredSignals(bodyText, contentType = '') {
  const manufacturerHints = new Set();
  const modelHints = new Set();
  const nameHints = new Set();
  const serialHints = new Set();
  const lowerType = String(contentType || '').toLowerCase();
  const text = String(bodyText || '');

  if (!text) {
    return { manufacturerHints, modelHints, nameHints, serialHints };
  }

  if (lowerType.includes('json')) {
    const parsed = parseJsonSignals(text);
    parsed.manufacturer.forEach((item) => manufacturerHints.add(item));
    parsed.model.forEach((item) => modelHints.add(item));
    parsed.name.forEach((item) => nameHints.add(item));
    parsed.serial.forEach((item) => serialHints.add(item));
  }

  if (lowerType.includes('xml') || text.includes('<') && text.includes('>')) {
    const xmlManufacturer = text.match(/<(?:manufacturer|manufacturerName|maker|vendorName)>([^<]+)<\/(?:manufacturer|manufacturerName|maker|vendorName)>/i);
    if (xmlManufacturer && xmlManufacturer[1]) {
      manufacturerHints.add(xmlManufacturer[1].trim());
    }
    const xmlModel = text.match(/<(?:model|modelName|modelNumber|hardware)>([^<]+)<\/(?:model|modelName|modelNumber|hardware)>/i);
    if (xmlModel && xmlModel[1]) {
      modelHints.add(xmlModel[1].trim());
    }
    const xmlName = text.match(/<(?:name|friendlyName|hostname|deviceName)>([^<]+)<\/(?:name|friendlyName|hostname|deviceName)>/i);
    if (xmlName && xmlName[1]) {
      nameHints.add(xmlName[1].trim());
    }
    const xmlSerial = text.match(/<(?:serial|serialNumber|uuid|deviceid)>([^<]+)<\/(?:serial|serialNumber|uuid|deviceid)>/i);
    if (xmlSerial && xmlSerial[1]) {
      serialHints.add(xmlSerial[1].trim());
    }
  }

  return { manufacturerHints, modelHints, nameHints, serialHints };
}

function parseJsonSignals(rawText) {
  const manufacturer = new Set();
  const model = new Set();
  const name = new Set();
  const serial = new Set();

  try {
    const parsed = JSON.parse(rawText);
    const walk = (node) => {
      if (!node || typeof node === 'string' || typeof node === 'number' || typeof node === 'boolean') {
        return;
      }
      if (Array.isArray(node)) {
        node.forEach((item) => walk(item));
        return;
      }
      if (typeof node === 'object') {
        for (const [k, v] of Object.entries(node)) {
          if (typeof v === 'string' && v.trim()) {
            const lowerKey = String(k).toLowerCase();
            if (['manufacturer', 'vendor', 'vendorname', 'brand', 'maker'].includes(lowerKey)) {
              manufacturer.add(v.trim());
            }
            if (['model', 'modelname', 'product', 'devicename', 'hardware', 'productname'].includes(lowerKey)) {
              model.add(v.trim());
            }
            if (['name', 'hostname', 'label', 'alias', 'title'].includes(lowerKey)) {
              name.add(v.trim());
            }
            if (['serial', 'serialnumber', 'uuid', 'deviceid', 'id'].includes(lowerKey)) {
              serial.add(v.trim());
            }
          } else if (typeof v === 'object' && v !== null) {
            walk(v);
          }
        }
      }
    };
    walk(parsed);
  } catch (_e) {
    // ignore invalid JSON
  }

  return {
    manufacturer,
    model,
    name,
    serial
  };
}

function splitUnique(arr) {
  const result = [];
  const seen = new Set();
  arr.forEach((item) => {
    const v = String(item || '').trim();
    if (!v || seen.has(v)) {
      return;
    }
    seen.add(v);
    result.push(v);
  });
  return result;
}

function detectVendorBySignals({ openPorts, pathSet, bodyTokens, headers, title, metaName, server, manufacturerHints = [], extraNameHints = [] }) {
  const openSet = new Set(openPorts.map((p) => p.port));
  const signals = new Set([
    ...Array.from(pathSet),
    ...bodyTokens.map((b) => String(b).toLowerCase()),
    ...(title ? [String(title).toLowerCase()] : []),
    ...(metaName ? [String(metaName).toLowerCase()] : []),
    ...(server ? [String(server).toLowerCase()] : []),
    ...(headers || []).map((v) => String(v).toLowerCase()),
    ...manufacturerHints.map((hint) => String(hint).toLowerCase()),
    ...extraNameHints.map((hint) => String(hint).toLowerCase())
  ]);

  const pathBlob = Array.from(signals).join(' ');
  let best = {
    vendor: '未識別',
    model: '未識別網路設備',
    score: 0,
    modelRules: null
  };

  for (const rule of VENDOR_SIGNATURES) {
    let score = rule.baseScore || 0;
    let matched = 0;
    let hasRequired = !rule.requiredSignals?.length;

    for (const p of rule.portSignals || []) {
      if (openSet.has(p)) {
        score += 6;
        matched += 1;
      }
    }

    for (const p of rule.pathSignals || []) {
      if (pathBlob.includes(p)) {
        score += 10;
        matched += 1;
      }
    }

    for (const token of rule.bodyTokens || []) {
      if (signals.has(token.toLowerCase())) {
        score += 9;
        matched += 1;
      }
    }

    for (const token of rule.serverTokens || []) {
      if (signals.has(token.toLowerCase())) {
        score += 12;
        hasRequired = true;
        matched += 1;
      }
    }

    if (!hasRequired && rule.requiredSignals?.length) {
      for (const req of rule.requiredSignals) {
        if (signals.has(req.toLowerCase())) {
          hasRequired = true;
          matched += 1;
          break;
        }
      }
    }

    if (!hasRequired) {
      continue;
    }
    if (score >= (rule.minScore || 24) && matched >= (rule.minEvidence || 1) && score > best.score) {
      best = {
        vendor: rule.vendor,
        model: rule.modelHint,
        score,
        reasons: rule,
        matched,
        modelRules: rule.modelRules || []
      };
    }
  }

  if (best.vendor === '未識別') {
    const hasImageSignal = pathBlob.includes('snapshot') || pathBlob.includes('stream') || pathBlob.includes('mjpeg') || pathBlob.includes('video');
    if (hasImageSignal || openSet.has(554) || openSet.has(8554) || openSet.has(1935)) {
      return {
        vendor: '通用影像設備',
        model: '攝影機/監控設備',
        score: 8,
        modelRules: []
      };
    }
    if (openSet.has(1883) || openSet.has(8883)) {
      return {
        vendor: 'IoT/家居設備',
        model: 'MQTT 物聯網設備',
        score: 7,
        modelRules: []
      };
    }
  }

  return best;
}

function inferModelFromRules(vendorInfo, pathSet, bodyTokens, modelHints = [], nameHints = []) {
  const rules = vendorInfo.modelRules || [];
  const explicitModelHints = [...modelHints, ...nameHints].map((v) => String(v || '').toLowerCase()).filter(Boolean);
  const blob = `${Array.from(pathSet).join(' ')} ${bodyTokens.join(' ')}`.toLowerCase();
  for (const hint of explicitModelHints) {
    if (hint && blob.includes(hint)) {
      return hint;
    }
  }
  for (const rule of rules) {
    for (const token of rule.tokens) {
      if (blob.includes(token.toLowerCase())) {
        return rule.model;
      }
    }
  }
  return vendorInfo.model || '未識別設備';
}

function inferRole(openPorts, pathSet, imageHints, fingerprints) {
  const paths = Array.from(pathSet).join(' ');
  const openSet = new Set(openPorts.map((p) => p.port));
  const rows = [];
  if (openSet.has(554) || openSet.has(8554) || openSet.has(1935)) {
    rows.push('RTSP/影像串流');
  }
  if (imageHints.length) {
    rows.push('可嘗試快照/影像端點');
  }
  if ((openSet.has(80) || openSet.has(443)) && (openSet.has(8080) || openSet.has(8081))) {
    rows.push('Web 控制 + API 控管');
  } else if (openSet.has(80) || openSet.has(443)) {
    rows.push('Web 管理/控制入口');
  }
  if (openSet.has(22)) {
    rows.push('SSH 管理入口');
  }
  if (openSet.has(1883) || openSet.has(8883)) {
    rows.push('MQTT 物聯網通訊');
  }
  if (openSet.has(5000) || openSet.has(5001)) {
    rows.push('NAS/內網服務');
  }
  if (fingerprints.bodyTokens.has('camera') || fingerprints.pathBlob.includes('snapshot') || fingerprints.pathBlob.includes('mjpeg')) {
    rows.push('影像/監控相關設備');
  }
  if (!rows.length) {
    rows.push('網路回應設備（用途待確認）');
  }
  return rows.join('；');
}

function inferTraffic(openPorts, pathSet, imageHints, vendorName) {
  const openSet = new Set(openPorts.map((p) => p.port));
  const blob = Array.from(pathSet).join(' ');
  let rank = 1;

  if (openSet.has(554) || openSet.has(8554) || blob.includes('stream') || blob.includes('mjpeg')) {
    rank = 4;
  }
  if (imageHints.length >= 2) {
    rank = Math.max(rank, 4);
  }
  if (blob.includes('snapshot') || imageHints.length >= 1) {
    rank = Math.max(rank, 3);
  }
  if (openSet.has(80) || openSet.has(443) || openSet.has(8080) || openSet.has(8081)) {
    rank = Math.max(rank, 2);
  }
  if (openSet.has(554) && (openSet.has(80) || openSet.has(443)) && imageHints.length) {
    rank = Math.max(rank, 5);
  }
  if (openSet.has(1883) || openSet.has(8883)) {
    rank = Math.min(rank, 2);
  }
  if (sanitizeSignal(vendorName).includes('xiaomi')) {
    rank = Math.min(Math.max(rank, 4), 5);
  }

  const clamped = Math.min(Math.max(rank, 1), 5);
  const item = TRAFFIC_SCALE[clamped - 1] || TRAFFIC_SCALE[1];
  return {
    level: item.level,
    estimate: item.estimate,
    detail: item.detail,
    rank: clamped,
    minMbps: item.minMbps,
    maxMbps: item.maxMbps
  };
}

function calculateConfidence({ openPorts, fingerprints, vendor, model, imageHints, deviceName, manufacturer = '', manufacturerHints = [] }) {
  let confidence = 10;
  confidence += Math.min(openPorts.length * 10, 35);
  confidence += Math.min(imageHints.length * 8, 25);
  confidence += vendor.score;
  if (manufacturer || (manufacturerHints && manufacturerHints.length)) {
    confidence += 8;
  }
  if (!['未識別', '通用影像設備', 'IoT/家居設備'].includes(vendor.vendor)) {
    confidence += 12;
  }
  if (fingerprints.title) confidence += 8;
  if (fingerprints.pathBlob.includes('snapshot')) confidence += 6;
  if (deviceName && !['設備', 'router', 'home', 'index'].includes(deviceName.toLowerCase())) confidence += 6;
  return Math.min(99, confidence);
}

function inferDeviceNameFromSignals({ title, metaName, nameHints = [], pathSet, openSet, manufacturerHints = [] }) {
  const candidates = [
    ...(nameHints || []).map((value) => String(value || '').trim()),
    String(title || '').trim(),
    String(metaName || '').trim(),
    ...(Array.from(pathSet || [])).filter(Boolean),
    ...(manufacturerHints || []).map((value) => String(value || '').trim())
  ];

  const ignoreSet = new Set([
    'index',
    'home',
    'admin',
    'gateway',
    'error',
    'forbidden',
    'unauthorized',
    'not found',
    'image',
    'camera',
    'ok'
  ]);

  for (const candidate of candidates) {
    const clean = sanitizeName(candidate);
    if (!clean) {
      continue;
    }
    const lower = clean.toLowerCase();
    if (ignoreSet.has(lower)) {
      continue;
    }
    return clean;
  }

  const paths = Array.from(pathSet || []);
  const hasRtsp = paths.some((p) => typeof p === 'string' && (p.includes('stream') || p.includes('mjpeg') || p.includes('snapshot')));
  const hasMgmt = paths.some((p) => typeof p === 'string' && p.includes('/cgi-bin'));
  if (openSet && (openSet.has(554) || openSet.has(8554))) {
    return '攝影機/監控設備';
  }
  if (hasRtsp || hasMgmt || paths.includes('/web')) {
    return hasRtsp ? '影像設備' : '網路管理設備';
  }
  if (openSet && (openSet.has(1883) || openSet.has(8883))) {
    return 'IoT/智能設備';
  }

  return '待確認';
}

function sanitizeName(value) {
  return String(value || '')
    .replace(/[<>`"']/g, '')
    .replace(/\\s+/g, ' ')
    .replace(/[,;\n\r]+/g, ' ')
    .trim()
    .slice(0, 50);
}

function buildSortScore(info) {
  return (
    info.confidence * 190 +
    info.traffic.rank * 150 +
    Math.min(info.openPorts.length * 14, 80) +
    Math.min(info.imageHints.length * 18, 60) +
    (info.vendor.vendor === '通用影像設備' ? 30 : 0)
  );
}

function parseArpCache() {
  const out = new Map();
  let text;
  try {
    text = execSync('arp -a', { encoding: 'utf8', timeout: 1500 });
  } catch (_e) {
    return out;
  }

  for (const line of text.split('\n')) {
    const compact = line.trim();
    if (!compact) continue;

    const ipMatch = compact.match(/(?:\(|\s)(\d{1,3}(?:\.\d{1,3}){3})(?:\)|\s)/);
    const macMatch = compact.match(/([0-9A-Fa-f]{2}(?::[0-9A-Fa-f]{2}){5})/);
    if (!ipMatch || !macMatch) continue;

    const ip = ipMatch[1];
    const mac = normalizeMac(macMatch[1]);
    if (isPrivateIp(ip) && mac) {
      out.set(ip, mac);
    }
  }
  return out;
}

async function queryMacVendor(mac, cache) {
  const cleaned = normalizeMac(mac).replace(/:/g, '');
  if (!cleaned || (cleaned.length !== 17 && cleaned.length !== 12)) {
    return '';
  }
  if (cache.has(cleaned)) {
    return cache.get(cleaned);
  }

  const ouiVendor = inferVendorByOui(cleaned);
  if (ouiVendor) {
    cache.set(cleaned, ouiVendor);
    return ouiVendor;
  }

  const noSep = cleaned.replace(/:/g, '');
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), MAC_LOOKUP_TIMEOUT_MS);
    const res = await fetch(`https://api.macvendors.com/${noSep}`, {
      method: 'GET',
      signal: controller.signal
    });
    clearTimeout(timeout);
    if (!res.ok) {
      cache.set(cleaned, '');
      return '';
    }
    const text = String(await res.text()).trim();
    cache.set(cleaned, text);
    return text;
  } catch (_e) {
    cache.set(cleaned, '');
    return '';
  }
}

async function resolveHostName(ip) {
  try {
    const names = await dns.reverse(ip);
    return (names && names[0]) || '';
  } catch (_e) {
    return '';
  }
}

async function probeImageUrls(ip, openPorts, timeoutMs) {
  const hints = [];
  for (const { proto, port } of openPorts) {
    const testProto = proto === 'https' ? 'https' : 'http';
    for (const pathSuffix of IMAGE_PATH_HINTS) {
      const url = `${testProto}://${ip}:${port}${pathSuffix}?_=${Date.now()}`;
      const useHttps = testProto === 'https';
      const info = await httpProbe(url, timeoutMs, useHttps);
      if (info.ok && info.status >= 200 && info.status < 400) {
        hints.push({ proto: testProto, port, path: pathSuffix, url });
      }
      if (hints.length >= 3) {
        return hints;
      }
    }
  }
  return hints;
}

async function probeFingerprints(ip, openPorts, timeoutMs) {
  const results = [];
  const pathSet = new Set();
  const bodyTokens = new Set();
  const manufacturerHints = new Set();
  const modelHints = new Set();
  const nameHints = new Set();
  const serialHints = new Set();
  let title = '';
  let metaName = '';
  let server = '';
  let ok = false;
  let pathBlob = '';

  for (const { proto, port } of openPorts.slice(0, 2)) {
    const useHttps = proto === 'https';
    let count = 0;
    for (const p of FINGERPRINT_PATHS) {
      if (count >= 7) break;
      count += 1;
      const url = `${proto}://${ip}:${port}${p}`;
      const data = await httpProbe(url, timeoutMs, useHttps);
      if (!data.ok) {
        continue;
      }
      ok = true;
      pathSet.add(p);
      server = server || data.server;
      title = title || data.title;
      metaName = metaName || data.metaName;
      data.bodyTokens.forEach((token) => bodyTokens.add(token));
      if (data.manufacturerHints) {
        data.manufacturerHints.forEach((value) => manufacturerHints.add(value));
      }
      if (data.modelHints) {
        data.modelHints.forEach((value) => modelHints.add(value));
      }
      if (data.nameHints) {
        data.nameHints.forEach((value) => nameHints.add(value));
      }
      if (data.serialHints) {
        data.serialHints.forEach((value) => serialHints.add(value));
      }
      pathBlob += ` ${String(data.path || p || '').toLowerCase()} ${String(data.finalUrl || '').toLowerCase()}`;
      if (data.bodyTokenSet) {
        data.bodyTokenSet.forEach((token) => bodyTokens.add(token));
      }
      results.push({ port, proto, path: p, status: data.status });
    }
  }

  return {
    ok,
    pathSet: new Set(Array.from(pathSet).map((s) => sanitizeSignal(s))),
    bodyTokens: new Set(Array.from(bodyTokens).map((s) => sanitizeSignal(s))),
    title,
    metaName,
    server,
    manufacturerHints: new Set(Array.from(manufacturerHints).map((s) => sanitizeSignal(s))),
    modelHints: new Set(Array.from(modelHints).map((s) => sanitizeSignal(s))),
    deviceNameHints: new Set(Array.from(nameHints).map((s) => sanitizeSignal(s))),
    serialHints: new Set(Array.from(serialHints).map((s) => sanitizeSignal(s))),
    pathBlob: sanitizeSignal(pathBlob),
    details: results
  };
}

async function scanHost(ip, ports, timeoutMs, arpMap, vendorLookupEnabled, vendorCache, dhcpNames = new Map()) {
  const observedAt = new Date().toISOString();
  const openPorts = [];
  for (const port of ports) {
    const proto = port === 443 ? 'https' : 'http';
    const probe = await tcpProbe(ip, port, timeoutMs);
    if (probe.ok) {
      openPorts.push({
        port,
        proto,
        latencyMs: Number.isFinite(probe.latencyMs) ? probe.latencyMs : null
      });
    }
  }
  if (!openPorts.length) {
    return null;
  }

  const fingerprint = await probeFingerprints(ip, openPorts, timeoutMs);
  const imageHints = await probeImageUrls(ip, openPorts, timeoutMs);
  const mac = arpMap.get(ip) || '';
  const dnsName = await resolveHostName(ip);
  const dhcpRecord = dhcpNames.get(ip) || null;
  const dhcpName = dhcpRecord?.name || '';
  const vendorByOui = inferVendorByOui(mac);
  const manufacturerHints = [];
  if (vendorByOui) {
    manufacturerHints.push(vendorByOui);
  }
  if (dhcpName) {
    manufacturerHints.push(dhcpName);
  }
  const pathSet = fingerprint.pathSet.size ? fingerprint.pathSet : new Set();
  const bodyTokens = Array.from(fingerprint.bodyTokens || new Set());
  const vendorInfo = detectVendorBySignals({
    openPorts,
    pathSet,
    bodyTokens,
    headers: [fingerprint.server],
    title: fingerprint.title,
    metaName: fingerprint.metaName,
    server: fingerprint.server,
    manufacturerHints,
    extraNameHints: Array.from(new Set([
      ...(Array.from(fingerprint.deviceNameHints || [])),
      dhcpName
    ]))
  });
  const model = inferModelFromRules(
    vendorInfo,
    pathSet,
    bodyTokens,
    Array.from(fingerprint.modelHints || []),
    Array.from(new Set([
      ...Array.from(fingerprint.deviceNameHints || []),
      dhcpName
    ]))
  );
  const roleSummary = inferRole(openPorts, pathSet, imageHints, fingerprint);
  const traffic = inferTraffic(openPorts, pathSet, imageHints, vendorInfo.vendor);
  const latencyMsValues = openPorts.map((item) => item.latencyMs).filter((item) => Number.isFinite(item));
  const latencyMs = latencyMsValues.length ? Math.round(latencyMsValues.reduce((sum, value) => sum + value, 0) / latencyMsValues.length) : null;
  const onlineTiming = buildOnlineTiming(dhcpRecord, observedAt);

  const manufacturer = vendorLookupEnabled && mac ? await queryMacVendor(mac, vendorCache) : '';
  const manufacturerFinal = manufacturer || vendorByOui || '';

  const deviceName = dnsName
    || dhcpName
    || inferDeviceNameFromSignals({
      title: fingerprint.title,
      metaName: fingerprint.metaName,
      nameHints: fingerprint.deviceNameHints,
      pathSet,
      openSet: new Set(openPorts.map((item) => item.port)),
      manufacturerHints
    })
    || sanitizeSignal((Array.from(pathSet)[0] || '').replace(/[\/]/g, '').trim())
    || '待確認';
  const confidence = calculateConfidence({
    openPorts,
    fingerprints: fingerprint,
    vendor: vendorInfo,
    model,
    imageHints,
    deviceName,
    manufacturer: manufacturerFinal,
    manufacturerHints
  });

  return {
    ip,
    hostname: dnsName || dhcpName || '',
    openPorts,
    imageHints,
    pathSignals: splitUnique(Array.from(pathSet)),
    bodyTokens,
    fingerprinted: fingerprint.ok,
    manufacturer: manufacturerFinal,
    latencyMs,
    mac,
    vendor: vendorInfo.vendor,
    model,
    roleSummary,
    traffic,
    onlineDurationMs: onlineTiming.onlineDurationMs,
    onlineDurationText: onlineTiming.onlineDurationText,
    onlineDurationSource: onlineTiming.onlineDurationSource,
    leaseStart: onlineTiming.leaseStart,
    leaseEnd: onlineTiming.leaseEnd,
    leaseRemainingSec: onlineTiming.leaseRemainingSec,
    leaseRemainingText: onlineTiming.leaseRemainingText,
    dhcpSource: onlineTiming.dhcpSource,
    leaseObservedAt: onlineTiming.leaseObservedAt,
    confidence,
    deviceName
  };
}

function scoreResult(item) {
  return buildSortScore({
    confidence: item.confidence,
    traffic: { rank: item.traffic.rank },
    openPorts: item.openPorts,
    imageHints: item.imageHints,
    vendor: { vendor: item.vendor }
  });
}

function normalizeResults(items) {
  return items.map((item) => ({
    ...item,
    onlineDurationMs: item.onlineDurationMs ?? null,
    onlineDurationText: item.onlineDurationText || ONLINE_DURATION_UNKNOWN,
    onlineDurationSource: item.onlineDurationSource || '',
    leaseStart: item.leaseStart || '',
    leaseEnd: item.leaseEnd || '',
    leaseRemainingSec: Number.isFinite(item.leaseRemainingSec) ? item.leaseRemainingSec : null,
    leaseRemainingText: item.leaseRemainingText || '',
    dhcpSource: item.dhcpSource || '',
    leaseObservedAt: item.leaseObservedAt || '',
    latencyMs: item.latencyMs ?? null,
    score: scoreResult(item),
    openPortText: item.openPorts.map(({ port }) => `HTTP ${port}`).join('、') || 'N/A',
    imageText: item.imageHints.map((h) => `${h.proto.toUpperCase()} ${h.port} ${h.path}`).join('；') || '未命中'
  }));
}

function csvEscape(value) {
  const text = String(value ?? '');
  const escaped = text.replace(/"/g, '""');
  return `"${escaped}"`;
}

function buildCsv(rows) {
  const header = [
    '線上',
    'IP',
    '設備名稱',
    '廠牌',
    '型號',
    '功能/作用',
    '回應Port',
    '連線延遲(ms)',
    'DHCP 開始',
    'DHCP 結束',
    '上線多久',
    '預估流量',
    '流量(下限 Mbps)',
    '流量(上限 Mbps)',
    '影像端點',
    '可信度',
    'MAC',
    'MAC廠牌'
  ];

  const lines = [header.join('\t')];
  for (const row of rows) {
    lines.push([
      '🟢 線上',
      row.ip,
      row.deviceName || '待確認',
      row.vendor,
      row.model,
      row.roleSummary,
      row.openPortText,
      row.latencyMs ?? '',
      row.leaseStart || '',
      row.leaseEnd || '',
      row.onlineDurationText || ONLINE_DURATION_UNKNOWN,
      `${row.traffic.level}（${row.traffic.estimate}）`,
      row.traffic.minMbps ?? '',
      row.traffic.maxMbps ?? '',
      row.imageText,
      `${row.confidence}%`,
      row.mac || '',
      row.manufacturer || ''
    ].map(csvEscape).join('\t'));
  }
  return lines.join('\n');
}

function printSummary(rows, options, elapsedMs) {
  const hostCount = rows.length;
  console.log(`掃描完成：已檢查 ${options.scannedHosts} 台位址，回應 ${hostCount} 台`);
  console.log(`耗時：${(elapsedMs / 1000).toFixed(2)} 秒`);
  console.log('');
  console.log('序號\tIP\t設備名稱\t廠牌\t型號\t回應 Port\t預估流量\t可信度');
  rows.forEach((item, i) => {
    console.log(
      `${i + 1}\t${item.ip}\t${item.deviceName}\t${item.vendor}\t${item.model}\t${item.openPortText}\t${item.traffic.level}\t${item.confidence}%`
    );
  });
}

function writeOutputs(rows, elapsedMs, elapsedRaw, options) {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });

  const payload = {
    generatedAt: new Date().toISOString(),
    elapsedMs,
    elapsedHuman: `${(elapsedRaw / 1000).toFixed(2)} 秒`,
    subnet: options.subnets,
    settings: {
      timeoutMs: options.timeoutMs,
      concurrency: options.concurrency,
      ports: options.ports
    },
    summary: {
      scannedHosts: options.scannedHosts,
      found: rows.length
    },
    devices: rows.map((item) => ({
      ip: item.ip,
      hostname: item.hostname || '',
      deviceName: item.deviceName,
      vendor: item.vendor,
      model: item.model,
      roleSummary: item.roleSummary,
      ports: item.openPorts,
      imageHints: item.imageHints,
      latencyMs: item.latencyMs ?? null,
      onlineDurationMs: item.onlineDurationMs ?? null,
      onlineDurationText: item.onlineDurationText || ONLINE_DURATION_UNKNOWN,
      onlineDurationSource: item.onlineDurationSource || '',
      leaseStart: item.leaseStart || '',
      leaseEnd: item.leaseEnd || '',
      leaseRemainingSec: Number.isFinite(item.leaseRemainingSec) ? item.leaseRemainingSec : null,
      leaseRemainingText: item.leaseRemainingText || '',
      dhcpSource: item.dhcpSource || '',
      leaseObservedAt: item.leaseObservedAt || '',
      traffic: item.traffic,
      confidence: item.confidence,
      score: item.score,
      mac: item.mac || '',
      manufacturer: item.manufacturer || '',
      pathSignals: item.pathSignals,
      bodyTokens: item.bodyTokens,
      fingerprinted: item.fingerprinted
    }))
  };

  const ts = formatTs();
  const jsonPath = path.join(OUTPUT_DIR, `network_inventory_${ts}.json`);
  const csvPath = path.join(OUTPUT_DIR, `network_inventory_${ts}.csv`);
  const latestJson = path.join(OUTPUT_DIR, 'latest.json');
  const latestCsv = path.join(OUTPUT_DIR, 'latest.csv');

  fs.writeFileSync(jsonPath, JSON.stringify(payload, null, 2), 'utf8');
  fs.writeFileSync(csvPath, buildCsv(rows), 'utf8');
  fs.writeFileSync(latestJson, JSON.stringify(payload, null, 2), 'utf8');
  fs.writeFileSync(latestCsv, buildCsv(rows), 'utf8');

  console.log('');
  console.log(`已輸出 JSON：${jsonPath}`);
  console.log(`已輸出 CSV：${csvPath}`);
  console.log(`最新報告：${latestJson}`);
}

async function runScan() {
  const options = parseCliArgs();

  if (options.help) {
    showHelp();
    return;
  }

  const configuredSubnets = options.subnets.length ? options.subnets : detectSubnets().map((i) => i.subnet);
  if (!configuredSubnets.length) {
    console.error('找不到可用的內網位址，請手動提供 --subnet');
    process.exit(1);
  }

  const finalPorts = options.ports && options.ports.length ? options.ports : parsePorts(DEFAULT_PORTS);
  if (!finalPorts.length) {
    console.error('沒有可用的 ports 設定');
    process.exit(1);
  }

  const arpMap = parseArpCache();
  const dhcpNameMap = parseDhcpLeases();
  const vendorCache = new Map();

  const hostSet = new Set();
  const subnetList = [];
  for (const rawSub of configuredSubnets) {
    const subnet = rawSub.includes('/') ? rawSub : `${rawSub}/24`;
    try {
      const hosts = parseSubnetToHosts(subnet);
      subnetList.push({ subnet, hostCount: hosts.length });
      hosts.forEach((ip) => hostSet.add(ip));
    } catch (e) {
      console.error(`跳過子網 ${subnet}：${e.message}`);
    }
  }

  const targets = Array.from(hostSet);
  if (!targets.length) {
    console.error('沒有可掃描位址');
    process.exit(1);
  }

  if (targets.length > MAX_HOST_PER_SCAN) {
    console.error(`位址過多（${targets.length}）已超過安全上限 ${MAX_HOST_PER_SCAN}，請縮小掃描範圍`);
    process.exit(1);
  }

  const concurrency = Math.max(4, Math.min(64, options.concurrency || DEFAULT_CONCURRENCY));
  const scanned = [];
  let checked = 0;
  const start = Date.now();
  const tick = () => {
    const i = checked;
    if (i % 25 === 0 || i === targets.length) {
      process.stdout.write(`\r掃描中 ${i}/${targets.length}（發現 ${scanned.length}）`);
    }
  };

  let index = 0;
  const worker = async () => {
    while (index < targets.length) {
      const i = index;
      const ip = targets[index];
      index += 1;
      checked += 1;
      tick();
      const result = await scanHost(
        ip,
        finalPorts,
        options.timeoutMs,
        arpMap,
        options.lookupVendor,
        vendorCache,
        dhcpNameMap
      );
      if (result) {
        scanned.push(result);
      }
      if (i + 1 === targets.length) {
        tick();
      }
    }
  };
  const workers = Array.from({ length: Math.min(concurrency, targets.length) }, () => worker());
  await Promise.all(workers);

  process.stdout.write('\n');

  const normalized = normalizeResults(scanned).sort((a, b) => b.score - a.score || b.confidence - a.confidence);
  const elapsedMs = Date.now() - start;
  printSummary(normalized, {
    scannedHosts: targets.length
  }, elapsedMs);
  writeOutputs(normalized, `${(elapsedMs / 1000).toFixed(2)} 秒`, elapsedMs, {
    subnets: subnetList,
    timeoutMs: options.timeoutMs,
    concurrency,
    ports: finalPorts,
    scannedHosts: targets.length
  });
}

runScan().catch((err) => {
  console.error('掃描失敗：', err?.message || err);
  process.exit(1);
});
