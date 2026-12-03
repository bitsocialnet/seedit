import { Suspense, use, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { type Comment, useAccount, useCommunities, useCommunity } from '@bitsocial/bitsocial-react-hooks';
import { useCommunityName } from '../../hooks/use-community-display-name';
import { getCommunityIdentifier, getCommunityIdentifiers } from '../../hooks/use-community-identifier';
import { useFilteredDefaultSubscriptions } from '../../hooks/use-default-subscriptions';
import usePopularPosts from '../../hooks/use-popular-posts';
import { getProviderPopularPosts, type ProviderCommunityRef } from '../../lib/stats-provider';
import { getCommentCommunityAddress } from '../../lib/utils/comment-utils';
import { getCommunityPath } from '../../lib/utils/community-route-utils';
import { getCommentMediaInfo } from '../../lib/utils/media-utils';
import { formatScore, getPostPagePath, getPostScore } from '../../lib/utils/post-utils';
import { getFormattedTimeAgo } from '../../lib/utils/time-utils';
import useStatsProvidersStore from '../../stores/use-stats-providers-store';
import ModernCommunityAvatar from '../../components/modern-community-avatar';
import { modernStyles } from '../../components/modern-layout';
import styles from './modern-home.module.css';

/** The post's own picture, if it has one that is safe to show uncovered. */
const getThumbnail = (post: Comment): string | undefined => {
  if (post.nsfw || post.spoiler) return undefined;
  const mediaInfo = getCommentMediaInfo(post);
  if (!mediaInfo) return undefined;
  if (mediaInfo.type === 'image' || mediaInfo.type === 'gif') return mediaInfo.thumbnail || mediaInfo.url;
  return mediaInfo.patternThumbnailUrl || mediaInfo.thumbnail;
};

const RecentPost = ({ post }: { post: Comment }) => {
  const { t } = useTranslation();
  const communityAddress = getCommentCommunityAddress(post) || '';
  // the card loaded these communities already
  const community = useCommunity({ community: getCommunityIdentifier(communityAddress), onlyIfCached: true });
  const communityName = useCommunityName()(communityAddress);
  const thumbnail = getThumbnail(post);
  const score = getPostScore(post.upvoteCount, post.downvoteCount, post.state);
  const replyCount = post.replyCount || 0;

  return (
    <li className={styles.recentPost}>
      <div className={styles.recentPostMeta}>
        <ModernCommunityAvatar address={communityAddress} avatarUrl={community?.suggested?.avatarUrl} />
        <Link to={getCommunityPath(communityAddress)} className={styles.recentPostCommunity} title={communityAddress}>
          s/{communityName}
        </Link>
        <span aria-hidden='true'>·</span>
        <span className={styles.recentPostAge}>{getFormattedTimeAgo(post.timestamp)}</span>
      </div>
      <Link to={getPostPagePath(post)} className={styles.recentPostTitle}>
        {post.title}
      </Link>
      {thumbnail && <img className={styles.recentPostThumbnail} src={thumbnail} alt='' loading='lazy' decoding='async' />}
      <p className={styles.recentPostStats}>
        {/* as on reddit, a post with no votes yet, or none counted, shows only its comments */}
        {typeof score === 'number' && (
          <>
            {formatScore(score)} {score === 1 ? t('point') : t('points')}
            <span aria-hidden='true'> · </span>
          </>
        )}
        {replyCount === 1 ? t('one_comment') : `${replyCount} ${t('comments')}`}
      </p>
    </li>
  );
};

const RecentPostsCard = ({ posts, isLoading }: { posts: Comment[]; isLoading: boolean }) => {
  const { t } = useTranslation();
  if (!isLoading && posts.length === 0) return null;

  return (
    <section className={styles.recentPosts} aria-labelledby='modern-recent-posts-title'>
      <h2 id='modern-recent-posts-title' className={styles.recentPostsTitle}>
        {t('recent_posts')}
      </h2>
      {isLoading ? (
        <p className={styles.recentPostsStatus} role='status'>
          <span className={modernStyles.sentenceCase}>{t('loading')}</span>…
        </p>
      ) : (
        <ul className={styles.recentPostList}>
          {posts.map((post) => (
            <RecentPost key={post.cid} post={post} />
          ))}
        </ul>
      )}
    </section>
  );
};

/** Loads the communities over P2P and ranks their posts here: the fallback when the stats provider has nothing. */
const P2PRecentPosts = ({ communityAddresses }: { communityAddresses: string[] }) => {
  const communityIdentifiers = useMemo(() => getCommunityIdentifiers(communityAddresses), [communityAddresses]);
  const { communities } = useCommunities({ communities: communityIdentifiers });
  const { popularPosts, isLoading } = usePopularPosts(communities, communityAddresses);
  return <RecentPostsCard posts={popularPosts} isLoading={isLoading} />;
};

/** The stats provider's posts, verified, so the card does not wait for every community to load over P2P. */
const ProviderRecentPosts = ({ communityRefs, communityAddresses }: { communityRefs: ProviderCommunityRef[]; communityAddresses: string[] }) => {
  const posts = use(getProviderPopularPosts(communityRefs));
  if (posts.length === 0) return <P2PRecentPosts communityAddresses={communityAddresses} />;
  return <RecentPostsCard posts={posts} isLoading={false} />;
};

/**
 * The home rail's recent posts: the most active post of each of seedit's default communities, picked as 5chan's
 * Popular Threads box picks its threads, and laid out as reddit's recent posts card.
 */
const RecentPosts = () => {
  const account = useAccount();
  const usePureP2PStats = useStatsProvidersStore((state) => state.usePureP2PStats);
  const defaults = useFilteredDefaultSubscriptions();
  const communityRefs = useMemo(() => defaults.map(({ address, publicKey }) => ({ address, publicKey })), [defaults]);
  const communityAddresses = useMemo(() => defaults.map(({ address }) => address), [defaults]);

  // verifying the provider's posts uses the account's pkc instance, which exists once accounts have loaded
  if (!account) return <RecentPostsCard posts={[]} isLoading />;
  if (usePureP2PStats) return <P2PRecentPosts communityAddresses={communityAddresses} />;
  return (
    <Suspense fallback={<RecentPostsCard posts={[]} isLoading />}>
      <ProviderRecentPosts communityRefs={communityRefs} communityAddresses={communityAddresses} />
    </Suspense>
  );
};

export default RecentPosts;
