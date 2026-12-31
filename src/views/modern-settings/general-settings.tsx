import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { type Account, useAccount } from '@bitsocial/bitsocial-react-hooks';
import { AccountAccess } from '../../components/sign-in-modal';
import useAccountBackup from '../../hooks/use-account-backup';
import LocalAccountNotice from '../../components/local-account-notice';
import useCheckForUpdates, { type UpdateCheckResult } from '../../hooks/use-check-for-updates';
import useCryptoAddressSetting from '../../hooks/use-crypto-address-setting';
import useCryptoWallets from '../../hooks/use-crypto-wallets';
import useDisplayNameSetting from '../../hooks/use-display-name-setting';
import useLocalNotificationsSetting from '../../hooks/use-local-notifications-setting';
import MediaProviderOrder from '../../components/media-provider-order';
import useMediaHostingOptions from '../../hooks/use-media-hosting-options';
import { useSignIn } from '../../hooks/use-sign-in';
import useTheme from '../../hooks/use-theme';
import { getLanguageName, SUPPORTED_LANGUAGES } from '../../lib/languages';
import { STATS_PROVIDERS } from '../../lib/stats-providers';
import { BSO_NAMES_URL, getDisplayAddress } from '../../lib/utils/address-utils';
import { isUiMode } from '../../lib/utils/ui-mode-utils';
import useSignInModalStore from '../../stores/use-sign-in-modal-store';
import useStatsProvidersStore from '../../stores/use-stats-providers-store';
import useUiModeStore from '../../stores/use-ui-mode-store';
import { modernStyles } from '../../components/modern-layout';
import { VersionWithCommit } from '../../components/version';
import { SettingsRow, SettingsSection, SettingsSwitch, settingsStyles } from '../../components/modern-settings-section';
import styles from './modern-settings.module.css';

/** A sentence with one tagged part, such as "<1>download</1> account backup", read as plain text for a button label. */
const TransLabel = ({ i18nKey }: { i18nKey: string }) => <Trans i18nKey={i18nKey} components={{ 1: <span key='part' /> }} />;

const UPDATE_STATUS_CLASSES = { latest: settingsStyles.statusSuccess, update: settingsStyles.statusPending, error: settingsStyles.statusError };

/** The update check's answer under the version, rather than in a dialog; announced when it arrives. */
const UpdateCheckStatus = ({ result }: { result: UpdateCheckResult | undefined }) => (
  <span className={`${settingsStyles.status} ${result ? UPDATE_STATUS_CLASSES[result.status] : ''}`} role='status'>
    {result?.message}
    {result?.download && (
      <>
        {' '}
        <a className={settingsStyles.link} href={result.download.url} target='_blank' rel='noopener noreferrer'>
          {result.download.label}
        </a>
      </>
    )}
  </span>
);

const AppSection = () => {
  const { t, i18n } = useTranslation();
  const { checkForUpdates, loading, result } = useCheckForUpdates({ showDialogs: false });
  const [theme, setTheme] = useTheme();
  const uiMode = useUiModeStore((state) => state.uiMode);
  const setUiMode = useUiModeStore((state) => state.setUiMode);

  return (
    <SettingsSection title={t('general')}>
      <div className={settingsStyles.rows}>
        <SettingsRow label={t('version')} hint={<UpdateCheckStatus result={result} />}>
          <VersionWithCommit />
          {window.electronApi?.isElectron && (
            <a className={settingsStyles.link} href='http://localhost:50019/webui/' target='_blank' rel='noreferrer'>
              {t('node_stats')}
            </a>
          )}
          <button type='button' className={`${modernStyles.secondaryButton} ${settingsStyles.button}`} onClick={() => void checkForUpdates()} disabled={loading}>
            <TransLabel i18nKey='check_for_updates' />
          </button>
        </SettingsRow>
        <SettingsRow
          label={t('interface_language')}
          htmlFor='modern-settings-language'
          hint={
            <a className={settingsStyles.link} href='https://github.com/bitsocialnet/seedit/tree/master/public/translations' target='_blank' rel='noopener noreferrer'>
              {t('contribute_on_github')}
            </a>
          }
        >
          <select
            id='modern-settings-language'
            className={settingsStyles.select}
            value={i18n.language}
            onChange={(event) => {
              i18n.changeLanguage(event.target.value);
              window.location.reload();
            }}
          >
            {SUPPORTED_LANGUAGES.map((language) => (
              <option key={language} value={language} lang={language}>
                {getLanguageName(language)}
              </option>
            ))}
          </select>
        </SettingsRow>
        <SettingsRow label={t('theme')}>
          <div className={styles.choices} role='radiogroup' aria-label={t('theme')}>
            {(['light', 'dark'] as const).map((value) => (
              <label key={value} className={styles.choice}>
                <input type='radio' name='modern-settings-theme' value={value} checked={theme === value} onChange={() => setTheme(value)} />
                <span className={modernStyles.sentenceCase}>{t(value)}</span>
              </label>
            ))}
          </div>
        </SettingsRow>
        <SettingsRow label={t('interface')}>
          <div className={styles.choices} role='radiogroup' aria-label={t('interface')}>
            {(['modern', 'old'] as const).map((value) => (
              <label key={value} className={styles.choice}>
                <input type='radio' name='modern-settings-interface' value={value} checked={uiMode === value} onChange={() => isUiMode(value) && setUiMode(value)} />
                <span className={modernStyles.sentenceCase}>{value === 'modern' ? t('modern_interface') : t('old_interface')}</span>
              </label>
            ))}
          </div>
        </SettingsRow>
      </div>
    </SettingsSection>
  );
};

const DisplayNameSection = () => {
  const { t } = useTranslation();
  const { displayName, setDisplayName, save, saved } = useDisplayNameSetting();
  return (
    <SettingsSection id='displayName' title={t('display_name')}>
      <form
        className={settingsStyles.controls}
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <input
          className={settingsStyles.input}
          aria-label={t('display_name')}
          placeholder='My Name'
          value={displayName}
          onChange={(event) => setDisplayName(event.target.value)}
        />
        <button type='submit' className={`${modernStyles.primaryButton} ${settingsStyles.button}`}>
          <span className={modernStyles.sentenceCase}>{t('save')}</span>
        </button>
        {saved && (
          <span className={`${settingsStyles.status} ${settingsStyles.statusSuccess} ${modernStyles.sentenceCase}`} role='status'>
            {t('saved')}
          </span>
        )}
      </form>
    </SettingsSection>
  );
};

const STATUS_CLASSES = { error: settingsStyles.statusError, pending: settingsStyles.statusPending, success: settingsStyles.statusSuccess, neutral: '' };

const CryptoAddressSection = () => {
  const { t } = useTranslation();
  const { cryptoAddress, setCryptoAddress, status, check, save, saved, signerAddress } = useCryptoAddressSetting();
  return (
    <SettingsSection id='cryptoAddress' title={t('crypto_address')}>
      <div className={settingsStyles.controls}>
        <input
          className={settingsStyles.input}
          aria-label={t('crypto_address')}
          placeholder='myaddress.bso'
          autoCorrect='off'
          autoCapitalize='off'
          spellCheck={false}
          value={getDisplayAddress(cryptoAddress)}
          onChange={(event) => setCryptoAddress(event.target.value)}
        />
        <button type='button' className={`${modernStyles.secondaryButton} ${settingsStyles.button}`} onClick={check}>
          <span className={modernStyles.sentenceCase}>{t('check')}</span>
        </button>
        <button type='button' className={`${modernStyles.primaryButton} ${settingsStyles.button}`} onClick={() => void save()}>
          <span className={modernStyles.sentenceCase}>{t('save')}</span>
        </button>
        {saved && <span className={`${settingsStyles.status} ${settingsStyles.statusSuccess} ${modernStyles.sentenceCase}`}>{t('saved')}</span>}
      </div>
      {/* empty until a check runs, which typing starts once it pauses */}
      <p className={`${settingsStyles.status} ${STATUS_CLASSES[status.tone]}`} role='status'>
        {status.tone !== 'neutral' && <span className={modernStyles.sentenceCase}>{status.text}</span>}
      </p>
      {signerAddress && (
        <details className={styles.help}>
          <summary>{t('bso_address_help_title')}</summary>
          <ol>
            <li>
              {t('bso_address_registry_step')}{' '}
              <a className={settingsStyles.link} href={BSO_NAMES_URL} target='_blank' rel='noopener noreferrer'>
                chain.bitsocial.net/names
              </a>
            </li>
            <li>
              {t('bso_address_record_step')} <code>{signerAddress}</code>
            </li>
            <li>{t('bso_account_address_finish')}</li>
          </ol>
        </details>
      )}
    </SettingsSection>
  );
};

const WalletsForm = ({ account }: { account: Account }) => {
  const { t } = useTranslation();
  const { wallets, setWalletProperty, addWallet, removeWallet, save, isWriting, mustSignAgain, copyMessageToSign, hasCopied } = useCryptoWallets(account);

  return (
    <>
      {wallets.map((wallet, index) => (
        <div key={index} className={styles.wallet}>
          <div className={styles.walletHeader}>
            <span className={modernStyles.sentenceCase}>{t('wallet_number', { index: index + 1 })}</span>
            <button
              type='button'
              className={`${modernStyles.secondaryButton} ${settingsStyles.button} ${settingsStyles.danger}`}
              disabled={isWriting}
              onClick={() => void removeWallet(index)}
            >
              {t('remove')}
            </button>
          </div>
          {mustSignAgain(wallet) && (
            <p className={`${settingsStyles.status} ${settingsStyles.statusError}`} role='status'>
              {t('wallet_sign_again')}
            </p>
          )}
          <ol className={styles.walletSteps}>
            <li>
              <label className={settingsStyles.field}>
                {t('chain_ticker')}
                <input
                  className={settingsStyles.input}
                  autoCapitalize='off'
                  spellCheck={false}
                  placeholder='eth'
                  value={wallet.chainTicker}
                  onChange={(event) => setWalletProperty(index, 'chainTicker', event.target.value)}
                />
              </label>
              <label className={settingsStyles.field}>
                {t('wallet_address')}
                <input
                  className={settingsStyles.input}
                  autoCapitalize='off'
                  spellCheck={false}
                  placeholder='0x...'
                  value={wallet.address}
                  onChange={(event) => setWalletProperty(index, 'address', event.target.value)}
                />
              </label>
            </li>
            <li>
              <p className={settingsStyles.status}>
                <Trans
                  i18nKey='copy_message_etherscan'
                  values={{ copy: hasCopied ? t('copied') : t('copy') }}
                  components={{
                    1: <button key='copy' type='button' className={`${settingsStyles.textButton} ${settingsStyles.link}`} onClick={() => copyMessageToSign(index)} />,
                    2: <a key='etherscan' className={settingsStyles.link} href='https://etherscan.io/verifiedSignatures' target='_blank' rel='noopener noreferrer' />,
                  }}
                />
              </p>
              <label className={settingsStyles.field}>
                Timestamp
                <input
                  className={settingsStyles.input}
                  autoComplete='off'
                  value={wallet.timestamp || ''}
                  onChange={(event) => setWalletProperty(index, 'timestamp', Number(event.target.value))}
                />
              </label>
            </li>
            <li>
              <label className={settingsStyles.field}>
                <span className={modernStyles.sentenceCase}>{t('paste_signature')}</span>
                <input
                  className={settingsStyles.input}
                  autoCapitalize='off'
                  spellCheck={false}
                  placeholder='0x...'
                  value={wallet.signature}
                  onChange={(event) => setWalletProperty(index, 'signature', event.target.value)}
                />
              </label>
              <div className={settingsStyles.controls}>
                <button
                  type='button'
                  className={`${modernStyles.primaryButton} ${settingsStyles.button}`}
                  disabled={isWriting}
                  onClick={async () => {
                    if (await save()) alert(t('saved'));
                  }}
                >
                  <span className={modernStyles.sentenceCase}>{t('save')}</span>
                </button>
              </div>
            </li>
          </ol>
        </div>
      ))}
      <div className={settingsStyles.controls}>
        <button type='button' className={`${modernStyles.secondaryButton} ${settingsStyles.button}`} onClick={addWallet}>
          <span className={modernStyles.sentenceCase}>
            <TransLabel i18nKey='add_wallet' />
          </span>
        </button>
      </div>
    </>
  );
};

const WalletsSection = () => {
  const { t } = useTranslation();
  const account = useAccount();
  return (
    <SettingsSection
      id='cryptoWallets'
      title={t('crypto_wallets')}
      description='Link crypto wallets to your account by proving ownership through signed messages. Communities can verify your token/NFT holdings to grant posting privileges or special access.'
    >
      {account && <WalletsForm account={account} />}
    </SettingsSection>
  );
};

const NotificationsSection = () => {
  const { t } = useTranslation();
  const { enabled, setNotificationsEnabled, isDisabled, isNotSupported, isRequesting, showDenied, showSuccess, deniedMessage, showTestNotification } =
    useLocalNotificationsSetting();
  return (
    <SettingsSection title={t('notifications')}>
      <div className={settingsStyles.rows}>
        <SettingsSwitch
          id='modern-settings-notifications'
          label={t('new_replies_received')}
          checked={enabled}
          disabled={isDisabled}
          onChange={(checked) => void setNotificationsEnabled(checked)}
        />
      </div>
      <p className={settingsStyles.status} role='status'>
        {isNotSupported && <span className={settingsStyles.statusError}>Notifications are not supported on this system.</span>}
        {showDenied && <span className={settingsStyles.statusError}>{deniedMessage}</span>}
        {isRequesting && <span className={settingsStyles.statusPending}>Click "Allow" to enable notifications</span>}
        {showSuccess && (
          <span className={settingsStyles.statusSuccess}>
            Success! You're done.{' '}
            <button type='button' className={`${settingsStyles.textButton} ${settingsStyles.link}`} onClick={showTestNotification}>
              Test
            </button>
          </span>
        )}
      </p>
    </SettingsSection>
  );
};

const MediaHostingSection = () => {
  const { t } = useTranslation();
  const options = useMediaHostingOptions();
  const { runtime, providers, mode, preferredProvider, isUnavailable, isSelectable, selectRandom, selectOrdered, selectNone, selectProvider } = options;
  return (
    <SettingsSection id='mediaHosting' title={t('media_hosting_providers')} description={runtime === 'web' ? t('media_hosting_more_providers_in_apps') : undefined}>
      <div className={styles.optionList} role='radiogroup' aria-label={t('media_hosting_providers')}>
        {/* A web page on a hostname Forge Images' bot check does not accept (a fork, or an unlisted mirror). */}
        {providers.length === 0 && <p className={settingsStyles.rowHint}>{t('media_hosting_unavailable_on_site')}</p>}
        {providers.length > 1 && (
          <>
            <label className={styles.option}>
              <input type='radio' name='modern-media-hosting' checked={mode === 'random'} onChange={selectRandom} />
              <span className={styles.optionText}>{t('media_hosting_random')}</span>
            </label>
            <label className={styles.option}>
              <input type='radio' name='modern-media-hosting' checked={mode === 'ordered'} onChange={selectOrdered} />
              <span className={styles.optionText}>{t('media_hosting_ordered')}</span>
            </label>
          </>
        )}
        {providers.map((provider) => (
          <label key={provider.id} className={styles.option}>
            <input
              type='radio'
              name='modern-media-hosting'
              checked={mode === 'preferred' && preferredProvider === provider.id}
              disabled={!isSelectable(provider.id)}
              onChange={() => selectProvider(provider.id)}
            />
            <span className={styles.optionText}>
              {provider.label}{' '}
              <a className={settingsStyles.link} href={provider.homepageUrl} target='_blank' rel='noopener noreferrer'>
                {new URL(provider.homepageUrl).host}
              </a>
              <span className={settingsStyles.rowHint}>{isUnavailable(provider.id) ? t('media_hosting_provider_unavailable') : provider.fileKinds.join(', ')}</span>
            </span>
          </label>
        ))}
        <label className={styles.option}>
          <input type='radio' name='modern-media-hosting' checked={mode === 'none'} onChange={selectNone} />
          <span className={styles.optionText}>
            {t('media_hosting_none')}
            <span className={settingsStyles.rowHint}>{t('media_hosting_none_tip')}</span>
          </span>
        </label>
      </div>
      <MediaProviderOrder options={options} />
    </SettingsSection>
  );
};

const StatsProvidersSection = () => {
  const { t } = useTranslation();
  const usePureP2PStats = useStatsProvidersStore((state) => state.usePureP2PStats);
  const setUsePureP2PStats = useStatsProvidersStore((state) => state.setUsePureP2PStats);

  return (
    <SettingsSection id='statsProviders' title={t('stats_providers')} description={t('stats_providers_tip')}>
      <div className={styles.optionList} role='radiogroup' aria-label={t('stats_providers')}>
        {STATS_PROVIDERS.map((provider) => (
          <label key={provider.id} className={styles.option}>
            {/* There is only one provider, so it is always selected and there is nothing to choose. */}
            <input type='radio' aria-label={provider.name} name='modern-stats-provider' value={provider.id} checked disabled />
            <span className={styles.optionText}>
              <a className={settingsStyles.link} href={provider.siteUrl} target='_blank' rel='noopener noreferrer'>
                {provider.name}
              </a>
            </span>
          </label>
        ))}
      </div>
      <div className={`${settingsStyles.rows} ${styles.optionDivider}`}>
        <SettingsSwitch
          id='modern-settings-pure-p2p-stats'
          label={t('use_pure_p2p_stats')}
          hint={t('pure_p2p_stats_tip')}
          checked={usePureP2PStats}
          onChange={setUsePureP2PStats}
        />
      </div>
    </SettingsSection>
  );
};

/** Signed out there is no account to show, only the way to get one. */
const SignedOutAccountSection = () => {
  const { t } = useTranslation();
  const openSignIn = useSignInModalStore((state) => state.open);
  return (
    <SettingsSection id='exportAccount' title={t('account')}>
      <div className={settingsStyles.rows}>
        <div className={settingsStyles.row}>
          <div className={settingsStyles.controls}>
            <button type='button' className={`${modernStyles.primaryButton} ${settingsStyles.button}`} onClick={() => openSignIn('signup')}>
              <span className={modernStyles.sentenceCase}>{t('sign_up')}</span>
            </button>
            <button type='button' className={`${modernStyles.secondaryButton} ${settingsStyles.button}`} onClick={() => openSignIn('login')}>
              <span className={modernStyles.sentenceCase}>{t('log_in')}</span>
            </button>
            <button type='button' className={settingsStyles.textButton} onClick={() => openSignIn('import')}>
              {t('import_account_key')}
            </button>
          </div>
        </div>
      </div>
    </SettingsSection>
  );
};

const AccountSection = () => {
  const { t } = useTranslation();
  const { account, exportAccountToFile, deleteAccountWithConfirmation } = useAccountBackup();
  const { available, signedIn, email, logOut } = useSignIn();
  const [showExportOptions, setShowExportOptions] = useState(false);
  const [exportOptions, setExportOptions] = useState({ includePkcOptions: true, includePostHistory: true, includeVoteHistory: true });
  const exportOptionLabels: [keyof typeof exportOptions, string][] = [
    ['includePkcOptions', 'Include PKC options'],
    ['includePostHistory', 'Include post history'],
    ['includeVoteHistory', 'Include vote history'],
  ];

  if (available && !signedIn) return <SignedOutAccountSection />;

  const handleLogOut = () =>
    void logOut().catch((error: unknown) => {
      console.error(error);
      alert(error instanceof Error ? error.message : String(error));
    });

  return (
    // A password cannot be reset, so a signed-in account is told why the backup matters.
    <SettingsSection id='exportAccount' title={t('account')} description={signedIn ? t('account_backup_notice') : undefined}>
      {!signedIn && account?.id && <LocalAccountNotice key={account.id} accountId={account.id} modern />}
      <div className={settingsStyles.rows}>
        <SettingsRow label={signedIn ? t('logged_in_as') : t('account')} hint={signedIn ? email : `u/${getDisplayAddress(account?.author?.shortAddress || '')}`}>
          <Link to='/settings/account-data' className={settingsStyles.link}>
            <span className={modernStyles.sentenceCase}>{t('edit')}</span>
          </Link>
          {signedIn && (
            <button type='button' className={`${modernStyles.secondaryButton} ${settingsStyles.button}`} onClick={handleLogOut}>
              <span className={modernStyles.sentenceCase}>{t('log_out')}</span>
            </button>
          )}
        </SettingsRow>
        <div className={settingsStyles.row}>
          <div className={settingsStyles.controls}>
            <AccountAccess className={`${settingsStyles.textButton} ${settingsStyles.link}`} />
          </div>
        </div>
        <div className={settingsStyles.row}>
          <div className={settingsStyles.controls}>
            <button type='button' className={`${modernStyles.secondaryButton} ${settingsStyles.button}`} onClick={() => void exportAccountToFile(exportOptions)}>
              <span className={modernStyles.sentenceCase}>
                <TransLabel i18nKey='download_account_backup' />
              </span>
            </button>
            <button
              type='button'
              className={`${settingsStyles.textButton} ${settingsStyles.link}`}
              aria-expanded={showExportOptions}
              onClick={() => setShowExportOptions(!showExportOptions)}
            >
              <span className={modernStyles.sentenceCase}>{showExportOptions ? t('hide_options') : t('options')}</span>
            </button>
          </div>
          {showExportOptions && (
            <div className={styles.exportOptions}>
              {exportOptionLabels.map(([key, label]) => (
                <label key={key}>
                  <input type='checkbox' checked={exportOptions[key]} onChange={(event) => setExportOptions({ ...exportOptions, [key]: event.target.checked })} />
                  {label}
                </label>
              ))}
            </div>
          )}
        </div>
        {/* Deleting removes only this device's copy, so it is offered only where the account lives on this device alone. */}
        {!signedIn && (
          <div className={settingsStyles.row}>
            <button
              type='button'
              className={`${modernStyles.secondaryButton} ${settingsStyles.button} ${settingsStyles.danger}`}
              onClick={() => deleteAccountWithConfirmation(account?.name)}
            >
              <span className={modernStyles.sentenceCase}>
                <TransLabel i18nKey='delete_this_account' />
              </span>
            </button>
          </div>
        )}
      </div>
    </SettingsSection>
  );
};

/** The main preferences: app, identity, wallets, notifications, uploads, stats providers, and the account itself. */
const GeneralSettings = () => (
  <>
    <AppSection />
    <DisplayNameSection />
    <CryptoAddressSection />
    <WalletsSection />
    <NotificationsSection />
    <MediaHostingSection />
    <StatsProvidersSection />
    <AccountSection />
  </>
);

export default GeneralSettings;
