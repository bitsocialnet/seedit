import localForageLru from '@bitsocial/bitsocial-react-hooks/dist/lib/localforage-lru/index.js';
import { getCommentMedia } from '@bitsocial/bitsocial-react-hooks/dist/hooks/comment-media.js';
import type { Comment, CommentGalleryItem } from '@bitsocial/bitsocial-react-hooks';
import { MEDIA_EXTENSIONS } from '../../data/media-extensions';
import { canEmbed } from './embed-utils';
import { Capacitor, CapacitorHttp } from '@capacitor/core';

const mediaTypeByExtension = new Map<string, keyof typeof MEDIA_EXTENSIONS>(
  Object.entries(MEDIA_EXTENSIONS).flatMap(([type, extensions]) => extensions.split(' ').map((extension) => [extension, type as keyof typeof MEDIA_EXTENSIONS])),
);

// Classifies by the extension of the last path segment.
const getPathMediaType = (pathname: string): string | undefined => {
  const fileName = pathname.slice(pathname.lastIndexOf('/') + 1);
  const dotIndex = fileName.lastIndexOf('.');
  if (dotIndex === -1) return;
  const extension = fileName.slice(dotIndex + 1);
  return extension === 'gif' ? 'gif' : mediaTypeByExtension.get(extension);
};

export interface CommentMediaInfo {
  url: string;
  type: string;
  width?: number;
  height?: number;
  thumbnail?: string;
  patternThumbnailUrl?: string;
}

export const getHasThumbnail = (commentMediaInfo: CommentMediaInfo | undefined, link: string | undefined): boolean => {
  const iframeThumbnail = commentMediaInfo?.patternThumbnailUrl || commentMediaInfo?.thumbnail;
  return link &&
    commentMediaInfo &&
    (commentMediaInfo.type === 'image' ||
      commentMediaInfo.type === 'video' ||
      commentMediaInfo.type === 'gif' ||
      (commentMediaInfo.type === 'webpage' && commentMediaInfo.thumbnail) ||
      (commentMediaInfo.type === 'iframe' && iframeThumbnail))
    ? true
    : false;
};

const getYouTubeVideoId = (url: URL): string | null => {
  if (url.host.includes('youtu.be')) {
    return url.pathname.slice(1);
  } else if (url.pathname.includes('/shorts/')) {
    return url.pathname.split('/shorts/')[1].split('/')[0];
  } else if (url.searchParams.has('v')) {
    return url.searchParams.get('v');
  }
  return null;
};

const getPatternThumbnailUrl = (url: URL): string | undefined => {
  const videoId = getYouTubeVideoId(url);
  if (videoId) {
    return `https://img.youtube.com/vi/${videoId}/0.jpg`;
  }
  if (url.host.includes('streamable.com')) {
    const videoId = url.pathname.split('/')[1];
    return `https://cdn-cf-east.streamable.com/image/${videoId}.jpg`;
  }
};

// some sites don't show thumbnails, so the backend-side thumbnail fetching needs to be  disabled, or it might fetch non-thumbnails such as emojis
const THUMBNAIL_BLACKLISTED_DOMAINS = ['twitter.com', 'x.com'];

export const isThumbnailDomainBlacklisted = (link: string | undefined): boolean => {
  if (!link) {
    return false;
  }

  try {
    const hostname = new URL(link).hostname.toLowerCase();
    return THUMBNAIL_BLACKLISTED_DOMAINS.some((domain) => hostname === domain || hostname.endsWith(`.${domain}`));
  } catch (error) {
    console.error('Error parsing link while checking thumbnail blacklist:', error);
    return false;
  }
};

// Map iteration follows insertion order. Reinsert hits to evict the least recently used URL.
const linkMediaCache = new Map<string, CommentMediaInfo>();

export const getLinkMediaInfo = (link: string): CommentMediaInfo | undefined => {
  const cached = linkMediaCache.get(link);
  if (cached) {
    linkMediaCache.delete(link);
    linkMediaCache.set(link, cached);
    return cached;
  }
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return;
  }
  // Only provider embeds become iframes. Ordinary links including PDFs stay plain links.
  const info: CommentMediaInfo = { url: link, type: getPathMediaType(url.pathname.toLowerCase()) || 'webpage' };
  if (url.pathname === '/_next/image' && url.search.startsWith('?url=')) {
    info.type = 'image';
  } else if (canEmbed(url) || url.host.startsWith('yt.')) {
    info.type = 'iframe';
    info.patternThumbnailUrl = getPatternThumbnailUrl(url);
  }
  if (linkMediaCache.size >= 1000) {
    const oldest = linkMediaCache.keys().next().value;
    if (oldest !== undefined) linkMediaCache.delete(oldest);
  }
  linkMediaCache.set(link, info);
  return info;
};

const mediaDimension = (value: unknown): number | undefined => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined);

export const getCommentMediaInfo = (comment: Comment): CommentMediaInfo | undefined => {
  if (typeof comment?.link !== 'string' || !comment.link) return;
  // Match browser URL handling for spaces in links already accepted by the submit form.
  const link = comment.link.trim().replaceAll(' ', '%20');
  const { mediaType, mediaUrl, thumbnailUrl } = getCommentMedia({ link, linkHtmlTagName: comment.linkHtmlTagName, thumbnailUrl: comment.thumbnailUrl });
  if (!mediaType || !mediaUrl) return;

  // Only the URL lookup is cached. Two comments can give the same URL different tag hints.
  const local = getLinkMediaInfo(mediaUrl);
  if (!local) return;
  const blocked = isThumbnailDomainBlacklisted(mediaUrl);
  // Keep Seedit's provider embeds and extra file extensions, but leave SVGs as plain links.
  const fallback = mediaType === 'webpage' && !/\.svgz?$/i.test(decodeURIComponent(new URL(mediaUrl).pathname));
  return {
    url: mediaUrl,
    type: local.type === 'iframe' || fallback ? local.type : mediaType,
    thumbnail: blocked ? undefined : thumbnailUrl,
    patternThumbnailUrl: blocked ? undefined : local.patternThumbnailUrl,
    width: mediaDimension(comment.linkWidth),
    height: mediaDimension(comment.linkHeight),
  };
};

export interface GalleryMediaInfo extends CommentMediaInfo {
  /** The author's text description of the item. */
  alt?: string;
}

// A Map, so a tag name a peer sends that names an inherited object key ("constructor") matches nothing.
const GALLERY_MEDIA_TYPES = new Map([
  ['img', 'image'],
  ['video', 'video'],
  ['audio', 'audio'],
]);
const NO_GALLERY_MEDIA: GalleryMediaInfo[] = [];
// The protocol sets no maximum and communities check theirs only on publish, so one comment could otherwise make
// every reader load hundreds of files.
export const MAX_GALLERY_ITEMS = 20;

const isHttpUrl = (url: string): boolean => {
  try {
    return ['http:', 'https:'].includes(new URL(url).protocol);
  } catch {
    return false;
  }
};

/**
 * The comment.gallery items (BSIP-2) shown after the comment's link. Each type comes from the item's htmlTagName,
 * never from its URL, so an item cannot become an embed or a webpage preview. An item that is not an http(s) image,
 * video or audio file is skipped.
 */
export const getCommentGalleryMediaInfos = (gallery: unknown): GalleryMediaInfo[] => {
  if (!Array.isArray(gallery) || gallery.length === 0) return NO_GALLERY_MEDIA;
  const mediaInfos: GalleryMediaInfo[] = [];
  for (const item of gallery.slice(0, MAX_GALLERY_ITEMS) as unknown[]) {
    if (!item || typeof item !== 'object') continue;
    const { alt, height, htmlTagName, url, width } = item as Record<string, unknown>;
    const type = typeof htmlTagName === 'string' ? GALLERY_MEDIA_TYPES.get(htmlTagName) : undefined;
    if (!type || typeof url !== 'string' || !isHttpUrl(url)) continue;
    mediaInfos.push({
      url,
      // A GIF keeps its own type, so feeds show it as they show a linked GIF.
      type: type === 'image' && getLinkMediaInfo(url)?.type === 'gif' ? 'gif' : type,
      width: mediaDimension(width),
      height: mediaDimension(height),
      alt: typeof alt === 'string' && alt.trim() ? alt : undefined,
    });
  }
  return mediaInfos.length > 0 ? mediaInfos : NO_GALLERY_MEDIA;
};

const GALLERY_TAG_BY_MEDIA_TYPE: Record<string, CommentGalleryItem['htmlTagName']> = { image: 'img', gif: 'img', video: 'video', audio: 'audio' };

/**
 * The comment.gallery item a URL makes, or undefined when it cannot be one. Communities take only https URLs with an
 * image, video or audio extension and check htmlTagName against that extension, so the extension decides it here too.
 */
export const getGalleryItemFromUrl = (url: string): CommentGalleryItem | undefined => {
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(url);
  } catch {
    return;
  }
  if (parsedUrl.protocol !== 'https:') return;
  const htmlTagName = GALLERY_TAG_BY_MEDIA_TYPE[getPathMediaType(parsedUrl.pathname.toLowerCase()) ?? ''];
  return htmlTagName ? { url, htmlTagName } : undefined;
};

/**
 * How many gallery items a post to the community may carry. Communities take none unless their owner sets
 * features.maxPostGalleryItems, and Seedit offers no more than it shows.
 */
export const getMaxPostGalleryItems = (communityFeatures: unknown): number => {
  const maxItems = communityFeatures && typeof communityFeatures === 'object' ? (communityFeatures as { maxPostGalleryItems?: unknown }).maxPostGalleryItems : undefined;
  return typeof maxItems === 'number' && Number.isInteger(maxItems) && maxItems > 0 ? Math.min(maxItems, MAX_GALLERY_ITEMS) : 0;
};

/**
 * The media a surface with one thumbnail per post shows: the link's when it has a thumbnail, else the first gallery
 * item that has one, so a gallery is not hidden behind a link without a preview.
 */
export const getCoverMediaInfo = (linkMediaInfo: CommentMediaInfo | undefined, galleryMediaInfos: GalleryMediaInfo[]): GalleryMediaInfo | undefined =>
  linkMediaInfo && getHasThumbnail(linkMediaInfo, linkMediaInfo.url)
    ? linkMediaInfo
    : (galleryMediaInfos.find((mediaInfo) => getHasThumbnail(mediaInfo, mediaInfo.url)) ?? linkMediaInfo);

const fetchWebpageThumbnail = async (url: string): Promise<string | undefined> => {
  try {
    let html: string;
    const MAX_HTML_SIZE = 1024 * 1024;
    const TIMEOUT = 5000;

    if (Capacitor.isNativePlatform()) {
      // in the native app, the Capacitor HTTP plugin is used to fetch the thumbnail
      const response = await CapacitorHttp.get({
        url,
        readTimeout: TIMEOUT,
        connectTimeout: TIMEOUT,
        responseType: 'text',
        headers: { Accept: 'text/html', Range: `bytes=0-${MAX_HTML_SIZE - 1}` },
      });
      html = response.data.slice(0, MAX_HTML_SIZE);
    } else {
      // Some sites allow CORS access, which lets Seedit fetch thumbnails client-side when community thumbnail fetching is disabled.
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), TIMEOUT);

      const response = await fetch(url, {
        signal: controller.signal,
        headers: { Accept: 'text/html' },
      });

      clearTimeout(timeoutId);

      if (!response.ok) throw new Error('Network response was not ok');

      const reader = response.body?.getReader();
      let result = '';
      while (true) {
        const { done, value } = await reader!.read();
        if (done || result.length >= MAX_HTML_SIZE) break;
        result += new TextDecoder().decode(value);
      }
      html = result.slice(0, MAX_HTML_SIZE);
    }

    const parser = new DOMParser();
    const doc = parser.parseFromString(html, 'text/html');

    // Try to find Open Graph image
    const ogImage = doc.querySelector('meta[property="og:image"]');
    if (ogImage && ogImage.getAttribute('content')) {
      return ogImage.getAttribute('content')!;
    }

    // If no Open Graph image, try to find the first image
    const firstImage = doc.querySelector('img');
    if (firstImage && firstImage.getAttribute('src')) {
      return new URL(firstImage.getAttribute('src')!, url).href;
    }

    return undefined;
  } catch (error) {
    console.error('Error fetching webpage thumbnail:', error);
    return undefined;
  }
};

const thumbnailUrlsDb = localForageLru.createInstance({ name: 'seeditThumbnailUrls', size: 500 });

export const getCachedThumbnail = async (url: string): Promise<string | null> => {
  return await thumbnailUrlsDb.getItem(url);
};

export const setCachedThumbnail = async (url: string, thumbnail: string): Promise<void> => {
  await thumbnailUrlsDb.setItem(url, thumbnail);
};

export const fetchWebpageThumbnailIfNeeded = async (commentMediaInfo: CommentMediaInfo): Promise<CommentMediaInfo> => {
  if (commentMediaInfo.type === 'webpage' && !commentMediaInfo.thumbnail) {
    const cachedThumbnail = await getCachedThumbnail(commentMediaInfo.url);
    if (cachedThumbnail) {
      return { ...commentMediaInfo, thumbnail: cachedThumbnail };
    }
    const thumbnail = await fetchWebpageThumbnail(commentMediaInfo.url);
    if (thumbnail) {
      await setCachedThumbnail(commentMediaInfo.url, thumbnail);
    }
    return { ...commentMediaInfo, thumbnail };
  }
  return commentMediaInfo;
};
