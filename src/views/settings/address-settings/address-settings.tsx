import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import useCryptoAddressSetting from '../../../hooks/use-crypto-address-setting';
import styles from './address-settings.module.css';
import { BSO_NAMES_URL, getDisplayAddress } from '../../../lib/utils/address-utils';

const AddressSettings = () => {
  const { t } = useTranslation();
  const {
    cryptoAddress,
    setCryptoAddress,
    status,
    check: checkCryptoAddress,
    save: saveCryptoAddress,
    saved: savedCryptoAddress,
    signerAddress,
  } = useCryptoAddressSetting();
  const statusClass = { error: styles.red, pending: styles.yellow, success: styles.green, neutral: '' }[status.tone];

  const [showCryptoAddressInfo, setShowCryptoAddressInfo] = useState(false);

  return (
    <div className={styles.addressSettings}>
      <div className={styles.cryptoAddressSetting}>
        <div className={styles.usernameInput}>
          <input
            type='text'
            placeholder='myaddress.bso'
            autoCorrect='off'
            autoCapitalize='off'
            spellCheck='false'
            value={getDisplayAddress(cryptoAddress)}
            onChange={(e) => setCryptoAddress(e.target.value)}
          />
          {signerAddress && (
            <button
              className={styles.infoButton}
              aria-label={t('bso_address_help_title')}
              aria-expanded={showCryptoAddressInfo}
              onClick={() => setShowCryptoAddressInfo(!showCryptoAddressInfo)}
            >
              {showCryptoAddressInfo ? 'x' : '?'}
            </button>
          )}
          <button className={styles.button} onClick={saveCryptoAddress}>
            {t('save')}
          </button>
          {showCryptoAddressInfo && signerAddress && (
            <div className={styles.cryptoAddressInfo}>
              <ol>
                <li>
                  {t('bso_address_registry_step')}{' '}
                  <a href={BSO_NAMES_URL} target='_blank' rel='noopener noreferrer'>
                    chain.bitsocial.net/names
                  </a>
                </li>
                <li>
                  {t('bso_address_record_step')}
                  <br />
                  <code>{signerAddress}</code>
                </li>
                <li>{t('bso_account_address_finish')}</li>
              </ol>
            </div>
          )}
          {savedCryptoAddress && <span className={styles.saved}>{t('saved')}</span>}
        </div>
        <div className={styles.checkCryptoAddress}>
          <button className={styles.button} onClick={checkCryptoAddress}>
            {t('check')}
          </button>{' '}
          <span className={statusClass}>{status.text}</span>
        </div>
      </div>
    </div>
  );
};

export default AddressSettings;
