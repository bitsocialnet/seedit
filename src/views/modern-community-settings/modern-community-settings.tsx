import { type FormEvent, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import type { Role } from '@bitsocial/bitsocial-react-hooks';
import useCommunitySettings from '../../hooks/use-community-settings';
import { useCommunityGalleryLimitDraft, useCommunityModeratorsDraft, useCommunityRulesDraft, useProfileAvatarDraft } from '../../hooks/use-community-settings-draft';
import useIsCommunityOffline from '../../hooks/use-is-community-offline';
import useStateString from '../../hooks/use-state-string';
import { BSO_NAMES_URL, getDisplayAddress } from '../../lib/utils/address-utils';
import { getCommunityPath } from '../../lib/utils/community-route-utils';
import useCommunitySettingsStore from '../../stores/use-community-settings-store';
import { CommunityDirectory, CommunitySignIn, CreatedCommunityLinks, CreationOptions, ForgeCommunityHosting, PostLinkRules } from '../../components/community-creation';
import { AppearanceFields } from '../../components/community-appearance';
import CommunityReachabilityAlert from '../../components/community-reachability-alert';
import Markdown from '../../components/markdown';
import { CloseIcon, ExternalLinkIcon, PlusIcon } from '../../components/modern-icons';
import { ModernColumns, modernStyles } from '../../components/modern-layout';
import { SettingsSection, settingsStyles } from '../../components/modern-settings-section';
import ChallengeEditor from './challenge-editor';
import styles from './modern-community-settings.module.css';

const RELEASES_URL = 'https://github.com/bitsocialnet/seedit/releases/latest';
const MODERATOR_ROLES: Role['role'][] = ['moderator', 'admin', 'owner'];

const capitalize = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;

// Each field reads its own part of the draft, so typing in one leaves the others alone.

const TitleField = ({ isReadOnly }: { isReadOnly: boolean }) => {
  const { t } = useTranslation();
  const title = useCommunitySettingsStore((state) => state.title);
  const setDraft = useCommunitySettingsStore((state) => state.setCommunitySettingsStore);
  if (isReadOnly && !title) return null;

  return (
    <SettingsSection id='title' title={t('title')} description={t('a_short_title')}>
      {isReadOnly ? (
        <p className={styles.value}>{title}</p>
      ) : (
        <input
          className={`${settingsStyles.input} ${styles.fullWidth}`}
          aria-labelledby='title-title'
          value={title ?? ''}
          maxLength={100}
          onChange={(event) => setDraft({ title: event.target.value })}
        />
      )}
    </SettingsSection>
  );
};

const ProfileAvatarField = ({ isReadOnly }: { isReadOnly: boolean }) => {
  const { t } = useTranslation();
  const { avatarUrl, setAvatarUrl } = useProfileAvatarDraft();
  if (isReadOnly && !avatarUrl) return null;
  return (
    <SettingsSection id='avatar-url' title={t('avatar_url')}>
      {isReadOnly ? (
        <p className={styles.value}>{avatarUrl}</p>
      ) : (
        <div className={settingsStyles.controls}>
          <input
            className={settingsStyles.input}
            id='profile-avatar-url'
            name='avatarUrl'
            aria-labelledby='avatar-url-title'
            type='url'
            value={avatarUrl}
            autoCapitalize='none'
            autoCorrect='off'
            spellCheck={false}
            onChange={(event) => setAvatarUrl(event.target.value)}
          />
          <button type='button' className={modernStyles.secondaryButton} disabled={!avatarUrl} onClick={() => setAvatarUrl('')}>
            <span className={modernStyles.sentenceCase}>{t('remove')}</span>
          </button>
        </div>
      )}
    </SettingsSection>
  );
};

const DescriptionField = ({ isReadOnly }: { isReadOnly: boolean }) => {
  const { t } = useTranslation();
  const description = useCommunitySettingsStore((state) => state.description);
  const setDraft = useCommunitySettingsStore((state) => state.setCommunitySettingsStore);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const showPreview = isReadOnly || (isPreviewing && Boolean(description));
  if (isReadOnly && !description) return null;

  return (
    <SettingsSection id='description' title={t('description')} description={t('shown_in_sidebar')}>
      {!isReadOnly && (
        <div className={styles.toolbar}>
          <button type='button' className={styles.toggle} aria-pressed={showPreview} disabled={!description} onClick={() => setIsPreviewing(!isPreviewing)}>
            <span className={modernStyles.sentenceCase}>{t('preview')}</span>
          </button>
        </div>
      )}
      {showPreview ? (
        <div className={isReadOnly ? styles.value : styles.preview}>
          <Markdown content={description ?? ''} />
        </div>
      ) : (
        <textarea
          className={`${settingsStyles.textarea} ${styles.prose}`}
          aria-labelledby='description-title'
          value={description ?? ''}
          onChange={(event) => setDraft({ description: event.target.value })}
        />
      )}
    </SettingsSection>
  );
};

const AddressField = ({ isReadOnly, publicKey }: { isReadOnly: boolean; publicKey: string | undefined }) => {
  const { t } = useTranslation();
  const address = useCommunitySettingsStore((state) => state.address);
  const setDraft = useCommunitySettingsStore((state) => state.setCommunitySettingsStore);

  return (
    <SettingsSection id='address' title={t('address')} description={t('address_setting_info')}>
      {isReadOnly ? (
        <p className={`${styles.value} ${settingsStyles.mono}`}>{getDisplayAddress(address)}</p>
      ) : (
        <>
          <input
            className={`${settingsStyles.input} ${styles.fullWidth}`}
            aria-labelledby='address-title'
            value={getDisplayAddress(address)}
            autoCapitalize='off'
            autoCorrect='off'
            spellCheck={false}
            onChange={(event) => setDraft({ address: event.target.value })}
          />
          {publicKey && (
            <details className={styles.help}>
              <summary>{t('bso_address_help_title')}</summary>
              <ol>
                <li>
                  {t('bso_address_registry_step')}{' '}
                  <a className={settingsStyles.link} href={BSO_NAMES_URL} target='_blank' rel='noopener noreferrer'>
                    chain.bitsocial.net/names
                  </a>
                </li>
                <li>
                  {t('bso_address_record_step')} <code>{publicKey}</code>
                </li>
                <li>{t('bso_community_address_finish')}</li>
              </ol>
            </details>
          )}
        </>
      )}
    </SettingsSection>
  );
};

const RulesEditor = ({ isReadOnly }: { isReadOnly: boolean }) => {
  const { t } = useTranslation();
  const { rules, addRule, setRule, removeRule } = useCommunityRulesDraft();
  // the rule just added takes focus once it renders
  const focusNewRule = useRef(false);
  if (isReadOnly && !rules?.length) return null;

  return (
    <SettingsSection id='rules' title={t('rules')} description={t('shown_in_sidebar')}>
      {isReadOnly ? (
        <ol className={styles.readOnlyList}>
          {rules?.map((rule, index) => (
            <li key={index}>{rule}</li>
          ))}
        </ol>
      ) : (
        <>
          <ol className={styles.list}>
            {rules?.map((rule, index) => (
              <li key={index} className={styles.listRow}>
                <span className={styles.listNumber} aria-hidden='true'>
                  {index + 1}.
                </span>
                <input
                  ref={(node) => {
                    if (node && focusNewRule.current && index === rules.length - 1) {
                      node.focus();
                      focusNewRule.current = false;
                    }
                  }}
                  className={settingsStyles.input}
                  aria-label={`Rule ${index + 1}`}
                  value={rule}
                  onChange={(event) => setRule(index, event.target.value)}
                />
                <button type='button' className={styles.iconButton} aria-label={`Remove rule ${index + 1}`} onClick={() => removeRule(index)}>
                  <CloseIcon size={16} />
                </button>
              </li>
            ))}
          </ol>
          <button
            type='button'
            className={`${modernStyles.secondaryButton} ${settingsStyles.button}`}
            onClick={() => {
              focusNewRule.current = true;
              addRule();
            }}
          >
            <PlusIcon size={16} />
            <span className={modernStyles.sentenceCase}>{t('add_rule')}</span>
          </button>
        </>
      )}
    </SettingsSection>
  );
};

const GalleryLimitField = ({ features, isReadOnly }: { features: Record<string, unknown> | undefined; isReadOnly: boolean }) => {
  const { t } = useTranslation();
  const { maxPostGalleryItems, maxAllowed, setMaxPostGalleryItems } = useCommunityGalleryLimitDraft(features);
  if (isReadOnly && !maxPostGalleryItems) return null;

  return (
    <SettingsSection id='gallery' title={t('gallery')} description={t('gallery_setting_info', { max: maxAllowed })}>
      {isReadOnly ? (
        <p className={styles.value}>{maxPostGalleryItems}</p>
      ) : (
        <input
          className={`${settingsStyles.input} ${styles.galleryLimit}`}
          aria-labelledby='gallery-title'
          type='number'
          inputMode='numeric'
          min={0}
          // a larger limit set elsewhere stays valid until it is changed, so it does not block saving other settings
          max={Math.max(maxAllowed, maxPostGalleryItems)}
          step={1}
          placeholder='0'
          value={maxPostGalleryItems || ''}
          onChange={(event) => setMaxPostGalleryItems(event.target.valueAsNumber)}
        />
      )}
    </SettingsSection>
  );
};

const ModeratorsEditor = ({ isReadOnly }: { isReadOnly: boolean }) => {
  const { t } = useTranslation();
  const { roles, addModerator, setModeratorAddress, setModeratorRole, removeModerator } = useCommunityModeratorsDraft();
  const moderators = Object.entries(roles ?? {});
  const focusNewModerator = useRef(false);
  if (isReadOnly && moderators.length === 0) return null;

  return (
    <SettingsSection id='moderators' title={t('moderators')} description={t('moderators_setting_info')}>
      {isReadOnly ? (
        <ul className={styles.readOnlyList}>
          {moderators.map(([address, { role }]) => (
            <li key={address} className={styles.moderator}>
              {/* Author pages need a comment to open from, so a moderator is shown without a link, as in the community rail. */}
              <span className={settingsStyles.mono} title={address}>
                u/{getDisplayAddress(address)}
              </span>
              <span className={styles.badge}>{role}</span>
            </li>
          ))}
        </ul>
      ) : (
        <>
          <ul className={styles.list}>
            {moderators.map(([address, { role }], index) => (
              <li key={index} className={styles.listRow}>
                <input
                  ref={(node) => {
                    if (node && focusNewModerator.current && index === moderators.length - 1) {
                      node.focus();
                      focusNewModerator.current = false;
                    }
                  }}
                  className={settingsStyles.input}
                  aria-label={`Moderator ${index + 1} address`}
                  placeholder='u/address.bso'
                  value={getDisplayAddress(address)}
                  autoCapitalize='off'
                  autoCorrect='off'
                  spellCheck={false}
                  onChange={(event) => setModeratorAddress(index, event.target.value)}
                />
                <select
                  className={settingsStyles.select}
                  aria-label={`Moderator ${index + 1} role`}
                  value={role}
                  onChange={(event) => setModeratorRole(address, event.target.value as Role['role'])}
                >
                  {MODERATOR_ROLES.map((moderatorRole) => (
                    <option key={moderatorRole} value={moderatorRole}>
                      {moderatorRole}
                    </option>
                  ))}
                </select>
                <button type='button' className={styles.iconButton} aria-label={`Remove moderator ${index + 1}`} onClick={() => removeModerator(address)}>
                  <CloseIcon size={16} />
                </button>
              </li>
            ))}
          </ul>
          <button
            type='button'
            className={`${modernStyles.secondaryButton} ${settingsStyles.button}`}
            onClick={() => {
              focusNewModerator.current = true;
              addModerator();
            }}
          >
            <PlusIcon size={16} />
            <span className={modernStyles.sentenceCase}>{t('add_moderator')}</span>
          </button>
        </>
      )}
    </SettingsSection>
  );
};

/** Creating a community needs a full node, which the browser does not run; the desktop app does. */
const CreateNeedsFullNode = () => {
  const { t } = useTranslation();
  const [explanation] = t('create_community_warning').split('\n\n');
  return (
    <div className={settingsStyles.sections}>
      <SettingsSection title={t('create_community')}>
        <p className={styles.prose}>{explanation}</p>
        <a className={`${modernStyles.primaryButton} ${styles.download}`} href={RELEASES_URL} target='_blank' rel='noopener noreferrer'>
          Download Seedit desktop
          <ExternalLinkIcon size={16} />
        </a>
      </SettingsSection>
    </div>
  );
};

/**
 * A community's settings, or a new community's, in the modern interface. Visitors see what the community publishes;
 * owners and admins edit it, and only the node that runs it can read and change its challenges.
 */
const ModernCommunitySettings = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const {
    community,
    communityAddress,
    forgeAddress,
    features,
    hasLoaded,
    loadError,
    hasFailedToLoad,
    isCreating,
    isAuthorProfile,
    createStatus,
    createsOnDefaultHost,
    creationResult,
    directoryChoice,
    waitingForDirectory,
    hostError,
    isHostedHere,
    isOwnerOrAdmin,
    isReadOnly,
    isChallengesReadOnly,
    canFetchThumbnails,
    challengeNames,
    challengesSettings,
    isSaving,
    isDeleting,
    error,
    save,
    create,
    remove,
  } = useCommunitySettings();
  const { isOffline, offlineTitle } = useIsCommunityOffline(community || {});
  const loadingState = useStateString(community);

  // "Saved" shows until the draft changes again.
  const publishOptions = useCommunitySettingsStore((state) => state.publishCommunityEditOptions);
  const [savedOptions, setSavedOptions] = useState<unknown>();
  const isSaved = savedOptions === publishOptions && !error && !isSaving;

  const heading = capitalize(t(isCreating ? 'create_community' : 'community_settings', { interpolation: { escapeValue: false } }));
  useEffect(() => {
    document.title = `${heading} - Seedit`;
  }, [heading]);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [communityAddress, isCreating]);

  const displayAddress = getDisplayAddress(community?.shortAddress || communityAddress);
  const header = (
    <header className={settingsStyles.header}>
      <h1 className={settingsStyles.heading}>{heading}</h1>
      {!isCreating && communityAddress && (
        <Link to={getCommunityPath(communityAddress)} className={styles.subheading}>
          s/{displayAddress}
        </Link>
      )}
    </header>
  );

  const hostErrorMessage = hostError && t('community_host_failed', { error: hostError, interpolation: { escapeValue: false } });

  if (isCreating && (creationResult || createStatus === 'sign-in')) {
    return (
      <ModernColumns>
        {header}
        <div className={settingsStyles.sections}>
          <div className={settingsStyles.section}>
            {creationResult ? (
              <CreatedCommunityLinks result={creationResult} buttonClassName={modernStyles.secondaryButton} />
            ) : (
              <CommunitySignIn buttonClassName={modernStyles.secondaryButton} />
            )}
          </div>
        </div>
      </ModernColumns>
    );
  }

  if (isCreating && createStatus !== 'ready') {
    return (
      <ModernColumns>
        {header}
        {createStatus === 'unavailable' ? (
          <CreateNeedsFullNode />
        ) : (
          <p className={`${settingsStyles.status} ${styles.loading}`} role='status'>
            {createStatus === 'failed' ? <span className={settingsStyles.statusError}>{hostErrorMessage}</span> : `${t('loading')}…`}
          </p>
        )}
      </ModernColumns>
    );
  }

  if (!isCreating && !hasLoaded) {
    return (
      <ModernColumns>
        {header}
        {communityAddress && <ForgeCommunityHosting address={forgeAddress} buttonClassName={modernStyles.secondaryButton} />}
        <p className={`${settingsStyles.status} ${styles.loading}`} role='status'>
          {loadError?.message ? (
            <span className={settingsStyles.statusError}>{loadError.message}</span>
          ) : hasFailedToLoad ? (
            t('failed')
          ) : (
            loadingState || `${t('loading')}…`
          )}
        </p>
      </ModernColumns>
    );
  }

  const busy = isSaving || isDeleting;
  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    if (isCreating) {
      await create();
    } else if (!(await save())) {
      setSavedOptions(publishOptions);
    }
  };

  const handleDelete = async () => {
    // a failed delete shows its error in the save bar
    if ((await remove()).deleted) navigate('/', { replace: true });
  };

  return (
    <ModernColumns>
      {header}
      {isReadOnly && !isOwnerOrAdmin && <p className={settingsStyles.notice}>{t('owner_settings_notice')}</p>}
      {!isCreating && isOffline && <p className={settingsStyles.notice}>{offlineTitle}</p>}
      {!isCreating && hostErrorMessage && <p className={settingsStyles.notice}>{hostErrorMessage}</p>}
      {!isCreating && <CommunityReachabilityAlert className={settingsStyles.notice} isHostedHere={isHostedHere} />}
      <form className={settingsStyles.sections} onSubmit={handleSubmit}>
        <fieldset className={styles.fields} disabled={busy} inert={busy}>
          {isCreating && (
            <SettingsSection title={<label htmlFor='community-directory'>{t('directories')}</label>}>
              <CommunityDirectory choice={directoryChoice} selectClassName={settingsStyles.select} />
              {createsOnDefaultHost && <ForgeCommunityHosting />}
            </SettingsSection>
          )}
          {!isCreating && communityAddress && <ForgeCommunityHosting address={forgeAddress} buttonClassName={modernStyles.secondaryButton} />}
          <TitleField isReadOnly={isReadOnly} />
          {isAuthorProfile && <ProfileAvatarField isReadOnly={isReadOnly} />}
          <DescriptionField isReadOnly={isReadOnly} />
          {!isCreating && <AddressField isReadOnly={isReadOnly} publicKey={community?.publicKey} />}
          <RulesEditor isReadOnly={isReadOnly} />
          <CreationOptions isCreating={isCreating}>
            {!isAuthorProfile && !isReadOnly && (
              <SettingsSection id='community-appearance' title={t('community_appearance')}>
                <AppearanceFields inputClassName={settingsStyles.input} buttonClassName={modernStyles.secondaryButton} />
              </SettingsSection>
            )}
            <GalleryLimitField features={features} isReadOnly={isReadOnly} />
            <SettingsSection id='post-links' title={t('post_link_rules')}>
              <PostLinkRules features={features} isReadOnly={isReadOnly} canFetchThumbnails={canFetchThumbnails} />
            </SettingsSection>
            <ModeratorsEditor isReadOnly={isReadOnly} />
            <ChallengeEditor
              publishedChallenges={community?.challenges}
              challengeNames={challengeNames}
              challengesSettings={challengesSettings}
              isReadOnly={isChallengesReadOnly}
              isCreating={isCreating}
            />
          </CreationOptions>
          {!isCreating && !isReadOnly && communityAddress && (
            <SettingsSection id='json' title={t('json_settings')} description={t('json_settings_info')}>
              <Link
                to={`${getCommunityPath(communityAddress)}/settings/editor`}
                className={`${modernStyles.secondaryButton} ${settingsStyles.button} ${styles.fitContent}`}
              >
                <span className={modernStyles.sentenceCase}>{t('edit')}</span>
              </Link>
            </SettingsSection>
          )}
        </fieldset>
        {!isCreating && !isReadOnly && (
          <SettingsSection id='delete' title={t('delete_community')} description={t('delete_community_description')}>
            <button
              type='button'
              className={`${modernStyles.secondaryButton} ${settingsStyles.button} ${settingsStyles.danger} ${styles.fitContent}`}
              disabled={busy}
              onClick={() => void handleDelete()}
            >
              <span className={modernStyles.sentenceCase}>{isDeleting ? `${t('deleting')}…` : t('delete_community')}</span>
            </button>
          </SettingsSection>
        )}
        {!isReadOnly && (
          <div className={styles.saveBar}>
            <p className={settingsStyles.status} role='status'>
              {error ? (
                <span className={settingsStyles.statusError}>{error.message}</span>
              ) : isSaving ? (
                `${t('saving')}…`
              ) : isSaved ? (
                <span className={settingsStyles.statusSuccess}>{t('settings_saved', { communityAddress: displayAddress })}</span>
              ) : null}
            </p>
            <button type='submit' className={modernStyles.primaryButton} disabled={busy || waitingForDirectory}>
              <span className={modernStyles.sentenceCase}>{isCreating ? t('create_community') : t('save_options')}</span>
            </button>
          </div>
        )}
      </form>
    </ModernColumns>
  );
};

export default ModernCommunitySettings;
