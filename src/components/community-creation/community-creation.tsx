import { type ReactNode, useState } from 'react';
import { useAccount } from '@bitsocial/bitsocial-react-hooks';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { restoreCommunityKey } from '../../hooks/use-forge-hosting';
import type useCommunitySettings from '../../hooks/use-community-settings';
import type { CreatedCommunity } from '../../hooks/use-community-settings';
import { getForgeHttpOrigin, getForgeRpcUrl, readForgeHosting } from '../../lib/forge-hosting';
import { getCommunityPath } from '../../lib/utils/community-route-utils';
import { COMMUNITY_REQUIREMENTS_URL, getDirectoryCommunityProposalUrl } from '../../lib/utils/directory-proposal-utils';
import { exportFile } from '../../lib/utils/file-export-utils';
import { getPostLinkRequirements } from '../../lib/utils/post-link-utils';
import useCommunitySettingsStore from '../../stores/use-community-settings-store';
import useSignInModalStore from '../../stores/use-sign-in-modal-store';
import styles from './community-creation.module.css';

type DirectoryChoice = ReturnType<typeof useCommunitySettings>['directoryChoice'];

const ThumbnailSetting = () => {
  const { t } = useTranslation();
  const settings = useCommunitySettingsStore((state) => state.settings);
  const setDraft = useCommunitySettingsStore((state) => state.setCommunitySettingsStore);
  return (
    <>
      <label>
        <input
          type='checkbox'
          name='fetchThumbnailUrls'
          checked={settings?.fetchThumbnailUrls === true}
          aria-describedby='community-thumbnail-warning'
          onChange={(event) => setDraft({ settings: { ...settings, fetchThumbnailUrls: event.target.checked } })}
        />
        {t('fetch_community_thumbnails')}
      </label>
      <p id='community-thumbnail-warning'>{t('community_thumbnail_warning')}</p>
    </>
  );
};

export const PostLinkRules = ({ features, isReadOnly, canFetchThumbnails }: { features?: Record<string, unknown>; isReadOnly: boolean; canFetchThumbnails: boolean }) => {
  const { t } = useTranslation();
  const draft = useCommunitySettingsStore((state) => state.postLinkRequirements);
  const setDraft = useCommunitySettingsStore((state) => state.setCommunitySettingsStore);
  const { requirePostLink, requirePostLinkIsMedia } = getPostLinkRequirements(features, isReadOnly ? undefined : draft);
  if (isReadOnly) {
    return <p className={styles.info}>{requirePostLinkIsMedia ? t('post_requires_media') : requirePostLink ? t('post_requires_link') : t('optional')}</p>;
  }

  return (
    <div className={styles.linkRules}>
      <label>
        <input
          type='checkbox'
          name='requirePostLink'
          checked={requirePostLink}
          disabled={requirePostLinkIsMedia}
          onChange={(event) => setDraft({ postLinkRequirements: { ...draft, requirePostLink: event.target.checked } })}
        />
        {t('post_requires_link')}
      </label>
      <label>
        <input
          type='checkbox'
          name='requirePostLinkIsMedia'
          checked={requirePostLinkIsMedia}
          onChange={(event) => setDraft({ postLinkRequirements: { ...draft, requirePostLinkIsMedia: event.target.checked } })}
        />
        {t('post_requires_media')}
      </label>
      {canFetchThumbnails && <ThumbnailSetting />}
    </div>
  );
};

export const CommunityDirectory = ({ choice, selectClassName }: { choice: DirectoryChoice; selectClassName?: string }) => {
  const { t } = useTranslation();
  const { codes, directoryCode, directory, select, disabled } = choice;
  return (
    <div className={styles.info}>
      <select
        id='community-directory'
        name='directory'
        className={selectClassName}
        value={directoryCode}
        disabled={disabled}
        aria-describedby={directoryCode ? 'default-communities-notice directory-requirements' : 'default-communities-notice'}
        onChange={(event) => select(event.target.value)}
      >
        <option value=''>{t('custom_community')}</option>
        {codes.map((code) => (
          <option key={code} value={code}>
            s/{code}
          </option>
        ))}
      </select>
      <p id='default-communities-notice'>{t('create_default_communities_notice')}</p>
      {directoryCode && (
        <div id='directory-requirements'>
          <p>
            {t('community_directory_proposal')}{' '}
            <a href={COMMUNITY_REQUIREMENTS_URL} target='_blank' rel='noopener noreferrer'>
              GitHub ↗
            </a>
          </p>
          {!directory.list ? (
            <p role='status'>{directory.error ? t('failed') : t('loading')}</p>
          ) : directory.list.rules?.length ? (
            <>
              <strong>
                s/{directoryCode} · {t('rules')}
              </strong>
              <ol>
                {directory.list.rules.map((rule) => (
                  <li key={rule}>{rule}</li>
                ))}
              </ol>
            </>
          ) : null}
        </div>
      )}
    </div>
  );
};

export const CreationOptions = ({ isCreating, children }: { isCreating: boolean; children: ReactNode }) => {
  const { t } = useTranslation();
  if (!isCreating) return children;
  return (
    <details className={styles.advanced}>
      <summary>{t('advanced')}</summary>
      {children}
    </details>
  );
};

export const CommunitySignIn = ({ buttonClassName }: { buttonClassName?: string }) => {
  const { t } = useTranslation();
  const open = useSignInModalStore((state) => state.open);
  return (
    <div className={styles.info}>
      <p>{t('community_host_plan')}</p>
      <div className={styles.actions}>
        <button type='button' className={buttonClassName} onClick={() => open('signup')}>
          {t('sign_up')}
        </button>
        <button type='button' className={buttonClassName} onClick={() => open('login')}>
          {t('log_in')}
        </button>
      </div>
    </div>
  );
};

/** Forge exports community data. The anchor key stays on devices where it was created or restored. */
export const ForgeCommunityHosting = ({ address, buttonClassName }: { address?: string; buttonClassName?: string }) => {
  const { t } = useTranslation();
  const account = useAccount();
  const [error, setError] = useState<string>();
  const hosted = address ? readForgeHosting(account).communities[address] : undefined;
  const config = getForgeRpcUrl();
  const { signedIn } = readForgeHosting(account);
  const rpcUrl = !signedIn || signedIn.service.node === config ? config : undefined;
  if (address ? !hosted || hosted.deletedAt : !rpcUrl) return null;
  // The local key remains useful even when the configured host is down or has changed.
  const dashboard =
    rpcUrl && address && hosted?.forgeRpcUrl === rpcUrl ? `${getForgeHttpOrigin(rpcUrl)}/dashboard?account=app#community/${encodeURIComponent(address)}` : undefined;
  const anchorPrivateKey = hosted?.anchorPrivateKey;
  const saveKey = async () => {
    if (!address || !anchorPrivateKey) return;
    setError(undefined);
    try {
      await exportFile({ fileName: `seedit-anchor-${address.slice(0, 12)}.json`, content: JSON.stringify({ address, anchorPrivateKey }, null, 2) });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  };
  return (
    <div className={styles.info}>
      {(!address || dashboard) && <p>{t(address ? 'community_self_host' : 'community_host_plan')}</p>}
      {address && !anchorPrivateKey && (
        <label>
          {t('community_key_on_other_device')}{' '}
          <input
            type='file'
            accept='.json'
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (!file || !account?.id) return;
              setError(undefined);
              void restoreCommunityKey(account.id, address, file).catch(() => setError(t('failed')));
            }}
          />
        </label>
      )}
      <div className={styles.actions}>
        {anchorPrivateKey && (
          <button type='button' className={buttonClassName} onClick={saveKey}>
            {t('community_backup')}
          </button>
        )}
        {dashboard && (
          <a href={dashboard} target='_blank' rel='noopener noreferrer'>
            Forge RPC · Export ↗
          </a>
        )}
      </div>
      {error && <p role='alert'>{error}</p>}
    </div>
  );
};

export const CreatedCommunityLinks = ({ result, buttonClassName }: { result: CreatedCommunity; buttonClassName?: string }) => {
  const { t } = useTranslation();
  const { address, directoryCode, startError } = result;
  return (
    <div className={styles.info}>
      <Link to={getCommunityPath(address)}>s/{address}</Link>
      {startError && (
        <p role='alert'>
          {t('community_offline_info')} {startError}
        </p>
      )}
      {directoryCode && (
        <>
          <p>{t('community_directory_proposal')}</p>
          <a href={getDirectoryCommunityProposalUrl(directoryCode, address)} target='_blank' rel='noopener noreferrer'>
            {t('submit_community')} · s/{directoryCode} ↗
          </a>
        </>
      )}
      <ForgeCommunityHosting address={address} buttonClassName={buttonClassName} />
    </div>
  );
};
