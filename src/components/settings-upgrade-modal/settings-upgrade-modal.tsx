import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { setAccount, useAccount, usePkcRpcSettings } from '@bitsocial/bitsocial-react-hooks';
import { useTranslation } from 'react-i18next';
import {
  applySelectedSettingsUpgrades,
  getReviewableSettingsUpgrades,
  getSelectedSettingsUpgradeOptionCount,
  getSettingsUpgradeKey,
  getSettingsUpgradeOptionSelectionKey,
  isSettingsUpgradeOptionSelected,
  type ReviewableSettingsUpgrade,
  type SettingsUpgradeAccount,
  type SettingsUpgradeSelections,
} from '../../lib/settings-upgrades';
import useChallengesStore from '../../stores/use-challenges-store';
import useSettingsUpgradeReviewStore from '../../stores/use-settings-upgrade-review-store';
import { CloseIcon } from '../modern-icons';
import { modernStyles } from '../modern-layout';
import legacyStyles from './settings-upgrade-modal.module.css';
import modernUpgradeStyles from './modern-settings-upgrade-modal.module.css';

const SettingsUpgradeModalContent = ({
  account,
  allowPermanentHide,
  dismissUpgrades,
  hideUpgrades,
  modern,
  setUpgradeSelections,
  upgradeKeys,
  upgradeSelections,
  upgrades,
}: {
  account: SettingsUpgradeAccount;
  modern: boolean;
  allowPermanentHide: boolean;
  dismissUpgrades: (upgradeKeys: string[], persist: boolean) => void;
  hideUpgrades: (upgradeKeys: string[]) => void;
  setUpgradeSelections: (update: (selections: SettingsUpgradeSelections) => SettingsUpgradeSelections) => void;
  upgradeKeys: string[];
  upgradeSelections: SettingsUpgradeSelections;
  upgrades: ReviewableSettingsUpgrade[];
}) => {
  const { t } = useTranslation();
  const styles = modern ? modernUpgradeStyles : legacyStyles;
  // the modern interface's labels are lowercase in the locale files, like the old one's, and shown in sentence case
  const label = (text: string) => (modern ? <span className={modernStyles.sentenceCase}>{text}</span> : text);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const initialFocusRef = useRef<HTMLInputElement>(null);
  const selectedUpgradeOptionCount = getSelectedSettingsUpgradeOptionCount(upgrades, upgradeSelections);

  useEffect(() => {
    const dialog = dialogRef.current;
    const previouslyFocusedElement = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!dialog) return;

    dialog.showModal();
    initialFocusRef.current?.focus();

    return () => {
      if (dialog.open) dialog.close();
      // A challenge that closed it may already have taken focus; only focus left behind on the page goes back.
      const { activeElement } = document;
      if (!activeElement || activeElement === document.body || dialog.contains(activeElement)) previouslyFocusedElement?.focus();
    };
  }, []);

  const dismissForSession = () => dismissUpgrades(upgradeKeys, false);

  const handleDialogClick = (event: MouseEvent<HTMLDialogElement>) => {
    if (event.target === event.currentTarget) dismissForSession();
  };

  const handleSelectionChange = (upgrade: ReviewableSettingsUpgrade, optionId: string, selected: boolean) => {
    const option = upgrade.options.find((candidate) => candidate.id === optionId);
    if (!option) return;

    setUpgradeSelections((selections) => ({
      ...selections,
      [getSettingsUpgradeOptionSelectionKey(upgrade, option)]: selected,
    }));
  };

  const handleApplySelected = async () => {
    if (selectedUpgradeOptionCount === 0) {
      dismissUpgrades(upgradeKeys, true);
      return;
    }

    try {
      await setAccount(applySelectedSettingsUpgrades(account, upgrades, upgradeSelections));
      window.location.reload();
    } catch (error) {
      alert(t('settings_upgrade_error_saving'));
      if (error instanceof Error) console.log(error);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className={styles.dialog}
      aria-describedby='settings-upgrade-modal-tip'
      aria-labelledby='settings-upgrade-modal-title'
      onCancel={(event) => {
        event.preventDefault();
        dismissForSession();
      }}
      onClick={handleDialogClick}
    >
      <div>
        <div className={styles.header}>
          <h2 id='settings-upgrade-modal-title'>{label(t('advanced_settings_upgrade_available'))}</h2>
          <button type='button' className={styles.closeButton} aria-label={t('close')} title={t('close')} onClick={dismissForSession}>
            {modern && <CloseIcon size={20} />}
          </button>
        </div>
        <div className={styles.body}>
          <p id='settings-upgrade-modal-tip' className={styles.tip}>
            {t('advanced_settings_upgrade_tip')}
          </p>
          {upgrades.map((upgrade, upgradeIndex) => (
            <fieldset className={styles.options} key={upgrade.id}>
              <legend>{label(t(upgrade.labelKey))}</legend>
              {upgrade.options.map((option, optionIndex) => (
                <label className={styles.option} key={option.id}>
                  <input
                    ref={upgradeIndex === 0 && optionIndex === 0 ? initialFocusRef : undefined}
                    type='checkbox'
                    aria-label={t(option.ariaLabelKey, option.ariaLabelValues)}
                    checked={isSettingsUpgradeOptionSelected(upgrade, option, upgradeSelections)}
                    onChange={(event) => handleSelectionChange(upgrade, option.id, event.currentTarget.checked)}
                  />
                  {option.label}
                </label>
              ))}
            </fieldset>
          ))}
          <div className={styles.actions}>
            <button type='button' className={modern ? modernStyles.secondaryButton : undefined} onClick={() => dismissUpgrades(upgradeKeys, true)}>
              {label(t('settings_upgrade_keep_current'))}
            </button>
            <button type='button' className={modern ? modernStyles.primaryButton : undefined} onClick={handleApplySelected} disabled={selectedUpgradeOptionCount === 0}>
              {label(t('settings_upgrade_apply_selected'))}
            </button>
          </div>
          {allowPermanentHide && (
            <div className={styles.neverShowAgainAction}>
              <button type='button' onClick={() => hideUpgrades(upgradeKeys)}>
                {label(t('settings_upgrade_never_show_again'))}
              </button>
            </div>
          )}
        </div>
      </div>
    </dialog>
  );
};

/** `modern` renders it in the modern interface's style; it must then render inside the modern shell, for its tokens. */
const SettingsUpgradeModal = ({ modern = false }: { modern?: boolean }) => {
  const account = useAccount() as SettingsUpgradeAccount | undefined;
  const pkcRpc = usePkcRpcSettings();
  const { dismissUpgradeKeys, hiddenReviewUpgradeKeys, hideReviewUpgradeKeys, persistentDismissedUpgradeKeys, reviewedUpgradeKeys, reviewRequestId } =
    useSettingsUpgradeReviewStore();
  const [sessionDismissedUpgradeKeys, setSessionDismissedUpgradeKeys] = useState<{ reviewRequestId: number; upgradeKeys: string[] }>(() => ({
    reviewRequestId,
    upgradeKeys: [],
  }));
  // One modal at a time: a pending challenge holds up its publication, so it goes first and the review opens once it
  // is answered or abandoned. Two open modals would each make the other unreachable.
  const challengePending = useChallengesStore((state) => state.challenges.length > 0);
  // The checkbox choices live here, so a challenge that closes the review keeps them for when it reopens. They belong
  // to the review request and the upgrades they were made for; the upgrade keys name the account.
  const [selectionState, setSelectionState] = useState<{ scope: string; selections: SettingsUpgradeSelections }>({ scope: '', selections: {} });

  if (!account || pkcRpc?.state === 'connected' || challengePending) return null;

  const activeSessionDismissedUpgradeKeys = sessionDismissedUpgradeKeys.reviewRequestId === reviewRequestId ? sessionDismissedUpgradeKeys.upgradeKeys : [];
  const dismissedUpgradeKeys = new Set([...persistentDismissedUpgradeKeys, ...hiddenReviewUpgradeKeys, ...activeSessionDismissedUpgradeKeys]);
  const settingsUpgrades = getReviewableSettingsUpgrades(account).filter((upgrade) => !dismissedUpgradeKeys.has(getSettingsUpgradeKey(account, upgrade)));
  if (settingsUpgrades.length === 0) return null;

  const upgradeKeys = settingsUpgrades.map((upgrade) => getSettingsUpgradeKey(account, upgrade));
  const reviewedUpgradeKeySet = new Set(reviewedUpgradeKeys);
  const allowPermanentHide = upgradeKeys.some((upgradeKey) => reviewedUpgradeKeySet.has(upgradeKey));
  const selectionScope = [reviewRequestId, ...upgradeKeys].join('\n');
  const upgradeSelections = selectionState.scope === selectionScope ? selectionState.selections : {};
  const setUpgradeSelections = (update: (selections: SettingsUpgradeSelections) => SettingsUpgradeSelections) =>
    setSelectionState((state) => ({ scope: selectionScope, selections: update(state.scope === selectionScope ? state.selections : {}) }));

  const dismissUpgrades = (nextUpgradeKeys: string[], persist: boolean) => {
    if (persist) {
      dismissUpgradeKeys(nextUpgradeKeys);
      return;
    }

    setSessionDismissedUpgradeKeys({
      reviewRequestId,
      upgradeKeys: [...new Set([...activeSessionDismissedUpgradeKeys, ...nextUpgradeKeys])],
    });
  };

  return (
    <SettingsUpgradeModalContent
      key={upgradeKeys.join('\n')}
      account={account}
      allowPermanentHide={allowPermanentHide}
      dismissUpgrades={dismissUpgrades}
      hideUpgrades={hideReviewUpgradeKeys}
      modern={modern}
      setUpgradeSelections={setUpgradeSelections}
      upgradeKeys={upgradeKeys}
      upgradeSelections={upgradeSelections}
      upgrades={settingsUpgrades}
    />
  );
};

export default SettingsUpgradeModal;
