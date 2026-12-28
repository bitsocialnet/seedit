import { afterEach, describe, expect, it, vi } from 'vitest';
import { activeAuthorFlairs, offeredAuthorFlairs, withAuthorFlair } from './author-flair';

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
      activeAuthorFlairs([null, 'bad', { text: '  ' }, { text: 'bad', expiresAt: 'tomorrow' }, { text: 'old', expiresAt: 1 }, badge, { ...badge, role: 'owner' }]),
    ).toEqual([badge]);
  });

  it.each([{ signer: {} }, { author: { displayName: 'Explicit' } }, { validatePreparedComment: () => true }, { publishAttemptId: 'retry' }, { pseudonymityMode: true }])(
    'keeps existing publication options and retry identities intact (%o)',
    (extra) => {
      const draft = { ...post, ...extra };
      expect(withAuthorFlair(draft, account, community)).toBe(draft);
    },
  );

  it('does not reassign the choice to another key, similarly named flair, or account', () => {
    expect(withAuthorFlair(post, account, { ...community, publicKey: 'replacement' })).toBe(post);
    expect(withAuthorFlair(post, account, { ...community, flairs: { author: [{ text: badge.text }] } })).toBe(post);
    expect(withAuthorFlair(post, {}, community)).toBe(post);
  });

  it('does not carry a public profile choice into a community that switched to pseudonyms', () => {
    const pseudonymous = { ...community, features: { ...community.features, pseudonymityMode: 'per-reply' } };
    expect(offeredAuthorFlairs(pseudonymous)).toEqual([]);
    expect(withAuthorFlair(post, account, pseudonymous)).toBe(post);
  });

  it('checks expiry and the resolved community once more before signing', () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1000);
    const expiring = { ...badge, expiresAt: 2 };
    const prepare = () => withAuthorFlair(post, { 'seeditAuthorFlair:key': expiring }, { ...community, flairs: { author: [expiring] } });
    const options = prepare();
    expect(options.author).toEqual({ flairs: [expiring] });
    expect(options.validatePreparedComment({}, 'key')).toBe(true);
    expect(options.validatePreparedComment({}, 'replacement')).toBe(false);
    now.mockReturnValue(2000);
    expect(options.validatePreparedComment({}, 'key')).toBe(false);
    expect(prepare()).toBe(post);
  });
});
