import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { formatEther } from 'viem';
import { useGoldPurchase, type GoldPurchaseStatus } from '../../hooks/use-gold-purchase';
import {
  getGoldErrorMessage,
  getGoldPurchaseProblem,
  getGoldTransactionUrl,
  GOLD_DEPLOYMENT,
  isTestnetGoldDeployment,
  type GoldDeployment,
  type GoldPlan,
} from '../../lib/gold-contract';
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
  onCheck: () => Promise<void>;
  /** Undefined for an account that could not pay again. */
  onForget?: () => Promise<void>;
}

const TransactionLink = ({ deployment, hash }: { deployment: GoldDeployment; hash: `0x${string}` }) => {
  const { t } = useTranslation();
  const transactionUrl = getGoldTransactionUrl(deployment, hash);
  if (!transactionUrl) return null;
  return (
    <div>
      <a href={transactionUrl} target='_blank' rel='noopener noreferrer'>
        {t('gold_buy_view_transaction')}
      </a>
    </div>
  );
};

/** Why a payment failed: in plain words when the contract refused it, else in the error's own. */
const PaymentFailure = ({ error }: { error: Error }) => {
  const { t } = useTranslation();
  const problem = getGoldPurchaseProblem(error);
  if (problem === 'prepaid-limit') return t('gold_buy_prepaid_limit');
  if (problem === 'price-unavailable') return t('gold_buy_price_unavailable');
  return t('gold_buy_failed', { error: getGoldErrorMessage(error), interpolation: { escapeValue: false } });
};

const PurchaseNotice = ({ classes, deployment, purchase, validUntil, onCheck, onForget }: PurchaseNoticeProps) => {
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
    return (
      <div className={classes.notice} role='status'>
        <strong>{t(purchase.isEarlier ? 'gold_buy_paid_earlier' : 'gold_buy_success')}</strong>
        {validUntil && <div>{validUntil}</div>}
        {purchase.hash && <TransactionLink deployment={deployment} hash={purchase.hash} />}
      </div>
    );
  }
  if (purchase.status === 'unconfirmed') {
    return (
      <div className={classes.notice} role='alert'>
        <strong>{t('gold_buy_unconfirmed')}</strong>
        <TransactionLink deployment={deployment} hash={purchase.hash} />
        <div>
          <button type='button' className={classes.retryButton} onClick={() => void onCheck()}>
            {t('gold_buy_check_again')}
          </button>
        </div>
        {onForget && (
          <div>
            <button type='button' className={classes.retryButton} onClick={() => void onForget()}>
              {t('gold_buy_forget_payment')}
            </button>
          </div>
        )}
      </div>
    );
  }
  return (
    <div className={classes.notice} role='alert'>
      <strong>
        {purchase.status === 'no-wallet' ? t('gold_buy_no_wallet') : purchase.status === 'rejected' ? t('gold_buy_rejected') : <PaymentFailure error={purchase.error} />}
      </strong>
    </div>
  );
};

interface GoldHolderProps {
  classes: GoldPurchaseClasses;
  needsSignIn: boolean;
  holder?: string;
  isLegacyWallet: boolean;
  /** The existing gold's status line, when there is one to show here. */
  status?: string;
  isValid: boolean;
}

/** Who the gold is issued to, and what to do before paying: sign in, or back the account up. Or why it is not sold to this account. */
const GoldHolder = ({ classes, needsSignIn, holder, isLegacyWallet, status, isValid }: GoldHolderProps) => {
  const { t } = useTranslation();
  const openSignIn = useSignInModalStore((state) => state.open);
  if (needsSignIn) {
    return (
      <p>
        <Trans
          i18nKey='gold_buy_sign_in'
          components={{
            1: <button type='button' className={classes.textButton} onClick={() => openSignIn('login')} />,
            2: <button type='button' className={classes.textButton} onClick={() => openSignIn('signup')} />,
          }}
        />
      </p>
    );
  }
  const statusLine = status && <p className={isValid ? classes.valid : classes.expired}>{status}</p>;
  if (isLegacyWallet) {
    return (
      <>
        <p>{t('gold_buy_legacy_wallet')}</p>
        {statusLine}
      </>
    );
  }
  if (!holder) {
    return (
      <p>
        <LoadingEllipsis string={t('loading')} />
      </p>
    );
  }
  return (
    <>
      <p>
        {t('gold_buy_holder')} <code className={classes.address}>{holder}</code>
      </p>
      <p>
        <strong>
          <Trans i18nKey='gold_buy_backup' components={{ 1: <Link to='/settings#exportAccount' /> }} />
        </strong>
      </p>
      {statusLine}
    </>
  );
};

interface GoldPlansProps {
  classes: GoldPurchaseClasses;
  /** Undefined while the plans are loading. */
  plans?: GoldPlan[];
  loadError?: Error;
  reload: () => void;
  isPending: boolean;
  buy: (planId: number) => Promise<void>;
}

/** The plans on sale with their live price, and the button that pays for the chosen one. */
const GoldPlans = ({ classes, plans, loadError, reload, isPending, buy }: GoldPlansProps) => {
  const { t } = useTranslation();
  const [selectedPlanId, setSelectedPlanId] = useState(0);
  if (loadError) {
    return (
      <p role='alert'>
        {t('gold_buy_load_failed')}{' '}
        <button type='button' className={classes.retryButton} onClick={reload}>
          {t('retry')}
        </button>
      </p>
    );
  }
  if (!plans) {
    return (
      <p>
        <LoadingEllipsis string={t('loading')} />
      </p>
    );
  }

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    void buy(selectedPlanId);
  };

  return (
    <form onSubmit={handleSubmit}>
      <fieldset disabled={isPending}>
        <legend>{t('gold_buy_choose_plan')}</legend>
        {plans.map((plan) => (
          <label key={plan.id}>
            <input type='radio' name='gold-plan' checked={selectedPlanId === plan.id} onChange={() => setSelectedPlanId(plan.id)} />{' '}
            {t('gold_buy_plan', {
              days: Math.round(plan.durationSeconds / SECONDS_PER_DAY),
              price: (plan.priceUsdCents / 100).toFixed(2).replace(/\.00$/, ''),
              eth: formatEth(plan.quoteWei),
            })}
          </label>
        ))}
      </fieldset>
      <button type='submit' className={classes.payButton} disabled={isPending}>
        {t('gold_buy_button')}
      </button>
      <p>{t('gold_buy_payer_note')}</p>
    </form>
  );
};

const GoldCheckout = ({ classes, deployment }: { classes: GoldPurchaseClasses; deployment: GoldDeployment }) => {
  const { t, i18n } = useTranslation();
  const { needsSignIn, holder, isLegacyWallet, gold, goldIsValid, loadError, reload, purchase, buy, checkPayment, forgetPayment } = useGoldPurchase(deployment);
  // A payment that was sent but not confirmed can still be included, so the form stays locked like a pending one.
  const isLocked = purchase.status === 'pending' || purchase.status === 'unconfirmed';
  const expiryDate = gold?.expiresAt === undefined ? undefined : formatDate(gold.expiresAt, i18n.language);
  const getGoldStatus = (date: string) => {
    // The other two say that buying again extends or renews the gold.
    if (isLegacyWallet) return t('gold_buy_legacy_expiry', { date });
    return goldIsValid ? t('gold_buy_status_valid', { date }) : t('gold_buy_status_expired', { date });
  };
  const goldStatus = expiryDate === undefined ? undefined : getGoldStatus(expiryDate);
  // After a payment the new expiry is the result, so it is shown with the confirmation instead of above the form.
  const showsStatusInNotice = purchase.status === 'purchased' && goldIsValid;

  return (
    <>
      {isTestnetGoldDeployment(deployment) && (
        <p>
          <strong>{t('gold_buy_testnet', { network: deployment.chain.name })}</strong>
        </p>
      )}
      <GoldHolder
        classes={classes}
        needsSignIn={needsSignIn}
        holder={holder}
        isLegacyWallet={isLegacyWallet}
        status={showsStatusInNotice ? undefined : goldStatus}
        isValid={goldIsValid}
      />
      {/* An account that is still loading has nothing to pay for yet; a signed-out visitor still sees the prices.
          A legacy account gets no plans, only the failed read and its retry. */}
      {(!isLegacyWallet || loadError) && (needsSignIn || holder) && (
        <GoldPlans classes={classes} plans={gold?.plans} loadError={loadError} reload={reload} isPending={isLocked} buy={buy} />
      )}
      <PurchaseNotice
        classes={classes}
        deployment={deployment}
        purchase={purchase}
        validUntil={showsStatusInNotice ? goldStatus : undefined}
        onCheck={checkPayment}
        onForget={isLegacyWallet ? undefined : forgetPayment}
      />
    </>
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
  const { t } = useTranslation();
  return (
    <section className={classes.box} aria-labelledby='buy'>
      <h3 id='buy'>{t('gold_buy_heading')}</h3>
      {deployment ? <GoldCheckout classes={classes} deployment={deployment} /> : <p role='alert'>{t('gold_buy_load_failed')}</p>}
    </section>
  );
};

export default GoldPurchase;
