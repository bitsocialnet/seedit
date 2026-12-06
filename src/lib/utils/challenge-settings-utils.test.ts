import { describe, expect, it } from 'vitest';
import {
  getChallengesOptions,
  getDefaultChallengeName,
  getExcludeAddresses,
  removeChallengeAt,
  setExcludeAddresses,
  setExcludeNumber,
  toggleExcludeChallenge,
  toggleExcludePublicationType,
  toggleExcludeRole,
} from './challenge-settings-utils';

describe('challenge exclude edits', () => {
  it('splits addresses into names and public keys the way pkc-js does, dropping empty lists', () => {
    const exclude = setExcludeAddresses({ rateLimit: 2 }, ' alice.bso, 12D3KooWKey ,, bob.bso');
    expect(exclude).toEqual({ rateLimit: 2, names: ['alice.bso', 'bob.bso'], publicKeys: ['12D3KooWKey'] });
    expect(getExcludeAddresses(exclude)).toEqual(['alice.bso', 'bob.bso', '12D3KooWKey']);
    expect(setExcludeAddresses(exclude, 'carol.bso')).toEqual({ rateLimit: 2, names: ['carol.bso'] });
    expect(setExcludeAddresses(exclude, '')).toEqual({ rateLimit: 2 });
  });

  it('writes roles, never the removed role field, and removes the list once empty', () => {
    const withModerator = toggleExcludeRole({}, 'moderator');
    expect(withModerator).toEqual({ roles: ['moderator'] });
    expect(toggleExcludeRole(withModerator, 'admin')).toEqual({ roles: ['moderator', 'admin'] });
    expect(toggleExcludeRole(withModerator, 'moderator')).toEqual({});
  });

  it('keeps publication types under publicationType as true values, and removes the object once empty', () => {
    const posts = toggleExcludePublicationType({}, 'post');
    expect(posts).toEqual({ publicationType: { post: true } });
    expect(toggleExcludePublicationType(posts, 'reply')).toEqual({ publicationType: { post: true, reply: true } });
    expect(toggleExcludePublicationType(posts, 'post')).toEqual({});
  });

  it('removes a number field that is cleared', () => {
    expect(setExcludeNumber({ postScore: 5, replyScore: 1 }, 'postScore', undefined)).toEqual({ replyScore: 1 });
    expect(setExcludeNumber({}, 'rateLimit', 0)).toEqual({ rateLimit: 0 });
  });

  it('keeps challenge references sorted and removes the list once empty', () => {
    const exclude = toggleExcludeChallenge(toggleExcludeChallenge({}, 2), 0);
    expect(exclude).toEqual({ challenges: [0, 2] });
    expect(toggleExcludeChallenge(toggleExcludeChallenge(exclude, 0), 2)).toEqual({});
  });
});

describe('removeChallengeAt', () => {
  it('drops references to the removed challenge and shifts later ones down', () => {
    const challenges = [
      { name: 'a', exclude: [{ challenges: [1] }, { challenges: [2] }, { roles: ['owner'] }] },
      { name: 'b', exclude: [{ challenges: [0, 2] }] },
      { name: 'c' },
    ];
    expect(removeChallengeAt(challenges, 1)).toEqual([{ name: 'a', exclude: [{}, { challenges: [1] }, { roles: ['owner'] }] }, { name: 'c' }]);
  });
});

describe('challenges a node offers', () => {
  it('starts a new challenge as the default where offered, then Spam Blocker, then the first offered', () => {
    expect(getDefaultChallengeName({ question: {}, 'captcha-canvas-v3': {} })).toBe('captcha-canvas-v3');
    expect(getDefaultChallengeName({ fail: {}, '@bitsocial/spam-blocker-challenge': {} })).toBe('@bitsocial/spam-blocker-challenge');
    expect(getDefaultChallengeName({ question: {}, fail: {} })).toBe('question');
    expect(getDefaultChallengeName(undefined)).toBe('captcha-canvas-v3');
  });

  it("maps each challenge to its options' defaults", () => {
    expect(getChallengesOptions({ question: { optionInputs: [{ option: 'answer' }, { option: 'question', default: 'Why?' }] }, spam: {} })).toEqual({
      question: { answer: '', question: 'Why?' },
      spam: {},
    });
  });
});
