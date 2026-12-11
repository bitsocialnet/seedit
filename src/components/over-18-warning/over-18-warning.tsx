import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import styles from './over-18-warning.module.css';
import modernWarningStyles from './modern-over-18-warning.module.css';
import { modernStyles } from '../modern-layout';
import useContentOptionsStore from '../../stores/use-content-options-store';

/** `modern` renders it in the modern interface's style, for its views inside the modern shell. */
const Over18Warning = ({ modern = false }: { modern?: boolean }) => {
  const { t } = useTranslation();
  const contentOptionsStore = useContentOptionsStore();

  const handleAcceptWarning = () => {
    contentOptionsStore.setHideNsfwCommunities(false);
  };

  if (modern) {
    return (
      <div className={modernWarningStyles.over18}>
        <img src='assets/over18.png' alt='' className={modernWarningStyles.badge} />
        <h1 className={modernWarningStyles.title}>{t('must_be_over_18')}</h1>
        <p className={modernWarningStyles.explanation}>{t('must_be_over_18_explanation')}</p>
        <div className={modernWarningStyles.actions}>
          <Link to='/' className={modernStyles.secondaryButton}>
            <span className={modernStyles.sentenceCase}>{t('no_thank_you')}</span>
          </Link>
          <button type='button' className={modernStyles.primaryButton} onClick={handleAcceptWarning}>
            <span className={modernStyles.sentenceCase}>{t('continue')}</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.over18}>
      <img src='assets/over18.png' alt='over 18' />
      <div className={styles.warning}>
        <h3>{t('must_be_over_18')}</h3>
        <p>{t('must_be_over_18_explanation')}</p>
      </div>
      <div className={styles.warningButtons}>
        <button>
          <Link to='/'>{t('no_thank_you')}</Link>
        </button>
        <button onClick={handleAcceptWarning}>{t('continue')}</button>
      </div>
    </div>
  );
};

export default Over18Warning;
