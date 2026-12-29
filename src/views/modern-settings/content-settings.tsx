import { useTranslation } from 'react-i18next';
import useNsfwCommunityVisibility from '../../hooks/use-nsfw-community-visibility';
import { useHighlightCommentsSetting } from '../../hooks/use-highlight-comments-setting';
import useContentOptionsStore from '../../stores/use-content-options-store';
import { SettingsSection, SettingsSwitch, settingsStyles } from '../../components/modern-settings-section';

/** Content preferences shared with the classic interface. */
const ContentSettings = () => {
  const { t } = useTranslation();
  const showCommunityAppearance = useContentOptionsStore((state) => state.showCommunityAppearance);
  const setShowCommunityAppearance = useContentOptionsStore((state) => state.setShowCommunityAppearance);
  const blurNsfwThumbnails = useContentOptionsStore((state) => state.blurNsfwThumbnails);
  const setBlurNsfwThumbnails = useContentOptionsStore((state) => state.setBlurNsfwThumbnails);
  const { hideNsfwCommunities, changeVisibility } = useNsfwCommunityVisibility();
  const { id, enabled, setEnabled } = useHighlightCommentsSetting();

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
      <SettingsSection title={t('community_appearance')}>
        <div className={settingsStyles.rows}>
          <SettingsSwitch
            id='modern-settings-community-appearance'
            label={t('show_community_appearance')}
            hint={t('community_appearance_privacy')}
            checked={showCommunityAppearance}
            onChange={setShowCommunityAppearance}
          />
        </div>
      </SettingsSection>
      {id && (
        <SettingsSection title={t('comments')}>
          <div className={settingsStyles.rows}>
            <SettingsSwitch
              id='modern-settings-highlight-comments'
              label={t('highlight_new_comments')}
              hint={t('highlight_new_comments_tip')}
              checked={enabled}
              onChange={setEnabled}
            />
          </div>
        </SettingsSection>
      )}
    </>
  );
};

export default ContentSettings;
