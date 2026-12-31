import { memo, useEffect, useMemo, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useAccount } from '@bitsocial/bitsocial-react-hooks';
import { getLinkMediaInfo, type GalleryMediaInfo } from '../../lib/utils/media-utils';
import { getDisplayAddress, getShortDisplayAddress } from '../../lib/utils/address-utils';
import { isValidURL } from '../../lib/utils/url-utils';
import { getCommunityPath } from '../../lib/utils/community-route-utils';
import usePublishPostStore from '../../stores/use-publish-post-store';
import { useDefaultSubscriptionAddresses } from '../../hooks/use-default-subscriptions';
import usePostGalleryDraft from '../../hooks/use-post-gallery-draft';
import usePostMediaDropzone from '../../hooks/use-post-media-dropzone';
import useSubmitPost from '../../hooks/use-submit-post';
import LoadingEllipsis from '../../components/loading-ellipsis';
import Markdown from '../../components/markdown';
import Embed from '../../components/embed';
import { FormattingHelpTable } from '../../components/reply-form';
import styles from './submit.module.css';
import InfoTooltip from '../../components/info-tooltip';
import { SubmitProfilePreference } from '../../components/profile-preferences';
import PostFlairPicker from '../../components/post-flair-picker';
import CrosspostPreview from '../../components/crosspost-preview';
import PostMediaWarning from '../../components/post-media-warning';

const UrlField = memo(function UrlField({ linkRequired, linkRequirementError }: Pick<ReturnType<typeof useSubmitPost>, 'linkRequired' | 'linkRequirementError'>) {
  const { t } = useTranslation();
  const url = usePublishPostStore((state) => state.link);
  const setPublishPostStore = usePublishPostStore((state) => state.setPublishPostStore);
  const [mediaError, setMediaError] = useState(false);

  const mediaInfo = url ? getLinkMediaInfo(url) : null;
  const mediaType = mediaInfo?.type;

  let mediaComponent;

  if (mediaType === 'image' || mediaType === 'gif') {
    mediaComponent = <img src={url} alt='' onError={() => setMediaError(true)} />;
  } else if (mediaType === 'video') {
    mediaComponent = <video src={url} controls />;
  } else if (mediaType === 'webpage') {
    mediaComponent = <></>;
  } else if (mediaType === 'audio') {
    mediaComponent = <audio src={url} controls />;
  } else if (mediaType === 'iframe') {
    mediaComponent = <Embed url={url || ''} />;
  }

  return (
    <div className={styles.box}>
      {url && isValidURL(url) ? (
        <span className={styles.boxTitleOptional}>{mediaType}</span>
      ) : (
        <>
          <span className={styles.boxTitleOptional}>url</span>
          {linkRequired ? '*' : <span className={styles.optional}> ({t('optional')})</span>}
        </>
      )}
      <div className={styles.boxContent}>
        {url && (
          <button type='button' className={styles.urlCancelButton} aria-label={`${t('remove')} URL`} onClick={() => setPublishPostStore({ link: '' })}>
            x
          </button>
        )}
        <input
          className={`${styles.input} ${styles.inputUrl}`}
          type='text'
          id='submit-link'
          value={url ?? ''}
          aria-label='URL'
          aria-required={linkRequired}
          aria-invalid={Boolean(url && linkRequirementError)}
          aria-describedby={linkRequirementError ? 'post-link-requirement' : undefined}
          autoCorrect='off'
          autoComplete='off'
          spellCheck='false'
          onChange={(e) => {
            setPublishPostStore({ link: e.target.value });
            setMediaError(false);
          }}
        />
        {url && isValidURL(url) ? (
          <div className={styles.mediaPreview}>{mediaError ? <span className={styles.mediaError}>{t('no_media_found')}</span> : mediaComponent}</div>
        ) : (
          <div className={styles.description}>
            {t('submit_url_description')}
            <InfoTooltip
              content={`Seedit also supports links from the following sites: YouTube, Twitter/X, Reddit, Twitch, TikTok, Instagram, Odysee, Bitchute, Streamable, Spotify, and SoundCloud.`}
            />
          </div>
        )}
      </div>
    </div>
  );
});

type UploadDropzone = ReturnType<typeof usePostMediaDropzone>;

const UploadDropArea = ({ dropzone }: { dropzone: UploadDropzone }) => {
  const { t } = useTranslation();
  const { uploadPhase, getRootProps, getInputProps, isDragActive, chooseFile } = dropzone;

  return uploadPhase ? (
    <div className={styles.uploading}>
      <LoadingEllipsis string={uploadPhase === 'checking' ? t('running_automated_checks') : t('uploading')} />
    </div>
  ) : (
    <div {...getRootProps()} className={`${styles.uploadBox} ${isDragActive ? styles.dragging : ''}`}>
      <input {...getInputProps()} />
      <div className={styles.cameraIcon} />
      <div className={styles.dropText}>{t('drop_here_or')}</div>
      <label onClick={chooseFile}>
        <div className={styles.fileUploadIcon} />
        {t('choose_file')}
      </label>
    </div>
  );
};

const UploadMediaForm = memo(function UploadMediaForm({ maxGalleryItems }: { maxGalleryItems: number }) {
  const dropzone = usePostMediaDropzone(maxGalleryItems);

  // Uploads are turned off in the preferences.
  if (dropzone.fileKinds.length === 0) return null;

  return (
    <div className={styles.box}>
      <span className={styles.boxTitleOptional}>{dropzone.fileKinds.join('/')}</span>
      <div className={styles.boxContent}>
        <UploadDropArea dropzone={dropzone} />
      </div>
    </div>
  );
});

const GalleryThumbnail = ({ mediaInfo }: { mediaInfo: GalleryMediaInfo }) => {
  if (mediaInfo.type === 'video') return <video src={mediaInfo.url} muted preload='metadata' />;
  if (mediaInfo.type === 'audio') return <span className={styles.galleryAudio}>♪</span>;
  return <img src={mediaInfo.url} alt={mediaInfo.alt ?? ''} loading='lazy' />;
};

/** The post's media after its link, shown when the community takes a gallery or the draft already has one. */
const GalleryField = memo(function GalleryField({ maxGalleryItems, galleryError }: { maxGalleryItems: number; galleryError: string | undefined }) {
  const { t } = useTranslation();
  const { mediaInfos, itemCount, canAddItems, url, urlError, changeUrl, addItem, removeItem } = usePostGalleryDraft(maxGalleryItems);
  const dropzone = usePostMediaDropzone(maxGalleryItems);

  return (
    <div className={styles.box}>
      <span className={styles.boxTitleOptional}>{t('gallery')}</span>
      <span className={styles.optional}> ({t('optional')})</span>
      <div className={styles.boxContent}>
        {mediaInfos.length > 0 && (
          <ul className={styles.galleryItems}>
            {mediaInfos.map((mediaInfo, index) => (
              // A gallery can repeat a URL, and its items never reorder.
              <li key={index} className={styles.galleryItem}>
                <GalleryThumbnail mediaInfo={mediaInfo} />
                <button type='button' className={styles.galleryRemoveButton} aria-label={t('remove')} title={t('remove')} onClick={() => removeItem(index)}>
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
        {galleryError ? (
          <div className={styles.galleryError} role='alert'>
            {galleryError}
          </div>
        ) : (
          canAddItems && (
            <>
              <div className={styles.galleryUrlRow}>
                <input
                  className={`${styles.input} ${styles.galleryUrlInput}`}
                  type='text'
                  value={url}
                  placeholder='https://'
                  aria-label={t('media_url')}
                  autoCorrect='off'
                  autoComplete='off'
                  spellCheck='false'
                  aria-invalid={Boolean(urlError)}
                  aria-describedby={urlError ? 'gallery-url-error' : undefined}
                  onChange={(e) => changeUrl(e.target.value)}
                  onKeyDown={(e) => {
                    // Not while an input method is composing, where Enter picks a candidate.
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      addItem();
                    }
                  }}
                />
                <button type='button' className={styles.galleryAddButton} disabled={!url.trim()} onClick={addItem}>
                  {t('add')}
                </button>
              </div>
              {urlError && (
                <div id='gallery-url-error' role='alert' className={styles.galleryError}>
                  {urlError}
                </div>
              )}
            </>
          )
        )}
        {/* Shown while any file fits, an empty link included, and while a batch it started still uploads. */}
        {dropzone.fileKinds.length > 0 && (dropzone.freeSlots > 0 || dropzone.uploadPhase) && <UploadDropArea dropzone={dropzone} />}
        <div className={styles.description}>
          {t('gallery_description')} ({itemCount}/{maxGalleryItems})
        </div>
      </div>
    </div>
  );
});

const TitleField = memo(function TitleField({ invalid }: { invalid: boolean }) {
  const { t } = useTranslation();
  const title = usePublishPostStore((state) => state.title);
  const setPublishPostStore = usePublishPostStore((state) => state.setPublishPostStore);

  return (
    <div className={styles.box}>
      <span className={styles.boxTitleRequired}>{t('title')}</span>
      <div className={styles.boxContent}>
        <textarea
          className={`${styles.input} ${styles.inputTitle}`}
          id='submit-title'
          value={title ?? ''}
          aria-label={t('title')}
          aria-required='true'
          aria-invalid={invalid}
          aria-describedby={invalid ? 'submit-title-error' : undefined}
          onChange={(e) => {
            setPublishPostStore({ title: e.target.value });
          }}
        />
        {invalid && (
          <div role='alert' id='submit-title-error' className={styles.galleryError}>
            {t('required')}
          </div>
        )}
      </div>
    </div>
  );
});

const ContentField = memo(function ContentField() {
  const { t } = useTranslation();
  const [showPreview, setShowPreview] = useState(false);
  const [showFormattingHelp, setShowFormattingHelp] = useState(false);

  const content = usePublishPostStore((state) => state.content);
  const setPublishPostStore = usePublishPostStore((state) => state.setPublishPostStore);

  return (
    <div className={styles.box}>
      <span className={styles.boxTitleOptional}>{t('text')}</span>
      <span className={styles.optional}> ({t('optional')})</span>
      <div className={styles.boxContent}>
        {!showPreview ? (
          <textarea
            className={`${styles.input} ${styles.inputText}`}
            value={content || ''}
            onChange={(e) => {
              setPublishPostStore({ content: e.target.value });
            }}
          />
        ) : (
          <div className={styles.contentPreview}>
            <div className={styles.contentPreviewMarkdown}>
              <Markdown content={content || ''} />
            </div>
          </div>
        )}
        <div className={styles.contentActions}>
          {showFormattingHelp && (
            <button className={styles.previewButton} disabled={!content} onClick={() => setShowPreview(!showPreview)}>
              {showPreview ? t('edit') : t('preview')}
            </button>
          )}
          <button
            type='button'
            aria-expanded={showFormattingHelp}
            className={styles.formattingHelpButton}
            onClick={() => {
              if (showFormattingHelp && showPreview) {
                setShowPreview(false);
              }
              setShowFormattingHelp(!showFormattingHelp);
            }}
          >
            {showFormattingHelp ? t('hide_help') : t('formatting_help')}
          </button>
        </div>
        {showFormattingHelp && <FormattingHelpTable />}
      </div>
    </div>
  );
});

const CommunityAddressField = memo(function CommunityAddressField({ invalid }: { invalid: boolean }) {
  const { t } = useTranslation();
  const { subscriptions } = useAccount() || {};
  const defaultCommunityAddresses = useDefaultSubscriptionAddresses();
  const inputAddress = usePublishPostStore((state) => state.communityAddress);
  const setPublishPostStore = usePublishPostStore((state) => state.setPublishPostStore);

  const filteredCommunityAddresses = defaultCommunityAddresses.filter((address) => address?.toLowerCase()?.includes(inputAddress?.toLowerCase() || '')).slice(0, 10);
  const [isInputAddressFocused, setIsInputAddressFocused] = useState(false);
  const [activeDropdownIndex, setActiveDropdownIndex] = useState<number>(-1);

  // Generate random suggestions derived from defaults without an effect
  const randomCommunitySuggestions = useMemo(() => getRandomCommunities(defaultCommunityAddresses, 10), [defaultCommunityAddresses]);
  const listSource = subscriptions?.length > 5 ? subscriptions : randomCommunitySuggestions;

  const handleCommunitySelect = (communityAddress: string) => {
    setPublishPostStore({ communityAddress } as any);
    setIsInputAddressFocused(false);
    setActiveDropdownIndex(-1);
  };

  function getRandomCommunities(addresses: string[], count: number) {
    // Non-mutating shuffle (copy first), avoids side effects
    const shuffled = [...addresses].sort(() => 0.5 - Math.random());
    return shuffled.slice(0, count);
  }

  const communitiesDropdown = (
    <ul className={styles.dropdown}>
      {filteredCommunityAddresses.map((communityAddress, index) => (
        <li
          key={communityAddress}
          className={`${styles.dropdownItem} ${index === activeDropdownIndex ? styles.activeDropdownItem : ''}`}
          onClick={() => handleCommunitySelect(communityAddress)}
          onMouseEnter={() => setActiveDropdownIndex(index)}
        >
          {getDisplayAddress(communityAddress)}
        </li>
      ))}
    </ul>
  );

  return (
    <div className={styles.box}>
      <span className={styles.boxTitleRequired}>{t('submit_choose')}</span>
      <div className={styles.boxContent}>
        <span className={styles.boxSubtitle}>{t('community_address')}:</span>
        <input
          className={`${styles.input} ${styles.inputCommunity}`}
          id='submit-community'
          aria-label={t('community_address')}
          aria-required='true'
          aria-invalid={invalid}
          aria-describedby={invalid ? 'submit-community-error' : undefined}
          type='text'
          value={getDisplayAddress(inputAddress ?? '')}
          onChange={(e) => {
            setPublishPostStore({ communityAddress: e.target.value } as any);
            setActiveDropdownIndex(-1);
          }}
          autoCorrect='off'
          autoComplete='off'
          spellCheck='false'
          onFocus={() => setIsInputAddressFocused(true)}
          onBlur={() => setTimeout(() => setIsInputAddressFocused(false), 100)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === 'Enter') {
              e.preventDefault();
              const selectedAddress = filteredCommunityAddresses[activeDropdownIndex];
              if (inputAddress && selectedAddress) handleCommunitySelect(selectedAddress);
              e.currentTarget.blur();
            } else if (inputAddress && filteredCommunityAddresses.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
              e.preventDefault();
              setActiveDropdownIndex((index) => (e.key === 'ArrowDown' ? Math.min(index + 1, filteredCommunityAddresses.length - 1) : Math.max(index - 1, 0)));
            }
          }}
        />
        {invalid && (
          <div role='alert' id='submit-community-error' className={styles.galleryError}>
            {t('required')}
          </div>
        )}
        {inputAddress && isInputAddressFocused && filteredCommunityAddresses.length > 0 && communitiesDropdown}
        <div className={styles.subsDescription}>{subscriptions?.length > 5 ? t('submit_subscriptions') : t('submit_subscriptions_notice')}</div>
        <div className={styles.subs}>
          {listSource.map((subscription: string) => (
            <span
              key={subscription}
              className={styles.sub}
              onClick={() => {
                setPublishPostStore({ communityAddress: subscription } as any);
              }}
            >
              {getShortDisplayAddress(subscription)}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
});

const RulesInfo = memo(function RulesInfo({ shortAddress, rules }: { shortAddress: string; rules: string[] }) {
  const { t } = useTranslation();

  return (
    <div className={styles.box}>
      <span className={`${styles.boxTitle} ${styles.rulesTitle}`}>
        {t('rules_for')} s/{shortAddress}
      </span>
      <div className={styles.boxContent}>
        <div className={styles.description}>
          <ol className={styles.rules}>
            {rules?.map((rule: string, index: number) => (
              <li key={index}>{rule}</li>
            ))}
          </ol>
        </div>
      </div>
    </div>
  );
});

const SubmitOptions = memo(function SubmitOptions() {
  const { t } = useTranslation();
  const spoiler = usePublishPostStore((state) => state.spoiler);
  const nsfw = usePublishPostStore((state) => state.nsfw);
  const setPublishPostStore = usePublishPostStore((state) => state.setPublishPostStore);

  return (
    <div className={styles.box}>
      <div className={styles.boxTitle}>{t('options')}</div>
      <div className={styles.boxContent}>
        <div className={styles.options}>
          <div className={styles.option}>
            <label>
              <input type='checkbox' checked={!!spoiler} onChange={(e) => setPublishPostStore({ spoiler: e.target.checked })} />
              {t('spoiler')}
            </label>
          </div>
          <div className={styles.option}>
            <label>
              <input type='checkbox' checked={!!nsfw} onChange={(e) => setPublishPostStore({ nsfw: e.target.checked })} />
              {t('nsfw')}
            </label>
          </div>
        </div>
      </div>
    </div>
  );
});

const CrosspostField = memo(function CrosspostField() {
  const { t } = useTranslation();
  const crosspost = usePublishPostStore((state) => state.crosspost);
  const setPublishPostStore = usePublishPostStore((state) => state.setPublishPostStore);

  if (!crosspost) return null;

  return (
    <div className={styles.box}>
      <span className={styles.boxTitle}>{t('crosspost')}</span>
      <div className={styles.boxContent}>
        <button
          type='button'
          className={styles.crosspostCancelButton}
          aria-label={t('cancel')}
          title={t('cancel')}
          onClick={() => setPublishPostStore({ crosspost: undefined })}
        >
          ×
        </button>
        <CrosspostPreview crosspost={crosspost} />
      </div>
    </div>
  );
});

const SubmitPage = () => {
  const { t } = useTranslation();
  const crosspost = usePublishPostStore((state) => state.crosspost);
  const link = usePublishPostStore((state) => state.link);
  const hasGallery = usePublishPostStore((state) => Boolean(state.gallery));
  const isUploadingMedia = usePublishPostStore((state) => state.mediaUpload !== undefined);
  // The gallery field owns the files it takes until they finish, even if the link is cleared or galleries end meanwhile.
  const isUploadingGallery = usePublishPostStore((state) => state.mediaUpload === 'gallery');
  const {
    communityAddress,
    community,
    shortAddress,
    isOffline,
    offlineTitle,
    maxGalleryItems,
    galleryError,
    postFlairs,
    needsPostFlair,
    isSubmitting,
    linkRequired,
    linkRequirementError,
    invalidField,
    submitPost,
  } = useSubmitPost();
  const linkWarning = linkRequirementError ?? (invalidField === 'link' ? t('invalid_url_alert') : undefined);
  const onSubmit = () => {
    const invalid = submitPost();
    if (invalid) document.getElementById(`submit-${invalid}`)?.focus();
  };
  const { rules, title: communityTitle } = community;

  const documentTitle = t('submit_to_string', {
    string: communityTitle || shortAddress || 'Seedit',
    interpolation: { escapeValue: false },
  });

  useEffect(() => {
    document.title = documentTitle;
  }, [documentTitle]);

  return (
    <div className={styles.content}>
      <h1>
        <Trans
          i18nKey='submit_to'
          shouldUnescape={true}
          values={{
            link: communityTitle || shortAddress || 'seedit',
          }}
          components={{
            1:
              communityAddress && shortAddress ? (
                <Link key='submit_to_link' to={getCommunityPath(communityAddress)} className={styles.location} />
              ) : (
                <span key='submit_to_span' />
              ),
          }}
        />
      </h1>
      <div className={styles.form}>
        <div className={styles.formContent}>
          {isOffline && communityAddress && <div className={styles.infobar}>{offlineTitle}</div>}
          {crosspost ? (
            <CrosspostField />
          ) : (
            <>
              <UrlField linkRequired={linkRequired} linkRequirementError={linkWarning} />
              {/* One upload form at a time: the gallery's takes files for an empty link too. */}
              {!link && !hasGallery && !isUploadingGallery && <UploadMediaForm maxGalleryItems={maxGalleryItems} />}
              {(hasGallery || (link && maxGalleryItems > 0) || isUploadingGallery) && <GalleryField maxGalleryItems={maxGalleryItems} galleryError={galleryError} />}
            </>
          )}
          <PostMediaWarning className={styles.galleryError} />
          {linkWarning && (
            <div role='status' id='post-link-requirement' className={styles.galleryError}>
              {linkWarning}
            </div>
          )}
          <TitleField invalid={invalidField === 'title'} />
          <ContentField />
          <CommunityAddressField invalid={invalidField === 'community'} />
          {rules?.length > 0 && <RulesInfo shortAddress={shortAddress || ''} rules={rules} />}
          <SubmitOptions />
          {postFlairs && <PostFlairPicker options={postFlairs} />}
          <SubmitProfilePreference destination={communityAddress} />
          <div className={`${styles.box} ${styles.notice}`}>{t('submit_notice')}</div>
          <div>*{t('required')}</div>
          <div className={styles.submit}>
            <button
              className={styles.submitButton}
              onClick={onSubmit}
              disabled={isSubmitting || isUploadingMedia || Boolean(linkRequirementError) || Boolean(galleryError) || needsPostFlair}
            >
              {t('submit')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default SubmitPage;
