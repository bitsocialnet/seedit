import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import styles from './new-posts-button.module.css';

/** Leave the current rows and scroll position alone until the reader asks for new posts. */
const NewPostsButton = ({ onReset, modern = false }: { onReset: () => void | Promise<void>; modern?: boolean }) => {
  const { t } = useTranslation();
  const [resetting, setResetting] = useState(false);
  const refresh = async () => {
    if (resetting) return;
    setResetting(true);
    window.scrollTo({ top: 0, behavior: 'instant' });
    try {
      await onReset();
    } finally {
      setResetting(false);
    }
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
