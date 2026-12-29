import { type FormEvent, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type Comment, useAccount, useCommunity } from '@bitsocial/bitsocial-react-hooks';
import { getCommunityIdentifier } from '../../hooks/use-community-identifier';
import { useDefaultSubscriptionAddresses } from '../../hooks/use-default-subscriptions';
import usePostGalleryDraft from '../../hooks/use-post-gallery-draft';
import usePostMediaDropzone from '../../hooks/use-post-media-dropzone';
import useSubmitPost from '../../hooks/use-submit-post';
import { getDisplayAddress, getShortDisplayAddress } from '../../lib/utils/address-utils';
import { isResolvableCommunityAddress } from '../../lib/utils/community-route-utils';
import { getLinkMediaInfo, type GalleryMediaInfo } from '../../lib/utils/media-utils';
import { isValidURL } from '../../lib/utils/url-utils';
import usePublishPostStore from '../../stores/use-publish-post-store';
import { SubmitProfilePreference } from '../../components/profile-preferences';
import PostFlairPicker from '../../components/post-flair-picker';
import CrosspostPreview from '../../components/crosspost-preview';
import Markdown from '../../components/markdown';
import ModernCommunityAbout from '../../components/modern-community-about';
import ModernCommunityAvatar from '../../components/modern-community-avatar';
import { CloseIcon } from '../../components/modern-icons';
import { ModernColumns, modernStyles } from '../../components/modern-layout';
import { PostMedia } from '../../components/modern-post-card';
import PostMediaWarning from '../../components/post-media-warning';
import styles from './modern-submit.module.css';

const MAX_SUGGESTIONS = 10;

const RequiredMark = () => (
  <span className={styles.required} aria-hidden='true'>
    *
  </span>
);

const SuggestedCommunity = ({ address, selected, onSelect }: { address: string; selected: boolean; onSelect: (address: string) => void }) => {
  // Only what is already cached: the suggestions must not start a network load for every community.
  const community = useCommunity({ community: getCommunityIdentifier(address), onlyIfCached: true });
  return (
    <button type='button' className={`${styles.chip} ${selected ? styles.chipSelected : ''}`} aria-pressed={selected} title={address} onClick={() => onSelect(address)}>
      <ModernCommunityAvatar address={address} avatarUrl={community?.suggested?.avatarUrl} />
      <span className={styles.chipLabel}>s/{getShortDisplayAddress(address)}</span>
    </button>
  );
};

const CommunityField = () => {
  const { t } = useTranslation();
  const subscriptions: string[] | undefined = useAccount()?.subscriptions;
  const hasSubscriptions = Boolean(subscriptions?.length);
  const defaultAddresses = useDefaultSubscriptionAddresses();
  const communityAddress = usePublishPostStore((state) => state.communityAddress);
  const setPublishPostStore = usePublishPostStore((state) => state.setPublishPostStore);
  const select = (address: string) => setPublishPostStore({ communityAddress: address } as Comment);

  // Without subscriptions, a sample of the default communities stands in.
  const suggestions = useMemo(
    () => (subscriptions?.length ? subscriptions : [...defaultAddresses].sort(() => 0.5 - Math.random())).slice(0, MAX_SUGGESTIONS),
    [subscriptions, defaultAddresses],
  );

  return (
    <div className={styles.field}>
      <label htmlFor='modern-submit-community' className={styles.label}>
        <span className={modernStyles.sentenceCase}>{t('submit_choose')}</span>
        <RequiredMark />
      </label>
      <div className={styles.inputWithIcon}>
        {isResolvableCommunityAddress(communityAddress) && <ModernCommunityAvatar address={communityAddress} />}
        <input
          id='modern-submit-community'
          className={styles.input}
          list='modern-submit-community-options'
          value={getDisplayAddress(communityAddress ?? '')}
          placeholder={t('community_address')}
          required
          autoCapitalize='off'
          autoCorrect='off'
          autoComplete='off'
          spellCheck={false}
          onChange={(event) => select(event.target.value.trim())}
        />
      </div>
      <datalist id='modern-submit-community-options'>
        {defaultAddresses.map((address) => (
          <option key={address} value={address} />
        ))}
      </datalist>
      {suggestions.length > 0 && (
        <div className={styles.suggestions}>
          <span className={`${styles.hint} ${modernStyles.sentenceCase}`}>{hasSubscriptions ? t('submit_subscriptions') : t('submit_subscriptions_notice')}</span>
          <div className={styles.chips}>
            {suggestions.map((address) => (
              <SuggestedCommunity key={address} address={address} selected={address === communityAddress} onSelect={select} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

const TitleField = () => {
  const { t } = useTranslation();
  const title = usePublishPostStore((state) => state.title);
  const setPublishPostStore = usePublishPostStore((state) => state.setPublishPostStore);
  return (
    <div className={styles.field}>
      <label htmlFor='modern-submit-title' className={styles.label}>
        <span className={modernStyles.sentenceCase}>{t('title')}</span>
        <RequiredMark />
      </label>
      <textarea
        id='modern-submit-title'
        className={`${styles.input} ${styles.titleInput}`}
        value={title ?? ''}
        rows={1}
        required
        onChange={(event) => setPublishPostStore({ title: event.target.value })}
      />
    </div>
  );
};

const BodyField = () => {
  const { t } = useTranslation();
  const content = usePublishPostStore((state) => state.content);
  const setPublishPostStore = usePublishPostStore((state) => state.setPublishPostStore);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const showPreview = isPreviewing && Boolean(content);

  return (
    <div className={styles.field}>
      <div className={styles.labelRow}>
        <label htmlFor='modern-submit-body' className={styles.label}>
          <span className={modernStyles.sentenceCase}>{t('text')}</span> <span className={styles.optional}>({t('optional')})</span>
        </label>
        <button type='button' className={styles.textButton} disabled={!content} aria-pressed={showPreview} onClick={() => setIsPreviewing(!isPreviewing)}>
          <span className={modernStyles.sentenceCase}>{t('preview')}</span>
        </button>
      </div>
      {showPreview ? (
        <div className={styles.preview}>
          <Markdown content={content || ''} />
        </div>
      ) : (
        <textarea
          id='modern-submit-body'
          className={`${styles.input} ${styles.bodyInput}`}
          value={content ?? ''}
          rows={6}
          onChange={(event) => setPublishPostStore({ content: event.target.value })}
        />
      )}
    </div>
  );
};

// Stays mounted while the draft is full, so it keeps owning a batch it started until the batch ends.
const UploadBox = ({ maxGalleryItems }: { maxGalleryItems: number }) => {
  const { t } = useTranslation();
  const { fileKinds, uploadPhase, freeSlots, getRootProps, getInputProps, isDragActive, chooseFile } = usePostMediaDropzone(maxGalleryItems);
  // Uploads are turned off in the preferences, or the draft takes no more files.
  if (fileKinds.length === 0 || (freeSlots === 0 && !uploadPhase)) return null;

  if (uploadPhase) {
    return (
      <div className={styles.dropzone} role='status'>
        <span className={styles.spinner} aria-hidden='true' />
        <span>{uploadPhase === 'checking' ? t('running_automated_checks') : t('uploading')}…</span>
      </div>
    );
  }

  return (
    <div {...getRootProps({ className: `${styles.dropzone} ${isDragActive ? styles.dragging : ''}` })}>
      <input {...getInputProps()} />
      <span>{t('drop_here_or')}</span>
      <button type='button' className={`${modernStyles.secondaryButton} ${styles.smallButton}`} onClick={() => void chooseFile()}>
        {t('choose_file')}
      </button>
      <span className={styles.hint}>{fileKinds.join(', ')}</span>
    </div>
  );
};

const GalleryThumbnail = ({ mediaInfo }: { mediaInfo: GalleryMediaInfo }) => {
  if (mediaInfo.type === 'video') return <video src={mediaInfo.url} muted preload='metadata' />;
  if (mediaInfo.type === 'audio') return <span className={styles.galleryAudio}>♪</span>;
  return <img src={mediaInfo.url} alt={mediaInfo.alt ?? ''} loading='lazy' />;
};

/** The post's media after its link, shown when the community takes a gallery or the draft already has one. */
const GalleryField = ({ maxGalleryItems, galleryError }: { maxGalleryItems: number; galleryError: string | undefined }) => {
  const { t } = useTranslation();
  const { mediaInfos, itemCount, canAddItems, url, urlError, changeUrl, addItem, removeItem } = usePostGalleryDraft(maxGalleryItems);

  return (
    <div className={styles.field}>
      <div className={styles.labelRow}>
        <label htmlFor='modern-submit-gallery-url' className={styles.label}>
          <span className={modernStyles.sentenceCase}>{t('gallery')}</span> <span className={styles.optional}>({t('optional')})</span>
        </label>
        <span className={styles.hint}>
          {itemCount}/{maxGalleryItems}
        </span>
      </div>
      {mediaInfos.length > 0 && (
        <ul className={styles.galleryItems}>
          {mediaInfos.map((mediaInfo, index) => (
            // A gallery can repeat a URL, and its items never reorder.
            <li key={index} className={styles.galleryItem}>
              <GalleryThumbnail mediaInfo={mediaInfo} />
              <button type='button' className={styles.galleryRemoveButton} aria-label={t('remove')} title={t('remove')} onClick={() => removeItem(index)}>
                <CloseIcon size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {galleryError ? (
        <p className={`${styles.hint} ${styles.error}`} role='alert'>
          {galleryError}
        </p>
      ) : (
        canAddItems && (
          <>
            <div className={styles.inputWithIcon}>
              <input
                id='modern-submit-gallery-url'
                className={styles.input}
                type='url'
                inputMode='url'
                value={url}
                placeholder='https://'
                aria-invalid={Boolean(urlError)}
                aria-describedby='modern-submit-gallery-hint'
                autoCapitalize='off'
                autoCorrect='off'
                autoComplete='off'
                spellCheck={false}
                onChange={(event) => changeUrl(event.target.value)}
                onKeyDown={(event) => {
                  // Enter adds the item instead of submitting the post, but not while an input method is composing.
                  if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    addItem();
                  }
                }}
              />
              <button type='button' className={`${modernStyles.secondaryButton} ${styles.smallButton}`} disabled={!url.trim()} onClick={addItem}>
                {t('add')}
              </button>
            </div>
          </>
        )
      )}
      {/* Files still fit an empty link when the gallery is full. */}
      <UploadBox maxGalleryItems={maxGalleryItems} />
      <p id='modern-submit-gallery-hint' className={`${styles.hint} ${urlError ? styles.error : ''}`}>
        {urlError ?? <span className={modernStyles.sentenceCase}>{t('gallery_description')}</span>}
      </p>
    </div>
  );
};

const MediaField = ({
  maxGalleryItems,
  linkRequired,
  linkRequirementError,
}: Pick<ReturnType<typeof useSubmitPost>, 'maxGalleryItems' | 'linkRequired' | 'linkRequirementError'>) => {
  const { t } = useTranslation();
  const link = usePublishPostStore((state) => state.link);
  const hasGallery = usePublishPostStore((state) => Boolean(state.gallery));
  const isUploadingGallery = usePublishPostStore((state) => state.mediaUpload === 'gallery');
  const crosspost = usePublishPostStore((state) => state.crosspost);
  const setPublishPostStore = usePublishPostStore((state) => state.setPublishPostStore);
  const isInvalidLink = Boolean(link && !isValidURL(link));

  if (crosspost) {
    return (
      <div className={styles.field}>
        <div className={styles.labelRow}>
          <span className={`${styles.label} ${modernStyles.sentenceCase}`}>{t('crosspost')}</span>
          <button type='button' className={styles.iconButton} aria-label={t('cancel')} onClick={() => setPublishPostStore({ crosspost: undefined })}>
            <CloseIcon size={16} />
          </button>
        </div>
        <div className={styles.crosspost}>
          <CrosspostPreview crosspost={crosspost} modern />
        </div>
        {linkRequirementError && (
          <p role='status' className={styles.error}>
            {linkRequirementError}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className={styles.field}>
      <label htmlFor='modern-submit-link' className={styles.label}>
        <span className={modernStyles.sentenceCase}>{t('media_url')}</span> {!linkRequired && <span className={styles.optional}>({t('optional')})</span>}
      </label>
      <div className={styles.inputWithIcon}>
        <input
          id='modern-submit-link'
          className={styles.input}
          type='url'
          inputMode='url'
          value={link ?? ''}
          placeholder='https://'
          aria-required={linkRequired}
          aria-invalid={isInvalidLink || Boolean(link && linkRequirementError)}
          aria-describedby='modern-submit-link-hint'
          autoCapitalize='off'
          autoCorrect='off'
          autoComplete='off'
          spellCheck={false}
          onChange={(event) => setPublishPostStore({ link: event.target.value })}
        />
        {link && (
          <button type='button' className={styles.iconButton} aria-label={t('remove')} onClick={() => setPublishPostStore({ link: '' })}>
            <CloseIcon size={16} />
          </button>
        )}
      </div>
      <p id='modern-submit-link-hint' role='status' className={`${styles.hint} ${isInvalidLink || linkRequirementError ? styles.error : ''}`}>
        {linkRequirementError || (isInvalidLink ? t('invalid_url_alert') : <span className={modernStyles.sentenceCase}>{t('submit_url_description')}</span>)}
      </p>
      {link && !isInvalidLink ? (
        <div className={styles.mediaPreview}>
          <PostMedia key={link} mediaInfo={getLinkMediaInfo(link)} link={link} onReveal={() => {}} />
        </div>
      ) : (
        // One upload box at a time: the gallery's takes files for an empty link too, and keeps the files it took.
        !link && !hasGallery && !isUploadingGallery && <UploadBox maxGalleryItems={maxGalleryItems} />
      )}
    </div>
  );
};

const OptionsField = () => {
  const { t } = useTranslation();
  const spoiler = usePublishPostStore((state) => state.spoiler);
  const nsfw = usePublishPostStore((state) => state.nsfw);
  const setPublishPostStore = usePublishPostStore((state) => state.setPublishPostStore);
  return (
    <div className={styles.toggles} role='group' aria-label={t('options')}>
      <button
        type='button'
        className={`${styles.chip} ${spoiler ? styles.chipSelected : ''}`}
        aria-pressed={Boolean(spoiler)}
        onClick={() => setPublishPostStore({ spoiler: !spoiler })}
      >
        <span className={modernStyles.sentenceCase}>{t('spoiler')}</span>
      </button>
      <button
        type='button'
        className={`${styles.chip} ${nsfw ? styles.chipSelected : ''}`}
        aria-pressed={Boolean(nsfw)}
        onClick={() => setPublishPostStore({ nsfw: !nsfw })}
      >
        {t('nsfw')}
      </button>
    </div>
  );
};

const ModernSubmit = () => {
  const { t } = useTranslation();
  const {
    communityAddress,
    community,
    shortAddress,
    isOffline,
    offlineTitle,
    maxGalleryItems,
    galleryError,
    linkRequired,
    linkRequirementError,
    postFlairs,
    needsPostFlair,
    isSubmitting,
    submitPost,
  } = useSubmitPost();
  const title = usePublishPostStore((state) => state.title);
  const link = usePublishPostStore((state) => state.link);
  const hasGallery = usePublishPostStore((state) => Boolean(state.gallery));
  const crosspost = usePublishPostStore((state) => state.crosspost);
  // the post waits for a media upload to finish and fill in its link
  const isUploadingMedia = usePublishPostStore((state) => state.mediaUpload !== undefined);
  // The gallery field owns the files it takes until they finish, even if the link is cleared or galleries end meanwhile.
  const isUploadingGallery = usePublishPostStore((state) => state.mediaUpload === 'gallery');
  const canSubmit = Boolean(
    title?.trim() &&
    communityAddress?.trim() &&
    !(link && !isValidURL(link)) &&
    !isSubmitting &&
    !isUploadingMedia &&
    !galleryError &&
    !linkRequirementError &&
    !needsPostFlair,
  );

  const documentTitle = t('submit_to_string', { string: community?.title || shortAddress || 'Seedit', interpolation: { escapeValue: false } });
  useEffect(() => {
    document.title = documentTitle;
  }, [documentTitle]);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (canSubmit) submitPost();
  };

  return (
    <ModernColumns
      rail={isResolvableCommunityAddress(communityAddress) && <ModernCommunityAbout community={community} communityAddress={communityAddress} showIdentity />}
    >
      <form className={styles.form} onSubmit={handleSubmit}>
        <h1 className={`${styles.heading} ${modernStyles.sentenceCase}`}>{t('submit_post')}</h1>
        <CommunityField />
        {isOffline && communityAddress && offlineTitle && <p className={styles.notice}>{offlineTitle}</p>}
        <TitleField />
        <BodyField />
        <MediaField maxGalleryItems={maxGalleryItems} linkRequired={linkRequired} linkRequirementError={linkRequirementError} />
        <PostMediaWarning className={styles.error} />
        {!crosspost && (hasGallery || (link && maxGalleryItems > 0) || isUploadingGallery) && (
          <GalleryField maxGalleryItems={maxGalleryItems} galleryError={galleryError} />
        )}
        <OptionsField />
        {postFlairs && <PostFlairPicker options={postFlairs} />}
        <SubmitProfilePreference destination={communityAddress} />
        <p className={`${styles.hint} ${modernStyles.sentenceCase}`}>{t('submit_notice')}</p>
        <div className={styles.footer}>
          <button type='submit' className={modernStyles.primaryButton} disabled={!canSubmit}>
            <span className={modernStyles.sentenceCase}>{t('post')}</span>
          </button>
        </div>
      </form>
    </ModernColumns>
  );
};

export default ModernSubmit;
