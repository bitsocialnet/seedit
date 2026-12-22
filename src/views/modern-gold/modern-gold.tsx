import { lazy, Suspense, useEffect } from 'react';
import useScrollToTop from '../../hooks/use-scroll-to-top';
import { GOLD_DEPLOYMENT_ID } from '../../lib/gold-deployment-id';
import GoldFaq from '../../components/gold-faq';
import { ModernColumns, modernStyles } from '../../components/modern-layout';
import { modernStaticPageStyles as styles } from '../../components/modern-static-page';
import purchaseStyles from './modern-gold.module.css';

// The purchase box brings the wallet library with it, so it is fetched only once a gold contract is configured.
const GoldPurchase = lazy(() => import('../../components/gold-purchase'));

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

/** Seedit gold in the modern interface: what it is and, once a gold contract is configured, where it is bought. */
const ModernGold = () => {
  useScrollToTop();
  useEffect(() => {
    document.title = 'Seedit Gold - Seedit';
  }, []);
  const onSale = Boolean(GOLD_DEPLOYMENT_ID);

  return (
    <ModernColumns>
      <header className={styles.header}>
        <h1 className={styles.heading}>Seedit Gold</h1>
      </header>
      <GoldFaq classes={{ page: styles.page, toc: styles.toc, notice: styles.notice, goldName: styles.emphasis }} onSale={onSale}>
        {onSale && (
          <Suspense fallback={null}>
            <GoldPurchase classes={purchaseClasses} />
          </Suspense>
        )}
      </GoldFaq>
    </ModernColumns>
  );
};

export default ModernGold;
