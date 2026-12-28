import { useTranslation } from 'react-i18next';
import { useAccount } from '@bitsocial/bitsocial-react-hooks';
import useCommunityPreference from '../../hooks/use-community-preference';
import { savePreference } from '../../lib/utils/community-preferences';
import styles from './ignored-roles.module.css';

export const IgnoreRole = ({ address, onIgnore }: { address: string; onIgnore: (address: string) => void }) => {
  const { t } = useTranslation();
  const ignore = () => {
    if (window.confirm(t('ignore_role_confirm', { address }))) onIgnore(address);
  };
  return (
    <button className={styles.action} type='button' onClick={ignore} aria-label={t('ignore_role') + ' s/' + address}>
      {t('ignore_role')}
    </button>
  );
};

/** Leave undo reachable even when ignoring the last role empties the list. */
export const IgnoredRoles = () => {
  const { t } = useTranslation();
  const id = useAccount()?.id;
  const ignored = useCommunityPreference('ignored-roles', id);
  if (!id || !ignored.length) return null;
  return (
    <details className={styles.ignored}>
      <summary>
        {t('ignored_roles')} ({ignored.length})
      </summary>
      {ignored.map((address) => (
        <div key={address}>
          <bdi>s/{address}</bdi>{' '}
          <button
            className={styles.action}
            type='button'
            aria-label={t('unhide') + ' s/' + address}
            onClick={() =>
              savePreference(
                'ignored-roles',
                id,
                ignored.filter((entry) => entry !== address),
              )
            }
          >
            {t('unhide')}
          </button>
        </div>
      ))}
    </details>
  );
};
