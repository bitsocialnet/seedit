import { type Comment, validateComment } from '@bitsocial/bitsocial-react-hooks';
import { getCommunityTopPosts, getPopularPostPool, toPopularPosts } from './popular-posts';
import { getStatsProviderUrl, STATS_PROVIDERS } from './stats-providers';

// Ported from 5chan's stats provider (src/lib/stats-provider-snapshot.ts): a service that follows seedit's default
// communities and serves each one's most popular post, so the home page's recent posts card does not have to load
// every community over P2P first. Its posts are verified here before they show; when it fails, the card loads the
// communities over P2P instead.

// A provider is only worth waiting for while it is faster than loading the communities over P2P.
const ANSWER_TIMEOUT_MS = 5_000;
// A response that started in time is worth finishing over a slow connection; this only gives up on a stalled one.
const DOWNLOAD_TIMEOUT_MS = 15_000;
// Providers rewrite their snapshot every minute; an older one means the provider stopped following the communities.
const MAX_SNAPSHOT_AGE_SECONDS = 60 * 60;

export type ProviderPostPayload = {
  cid: string;
  raw: { comment: Record<string, unknown>; commentUpdate: Record<string, unknown> };
};

export type StatsProviderSnapshot = {
  generatedAt: number;
  /** Each community's posts by address. */
  communities: ReadonlyMap<string, ProviderPostPayload[]>;
};

export type ProviderCommunityRef = {
  address: string;
  /** The community's key from seedit's own default list, never from the provider. */
  publicKey: string | undefined;
};

/** Checks a post's signatures and CID, and that it belongs to the community it was listed under. */
export type ProviderPostVerifier = (post: ProviderPostPayload, community: ProviderCommunityRef) => Promise<boolean>;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isNonNegativeInteger = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0;

const parsePost = (value: unknown): ProviderPostPayload | null => {
  if (!isRecord(value) || typeof value.cid !== 'string' || !value.cid || !isRecord(value.raw)) return null;
  const { comment, commentUpdate } = value.raw;
  if (!isRecord(comment) || !isRecord(commentUpdate)) return null;
  return { cid: value.cid, raw: { comment, commentUpdate } };
};

/** Malformed rows are dropped one by one; only a response that is not a snapshot at all is rejected. */
export const parseStatsProviderSnapshot = (value: unknown): StatsProviderSnapshot | null => {
  if (!isRecord(value) || value.version !== 1 || !isNonNegativeInteger(value.generatedAt) || !Array.isArray(value.communities)) return null;
  const communities = new Map<string, ProviderPostPayload[]>();
  for (const community of value.communities) {
    if (!isRecord(community) || typeof community.address !== 'string' || !community.address || communities.has(community.address)) continue;
    const posts = Array.isArray(community.posts) ? community.posts.map(parsePost).filter((post) => post !== null) : [];
    communities.set(community.address, posts);
  }
  return { generatedAt: value.generatedAt, communities };
};

const answeredInTime = (response: Promise<Response>): Promise<Response> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('Stats provider did not answer in time')), ANSWER_TIMEOUT_MS);
  });
  return Promise.race([response, timeout]).finally(() => clearTimeout(timer));
};

const fetchSnapshot = async (url: string): Promise<StatsProviderSnapshot> => {
  const response = await answeredInTime(fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) }));
  if (!response.ok) throw new Error(`Stats provider returned ${response.status}`);
  const snapshot = parseStatsProviderSnapshot(await response.json());
  if (!snapshot) throw new Error('Stats provider returned an invalid response');
  if (Date.now() / 1000 - snapshot.generatedAt > MAX_SNAPSHOT_AGE_SECONDS) throw new Error('Stats provider returned an outdated snapshot');
  return snapshot;
};

/** Each provider in order; null when none answers, so the caller loads the communities over P2P. */
const fetchSnapshotFromChain = async (): Promise<StatsProviderSnapshot | null> => {
  for (const provider of STATS_PROVIDERS) {
    try {
      return await fetchSnapshot(getStatsProviderUrl(provider));
    } catch {
      // hand over to the next provider
    }
  }
  return null;
};

/**
 * Renders a provider post with the regular post components: its update's signed edit is applied the way pkc-js
 * builds a community's page comments, so an edited or deleted post reads the same as over P2P.
 */
export const toProviderComment = (communityAddress: string, post: ProviderPostPayload): Comment => {
  const { comment, commentUpdate } = post.raw;
  const update = { ...commentUpdate };
  // reply pages are large and the card never shows them
  delete update.replies;
  const edit = isRecord(commentUpdate.edit) ? commentUpdate.edit : undefined;
  const firstBoolean = (...values: unknown[]) => values.find((value): value is boolean => typeof value === 'boolean');
  return {
    ...comment,
    ...update,
    author: { ...(isRecord(comment.author) ? comment.author : {}), ...(isRecord(commentUpdate.author) ? commentUpdate.author : {}) },
    cid: post.cid,
    communityAddress,
    content: edit?.content || comment.content,
    deleted: edit?.deleted,
    nsfw: firstBoolean(commentUpdate.nsfw, edit?.nsfw) ?? comment.nsfw,
    postCid: post.cid,
    raw: post.raw,
    signature: comment.signature,
    spoiler: firstBoolean(commentUpdate.spoiler, edit?.spoiler) ?? comment.spoiler,
    state: 'succeeded',
  } as Comment;
};

/** A post's signatures and CID check out, it is a post rather than a reply, and it names the community's own key. */
export const verifyProviderPost: ProviderPostVerifier = async (post, community) => {
  if (post.raw.comment.depth !== 0) return false;
  if (!community.publicKey || post.raw.comment.communityPublicKey !== community.publicKey) return false;
  // the community's signature also covers the preloaded reply pages, which the card never shows
  const result = await validateComment(post, { validateReplies: false });
  return result.valid;
};

/** The posts a snapshot yields for these communities, picked as the P2P path picks them, keeping only verified ones. */
export const selectProviderPopularPosts = async (
  snapshot: StatsProviderSnapshot,
  communityRefs: ProviderCommunityRef[],
  verifyPost: ProviderPostVerifier,
): Promise<Comment[]> => {
  const refsByAddress = new Map(communityRefs.map((ref) => [ref.address, ref]));
  const communities = communityRefs.map(({ address }) => ({
    address,
    posts: snapshot.communities.get(address)?.map((post) => toProviderComment(address, post)),
  }));
  const pool = getPopularPostPool(getCommunityTopPosts(communities, Math.floor(Date.now() / 1000)));
  const verified = await Promise.all(
    pool.map(({ post }) => {
      const community = refsByAddress.get(post.communityAddress) ?? { address: post.communityAddress, publicKey: undefined };
      return verifyPost({ cid: post.cid, raw: post.raw as ProviderPostPayload['raw'] }, community).catch(() => false);
    }),
  );
  return toPopularPosts(pool.filter((_, index) => verified[index]));
};

// One request and one pick per page load: the card keeps what it shows until a refresh anyway.
let snapshotRequest: Promise<StatsProviderSnapshot | null> | undefined;
const popularPostsRequests = new Map<string, Promise<Comment[]>>();

/**
 * The popular posts the stats provider yields for these communities, verified. Empty when no provider answered or
 * none of its posts checked out, so the caller loads the communities over P2P instead. The promise is the same for
 * the same communities during a page load, so a component can read it with use().
 */
export const getProviderPopularPosts = (communityRefs: ProviderCommunityRef[]): Promise<Comment[]> => {
  const cacheKey = communityRefs
    .map(({ address, publicKey }) => `${address}=${publicKey ?? ''}`)
    .sort()
    .join(',');
  let request = popularPostsRequests.get(cacheKey);
  if (!request) {
    snapshotRequest ??= fetchSnapshotFromChain();
    request = snapshotRequest.then((snapshot) => (snapshot ? selectProviderPopularPosts(snapshot, communityRefs, verifyProviderPost) : [])).catch(() => []);
    popularPostsRequests.set(cacheKey, request);
  }
  return request;
};

export const clearStatsProviderRequestsForTest = () => {
  snapshotRequest = undefined;
  popularPostsRequests.clear();
};
