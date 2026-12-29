import { useEffect, useLayoutEffect, useState, useSyncExternalStore, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import useAccountsStore from '@bitsocial/bitsocial-react-hooks/dist/stores/accounts/accounts-store.js';
import { DM_MAILBOX_ORIGINS } from '../../constants/native-dms';
import { canBlockDm, deliveryLabel, dmLimit, dmPeer, dmSize, type DmTab } from '../../lib/dm-inbox';
import type { DmContact, DmSnapshot } from '../../lib/dm-types';
import { getShortDisplayAddress } from '../../lib/utils/address-utils';
import { configureDm, decideDm, enterDmInbox, openDm, resumeDm, sendDm, setDmDraft, syncDms } from '../../stores/dm-runtime';
import useDmStore from '../../stores/use-dm-store';
import styles from './direct-messages.module.css';

const listenOnline = (onChange: () => void) => {
  window.addEventListener('online', onChange);
  window.addEventListener('offline', onChange);
  return () => {
    window.removeEventListener('online', onChange);
    window.removeEventListener('offline', onChange);
  };
};

const Address = ({ author }: { author: string }) => (
  <bdi dir='ltr' className={styles.address}>
    {author}
  </bdi>
);

const DeviceForm = () => {
  const { t } = useTranslation();
  const phase = useDmStore((state) => state.phase);
  const route = useDmStore((state) => state.data?.route);
  const working = useDmStore((state) => state.working);
  const disabling = phase === 'active';
  const publishing = phase === 'publish';
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const origin = route?.origin ?? String(values.get('origin'));
    const code = String(values.get('invitation') ?? '');
    const invitation = form.elements.namedItem('invitation');
    if (invitation instanceof HTMLInputElement) invitation.value = '';
    void configureDm(origin, code);
  };

  return (
    <form className={styles.setup} onSubmit={submit} autoComplete='off'>
      {publishing ? (
        <p>{t('dm_publish_retry')}</p>
      ) : disabling ? (
        <p>{t('dm_disable_note')}</p>
      ) : (
        <>
          {phase === 'inactive' && <p>{t('dm_inactive')}</p>}
          <p>{t('dm_setup')}</p>
          <p>{t('dm_device')}</p>
        </>
      )}
      {route ? (
        <p>
          {t('dm_mailbox')} · <bdi>{route.origin}</bdi>
        </p>
      ) : (
        <label className={styles.host}>
          {t('dm_mailbox')}
          <select name='origin' disabled={working} required>
            {DM_MAILBOX_ORIGINS.map((origin) => (
              <option value={origin} key={origin}>
                {origin}
              </option>
            ))}
          </select>
        </label>
      )}
      {!publishing && (
        <label>
          {t('dm_invitation')}
          <input name='invitation' type='password' autoComplete='off' spellCheck={false} required disabled={working} />
        </label>
      )}
      <div>
        <button className={disabling ? styles.danger : styles.primary} type='submit' disabled={working}>
          {working ? t('loading') : publishing ? t('dm_publish') : disabling ? t('dm_disable') : t('dm_enable')}
        </button>
      </div>
    </form>
  );
};

const Settings = ({ data }: { data: DmSnapshot }) => {
  const { t } = useTranslation();
  const working = useDmStore((state) => state.working);
  const blocked = data.contacts.filter((item) => item.phase === 'blocked' || item.decision === 'block');
  return (
    <details className={styles.settings}>
      <summary>{t('dm_manage')}</summary>
      <p>
        {t('address')} · <Address author={data.route.author} />
      </p>
      <p>
        {t('dm_mailbox')} · <bdi>{data.route.origin}</bdi>
      </p>
      {blocked.length > 0 && (
        <>
          <h3>{t('dm_blocked')}</h3>
          {blocked.map(({ peer, decision }) => (
            <div className={styles.actions} key={peer}>
              <Address author={peer} />
              <button type='button' disabled={working} onClick={() => void decideDm(peer, decision ?? 'unblock')}>
                {decision ? t('retry') : t('unblock')}
              </button>
            </div>
          ))}
        </>
      )}
      <details>
        <summary className={styles.danger}>{t('dm_disable')}</summary>
        <DeviceForm />
      </details>
    </details>
  );
};

const Composer = ({ peer, accepted }: { peer: string; accepted: boolean }) => {
  const { t } = useTranslation();
  const draft = useDmStore((state) => state.drafts[peer] ?? '');
  const working = useDmStore((state) => state.working);
  const size = dmSize(draft);
  const limit = dmLimit(accepted);
  const invalid = size > limit;
  return (
    <form
      className={styles.composer}
      autoComplete='off'
      onSubmit={(event) => {
        event.preventDefault();
        void sendDm();
      }}
    >
      {!accepted && <p>{t('dm_request_note')}</p>}
      <label>
        {t('dm_compose')}
        <textarea
          rows={3}
          dir='auto'
          autoComplete='off'
          autoCorrect='off'
          spellCheck={false}
          value={draft}
          readOnly={working}
          aria-invalid={invalid}
          aria-describedby={invalid ? 'dm-size' : undefined}
          onChange={(event) => setDmDraft(peer, event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.nativeEvent.isComposing) {
              event.preventDefault();
              void sendDm();
            }
          }}
        />
      </label>
      <div className={styles.row}>
        {invalid ? (
          <span id='dm-size' role='alert' className={styles.danger}>
            {t('dm_limit', { limit })}
          </span>
        ) : (
          <small>
            {size} / {limit}
          </small>
        )}
        <button type='submit' className={styles.primary} disabled={invalid || !draft.trim() || working}>
          {accepted ? t('dm_send') : t('dm_send_request')}
        </button>
      </div>
    </form>
  );
};

const ContactActions = ({ contact }: { contact: DmContact }) => {
  const { t } = useTranslation();
  const working = useDmStore((state) => state.working);
  const [confirm, setConfirm] = useState(false);
  const { peer, phase, decision } = contact;
  if (decision)
    return (
      <button type='button' disabled={working} onClick={() => void decideDm(peer, decision)}>
        {t('retry')}
      </button>
    );
  if (confirm)
    return (
      <div className={styles.actions}>
        <span>{t('dm_block_confirm')}</span>
        <button type='button' className={styles.danger} disabled={working} onClick={() => void decideDm(peer, 'block')}>
          {t('block')}
        </button>
        <button type='button' onClick={() => setConfirm(false)}>
          {t('cancel')}
        </button>
      </div>
    );
  return (
    <>
      {phase === 'pending' && <p>{t('dm_request_received')}</p>}
      <div className={styles.actions}>
        {phase === 'pending' && (
          <>
            <button type='button' disabled={working} className={styles.primary} onClick={() => void decideDm(peer, 'accept')}>
              {t('dm_accept')}
            </button>
            <button type='button' disabled={working} onClick={() => void decideDm(peer, 'ignore')}>
              {t('dm_ignore')}
            </button>
          </>
        )}
        <button type='button' className={styles.danger} disabled={working} onClick={() => setConfirm(true)}>
          {t('block')}
        </button>
      </div>
    </>
  );
};

const Conversation = ({ peer, data }: { peer: string; data: DmSnapshot }) => {
  const { t } = useTranslation();
  const discovery = useDmStore((state) => state.discovery);
  const syncing = useDmStore((state) => state.syncing);
  const contact = data.contacts.find((item) => item.peer === peer);
  const history = data.history.filter((item) => dmPeer(item, data.route.author) === peer);
  const deliveries = new Map(data.outbox.filter((item) => item.to === peer).map((item) => [item.id, item]));
  const failed = contact && deliveries.get(contact.thread)?.status === 'terminal';
  return (
    <div className={styles.thread}>
      <div className={styles.actions}>
        <button type='button' onClick={() => void openDm()}>
          {t('go_back')}
        </button>
        <Address author={peer} />
      </div>
      {history.length > 0 && (
        <div className={styles.scroller}>
          <div role='log' aria-label={t('dm_title')} aria-live='polite' aria-relevant='additions'>
            {history.map(({ id, from, text }) => {
              const mine = from === data.route.author;
              const delivery = mine ? deliveries.get(id) : undefined;
              return (
                <div key={from + id} className={mine ? styles.mine : styles.theirs}>
                  <strong>{mine ? t('dm_you') : <bdi dir='ltr'>{getShortDisplayAddress(peer)}</bdi>}</strong>
                  <p dir='auto' className={styles.body}>
                    {text}
                  </p>
                  {delivery && (
                    <div className={styles.actions}>
                      <small className={delivery.status === 'terminal' ? styles.danger : undefined}>{t(deliveryLabel(delivery))}</small>
                      {delivery.status === 'retryable' && (
                        <button type='button' disabled={syncing} onClick={() => void syncDms(true)}>
                          {t('retry')}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
      {deliveries.size > 0 && <small>{t('dm_outgoing_note')}</small>}
      {discovery ? (
        <div role='status' className={styles.actions}>
          <span>{t(discovery)}</span>
          {discovery !== 'loading' && (
            <button type='button' onClick={() => void openDm(peer)}>
              {t('retry')}
            </button>
          )}
        </div>
      ) : (
        <>
          {contact?.phase === 'outgoing' && !failed && <p>{t('dm_waiting')}</p>}
          {(!contact || (contact.phase === 'accepted' && !contact.decision)) && <Composer peer={peer} accepted={!!contact} />}
          {contact && canBlockDm(contact, data) && <ContactActions contact={contact} />}
        </>
      )}
    </div>
  );
};

const Threads = ({ tab }: { tab: DmTab }) => {
  const { t } = useTranslation();
  const threads = useDmStore((state) => state.threads);
  const requests = tab === 'requests';
  const visible = threads.filter((item) => item.pending === requests);
  if (!visible.length)
    return (
      <div className={styles.empty}>
        <strong>{requests ? t('dm_no_requests') : t('dm_no_messages')}</strong>
        {!requests && <p>{t('dm_start_hint')}</p>}
      </div>
    );
  return (
    <ul className={styles.threads}>
      {visible.map(({ peer, unread, last }) => (
        <li key={peer}>
          <button type='button' onClick={() => void openDm(peer)}>
            <span className={styles.row}>
              <Address author={peer} />
              {unread > 0 && (
                <strong>
                  {t('unread')} ({unread})
                </strong>
              )}
            </span>
            {!requests && (
              <span dir='auto' className={styles.preview}>
                {last.text}
              </span>
            )}
          </button>
        </li>
      ))}
    </ul>
  );
};

export type DirectMessagesProps = {
  tab: DmTab;
  modern: boolean;
  // Let the fallback use the existing button style without loading the modern shell in the classic inbox.
  retryClassName?: string;
};

const DirectMessages = ({ tab, modern }: DirectMessagesProps) => {
  const { t } = useTranslation();
  const { key } = useLocation();
  // Match useAccounts' initialization state without subscribing to account
  // history. A cold start can take seconds before the first account exists.
  const initializing = useAccountsStore((state) => state.accountIds.length === 0);
  const owner = useDmStore((state) => state.owner);
  const phase = useDmStore((state) => state.phase);
  const data = useDmStore((state) => state.data);
  const peer = useDmStore((state) => state.peer);
  const error = useDmStore((state) => state.error);
  const syncFailed = useDmStore((state) => state.syncFailed);
  const syncing = useDmStore((state) => state.syncing);
  const rejected = useDmStore((state) => state.rejected);
  const online = useSyncExternalStore(listenOnline, () => navigator.onLine);
  useLayoutEffect(() => enterDmInbox(tab, key), [tab, key]);
  useEffect(() => {
    document.title = t('inbox') + ' - Seedit';
  }, [t]);

  return (
    <section key={owner?.id} className={modern ? styles.modern : styles.classic} aria-label={t('dm_title')}>
      <div className={styles.row}>
        <h2>{t('dm_title')}</h2>
        {phase === 'active' && (
          <button type='button' disabled={syncing || !online} onClick={() => void syncDms(true)}>
            {t('dm_refresh')}
          </button>
        )}
      </div>
      <div className={styles.notice}>
        {t('dm_test')}
        {!online && ' · ' + t('offline')}
      </div>
      {error && (
        <p role='alert' className={styles.danger}>
          {t(error)}
        </p>
      )}
      {phase === 'loading' || (phase === 'no-account' && initializing) ? (
        <p role='status'>{t('loading')}</p>
      ) : phase === 'unsupported' ? (
        <p role='alert'>{t('dm_unsupported')}</p>
      ) : !owner ? (
        <p role='status'>{t('dm_profile_required')}</p>
      ) : phase === 'active' && data ? (
        <>
          {online && syncFailed && (
            <p role='status' className={styles.danger}>
              {t('dm_sync_failed')}
            </p>
          )}
          {rejected && (
            <p role='status' className={styles.danger}>
              {t('dm_rejected')}
            </p>
          )}
          {peer ? <Conversation key={peer} peer={peer} data={data} /> : <Threads tab={tab} />}
          <Settings data={data} />
        </>
      ) : (
        <>
          <p>
            {t('address')} · <Address author={owner.author} />
          </p>
          {phase === 'paused' ? (
            <div className={styles.setup}>
              <button type='button' className={styles.primary} onClick={() => void resumeDm(owner)}>
                {t('dm_resume')}
              </button>
            </div>
          ) : (
            <DeviceForm key={phase} />
          )}
        </>
      )}
    </section>
  );
};

export default DirectMessages;
