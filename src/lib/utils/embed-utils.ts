// Host registry shared by the Embed component and by link media-type detection in media-utils.
export const youtubeHosts = new Set<string>([
  'youtube.com',
  'www.youtube.com',
  'youtu.be',
  'www.youtu.be',
  'm.youtube.com',
  'music.youtube.com',
  // working Invidious instances - https://docs.invidious.io/instances/ - https://uptime.invidious.io/
  'yewtu.be',
  'inv.nadeko.net',
  'yt.artemislena.eu',
  'invidious.nerdvpn.de',
]);
export const isYoutubeUrl = (parsedUrl: URL): boolean => youtubeHosts.has(parsedUrl.host) || (parsedUrl.host.startsWith('yt.') && parsedUrl.searchParams.has('v'));

const canonicalYoutubeHosts = new Set<string>(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be', 'www.youtu.be']);
// Video and playlist IDs only use these characters. Checking them keeps a link from adding its own player
// parameters (such as autoplay) to the embed address, and keeps channel handles from passing for videos.
const youtubeIdPattern = /^[A-Za-z0-9_-]+$/;
const getValidYoutubeId = (id: string | null | undefined): string => (id && youtubeIdPattern.test(id) ? id : '');

// A link's t or start time, as seconds (754, 754s) or 1h2m3s, so a shared moment plays from there.
const getYoutubeStartSeconds = (parsedUrl: URL): number => {
  const time = parsedUrl.searchParams.get('t') || parsedUrl.searchParams.get('start') || '';
  const match = time.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/);
  if (!time || !match) return 0;
  return Number(match[1] || 0) * 3600 + Number(match[2] || 0) * 60 + Number(match[3] || 0);
};

/** The youtube.com player address for a YouTube or Invidious video or playlist link, or '' when the link names neither. */
export const getYoutubeEmbedSrc = (parsedUrl: URL): string => {
  if (parsedUrl.searchParams.has('list')) {
    const playlistId = getValidYoutubeId(parsedUrl.searchParams.get('list'));
    return playlistId ? `https://www.youtube.com/embed/videoseries?list=${playlistId}` : '';
  }
  const segments = parsedUrl.pathname.split('/').filter(Boolean);
  let videoId = parsedUrl.searchParams.get('v');
  if (!videoId) {
    if (parsedUrl.host.includes('youtu.be')) {
      videoId = segments[0];
    } else if (segments[0] === 'shorts') {
      videoId = segments[1];
    } else if (!canonicalYoutubeHosts.has(parsedUrl.host)) {
      // Invidious serves a video at /ID, /embed/ID and /v/ID; other paths, such as /channel/ID, are not videos.
      // A bare /ID must have a video ID's 11 characters, so pages such as /trending or /search are not taken for videos.
      if (segments.length === 1 && /^[A-Za-z0-9_-]{11}$/.test(segments[0])) {
        videoId = segments[0];
      } else if (segments.length === 2 && (segments[0] === 'embed' || segments[0] === 'v')) {
        videoId = segments[1];
      }
    }
  }
  const validVideoId = getValidYoutubeId(videoId);
  if (!validVideoId) return '';
  const startSeconds = getYoutubeStartSeconds(parsedUrl);
  return `https://www.youtube.com/embed/${validVideoId}${startSeconds ? `?start=${startSeconds}` : ''}`;
};

export const xHosts = new Set<string>(['twitter.com', 'www.twitter.com', 'x.com', 'www.x.com']);
export const redditHosts = new Set<string>(['reddit.com', 'www.reddit.com', 'old.reddit.com']);
export const twitchHosts = new Set<string>(['twitch.tv', 'www.twitch.tv']);
export const tiktokHosts = new Set<string>(['tiktok.com', 'www.tiktok.com']);
export const instagramHosts = new Set<string>(['instagram.com', 'www.instagram.com']);
export const odyseeHosts = new Set<string>(['odysee.com', 'www.odysee.com']);
export const bitchuteHosts = new Set<string>(['bitchute.com', 'www.bitchute.com']);
export const streamableHosts = new Set<string>(['streamable.com', 'www.streamable.com']);
export const spotifyHosts = new Set<string>(['spotify.com', 'www.spotify.com', 'open.spotify.com']);
export const soundcloudHosts = new Set<string>(['soundcloud.com', 'www.soundcloud.com', 'on.soundcloud.com', 'api.soundcloud.com', 'w.soundcloud.com']);

const canEmbedHosts = new Set<string>([
  ...youtubeHosts,
  ...xHosts,
  ...redditHosts,
  ...twitchHosts,
  ...tiktokHosts,
  ...instagramHosts,
  ...odyseeHosts,
  ...bitchuteHosts,
  ...soundcloudHosts,
  ...streamableHosts,
  ...spotifyHosts,
]);

export const canEmbed = (parsedUrl: URL): boolean => {
  if (redditHosts.has(parsedUrl.host)) {
    // Reddit posts are not embeddable if the URL does not include '/comments/'
    return parsedUrl.pathname.includes('/comments/');
  }

  return canEmbedHosts.has(parsedUrl.host) || isYoutubeUrl(parsedUrl);
};
