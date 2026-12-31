import { afterEach, describe, expect, it, vi } from 'vitest';
import { activeFlairs, getPostFlairOptions, offeredAuthorFlairs, withPublicationFlairs } from './publication-flairs';

const badge = { text: 'helper', textColor: 'red' };
const community = { address: 'music.bso', publicKey: 'key', features: { authorFlairs: true }, flairs: { author: [badge] } };
const account = { 'seeditAuthorFlair:key': badge };
const post = { title: 'Track', communityAddress: community.address };

describe('community author flair', () => {
  afterEach(() => vi.restoreAllMocks());

  it('only offers unexpired choices from enabled communities with a public key', () => {
    expect(offeredAuthorFlairs({ ...community, publicKey: '' })).toEqual([]);
    expect(offeredAuthorFlairs({ ...community, features: {} })).toEqual([]);
    expect(
      activeFlairs([null, 'bad', { text: '  ' }, { text: 'bad', expiresAt: 'tomorrow' }, { text: 'old', expiresAt: 1 }, badge, { ...badge, role: 'owner' }]),
    ).toEqual([badge]);
  });

  it.each([
    { accountName: 'another' },
    { signer: {} },
    { author: { displayName: 'Explicit' } },
    { validatePreparedComment: () => true },
    { publishAttemptId: 'retry' },
    { pseudonymityMode: true },
  ])('keeps existing publication options and retry identities intact (%o)', (extra) => {
    const draft = { ...post, ...extra };
    expect(withPublicationFlairs(draft, account, community)).toBe(draft);
  });

  it('does not reassign the choice to another key, similarly named flair, or account', () => {
    expect(withPublicationFlairs(post, account, { ...community, publicKey: 'replacement' })).toBe(post);
    expect(withPublicationFlairs(post, account, { ...community, flairs: { author: [{ text: badge.text }] } })).toBe(post);
    expect(withPublicationFlairs(post, {}, community)).toBe(post);
  });

  it('does not carry a public profile choice into a community that switched to pseudonyms', () => {
    const pseudonymous = { ...community, features: { ...community.features, pseudonymityMode: 'per-reply' } };
    expect(offeredAuthorFlairs(pseudonymous)).toEqual([]);
    expect(withPublicationFlairs(post, account, pseudonymous)).toBe(post);
  });

  it('checks expiry and the resolved community once more before signing', () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1000);
    const expiring = { ...badge, expiresAt: 2 };
    const prepare = () => withPublicationFlairs(post, { 'seeditAuthorFlair:key': expiring }, { ...community, flairs: { author: [expiring] } });
    const options = prepare();
    expect(options.author).toEqual({ flairs: [expiring] });
    expect(options.validatePreparedComment({}, 'key')).toBe(true);
    expect(options.validatePreparedComment({}, 'replacement')).toBe(false);
    now.mockReturnValue(2000);
    expect(options.validatePreparedComment({}, 'key')).toBe(false);
    expect(prepare()).toBe(post);
  });
});

describe('community post flairs', () => {
  afterEach(() => vi.restoreAllMocks());

  it('only offers labels listed for posts and enabled for the current community', () => {
    const options = { ...community, features: { postFlairs: true } };
    expect(getPostFlairOptions(post.communityAddress, options)).toBeUndefined();
    const postList = { ...options, flairs: { post: [badge] } };
    expect(getPostFlairOptions(post.communityAddress, { ...postList, features: {} })).toBeUndefined();
    expect(getPostFlairOptions('other.bso', postList)).toBeUndefined();
    expect(getPostFlairOptions(post.communityAddress, postList)).toMatchObject({ choices: [badge], selected: [], required: false });
  });

  it('does not send post labels on replies, override retries or approve an expired label', () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1000);
    const expiring = { text: 'news', expiresAt: 2 };
    const current = { ...community, features: { postFlairs: true }, flairs: { post: [expiring] } };
    const options = getPostFlairOptions(post.communityAddress, current, { publicKey: 'key', selected: [expiring] });
    const prepared = withPublicationFlairs(post, account, current, options);
    expect(prepared.flairs).toEqual([expiring]);
    expect(prepared.author).toBeUndefined();
    expect(prepared.validatePreparedComment({}, 'key')).toBe(true);
    const reply = { ...post, parentCid: 'parent' };
    expect(withPublicationFlairs(reply, account, current, options)).toBe(reply);
    const retry = { ...post, flairs: [badge] };
    expect(withPublicationFlairs(retry, account, current, options)).toBe(retry);
    now.mockReturnValue(2000);
    expect(prepared.validatePreparedComment({}, 'key')).toBe(false);
  });
});
