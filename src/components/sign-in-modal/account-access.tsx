import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { downloadAccountKey, forgetLocalAccount, removeServiceAccount, useSignIn } from '../../hooks/use-sign-in';
import useSignInModalStore from '../../stores/use-sign-in-modal-store';

export const AccountAccess = ({ className }: { className?: string }) => {
  const { t } = useTranslation();
  const { signedIn, imported, serviceName, email, logOut } = useSignIn();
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
  const remove = () => {
    if (
      !serviceName ||
      !window.confirm(t('delete_confirm', { value: `${email} (${serviceName})`, interpolation: { escapeValue: false } })) ||
      !window.confirm(t('double_confirm'))
    )
      return;
    run(removeServiceAccount);
  };
  return (
    <>
      {serviceName && (
        <span>
          {t('account_service')} · <bdi>{serviceName}</bdi>
        </span>
      )}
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
      {signedIn && serviceName && (
        <button type='button' className={className} onClick={remove}>
          {t('delete')} · {t('account')} ({serviceName})
        </button>
      )}
      {error && <span role='alert'>{t('failed')}</span>}
    </>
  );
};
