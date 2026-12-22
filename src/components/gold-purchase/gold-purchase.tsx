import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { formatEther } from 'viem';
import { useGoldPurchase, type GoldPurchaseStatus } from '../../hooks/use-gold-purchase';
import { getGoldTransactionUrl, GOLD_DEPLOYMENT, isTestnetGoldDeployment, type GoldDeployment, type GoldPlan } from '../../lib/gold-contract';
import useSignInModalStore from '../../stores/use-sign-in-modal-store';
import LoadingEllipsis from '../loading-ellipsis';

/** The box is styled by the interface that shows it, like the FAQ around it. */
export interface GoldPurchaseClasses {
  box: string;
  /** The address gold is issued to. */
  address: string;
  /** Existing gold's status line. */
  valid: string;
  expired: string;
  payButton: string;
  /** Buttons inside a sentence. */
  textButton: string;
  /** The action that follows a sentence. */
  retryButton: string;
  /** A payment's steps and its result. */
  notice: string;
  currentStep: string;
  doneStep: string;
  upcomingStep: string;
}

const SECONDS_PER_DAY = 24 * 60 * 60;

const formatDate = (unixSeconds: number, language: string) =>
  new Date(unixSeconds * 1000).toLocaleDateString(language, { year: 'numeric', month: 'long', day: 'numeric' });

// Four significant decimals is under a cent of ETH at any plausible price; the wallet shows the exact amount.
const formatEth = (wei: bigint) => Number(formatEther(wei)).toFixed(4);

const STEPS = ['connecting', 'confirming', 'mining'] as const;

interface PurchaseNoticeProps {
  classes: GoldPurchaseClasses;
  deployment: GoldDeployment;
  purchase: GoldPurchaseStatus;
  /** The gold's expiry as read after the payment; undefined until that read returns. */
  validUntil?: string;
}

const PurchaseNotice = ({ classes, deployment, purchase, validUntil }: PurchaseNoticeProps) => {
  const { t } = useTranslation();
  if (purchase.status === 'idle') return null;
  if (purchase.status === 'pending') {
    const stepLabels = {
      connecting: t('gold_buy_step_connecting'),
      confirming: t('gold_buy_step_confirming'),
      mining: t('gold_buy_step_mining'),
    };
    const currentIndex = STEPS.indexOf(purchase.step);
    return (
      <ol className={classes.notice} role='status'>
        {STEPS.map((step, index) =>
          index === currentIndex ? (
            <li key={step} className={classes.currentStep} aria-current='step'>
              <LoadingEllipsis string={stepLabels[step]} />
            </li>
          ) : (
            <li key={step} className={index < currentIndex ? classes.doneStep : classes.upcomingStep}>
              {stepLabels[step]}
            </li>
          ),
        )}
      </ol>
    );
  }
  if (purchase.status === 'purchased') {
    const transactionUrl = getGoldTransactionUrl(deployment, purchase.hash);
    return (
      <div className={classes.notice} role='status'>
        <strong>{t('gold_buy_success')}</strong>
        {validUntil && <div>{validUntil}</div>}
        {transactionUrl && (
          <div>
            <a href={transactionUrl} target='_blank' rel='noopener noreferrer'>
              {t('gold_buy_view_transaction')}
            </a>
          </div>
        )}
      </div>
    );
  }
  return (
    <div className={classes.notice} role='alert'>
      <strong>
        {purchase.status === 'no-wallet'
          ? t('gold_buy_no_wallet')
          : purchase.status === 'rejected'
            ? t('gold_buy_rejected')
            : t('gold_buy_failed', { error: purchase.error.message, interpolation: { escapeValue: false } })}
      </strong>
    </div>
  );
};

interface GoldPurchaseProps {
  classes: GoldPurchaseClasses;
  /** Undefined when the configured deployment id is unusable: the box then says prices cannot be loaded. */
  deployment?: GoldDeployment;
}

/**
 * Buys or renews seedit gold for the account with a browser wallet. It pulls in the wallet library, so the gold
 * pages load it on demand, and only once a deployment is configured.
 */
const GoldPurchase = ({ classes, deployment = GOLD_DEPLOYMENT }: GoldPurchaseProps) => {
  const { t, i18n } = useTranslation();
  const { needsSignIn, holder, gold, loadError, reload, purchase, buy } = useGoldPurchase(deployment);
  const openSignIn = useSignInModalStore((state) => state.open);
  const [selectedPlanId, setSelectedPlanId] = useState(0);
  const isPending = purchase.status === 'pending';
  const now = Math.floor(Date.now() / 1000);
  const isValid = gold?.expiresAt !== undefined && gold.expiresAt > now;
  const expiryDate = gold?.expiresAt === undefined ? undefined : formatDate(gold.expiresAt, i18n.language);
  const goldStatus =
    expiryDate === undefined ? undefined : isValid ? t('gold_buy_status_valid', { date: expiryDate }) : t('gold_buy_status_expired', { date: expiryDate });
  // After a payment the new expiry is the result, so it is shown with the confirmation instead of above the form.
  const showsStatusInNotice = purchase.status === 'purchased' && isValid;

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    void buy(selectedPlanId);
  };

  const planLabel = (plan: GoldPlan) =>
    t('gold_buy_plan', {
      days: Math.round(plan.durationSeconds / SECONDS_PER_DAY),
      price: (plan.priceUsdCents / 100).toFixed(2).replace(/\.00$/, ''),
      eth: formatEth(plan.quoteWei),
    });

  return (
    <section className={classes.box} aria-labelledby='buy'>
      <h3 id='buy'>{t('gold_buy_heading')}</h3>
      {!deployment ? (
        <p role='alert'>{t('gold_buy_load_failed')}</p>
      ) : (
        <>
          {isTestnetGoldDeployment(deployment) && (
            <p>
              <strong>{t('gold_buy_testnet', { network: deployment.chain.name })}</strong>
            </p>
          )}
          {needsSignIn ? (
            <p>
              <Trans
                i18nKey='gold_buy_sign_in'
                components={{
                  1: <button type='button' className={classes.textButton} onClick={() => openSignIn('login')} />,
                  2: <button type='button' className={classes.textButton} onClick={() => openSignIn('signup')} />,
                }}
              />
            </p>
          ) : !holder ? (
            <p>
              <LoadingEllipsis string={t('loading')} />
            </p>
          ) : (
            <>
              <p>
                {t('gold_buy_holder')} <code className={classes.address}>{holder}</code>
              </p>
              <p>
                <strong>
                  <Trans i18nKey='gold_buy_backup' components={{ 1: <Link to='/settings#exportAccount' /> }} />
                </strong>
              </p>
              {goldStatus && !showsStatusInNotice && <p className={isValid ? classes.valid : classes.expired}>{goldStatus}</p>}
            </>
          )}
          {/* An account that is still loading has nothing to pay for yet; a signed-out visitor still sees the prices. */}
          {(needsSignIn || holder) &&
            (loadError ? (
              <p role='alert'>
                {t('gold_buy_load_failed')}{' '}
                <button type='button' className={classes.retryButton} onClick={reload}>
                  {t('retry')}
                </button>
              </p>
            ) : !gold ? (
              <p>
                <LoadingEllipsis string={t('loading')} />
              </p>
            ) : (
              <form onSubmit={handleSubmit}>
                <fieldset disabled={isPending}>
                  <legend>{t('gold_buy_choose_plan')}</legend>
                  {gold.plans.map((plan) => (
                    <label key={plan.id}>
                      <input type='radio' name='gold-plan' checked={selectedPlanId === plan.id} onChange={() => setSelectedPlanId(plan.id)} /> {planLabel(plan)}
                    </label>
                  ))}
                </fieldset>
                <button type='submit' className={classes.payButton} disabled={isPending}>
                  {t('gold_buy_button')}
                </button>
                <p>{t('gold_buy_payer_note')}</p>
              </form>
            ))}
          <PurchaseNotice classes={classes} deployment={deployment} purchase={purchase} validUntil={showsStatusInNotice ? goldStatus : undefined} />
        </>
      )}
    </section>
  );
};

export default GoldPurchase;
