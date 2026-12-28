import { describe, expect, it } from 'vitest';
import { getPostLinkError, getPostLinkRequirements } from './post-link-utils';

describe('post link requirements', () => {
  it('lets the community decide when features are unknown and ignores invalid flags', () => {
    expect(getPostLinkError(undefined, getPostLinkRequirements(undefined))).toBeUndefined();
    expect(getPostLinkError(undefined, getPostLinkRequirements({ requirePostLink: 'false' }))).toBeUndefined();
    expect(getPostLinkError(undefined, getPostLinkRequirements({ requirePostLinkIsMedia: 1 }))).toBeUndefined();
  });

  it('accepts a secure webpage for the link-only rule and rejects incomplete or insecure links', () => {
    const requirements = getPostLinkRequirements({ requirePostLink: true });
    expect(getPostLinkError('https://example.com/article', requirements)).toBeUndefined();
    expect(getPostLinkError('https://', requirements)).toBe('post_requires_link');
    expect(getPostLinkError('http://example.com/article', requirements)).toBe('post_requires_link');
  });

  it.each(['image.png', 'movie.MP4?autoplay=1', 'music.mp3#start'])('accepts a direct media link to %s', (file) => {
    const requirements = getPostLinkRequirements({ requirePostLinkIsMedia: true });
    expect(requirements.requirePostLink).toBe(true);
    expect(getPostLinkError(`https://example.com/${file}`, requirements)).toBeUndefined();
  });

  it.each(['http://example.com/example.jpg', 'https://example.com/?image=photo.jpg', 'https://example.com/post'])('rejects %s when media is required', (link) => {
    expect(getPostLinkError(link, { requirePostLinkIsMedia: true })).toBe('post_requires_media');
  });
});
