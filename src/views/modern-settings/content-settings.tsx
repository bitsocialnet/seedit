import { useTranslation } from 'react-i18next';
import useNsfwCommunityVisibility from '../../hooks/use-nsfw-community-visibility';
import useContentOptionsStore from '../../stores/use-content-options-store';
import { SettingsSection, SettingsSwitch, settingsStyles } from '../../components/modern-settings-section';

/** What the modern interface shows: NSFW media and NSFW default communities. */
const ContentSettings = () => {
  const { t } = useTranslation();
  const blurNsfwThumbnails = useContentOptionsStore((state) => state.blurNsfwThumbnails);
  const setBlurNsfwThumbnails = useContentOptionsStore((state) => state.setBlurNsfwThumbnails);
  const { hideNsfwCommunities, changeVisibility } = useNsfwCommunityVisibility();

  return (
    <>
      <SettingsSection title={t('nsfw_content')}>
        <div className={settingsStyles.rows}>
          <SettingsSwitch id='modern-settings-blur-nsfw' label={t('blur_media')} checked={blurNsfwThumbnails} onChange={setBlurNsfwThumbnails} />
        </div>
      </SettingsSection>
      <SettingsSection title={t('default_communities')}>
        <div className={settingsStyles.rows}>
          <SettingsSwitch
            id='modern-settings-hide-nsfw-communities'
            label={t('hide_communities_tagged_as_nsfw')}
            checked={hideNsfwCommunities}
            onChange={changeVisibility}
          />
        </div>
      </SettingsSection>
    </>
  );
};

export default ContentSettings;
