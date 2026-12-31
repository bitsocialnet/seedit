import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { downloadAccountKey, forgetLocalAccount, removeServiceAccount, useSignIn } from '../../hooks/use-sign-in';
import { accountSettingsUrl, refreshAccountSettings, getForgeAccountErrorCode, type AccountService } from '@bitsocial/account-client';
import useSignInModalStore from '../../stores/use-sign-in-modal-store';

function ServiceSettings({ service, className }: { service: AccountService; className?: string }) {
  const { t } = useTranslation();
  const [status, setStatus] = useState<'loading' | 'failed'>();
  const [refreshed, setRefreshed] = useState<string>();
  const href = accountSettingsUrl(service) ?? refreshed;
  async function discover() {
    setStatus('loading');
    try {
      const url = await refreshAccountSettings(service);
      if (url) setRefreshed(url);
      else setStatus('failed');
    } catch {
      setStatus('failed');
    }
  }
  if (href)
    return (
      <a href={href} className={className} rel='noopener noreferrer' target='_blank'>
        {t('account_security')} ↗
      </a>
    );
  return (
    <>
      <button type='button' className={className} disabled={status === 'loading'} onClick={discover}>
        {t('account_security')}
      </button>
      {status === 'failed' && <span role='alert'>{t('failed')}</span>}
    </>
  );
}

function RemoveAccount({ serviceName, email, className }: { serviceName: string; email?: string; className?: string }) {
  const { t } = useTranslation();
  const [mfaAttempt, setMfaAttempt] = useState(0);
  const [status, setStatus] = useState<'busy' | 'failed' | 'invalid_mfa'>();
  const label = `${t('delete')} · ${t('account')} (${serviceName})`;
  async function remove(mfaCode?: string) {
    if (status === 'busy') return;
    if (
      !mfaAttempt &&
      (!window.confirm(t('delete_confirm', { value: `${email} (${serviceName})`, interpolation: { escapeValue: false } })) || !window.confirm(t('double_confirm')))
    )
      return;
    setStatus('busy');
    try {
      await removeServiceAccount(mfaCode);
    } catch (error) {
      const code = getForgeAccountErrorCode(error);
      if (code === 'mfa_required' || code === 'invalid_mfa') {
        setMfaAttempt((attempt) => attempt + 1);
        setStatus(code === 'invalid_mfa' ? code : undefined);
      } else setStatus('failed');
    }
  }
  return (
    <>
      {mfaAttempt ? (
        <form
          method='post'
          onSubmit={(event) => {
            event.preventDefault();
            void remove(String(new FormData(event.currentTarget).get('mfaCode') ?? '').trim());
          }}
        >
          <label>
            {t('mfa_code')}{' '}
            <input
              key={mfaAttempt}
              name='mfaCode'
              type='text'
              autoComplete='one-time-code'
              autoCapitalize='none'
              spellCheck={false}
              required
              readOnly={status === 'busy'}
              ref={(element) => {
                if (element && status !== 'busy') element.focus();
              }}
            />
          </label>
          <button type='submit' disabled={status === 'busy'} className={className}>
            {label}
          </button>
          <button
            type='button'
            disabled={status === 'busy'}
            className={className}
            onClick={() => {
              setMfaAttempt(0);
              setStatus(undefined);
            }}
          >
            {t('cancel')}
          </button>
        </form>
      ) : (
        <button type='button' disabled={status === 'busy'} className={className} onClick={() => void remove()}>
          {label}
        </button>
      )}
      {status && status !== 'busy' && <span role='alert'>{t(status)}</span>}
    </>
  );
}

export const AccountAccess = ({ className }: { className?: string }) => {
  const { t } = useTranslation();
  const { signedIn, imported, serviceName, service, signedInAt, email, logOut } = useSignIn();
  const open = useSignInModalStore((state) => state.open);
  const [error, setError] = useState(false);
  const run = (action: () => Promise<void>) => {
    setError(false);
    void action().catch(() => setError(true));
  };
  const forget = () => {
    if (!window.confirm(t('forget_local') + '\n' + t('account_backup_notice')) || !window.confirm(t('double_confirm'))) return;
    void forgetLocalAccount().catch(() => window.alert(t('failed')));
  };
  return (
    <>
      {serviceName && (
        <span>
          {t('account_service')} · <bdi>{serviceName}</bdi>
        </span>
      )}
      {signedIn && service && <ServiceSettings key={JSON.stringify([service.host, service.api, service.settings])} service={service} className={className} />}
      <button type='button' className={className} onClick={() => run(() => downloadAccountKey())}>
        {t('download_account_key')}
      </button>
      {signedIn || imported ? (
        <button type='button' className={className} onClick={() => open('credentials')}>
          {t('edit')} · {t('email')} / {t('password')}
        </button>
      ) : (
        <>
          <button type='button' className={className} onClick={() => open('import')}>
            {t('import_account_key')}
          </button>
          <button type='button' className={className} onClick={() => open('login')}>
            {t('log_in')}
          </button>
          <button type='button' className={className} onClick={() => open('signup')}>
            {t('sign_up')}
          </button>
        </>
      )}
      {imported && (
        <button type='button' className={className} onClick={() => open('signup')}>
          {t('sign_up')}
        </button>
      )}
      {imported && (
        <button type='button' className={className} onClick={() => run(logOut)}>
          {t('log_out')}
        </button>
      )}
      {signedIn && (
        <button type='button' className={className} onClick={forget}>
          {t('forget_local')}
        </button>
      )}
      {signedIn && serviceName && <RemoveAccount key={JSON.stringify([serviceName, signedInAt, email])} serviceName={serviceName} email={email} className={className} />}
      {error && <span role='alert'>{t('failed')}</span>}
    </>
  );
};
