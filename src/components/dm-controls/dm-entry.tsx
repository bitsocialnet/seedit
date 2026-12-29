import { useSyncExternalStore, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Comment } from '@bitsocial/bitsocial-react-hooks';
import type useAuthorProfile from '../../hooks/use-author-profile';
import { isAuthorKey } from '../../hooks/use-author-profile-address';
import { beginDirectMessage, isDmPeerHidden, watchDmOwner } from '../../lib/dm-navigation';
import { getProfileSigner, isHiddenProfileEntry } from '../../lib/utils/author-profile-utils';

type Profile = Pick<ReturnType<typeof useAuthorProfile>, 'address' | 'profileResolution' | 'profileStatus' | 'isOtherAuthor' | 'blocked'>;
type DmEntryProps = ({ post: Comment } | { profile: Profile }) & { children: (start: () => void) => ReactNode };

// Use the original record retained by PKC after verification. An overlay, a claimed name,
// a community pseudonym or an embedded crosspost must never choose the recipient.
const postPeer = (post: Comment) => {
  const record = post.raw?.comment;
  const update = post.raw?.commentUpdate;
  if (!post.cid || !record || post.parentCid || record.parentCid || post.pseudonymityMode || record.pseudonymityMode) return;
  if (update && (update.cid !== post.cid || update.pendingApproval || isHiddenProfileEntry(update))) return;
  if (post.pendingApproval || isHiddenProfileEntry(post) || post.state === 'failed' || post.state === 'unconfirmed') return;
  if (post.author?.name || record.author?.name) return;
  if (typeof record.signature?.signature !== 'string' || !/^[A-Za-z0-9+/]{86}(?:==)?$/.test(record.signature.signature)) return;
  const signer = getProfileSigner(record.signature);
  if (!signer || post.author?.address !== signer || (post.author.publicKey !== undefined && post.author.publicKey !== signer)) return;
  if (post.signature && (post.signature.publicKey !== record.signature.publicKey || post.signature.signature !== record.signature.signature)) return;
  return signer;
};

const profilePeer = ({ address, profileResolution, profileStatus, isOtherAuthor, blocked }: Profile) => {
  if (!isOtherAuthor || blocked || profileStatus !== 'found' || !isAuthorKey(address)) return;
  if (profileResolution?.state === 'succeeded' && !profileResolution.error && profileResolution.address === address) return address;
};

const StartMessage = ({ peer, children }: { peer: string; children: DmEntryProps['children'] }) => {
  const navigate = useNavigate();
  const hidden = useSyncExternalStore(
    watchDmOwner,
    () => isDmPeerHidden(peer),
    () => true,
  );
  if (hidden) return null;
  return children(() => beginDirectMessage(peer, navigate));
};

/** Both interfaces hand off only an unambiguous key. Mailbox discovery and verification belong to the inbox. */
const DmEntry = (props: DmEntryProps) => {
  const peer = 'post' in props ? postPeer(props.post) : profilePeer(props.profile);
  if (!peer) return null;
  return <StartMessage peer={peer}>{props.children}</StartMessage>;
};

export default DmEntry;
