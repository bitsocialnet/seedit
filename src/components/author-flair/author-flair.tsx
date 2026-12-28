import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { setAccount, useAccount, type Community } from '@bitsocial/bitsocial-react-hooks';
import { useRequireSignIn } from '../../hooks/use-sign-in';
import { authorFlairKey, offeredAuthorFlairs, selectedAuthorFlair, type PublicationFlair } from '../../lib/utils/publication-flairs';
import { queueAccountWrite } from '../../stores/forge-account-write';
import { getDisplayAddress } from '../../lib/utils/address-utils';
import Flair from '../flair';
import styles from './author-flair.module.css';

const saveAuthorFlair = (id: string, publicKey: string, flair?: PublicationFlair) =>
  queueAccountWrite(async () => {
    const { default: accounts } = await import('@bitsocial/bitsocial-react-hooks/dist/stores/accounts/accounts-store.js');
    const { activeAccountId, accounts: current } = accounts.getState();
    if (activeAccountId !== id || !current[id]) throw new Error('Account changed');
    if (flair?.expiresAt !== undefined && flair.expiresAt <= Date.now() / 1000) throw new Error('Flair unavailable');
    const next = { ...current[id] };
    const key = authorFlairKey(publicKey);
    if (flair) next[key] = flair;
    else delete next[key];
    await setAccount(next);
  });

const Picker = ({
  id,
  name,
  publicKey,
  choices,
  selected,
}: {
  id: string;
  name: string;
  publicKey: string;
  choices: PublicationFlair[];
  selected?: PublicationFlair;
}) => {
  const { t } = useTranslation();
  const requireSignIn = useRequireSignIn();
  const details = useRef<HTMLDetailsElement>(null);
  const group = useId();
  const [value, setValue] = useState(() => JSON.stringify(selected) ?? '');
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const choice = choices.find((flair) => JSON.stringify(flair) === value);
  const save = async () => {
    if (saving || (value && !choice) || !requireSignIn()) return;
    setFailed(false);
    setSaving(true);
    try {
      await saveAuthorFlair(id, publicKey, choice);
      if (details.current) details.current.open = false;
    } catch {
      setFailed(true);
    }
    setSaving(false);
  };
  return (
    <details
      ref={details}
      className={styles.picker}
      onToggle={(event) => {
        if (!event.currentTarget.open) {
          setValue(JSON.stringify(selected) ?? '');
          setFailed(false);
        }
      }}
    >
      <summary>
        {t('author_flair')} <bdi>{name}</bdi> {selected && <Flair flair={selected} author />}
      </summary>
      <p>{t('author_flair_help')}</p>
      <fieldset disabled={saving} aria-label={t('author_flair')}>
        <label>
          <input type='radio' name={group} checked={!value} onChange={() => setValue('')} />
          {t('no_author_flair')}
        </label>
        {choices.map((flair) => {
          const token = JSON.stringify(flair);
          return (
            <label key={token}>
              <input type='radio' name={group} checked={value === token} onChange={() => setValue(token)} />
              <bdi>{name}</bdi>
              <Flair flair={flair} author />
            </label>
          );
        })}
        <button type='button' onClick={save} disabled={value === (JSON.stringify(selected) ?? '') || Boolean(value && !choice)}>
          {t(saving ? 'saving' : 'save')}
        </button>
      </fieldset>
      {failed && <p role='alert'>{t('author_flair_failed')}</p>}
    </details>
  );
};

const CommunityAuthorFlair = ({ community }: { community?: Community }) => {
  const account = useAccount();
  const choices = offeredAuthorFlairs(community);
  if (!choices.length || !account?.id || !community) return null;
  const publicKey = community.publicKey;
  const selected = selectedAuthorFlair(account, publicKey, choices);
  const name = 'u/' + getDisplayAddress(account.author?.shortAddress || account.author?.address);
  return <Picker key={JSON.stringify([account.id, publicKey, selected])} id={account.id} name={name} publicKey={publicKey} choices={choices} selected={selected} />;
};
export default CommunityAuthorFlair;
