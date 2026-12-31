import useIsMobile from '../../hooks/use-is-mobile';
import GoldFaqContent from '../../components/gold-faq';
import LazyGoldPurchase from '../../components/lazy-gold-purchase';
import Sidebar from '../../components/sidebar';
// the gold page is a FAQ with gold accents, so it reuses the shared static-page chrome
import pageStyles from '../../components/static-page';
import styles from './gold.module.css';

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
  return (
    <GoldFaqContent classes={{ page: pageStyles.about, toc: isMobile ? pageStyles.tocMobile : pageStyles.toc, notice: styles.notice, goldName: styles.goldName }}>
      <LazyGoldPurchase classes={purchaseClasses} />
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
