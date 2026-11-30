import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { setAccount, useAccount, useResolvedAuthorAddress } from '@bitsocial/bitsocial-react-hooks';
import { getDisplayAddress } from '../lib/utils/address-utils';

export type CryptoAddressTone = 'error' | 'pending' | 'success' | 'neutral';

/** How long typing pauses before the typed name is checked. */
export const CRYPTO_ADDRESS_CHECK_DELAY_MS = 800;

const isCheckable = (address: string) => address.includes('.');

/**
 * A .bso name for the account: checked by resolving it to the account's signer, and saved only once it does.
 * The check runs once typing pauses; check() runs it at once. Both interfaces' settings pages use it.
 */
const useCryptoAddressSetting = () => {
  const { t } = useTranslation();
  const account = useAccount();
  const [cryptoAddress, setTypedAddress] = useState<string>(account?.author?.shortAddress?.includes('.') ? account.author.shortAddress : '');
  // the name being resolved: what was typed, once typing paused or check() asked for it
  const [checkedAddress, setCheckedAddress] = useState<string>();
  const checkTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [saved, setSaved] = useState(false);

  const author = { ...account?.author, address: checkedAddress };
  const { resolvedAddress, state, error, chainProvider } = useResolvedAuthorAddress({ author, cache: false });
  const signerAddress: string | undefined = account?.signer?.address;
  const isChecked = Boolean(checkedAddress) && checkedAddress === cryptoAddress;

  const getStatus = (): { text: string; tone: CryptoAddressTone } => {
    if (!isChecked) return { text: t('crypto_address_verification'), tone: 'neutral' };
    if (state === 'failed') {
      return {
        text: error instanceof Error ? `failed to resolve crypto address, error: ${error.message}` : 'cannot resolve crypto address, unknown error',
        tone: 'error',
      };
    }
    if (resolvedAddress && resolvedAddress === signerAddress) return { text: t('crypto_address_yours'), tone: 'success' };
    if (resolvedAddress) return { text: t('crypto_address_not_yours'), tone: 'error' };
    return { text: chainProvider?.urls ? `resolving from ${chainProvider.urls}` : 'resolving', tone: 'pending' };
  };
  const status = getStatus();

  const setCryptoAddress = (address: string) => {
    setTypedAddress(address);
    clearTimeout(checkTimerRef.current);
    if (isCheckable(address)) checkTimerRef.current = setTimeout(() => setCheckedAddress(address), CRYPTO_ADDRESS_CHECK_DELAY_MS);
  };

  const check = () => {
    if (!isCheckable(cryptoAddress)) {
      alert(t('enter_crypto_address'));
      return;
    }
    clearTimeout(checkTimerRef.current);
    setCheckedAddress(cryptoAddress);
  };

  const flashSaved = () => {
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  const save = async () => {
    if (!isCheckable(cryptoAddress)) {
      alert(t('enter_crypto_address'));
    } else if (cryptoAddress === getDisplayAddress(account?.author?.address)) {
      flashSaved();
    } else if (isChecked && resolvedAddress && resolvedAddress !== signerAddress) {
      alert(t('crypto_address_not_yours'));
    } else if (!isChecked || !resolvedAddress) {
      check();
      alert(t('crypto_address_not_resolved'));
    } else {
      try {
        await setAccount({ ...account, author: { ...account?.author, address: cryptoAddress } });
        flashSaved();
        setCryptoAddress('');
        setCheckedAddress(undefined);
      } catch (error) {
        if (error instanceof Error) {
          alert(error.message);
          console.log(error);
        } else {
          console.error('An unknown error occurred:', error);
        }
      }
    }
  };

  return { cryptoAddress, setCryptoAddress, status, check, save, saved, signerAddress };
};

export default useCryptoAddressSetting;
