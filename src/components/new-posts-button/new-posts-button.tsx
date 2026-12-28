import { useTransition } from 'react';
import { useTranslation } from 'react-i18next';
import styles from './new-posts-button.module.css';

/** Leave the current rows and scroll position alone until the reader asks for new posts. */
const NewPostsButton = ({ onReset, modern = false }: { onReset: () => void | Promise<void>; modern?: boolean }) => {
  const { t } = useTranslation();
  const [resetting, startTransition] = useTransition();
  const refresh = () => {
    if (resetting) return;
    window.scrollTo({ top: 0, behavior: 'instant' });
    startTransition(async () => {
      await onReset();
    });
  };
  return (
    <div className={styles.anchor}>
      <button className={modern ? styles.modern : styles.classic} type='button' onClick={refresh} disabled={resetting}>
        <span aria-hidden='true'>↑</span> {t('show_new_posts')}
      </button>
    </div>
  );
};

export default NewPostsButton;
