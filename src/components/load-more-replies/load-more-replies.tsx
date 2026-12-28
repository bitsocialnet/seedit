import { useTranslation } from 'react-i18next';
import styles from './load-more-replies.module.css';

const LoadMoreReplies = ({ loadMore }: { loadMore: () => Promise<void> }) => {
  const { t } = useTranslation();
  return (
    <button className={styles.more} type='button' onClick={() => void loadMore()}>
      {t('load_more')}
    </button>
  );
};

export default LoadMoreReplies;
