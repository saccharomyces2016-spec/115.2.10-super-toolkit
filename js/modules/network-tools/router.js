export const NETWORK_ROUTES = {
  locator: {
    id: 'xiaomi-locator',
    mode: 'locator',
    title: '📶 設備盤點 / 小蜜/掃地機器人定位',
    description: '輸入你家 Wi‑Fi 子網，幫你抓出設備 IP，並嘗試抓可用的影像端點。'
  },
  inventory: {
    id: 'network-inventory',
    mode: 'inventory',
    title: '📶 線上設備盤點',
    description: '掃描指定網段，列出線上設備、回應埠、設備名稱、廠牌與型號，並推估用途與流量。'
  }
};

export function resolveNetworkRoute(tool) {
  return tool === 'network-inventory' ? 'inventory' : 'locator';
}

export function getNetworkPageConfig(tool) {
  return NETWORK_ROUTES[resolveNetworkRoute(tool)] || NETWORK_ROUTES.locator;
}
