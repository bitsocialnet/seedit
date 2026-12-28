import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import styles from './author-sidebar.module.css';
import { getFormattedTimeDuration } from '../../lib/utils/time-utils';
import { getDisplayAddress } from '../../lib/utils/address-utils';
import { getCommunityPath } from '../../lib/utils/community-route-utils';
import type useAuthorProfile from '../../hooks/use-author-profile';
import { useCommunityName } from '../../hooks/use-community-display-name';
import CommunityKarma from '../community-karma';

const AuthorModeratingList = ({ communityAddresses }: { communityAddresses: string[] }) => {
  const { t } = useTranslation();
  const getCommunityName = useCommunityName();
  return (
    <div className={styles.modList}>
      <div className={styles.modListTitle}>{t('moderator_of')}</div>
      <ul className={`${styles.modListContent} ${styles.modsList}`}>
        {communityAddresses.map((address) => (
          <li key={address}>
            <Link to={getCommunityPath(address)} title={address}>
              s/{getCommunityName(address)}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
};

interface AuthorSidebarProps {
  profile: ReturnType<typeof useAuthorProfile>;
  /** Extra lines for the author box, such as the account's own profile actions. */
  links?: ReactNode;
}

/** The old interface's box about a profile: its name, karma, age and moderated communities, as on old Reddit. */
const AuthorSidebar = ({ profile, links }: AuthorSidebarProps) => {
  const { t } = useTranslation();
  const [showBlockConfirm, setShowBlockConfirm] = useState(false);
  const {
    address,
    shortAddress,
    displayName,
    description,
    postKarma,
    commentKarma,
    oldestCommentTimestamp,
    moderatedCommunities,
    isOwnProfile,
    isOtherAuthor,
    ownProfileAddress,
    blocked,
    block,
    unblock,
  } = profile;

  const blockConfirm = () => {
    setShowBlockConfirm(true);
  };

  const handleBlock = () => {
    if (blocked) {
      unblock();
    } else {
      block();
    }
    setShowBlockConfirm(false);
  };

  const cancelBlock = () => {
    setShowBlockConfirm(false);
  };

  return (
    <div className={styles.sidebar}>
      <div className={styles.titleBox}>
        <div className={styles.title} title={address}>
          {displayName || getDisplayAddress(address || '')}
          {isOwnProfile && !displayName && (
            <span className={styles.editButtonWrapper}>
              {' '}
              (
              <span className={styles.editButton}>
                <Link to={ownProfileAddress ? `${getCommunityPath(ownProfileAddress)}/settings` : '/settings#displayName'}>{t('edit')}</Link>
              </span>
              )
            </span>
          )}
        </div>
        {displayName && (
          <div className={styles.displayName} title={address}>
            u/{getDisplayAddress(shortAddress || '')}
          </div>
        )}
        {description && <div className={styles.description}>{description}</div>}
        {/*  TODO: implement functionality for subscribing to users
        {isOtherAuthor && (
          <div className={styles.friends}>
            <SubscribeButton address={address} />
          </div>
        )} */}
        <div>
          <span className={styles.karma}>{postKarma}</span> {t('post_karma')}
        </div>
        <div>
          <span className={styles.karma}>{commentKarma}</span> {t('comment_karma')}
        </div>
        <CommunityKarma scores={profile.karmaByCommunity} />
        {links}
        <div className={styles.bottom}>
          {isOtherAuthor &&
            (showBlockConfirm ? (
              <span className={styles.blockConfirm}>
                {t('are_you_sure')}{' '}
                <span className={styles.confirmButton} onClick={handleBlock}>
                  {t('yes')}
                </span>
                {' / '}
                <span className={styles.cancelButton} onClick={cancelBlock}>
                  {t('no')}
                </span>
              </span>
            ) : (
              <span className={styles.blockUser} onClick={blockConfirm}>
                {blocked ? t('unblock_user') : t('block_user')}
              </span>
            ))}
          <span className={styles.age}>{t('user_since', { time: getFormattedTimeDuration(oldestCommentTimestamp) })}</span>
        </div>
      </div>
      {moderatedCommunities.length > 0 && <AuthorModeratingList communityAddresses={moderatedCommunities} />}
    </div>
  );
};

export default AuthorSidebar;
