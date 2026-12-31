import { lazy, Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import type { GoldPurchaseClasses } from '../gold-purchase';

interface LazyGoldPurchaseProps {
  classes: GoldPurchaseClasses;
}

// A failed import stays failed until the page is loaded again, so the retry reloads it.
const GoldPurchaseLoadFailed = ({ classes }: LazyGoldPurchaseProps) => {
  const { t } = useTranslation();
  return (
    <section className={classes.box} aria-labelledby='buy'>
      <h3 id='buy'>{t('gold_buy_heading')}</h3>
      <p role='alert'>
        {t('gold_buy_load_failed')}{' '}
        <button type='button' className={classes.retryButton} onClick={() => window.location.reload()}>
          {t('retry')}
        </button>
      </p>
    </section>
  );
};

// The purchase box brings the wallet library with it, so it is fetched apart from the text, which shows
// without waiting for it. A failed download must not take the page down.
const GoldPurchase = lazy(() =>
  import('../gold-purchase').catch((error: unknown) => {
    console.warn('Failed to load the gold purchase box', error);
    return { default: GoldPurchaseLoadFailed };
  }),
);

const LazyGoldPurchase = ({ classes }: LazyGoldPurchaseProps) => (
  <Suspense fallback={null}>
    <GoldPurchase classes={classes} />
  </Suspense>
);

export default LazyGoldPurchase;
