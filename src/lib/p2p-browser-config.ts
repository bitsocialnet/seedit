import { DEFAULT_HTTP_ROUTER_URLS, DEFAULT_IPFS_GATEWAY_URLS, DEFAULT_PUBSUB_URLS } from './provider-defaults';

export const PURE_P2P_BROWSER_SETTING_KEY = 'seedit:pure-p2p-browser-enabled';
export const BROWSER_PURE_P2P_DEFAULT_ENABLED = true;

export const getBrowserPureP2PPkcOptions = () => ({
  libp2pJsClientsOptions: [{ key: 'libp2pjs' }],
  ipfsGatewayUrls: undefined,
  kuboRpcClientsOptions: undefined,
  pubsubHttpClientsOptions: undefined,
  pubsubKuboRpcClientsOptions: undefined as string[] | undefined,
  httpRoutersOptions: [...DEFAULT_HTTP_ROUTER_URLS],
});

export const getBrowserGatewayPkcOptions = () => ({
  ipfsGatewayUrls: [...DEFAULT_IPFS_GATEWAY_URLS],
  kuboRpcClientsOptions: undefined,
  libp2pJsClientsOptions: undefined,
  pubsubHttpClientsOptions: undefined,
  pubsubKuboRpcClientsOptions: [...DEFAULT_PUBSUB_URLS],
  httpRoutersOptions: [...DEFAULT_HTTP_ROUTER_URLS],
});

type P2PBrowserConfigWindow = {
  location?: Pick<Location, 'hostname'>;
  defaultPkcOptions?: Record<string, unknown>;
  electronApi?: { isElectron?: boolean };
  isElectron?: boolean;
  localStorage?: Pick<Storage, 'getItem' | 'removeItem' | 'setItem'>;
};

export const getPureP2PBrowserPreference = (targetWindow: P2PBrowserConfigWindow = window) => {
  try {
    const storedValue = targetWindow.localStorage?.getItem(PURE_P2P_BROWSER_SETTING_KEY);
    if (storedValue === 'true') return true;
    if (storedValue === 'false') return false;
  } catch {
    return undefined;
  }

  return undefined;
};

export const setPureP2PBrowserPreference = (enabled: boolean, targetWindow: P2PBrowserConfigWindow = window) => {
  try {
    if (!targetWindow.localStorage) return false;
    targetWindow.localStorage.setItem(PURE_P2P_BROWSER_SETTING_KEY, String(enabled));
    return true;
  } catch {
    return false;
  }
};

// Puts back a value read with getPureP2PBrowserPreference, removing the key when none was stored.
export const restorePureP2PBrowserPreference = (preference: boolean | undefined, targetWindow: P2PBrowserConfigWindow = window) => {
  if (preference !== undefined) {
    setPureP2PBrowserPreference(preference, targetWindow);
    return;
  }
  try {
    targetWindow.localStorage?.removeItem(PURE_P2P_BROWSER_SETTING_KEY);
  } catch {
    return;
  }
};

export const isElectronRuntime = (targetWindow: P2PBrowserConfigWindow = window) => targetWindow.electronApi?.isElectron === true || targetWindow.isElectron === true;

export const canUsePureP2PBrowser = (targetWindow: P2PBrowserConfigWindow = window) => !isElectronRuntime(targetWindow);

export const shouldUsePureP2PBrowser = (targetWindow: P2PBrowserConfigWindow = window) => {
  if (!canUsePureP2PBrowser(targetWindow)) return false;

  const preference = getPureP2PBrowserPreference(targetWindow);
  if (preference !== undefined) return preference;

  return BROWSER_PURE_P2P_DEFAULT_ENABLED;
};

export const configureP2PBrowserPkcOptions = (targetWindow: P2PBrowserConfigWindow = window) => {
  if (!canUsePureP2PBrowser(targetWindow)) return false;

  const pure = shouldUsePureP2PBrowser(targetWindow);
  targetWindow.defaultPkcOptions = {
    ...targetWindow.defaultPkcOptions,
    ...(pure ? getBrowserPureP2PPkcOptions() : getBrowserGatewayPkcOptions()),
  };
  return pure;
};
