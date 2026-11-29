import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { type Comment, useCommunities, useCommunity } from '@bitsocial/bitsocial-react-hooks';
import { getCommunityIdentifier, getCommunityIdentifiers } from '../../hooks/use-community-identifier';
import { useDefaultSubscriptionAddresses } from '../../hooks/use-default-subscriptions';
import usePopularPosts from '../../hooks/use-popular-posts';
import { getShortDisplayAddress } from '../../lib/utils/address-utils';
import { getCommentCommunityAddress } from '../../lib/utils/comment-utils';
import { getCommunityPath } from '../../lib/utils/community-route-utils';
import { getCommentMediaInfo } from '../../lib/utils/media-utils';
import { formatScore, getPostPagePath, getPostScore } from '../../lib/utils/post-utils';
import { getFormattedTimeAgo } from '../../lib/utils/time-utils';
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
  const thumbnail = getThumbnail(post);
  const score = getPostScore(post.upvoteCount, post.downvoteCount, post.state);
  const replyCount = post.replyCount || 0;

  return (
    <li className={styles.recentPost}>
      <div className={styles.recentPostMeta}>
        <ModernCommunityAvatar address={communityAddress} avatarUrl={community?.suggested?.avatarUrl} />
        <Link to={getCommunityPath(communityAddress)} className={styles.recentPostCommunity}>
          s/{getShortDisplayAddress(communityAddress)}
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

/**
 * The home rail's recent posts: the most active post of each of seedit's default communities, picked as 5chan's
 * Popular Threads box picks its threads, and laid out as reddit's recent posts card.
 */
const RecentPosts = () => {
  const { t } = useTranslation();
  const communityAddresses = useDefaultSubscriptionAddresses();
  const communityIdentifiers = useMemo(() => getCommunityIdentifiers(communityAddresses), [communityAddresses]);
  const { communities } = useCommunities({ communities: communityIdentifiers });
  const { popularPosts, isLoading } = usePopularPosts(communities, communityAddresses);

  if (!isLoading && popularPosts.length === 0) return null;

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
          {popularPosts.map((post) => (
            <RecentPost key={post.cid} post={post} />
          ))}
        </ul>
      )}
    </section>
  );
};

export default RecentPosts;
