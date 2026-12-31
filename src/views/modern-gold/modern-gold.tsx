import { useEffect } from 'react';
import useScrollToTop from '../../hooks/use-scroll-to-top';
import GoldFaq from '../../components/gold-faq';
import LazyGoldPurchase from '../../components/lazy-gold-purchase';
import { ModernColumns, modernStyles } from '../../components/modern-layout';
import { modernStaticPageStyles as styles } from '../../components/modern-static-page';
import purchaseStyles from './modern-gold.module.css';

const purchaseClasses = {
  box: purchaseStyles.purchase,
  address: purchaseStyles.address,
  valid: purchaseStyles.valid,
  expired: purchaseStyles.expired,
  payButton: `${modernStyles.primaryButton} ${purchaseStyles.payButton}`,
  textButton: purchaseStyles.textButton,
  retryButton: `${purchaseStyles.textButton} ${modernStyles.sentenceCase}`,
  notice: purchaseStyles.purchaseNotice,
  currentStep: purchaseStyles.currentStep,
  doneStep: purchaseStyles.otherStep,
  upcomingStep: purchaseStyles.otherStep,
};

/** Seedit gold in the modern interface: what it is and where it is bought. */
const ModernGold = () => {
  useScrollToTop();
  useEffect(() => {
    document.title = 'Seedit Gold - Seedit';
  }, []);

  return (
    <ModernColumns>
      <header className={styles.header}>
        <h1 className={styles.heading}>Seedit Gold</h1>
      </header>
      <GoldFaq classes={{ page: styles.page, toc: styles.toc, notice: styles.notice, goldName: styles.emphasis }}>
        <LazyGoldPurchase classes={purchaseClasses} />
      </GoldFaq>
    </ModernColumns>
  );
};

export default ModernGold;
