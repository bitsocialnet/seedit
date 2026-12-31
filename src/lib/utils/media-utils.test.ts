import { describe, expect, it, vi } from 'vitest';
import {
  getCommentGalleryMediaInfos,
  getCommentMediaInfo,
  getCoverMediaInfo,
  getGalleryItemFromUrl,
  getLinkMediaInfo,
  getMaxPostGalleryItems,
  MAX_GALLERY_ITEMS,
} from './media-utils';

// The thumbnail cache opens browser storage at import time.
vi.mock('@bitsocial/bitsocial-react-hooks/dist/lib/localforage-lru/index.js', () => ({
  default: { createInstance: () => ({ getItem: vi.fn(), setItem: vi.fn() }) },
}));

describe('getLinkMediaInfo', () => {
  it.each([
    ['https://example.com/photo.JPG', 'image'],
    ['https://example.com/a.b/photo.webp?size=large', 'image'],
    ['https://example.com/anim.gif', 'gif'],
    ['https://example.com/clip.mp4', 'video'],
    ['https://example.com/song.mp3', 'audio'],
    ['https://example.com/paper.pdf', 'webpage'],
    ['https://example.com/paper.PDF?download=1', 'webpage'],
    ['https://example.com/article.html', 'webpage'],
    ['https://example.com/gif', 'webpage'],
    ['https://example.com/archive.tar.gz', 'webpage'],
  ])('classifies %s as %s', (link, type) => {
    expect(getLinkMediaInfo(link)?.type).toBe(type);
  });

  it('keeps the most recently used URL in a bounded cache', () => {
    const url = (n: number) => 'https://example.com/image-' + n + '.jpg';
    const first = getLinkMediaInfo(url(0));
    const second = getLinkMediaInfo(url(1));
    for (let i = 2; i < 1000; i++) getLinkMediaInfo(url(i));
    expect(getLinkMediaInfo(url(0))).toBe(first);
    getLinkMediaInfo(url(1000));
    expect(getLinkMediaInfo(url(0))).toBe(first);
    expect(getLinkMediaInfo(url(1))).not.toBe(second);
  });
});

describe('getCommentMediaInfo', () => {
  const link = 'https://example.com/asset';

  it('keeps links with spaces accepted by the submit form', () => {
    expect(getCommentMediaInfo({ link: ' https://example.com/my photo.jpg ' })).toMatchObject({
      type: 'image',
      url: 'https://example.com/my%20photo.jpg',
    });
  });

  it('uses the hint of each comment even when the link is shared', () => {
    expect(getCommentMediaInfo({ link, linkHtmlTagName: 'img' })).toMatchObject({ type: 'image', url: link });
    expect(getCommentMediaInfo({ link, linkHtmlTagName: 'video' })?.type).toBe('video');
    expect(getCommentMediaInfo({ link, linkHtmlTagName: 'audio' })?.type).toBe('audio');
    expect(getCommentMediaInfo({ link })?.type).toBe('webpage');
    expect(getCommentMediaInfo({ link: link + '.gif', linkHtmlTagName: 'img' })?.type).toBe('gif');
    expect(getCommentMediaInfo({ link: link + '.flac' })?.type).toBe('audio');
    expect(getCommentMediaInfo({ link: link + '.tiff' })?.type).toBe('image');
    expect(getCommentMediaInfo({ link: link + '.svg', linkHtmlTagName: 'img' })?.type).toBe('webpage');
  });

  it('keeps provider embeds, previews and thumbnail restrictions', () => {
    const youtube = 'https://youtu.be/123456789ab';
    expect(getCommentMediaInfo({ link: youtube, linkHtmlTagName: 'video' })).toMatchObject({
      type: 'iframe',
      patternThumbnailUrl: 'https://img.youtube.com/vi/123456789ab/0.jpg',
    });
    expect(getCommentMediaInfo({ link: 'https://example.com/_next/image?url=/asset' })?.type).toBe('image');
    expect(getCommentMediaInfo({ link, thumbnailUrl: link + '.jpg' })?.thumbnail).toBe(link + '.jpg');
    expect(getCommentMediaInfo({ link: 'https://x.com/1', thumbnailUrl: link + '.jpg' })?.thumbnail).toBeUndefined();
    expect(getCommentMediaInfo({ link, thumbnailUrl: 'not a URL' })?.thumbnail).toBeUndefined();
    expect(getCommentMediaInfo({ link, thumbnailUrl: link + '.svg' })?.thumbnail).toBeUndefined();
  });

  it.each(['not a URL', 'https://name:password@example.com/private.jpg', 'https://example.com/%XY', 'data:image/png;base64,abc'])(
    'rejects malformed or unsupported media %s even with a tag hint',
    (url) => expect(getCommentMediaInfo({ link: url, linkHtmlTagName: 'img' })).toBeUndefined(),
  );

  it('keeps only finite positive media dimensions for expanded previews', () => {
    expect(getCommentMediaInfo({ link, linkHtmlTagName: 'img', linkWidth: 240, linkHeight: 640 })).toMatchObject({ width: 240, height: 640 });
    expect(getCommentMediaInfo({ link, linkWidth: -1, linkHeight: Infinity })?.width).toBeUndefined();
    expect(getCommentMediaInfo({ link, linkWidth: 40, linkHeight: '40' })?.height).toBeUndefined();
  });
});

describe('getCommentGalleryMediaInfos', () => {
  it('types each item by its htmlTagName, never by its URL, and keeps its dimensions and description', () => {
    expect(
      getCommentGalleryMediaInfos([
        { url: 'https://example.com/cat', htmlTagName: 'img', width: 800, height: 600, alt: 'A cat' },
        { url: 'https://example.com/anim.gif', htmlTagName: 'img' },
        { url: 'https://www.youtube.com/watch?v=abc', htmlTagName: 'video', width: -1, height: '600' },
        { url: 'https://example.com/song.png', htmlTagName: 'audio', alt: ' ' },
      ]),
    ).toEqual([
      { url: 'https://example.com/cat', type: 'image', width: 800, height: 600, alt: 'A cat' },
      { url: 'https://example.com/anim.gif', type: 'gif' },
      { url: 'https://www.youtube.com/watch?v=abc', type: 'video' },
      { url: 'https://example.com/song.png', type: 'audio' },
    ]);
  });

  it('skips items that are not http(s) images, videos or audio', () => {
    expect(
      getCommentGalleryMediaInfos([
        null,
        'https://example.com/cat.png',
        { url: 'javascript:alert(1)', htmlTagName: 'img' },
        { url: 'data:image/png;base64,AAAA', htmlTagName: 'img' },
        { url: 'https://example.com/page', htmlTagName: 'iframe' },
        { url: 'https://example.com/cat.png', htmlTagName: 'constructor' },
        { url: 'https://example.com/cat.png', htmlTagName: '__proto__' },
        { url: 'https://example.com/cat.png' },
        { htmlTagName: 'img' },
      ]),
    ).toEqual([]);
  });

  it('has no items for a comment without a gallery, or with a malformed one', () => {
    expect(getCommentGalleryMediaInfos(undefined)).toEqual([]);
    expect(getCommentGalleryMediaInfos([])).toEqual([]);
    expect(getCommentGalleryMediaInfos({ url: 'https://example.com/cat.png', htmlTagName: 'img' })).toEqual([]);
  });

  it('shows at most MAX_GALLERY_ITEMS items', () => {
    const gallery = Array.from({ length: MAX_GALLERY_ITEMS + 5 }, (_, index) => ({ url: `https://example.com/${index}.png`, htmlTagName: 'img' }));
    expect(getCommentGalleryMediaInfos(gallery)).toHaveLength(MAX_GALLERY_ITEMS);
  });
});

describe('getCoverMediaInfo', () => {
  const gallery = getCommentGalleryMediaInfos([
    { url: 'https://example.com/song.mp3', htmlTagName: 'audio' },
    { url: 'https://example.com/cat.png', htmlTagName: 'img' },
  ]);

  it("keeps the link's media when it has a thumbnail", () => {
    const linkMediaInfo = { url: 'https://example.com/dog.png', type: 'image' };
    expect(getCoverMediaInfo(linkMediaInfo, gallery)).toBe(linkMediaInfo);
  });

  it('uses the first gallery item with a thumbnail when the link has none', () => {
    expect(getCoverMediaInfo({ url: 'https://example.com/article', type: 'webpage' }, gallery)).toBe(gallery[1]);
    expect(getCoverMediaInfo(undefined, gallery)).toBe(gallery[1]);
  });

  it("falls back to the link's media when no gallery item has a thumbnail", () => {
    const linkMediaInfo = { url: 'https://example.com/article', type: 'webpage' };
    expect(getCoverMediaInfo(linkMediaInfo, [gallery[0]])).toBe(linkMediaInfo);
    expect(getCoverMediaInfo(undefined, [])).toBeUndefined();
  });
});

describe('getGalleryItemFromUrl', () => {
  it.each([
    ['https://example.com/photo.JPG', 'img'],
    ['https://example.com/anim.gif?x=1', 'img'],
    ['https://example.com/clip.mp4', 'video'],
    ['https://example.com/song.mp3', 'audio'],
  ])('makes %s an %s item', (url, htmlTagName) => {
    expect(getGalleryItemFromUrl(url)).toEqual({ url, htmlTagName });
  });

  it.each([
    'http://example.com/photo.jpg',
    'https://example.com/article',
    'https://www.youtube.com/watch?v=abc',
    'https://example.com/paper.pdf',
    'https://example.com/_next/image?url=%2Fphoto.jpg',
    'not a url',
  ])('refuses %s, which a community would not take', (url) => {
    expect(getGalleryItemFromUrl(url)).toBeUndefined();
  });
});

describe('getMaxPostGalleryItems', () => {
  it.each([
    [undefined, 0],
    [{}, 0],
    [{ maxPostGalleryItems: 0 }, 0],
    [{ maxPostGalleryItems: 2.5 }, 0],
    [{ maxPostGalleryItems: '4' }, 0],
    [{ maxPostGalleryItems: 4 }, 4],
    [{ maxPostGalleryItems: 500 }, MAX_GALLERY_ITEMS],
  ])('reads %j as %d', (features, maxItems) => {
    expect(getMaxPostGalleryItems(features)).toBe(maxItems);
  });
});
