import { useEffect } from 'react';
import { Navigate, useLocation, useParams } from 'react-router-dom';
import { useAccount } from '@bitsocial/bitsocial-react-hooks';
import { useOwnProfileAddress } from '../../hooks/use-author-profile';
import { useSignIn } from '../../hooks/use-sign-in';
import { getProfileLinkState, getProfilePath, getProfileTab } from '../../lib/utils/view-utils';
import useSignInModalStore from '../../stores/use-sign-in-modal-store';

/**
 * /profile and its tabs lead to the account's own profile at /u/<address>. Where sign-up is available and nobody signed
 * in, there is no profile yet: sign-up opens over the home page.
 */
const OwnProfileRedirect = () => {
  const location = useLocation();
  const account = useAccount();
  const { available, signedIn } = useSignIn();
  const ownProfileAddress = useOwnProfileAddress();
  const openSignIn = useSignInModalStore((state) => state.open);
  const needsSignUp = Boolean(account) && available && !signedIn;

  useEffect(() => {
    if (needsSignUp) openSignIn('signup');
  }, [needsSignUp, openSignIn]);

  // Whose profile this is is only known once the account loads.
  if (!account) return null;
  if (needsSignUp || !ownProfileAddress) return <Navigate to='/' replace />;
  const pathname = getProfilePath(ownProfileAddress, getProfileTab(location.pathname));
  return <Navigate to={{ pathname, search: location.search, hash: location.hash }} replace />;
};

const isAuthorTab = (segment: string | undefined): segment is 'comments' | 'submitted' => segment === 'comments' || segment === 'submitted';

/** Author pages used to open at one of the author's comments; that comment now travels with the link to their profile. */
const AuthorRedirect = ({ authorAddress }: { authorAddress: string }) => {
  const { pathname, search, hash } = useLocation();
  const { commentCid } = useParams();
  // /u/<address>/comments/<cid>[/comments|/submitted][/<sort>[/<time filter>]]; links once left the cid out.
  const section = pathname.split('/')[5];
  const tab = isAuthorTab(commentCid) ? commentCid : isAuthorTab(section) ? section : 'overview';
  const state = getProfileLinkState(isAuthorTab(commentCid) ? undefined : commentCid);
  return <Navigate to={{ pathname: getProfilePath(authorAddress, tab), search, hash }} state={state} replace />;
};

/** Sends the old profile routes, /profile[/<tab>] and /u/<address>/comments/<cid>[/...], to the profile at /u/<address>. */
const ProfileRedirect = () => {
  const { authorAddress } = useParams();
  return authorAddress ? <AuthorRedirect authorAddress={authorAddress} /> : <OwnProfileRedirect />;
};

export default ProfileRedirect;
