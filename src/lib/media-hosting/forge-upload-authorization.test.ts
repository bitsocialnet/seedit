import { ed25519 } from '@noble/curves/ed25519.js';
import * as cborg from 'cborg';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createForgeUploadAuthorizer, getUploadExemptionServer } from './forge-upload-authorization';

const SERVER = 'https://spamblocker.bitsocial.net/api/v1';
const POLICY = JSON.stringify({
  version: 1,
  rules: [{ challengeIndex: 1, type: 'whitelist', urls: ['https://raw.githubusercontent.com/o/r/refs/heads/master/w.json'] }],
});
const marker = (query: string) => ({ type: 'url/iframe', challenge: `${SERVER}/precheck${query}` });

describe('getUploadExemptionServer', () => {
  it('returns the API base of a spam blocker that declares an exemption policy', () => {
    const challenges = [{ type: 'text/math' }, marker(`?blockVpn=true&blockTor=true&precheckExemptions=${encodeURIComponent(POLICY)}`)];

    expect(getUploadExemptionServer(challenges)).toEqual({ serverUrl: SERVER, declaresExemptions: true, acceptsPasses: false });
  });

  it.each([
    ['no exemption policy', marker('?blockVpn=true')],
    ['an empty rule list', marker(`?precheckExemptions=${encodeURIComponent(JSON.stringify({ version: 1, rules: [] }))}`)],
    ['an unknown policy version', marker(`?precheckExemptions=${encodeURIComponent(JSON.stringify({ version: 2, rules: [{}] }))}`)],
    ['an empty list of passes', marker('?acceptedPasses=')],
    ['a malformed list of passes', marker(`?acceptedPasses=0x${'a'.repeat(40)},pass`)],
    ['two lists of passes', marker(`?acceptedPasses=0x${'a'.repeat(40)}&acceptedPasses=0x${'a'.repeat(40)}`)],
    ['an unknown parameter', marker(`?foo=1&precheckExemptions=${encodeURIComponent(POLICY)}`)],
    ['a duplicated policy', marker(`?precheckExemptions=${encodeURIComponent(POLICY)}&precheckExemptions=${encodeURIComponent(POLICY)}`)],
    ['a fragment', marker(`?precheckExemptions=${encodeURIComponent(POLICY)}#x`)],
    ['plain http to a remote host', { type: 'url/iframe', challenge: `http://example.com/api/v1/precheck?precheckExemptions=${encodeURIComponent(POLICY)}` }],
    ['a path that is not a pre-check marker', { type: 'url/iframe', challenge: `${SERVER}/iframe?precheckExemptions=${encodeURIComponent(POLICY)}` }],
  ])('ignores a challenge with %s', (_case, challenge) => {
    expect(getUploadExemptionServer([challenge])).toBeUndefined();
  });

  it('reads which communities accept a paid pass', () => {
    const passes = `acceptedPasses=0x${'aB'.repeat(20)},0x${'1'.repeat(40)}`;
    expect(getUploadExemptionServer([marker(`?blockTor=true&${passes}`)])).toEqual({ serverUrl: SERVER, declaresExemptions: false, acceptsPasses: true });
    expect(getUploadExemptionServer([marker(`?precheckExemptions=${encodeURIComponent(POLICY)}&${passes}`)])).toEqual({
      serverUrl: SERVER,
      declaresExemptions: true,
      acceptsPasses: true,
    });
  });

  it('reads every challenge of the spam blocker, and prefers one that declares an exemption policy', () => {
    const passes = marker(`?acceptedPasses=0x${'a'.repeat(40)}`);
    const policy = marker(`?precheckExemptions=${encodeURIComponent(POLICY)}`);
    const both = { serverUrl: SERVER, declaresExemptions: true, acceptsPasses: true };
    expect(getUploadExemptionServer([passes, policy])).toEqual(both);
    expect(getUploadExemptionServer([policy, passes])).toEqual(both);
    const elsewhere = { ...passes, challenge: passes.challenge.replace(SERVER, 'https://other.example/api/v1') };
    expect(getUploadExemptionServer([elsewhere, policy])).toEqual({ ...both, acceptsPasses: false });
  });

  it('ignores challenges that are not a list', () => {
    expect(getUploadExemptionServer(undefined)).toBeUndefined();
  });
});

describe('createForgeUploadAuthorizer', () => {
  const secretKey = ed25519.utils.randomSecretKey();
  const privateKey = btoa(String.fromCharCode(...secretKey));
  const options = { serverUrl: SERVER, communityAddress: 'music.bso', authorAddress: '12D3KooWAuthor', authorName: 'alice.bso', privateKey };
  const file = new File(['image bytes'], 'photo.png', { type: 'image/png' });
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const requestBody = (fetchMock: ReturnType<typeof vi.fn>, call: number) =>
    cborg.decode(fetchMock.mock.calls[call][1].body as Uint8Array) as Record<string, unknown> & {
      signature: { signature: Uint8Array; publicKey: Uint8Array; type: string; signedPropertyNames: string[] };
    };
  // How the spam blocker checks a request (spam-blocker-server src/security/request-signature.ts).
  const verifies = (body: ReturnType<typeof requestBody>) => {
    const signed = Object.fromEntries(body.signature.signedPropertyNames.map((key) => [key, body[key]]));
    return ed25519.verify(body.signature.signature, Uint8Array.from(cborg.encode(signed)), body.signature.publicKey);
  };

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('asks nothing more and returns no authorization for an author the community does not exempt', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json(200, { exempt: false }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(createForgeUploadAuthorizer(options)(file)).resolves.toBeUndefined();

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls[0][0]).toBe(`${SERVER}/precheck/exemption`);
    const body = requestBody(fetchMock, 0);
    expect(verifies(body)).toBe(true);
    expect(Object.keys(body).sort()).toEqual(['communityAddress', 'publication', 'sessionId', 'signature', 'timestamp']);
    expect(body.signature.signedPropertyNames).toEqual(['sessionId', 'communityAddress', 'publication', 'timestamp']);
    expect(body.sessionId).toMatch(/^precheck-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(body.publication).toEqual({ author: { address: '12D3KooWAuthor', name: 'alice.bso' }, timestamp: body.timestamp });
  });

  it('uploads without authorization when the exemption check is unavailable', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    await expect(createForgeUploadAuthorizer(options)(file)).resolves.toBeUndefined();
  });

  it('gets a token bound to the exact file for an exempt author', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(json(200, { exempt: true }))
      .mockResolvedValueOnce(json(200, { token: 'single-use-token', expiresAt: 1 }));
    vi.stubGlobal('fetch', fetchMock);

    const authorization = await createForgeUploadAuthorizer(options)(file);

    expect(fetchMock.mock.calls[1][0]).toBe(`${SERVER}/upload/authorize`);
    const body = requestBody(fetchMock, 1);
    expect(verifies(body)).toBe(true);
    // The server's request schema is strict and needs every field signed.
    expect(Object.keys(body).sort()).toEqual(['authorAddress', 'authorName', 'communityAddress', 'nonce', 'signature', 'timestamp', 'upload']);
    expect(body.signature.signedPropertyNames.sort()).toEqual(['authorAddress', 'authorName', 'communityAddress', 'nonce', 'timestamp', 'upload']);
    const sha256 = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer())), (byte) => byte.toString(16).padStart(2, '0')).join('');
    const upload = { sha256, byteLength: file.size, mimeType: 'image/png' };
    expect(body.upload).toEqual(upload);
    // Forge reads the header as base64url JSON of the token and the file it was granted for.
    expect(authorization).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(JSON.parse(atob(authorization!.replace(/-/g, '+').replace(/_/g, '/')))).toEqual({ token: 'single-use-token', ...upload });
  });

  it('leaves out an author name the account does not have', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(json(200, { exempt: true }))
      .mockResolvedValueOnce(json(200, { token: 'single-use-token' }));
    vi.stubGlobal('fetch', fetchMock);

    await createForgeUploadAuthorizer({ ...options, authorName: undefined })(file);

    expect(requestBody(fetchMock, 0).publication).toEqual({ author: { address: '12D3KooWAuthor' }, timestamp: expect.any(Number) });
    expect(requestBody(fetchMock, 1)).not.toHaveProperty('authorName');
    expect(verifies(requestBody(fetchMock, 1))).toBe(true);
  });

  it('signs the wallet that can hold a pass into both requests', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(json(200, { exempt: true }))
      .mockResolvedValueOnce(json(200, { token: 'single-use-token' }));
    vi.stubGlobal('fetch', fetchMock);
    const wallets = { eth: { address: '0xabc', timestamp: 1, signature: { signature: '0xsig', type: 'eip191' } } };

    await createForgeUploadAuthorizer({ ...options, wallets })(file);

    expect(requestBody(fetchMock, 0).publication).toMatchObject({ author: { wallets } });
    expect(requestBody(fetchMock, 1).wallets).toEqual(wallets);
    expect(requestBody(fetchMock, 1).signature.signedPropertyNames).toContain('wallets');
    expect(verifies(requestBody(fetchMock, 0))).toBe(true);
    expect(verifies(requestBody(fetchMock, 1))).toBe(true);
  });

  it("fails with the spam blocker's reason when it refuses the upload", async () => {
    const message = 'Your connection was detected as Tor. Forge restricts uploads through this connection type.';
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(json(200, { exempt: true }))
        .mockResolvedValueOnce(json(403, { allowed: false, code: 'tor_blocked', message })),
    );

    await expect(createForgeUploadAuthorizer(options)(file)).rejects.toThrow(message);
  });

  it("sends through the WebView's own fetch under CapacitorHttp, whose patched fetch would send the CBOR as text", async () => {
    const patchedFetch = vi.fn();
    const webFetch = vi
      .fn()
      .mockResolvedValueOnce(json(200, { exempt: true }))
      .mockResolvedValueOnce(json(200, { token: 'single-use-token' }));
    vi.stubGlobal('fetch', patchedFetch);
    vi.stubGlobal('CapacitorWebFetch', webFetch);

    await expect(createForgeUploadAuthorizer(options)(file)).resolves.toBeTypeOf('string');

    expect(patchedFetch).not.toHaveBeenCalled();
    expect(webFetch).toHaveBeenCalledTimes(2);
    expect(webFetch.mock.calls[0][1].body).toBeInstanceOf(Uint8Array);
    expect(webFetch.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
    expect(verifies(requestBody(webFetch, 1))).toBe(true);
  });

  it('uploads without authorization when the signing code cannot load', async () => {
    vi.resetModules();
    vi.doMock('./forge-upload-signature', () => {
      throw new Error('Failed to fetch dynamically imported module');
    });
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const { createForgeUploadAuthorizer: createWithMissingChunk } = await import('./forge-upload-authorization');

      await expect(createWithMissingChunk(options)(file)).resolves.toBeUndefined();
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      vi.doUnmock('./forge-upload-signature');
      vi.resetModules();
    }
  });

  it.each([
    ['the spam blocker cannot be reached', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['it is down', () => Promise.resolve(json(503, { allowed: false, code: 'unavailable', message: 'Upload authorization is unavailable' }))],
    ['it is rate-limited', () => Promise.resolve(json(429, { allowed: false, code: 'rate_limited', message: 'Upload authorization limit reached.' }))],
    ['it asks for a pre-check', () => Promise.resolve(json(409, { allowed: false, code: 'precheck_required', message: "Complete this community's pre-check." }))],
    ['it answers without a token', () => Promise.resolve(json(200, {}))],
  ])('uploads without authorization when %s', async (_case, authorizeResponse) => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(json(200, { exempt: true }))
        .mockImplementationOnce(authorizeResponse),
    );
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    await expect(createForgeUploadAuthorizer(options)(file)).resolves.toBeUndefined();
  });
});
