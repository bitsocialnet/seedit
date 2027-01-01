/**
 * Lets a community's exempt authors (moderators, whitelisted accounts, verified .bso names, holders of a pass it accepts)
 * upload to Forge Images through a connection Forge otherwise refuses: a VPN, proxy, datacenter network or Tor. Without a
 * token, Forge judges an upload by its connection alone. A community running Bitsocial Spam Blocker with a declared
 * exemption policy publishes `<serverUrl>/precheck?precheckExemptions=...` as that challenge's text, and one that accepts
 * passes adds `acceptedPasses=<contract>,...`. The spam blocker checks the author's signed
 * identity against the community's exclusions and grants a single-use token for the exact file, which Forge redeems
 * (spam-blocker README, "Attached files"). Seedit runs no pre-check, so an author who is not exempt uploads without one.
 */

/** Returns the `X-Bitsocial-Upload-Authorization` value for the exact bytes Forge will receive, or undefined to upload without one. */
export type ForgeUploadAuthorizer = (file: File) => Promise<string | undefined>;

const PRECHECK_PATH_SUFFIX = '/precheck';
const CONNECTION_POLICY_FLAGS = ['blockTor', 'blockVpn', 'blockProxy', 'blockDatacenter'];
/** The public list of pass contracts, which the spam blocker reads itself from the community's record. */
const PASS_CONTRACTS = /^0x[0-9a-fA-F]{40}(,0x[0-9a-fA-F]{40})*$/;
const REQUEST_TIMEOUT_MS = 30_000;

/** A spam blocker that can verify an author's exemption, and what its community publishes about them. */
export interface UploadExemptionServer {
  /** The spam blocker's API base. */
  serverUrl: string;
  /** The community declares a version 1 exemption policy. */
  declaresExemptions: boolean;
  /** The community lets the holders of a paid pass post without its check. The spam blocker decides who holds one. */
  acceptsPasses: boolean;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isLocalhost = (hostname: string) => hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';

/** The spam blocker of a challenge that declares an exemption policy or accepts passes, like 5chan's pre-check marker parser. */
const getExemptionServer = (challenge: unknown): UploadExemptionServer | undefined => {
  if (!isRecord(challenge) || challenge.type !== 'url/iframe' || typeof challenge.challenge !== 'string') return undefined;
  let url: URL;
  try {
    url = new URL(challenge.challenge);
  } catch {
    return undefined;
  }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLocalhost(url.hostname))) return undefined;
  if (url.hash || !url.pathname.endsWith(PRECHECK_PATH_SUFFIX)) return undefined;
  for (const [name, value] of url.searchParams) {
    if (name === 'precheckExemptions' || (name === 'acceptedPasses' && PASS_CONTRACTS.test(value))) continue;
    if (!CONNECTION_POLICY_FLAGS.includes(name) || (value !== 'true' && value !== 'false')) return undefined;
  }
  if ([...CONNECTION_POLICY_FLAGS, 'precheckExemptions', 'acceptedPasses'].some((name) => url.searchParams.getAll(name).length > 1)) return undefined;
  const declaresExemptions = url.searchParams.has('precheckExemptions');
  const acceptsPasses = url.searchParams.has('acceptedPasses');
  if (!declaresExemptions && !acceptsPasses) return undefined;
  try {
    const policy: unknown = JSON.parse(url.searchParams.get('precheckExemptions') ?? 'null');
    if (declaresExemptions && (!isRecord(policy) || policy.version !== 1 || !Array.isArray(policy.rules) || policy.rules.length === 0)) return undefined;
  } catch {
    return undefined;
  }
  return { serverUrl: `${url.origin}${url.pathname.slice(0, -PRECHECK_PATH_SUFFIX.length)}`, declaresExemptions, acceptsPasses };
};

/**
 * The spam blocker that can verify an author's exemption in a community, from the community's published challenges. One
 * request asks it about all of its challenges there, so what any of them publishes counts.
 */
export const getUploadExemptionServer = (challenges: unknown): UploadExemptionServer | undefined => {
  const servers = Array.isArray(challenges) ? challenges.flatMap((challenge) => getExemptionServer(challenge) ?? []) : [];
  const server = servers.find(({ declaresExemptions }) => declaresExemptions) ?? servers[0];
  return server && { ...server, acceptsPasses: servers.some(({ serverUrl, acceptsPasses }) => acceptsPasses && serverUrl === server.serverUrl) };
};

/**
 * The WebView's own fetch, which Capacitor saves before CapacitorHttp patches it. The patched one sends a POST through the
 * native bridge, which decodes a binary body as UTF-8 text (corrupting the signed CBOR) and ignores the abort signal.
 * The spam blocker answers CORS for any origin.
 */
const webFetch: typeof fetch = (input, init) => {
  const saved = (globalThis as { CapacitorWebFetch?: typeof fetch }).CapacitorWebFetch;
  return saved ? saved.call(globalThis, input, init) : fetch(input, init);
};

const postSignedRequest = async (url: string, body: Uint8Array<ArrayBuffer>): Promise<{ ok: boolean; status: number; body: unknown }> => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await webFetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/cbor' },
      body,
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal: controller.signal,
    });
    return { ok: response.ok, status: response.status, body: await response.json().catch(() => undefined) };
  } finally {
    clearTimeout(timeout);
  }
};

const toBase64Url = (value: string) => btoa(value).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export const createForgeUploadAuthorizer =
  ({
    serverUrl,
    communityAddress,
    authorAddress,
    authorName,
    wallets,
    privateKey,
  }: {
    serverUrl: string;
    communityAddress: string;
    /** The signer's address: the spam blocker checks it against the request's signing key. */
    authorAddress: string;
    /** A claimed .bso name, which the spam blocker resolves before it counts. */
    authorName?: string;
    /** The post's `author.wallets`, only for a community that accepts passes: an older spam blocker refuses the field. */
    wallets?: Record<string, unknown>;
    privateKey: string;
  }): ForgeUploadAuthorizer =>
  async (file) => {
    let signing: typeof import('./forge-upload-signature') | undefined;
    let exempt = false;
    try {
      // Loaded on the first upload to such a community, so the signing code stays out of the startup bundle.
      signing = await import('./forge-upload-signature');
      const { ok, body } = await postSignedRequest(
        `${serverUrl}/precheck/exemption`,
        signing.createSignedExemptionRequest({ privateKey, communityAddress, authorAddress, authorName, wallets }),
      );
      exempt = ok && isRecord(body) && body.exempt === true;
    } catch (error) {
      // Forge then judges the upload by its connection, as it does for every author who is not exempt.
      console.warn('Could not check the upload exemption', error);
    }
    if (!exempt || !signing) return undefined;

    let refusal: string | undefined;
    try {
      const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer()));
      const upload = {
        sha256: Array.from(hash, (byte) => byte.toString(16).padStart(2, '0')).join(''),
        byteLength: file.size,
        mimeType: file.type || 'application/octet-stream',
      };
      const { ok, status, body } = await postSignedRequest(
        `${serverUrl}/upload/authorize`,
        signing.createSignedUploadAuthorizationRequest({ privateKey, communityAddress, authorAddress, authorName, wallets, upload }),
      );
      if (ok && isRecord(body) && typeof body.token === 'string') return toBase64Url(JSON.stringify({ token: body.token, ...upload }));
      // Only a refusal of this author's connection fails the upload. Anything else (a limit, an outage, a request the
      // server rejects) leaves Forge to judge it by its connection, which lets an unrestricted one through.
      if (status === 403 && isRecord(body) && body.allowed === false && typeof body.message === 'string' && body.message.trim()) refusal = body.message;
      else console.warn(`Could not authorize the upload (${status})`, body);
    } catch (error) {
      console.warn('Could not authorize the upload', error);
    }
    if (refusal) throw new Error(refusal);
    return undefined;
  };
