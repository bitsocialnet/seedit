import { lazy, Suspense } from 'react';
import useIsMobile from '../../hooks/use-is-mobile';
import { GOLD_DEPLOYMENT_ID } from '../../lib/gold-deployment-id';
import GoldFaqContent from '../../components/gold-faq';
import Sidebar from '../../components/sidebar';
// the gold page is a FAQ with gold accents, so it reuses the shared static-page chrome
import pageStyles from '../../components/static-page';
import styles from './gold.module.css';

// The purchase box brings the wallet library with it, so it is fetched only once a gold contract is configured.
const GoldPurchase = lazy(() => import('../../components/gold-purchase'));

const purchaseClasses = {
  box: styles.purchase,
  address: styles.address,
  valid: styles.valid,
  expired: styles.expired,
  payButton: styles.payButton,
  textButton: styles.textButton,
  retryButton: styles.textButton,
  notice: styles.purchaseNotice,
  currentStep: styles.currentStep,
  doneStep: styles.otherStep,
  upcomingStep: styles.otherStep,
};

export const GoldFaq = () => {
  const isMobile = useIsMobile();
  const onSale = Boolean(GOLD_DEPLOYMENT_ID);
  return (
    <GoldFaqContent
      classes={{ page: pageStyles.about, toc: isMobile ? pageStyles.tocMobile : pageStyles.toc, notice: styles.notice, goldName: styles.goldName }}
      onSale={onSale}
    >
      {onSale && (
        <Suspense fallback={null}>
          <GoldPurchase classes={purchaseClasses} />
        </Suspense>
      )}
    </GoldFaqContent>
  );
};

const Gold = () => {
  const isMobile = useIsMobile();

  return (
    <div className={pageStyles.content}>
      {!isMobile && <Sidebar />}
      <GoldFaq />
    </div>
  );
};

export default Gold;
