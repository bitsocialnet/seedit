import { useTranslation } from 'react-i18next';
import type { PostFlairOptions, PublicationFlair } from '../../lib/utils/publication-flairs';
import usePublishPostStore from '../../stores/use-publish-post-store';
import Flair from '../flair';
import styles from './post-flair-picker.module.css';

const PostFlairPicker = ({ options }: { options: PostFlairOptions }) => {
  const { t } = useTranslation();
  const setDraft = usePublishPostStore((state) => state.setPublishPostStore);
  const { publicKey, choices, required, selected } = options;
  const chosen = new Set(selected);
  const toggle = (choice: PublicationFlair, checked: boolean) => {
    const next = checked ? [...selected, choice] : selected.filter((item) => item !== choice);
    setDraft({ postFlairDraft: { publicKey, selected: next } });
  };
  return (
    <fieldset className={styles.picker} aria-label={t('post_flairs')}>
      <legend>
        {t('post_flairs')} {required && <span>({t('required')})</span>}
      </legend>
      {required && !choices.length && <div role='status'>{t('post_flairs_unavailable')}</div>}
      {choices.map((choice) => (
        <label key={JSON.stringify(choice)}>
          <input type='checkbox' checked={chosen.has(choice)} onChange={(event) => toggle(choice, event.target.checked)} />
          <Flair flair={choice} />
        </label>
      ))}
    </fieldset>
  );
};

export default PostFlairPicker;
