import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAccount, useCommunity } from '@bitsocial/bitsocial-react-hooks';
import { updateForgeHosting } from '../../hooks/use-forge-hosting';
import { getBackupAddress, useHasLocalProfile, useProfileStore } from '../../stores/use-profile-store';

const loadLocalProfile = () => import('../../lib/local-profile');

export const LocalProfileAction = ({ className, retry, rotate }: { className?: string; retry?: boolean; rotate?: boolean }) => {
  const { t } = useTranslation();
  const account = useAccount();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const start = () => {
    if (!account || pending) return;
    setPending(true);
    setError('');
    void loadLocalProfile()
      .then(({ startLocalProfile }) => startLocalProfile(account, rotate))
      .then(async (address) => {
        if (account.forgeHosting?.profile) await updateForgeHosting(account.id, ({ profile: _profile, ...hosting }) => hosting);
        useProfileStore.getState().update(address, { local: true });
      })
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : String(cause)))
      .finally(() => setPending(false));
  };
  return (
    <>
      <button type='button' className={className} disabled={pending} onClick={start}>
        {pending ? t('loading') : retry ? t('retry') : t('profile_local')}
      </button>
      {error && <span role='alert'>{t('create_profile_failed', { error })}</span>}
    </>
  );
};

const ProfilePreferences = ({ address, started }: { address: string; started?: boolean }) => {
  const { t } = useTranslation();
  const enabled = useProfileStore((state) => state.profiles[address]?.backup !== false);
  const update = useProfileStore((state) => state.update);
  return (
    <div>
      {started !== undefined && (
        <div>
          {t('profile_local')} · {started ? t('online') : t('offline')} {!started && <LocalProfileAction retry />}
        </div>
      )}
      <label>
        <input type='checkbox' checked={enabled} onChange={(event) => update(address, { backup: event.target.checked })} /> {t('profile_backup')}
      </label>
    </div>
  );
};

export const SubmitProfilePreference = ({ destination }: { destination?: string }) => {
  const account = useAccount();
  const local = useHasLocalProfile(account);
  const signer = account?.signer?.address;
  const cached = useCommunity(signer ? { community: { publicKey: signer }, onlyIfCached: true } : undefined);
  const address = getBackupAddress(account, local, cached);
  if (!address || !destination || address === destination) return null;
  return <ProfilePreferences address={address} />;
};

export default ProfilePreferences;
