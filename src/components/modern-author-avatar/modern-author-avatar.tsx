import type { Comment } from '@bitsocial/bitsocial-react-hooks';
import { useAuthorProfileAvatar } from '../../hooks/use-author-profile-avatar';
import ModernCommunityAvatar from '../modern-community-avatar';

/** A known profile's avatar, or the same stable fallback while no profile image is known. */
const ModernAuthorAvatar = ({ comment }: { comment: Comment }) => {
  const { address, avatarUrl } = useAuthorProfileAvatar(comment);
  return address ? <ModernCommunityAvatar address={address} avatarUrl={avatarUrl} /> : null;
};

export default ModernAuthorAvatar;
