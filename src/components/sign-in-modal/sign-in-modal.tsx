import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useAccount } from '@bitsocial/bitsocial-react-hooks';
import { Trans, useTranslation } from 'react-i18next';
import {
  changeCredentials,
  continueWithoutEmail,
  defaultAccountHost,
  downloadAccountKey,
  importAccountKey,
  KeyConflict,
  logIn,
  signUp,
  type SignUpResult,
} from '../../hooks/use-sign-in';
import { getForgeAccountErrorCode } from '@bitsocial/account-client';
import useSignInModalStore, { type SignInModalMode } from '../../stores/use-sign-in-modal-store';
import { CloseIcon } from '../modern-icons';
import styles from './sign-in-modal.module.css';

export const DISPLAY_NAME_MAX_LENGTH = 30;
export const PASSWORD_MIN_LENGTH = 8;

export type SignInModalVariant = 'modern' | 'old';

// The day an `address_limit` refusal says the connection has room again. account-client keeps `retryAt`, in Unix seconds,
// from 0.1.1 on. It is a UTC midnight, so the local calendar day after the word "after" is never too early.
const getRetryDay = (cause: unknown, language: string) => {
  const retryAt = cause && typeof cause === 'object' && 'retryAt' in cause ? cause.retryAt : undefined;
  const date = typeof retryAt === 'number' ? new Date(retryAt * 1000) : undefined;
  return date && !isNaN(date.getTime()) ? date.toLocaleDateString(language, { dateStyle: 'long' }) : undefined;
};

const SignInDialog = ({ mode, variant }: { mode: SignInModalMode; variant: SignInModalVariant }) => {
  const { t, i18n } = useTranslation();
  const open = useSignInModalStore((state) => state.open);
  const close = useSignInModalStore((state) => state.close);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const id = useId();
  const device = useAccount();
  const bound = device?.forgeHosting?.signedIn;
  const [host, setHost] = useState('');
  const [email, setEmail] = useState<string>(bound?.email ?? '');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState<string>(device?.author?.displayName ?? '');
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [conflict, setConflict] = useState<KeyConflict>();
  const [mfaAttempt, setMfaAttempt] = useState(0);
  const [profileFailed, setProfileFailed] = useState(false);
  const [pending, setPending] = useState<SignUpResult>();
  const isSignUp = mode === 'signup';
  const isImport = mode === 'import';
  const isLogin = mode === 'login';
  const editing = mode === 'credentials';
  const service = bound?.service?.host || host.trim() || defaultAccountHost();
  const ready = Boolean(isLogin || isImport ? device?.pkc?.createSigner : device?.signer?.privateKey);
  const isModern = variant === 'modern';
  const title = isImport ? t('import_account_key') : editing ? `${t('email')} / ${t('password')}` : t(isSignUp ? 'create_bitsocial_account' : 'log_in_bitsocial_account');
  const passwordHintId = `${id}-password-hint`;
  const noticeId = `${id}-notice`;

  useEffect(() => {
    const dialog = dialogRef.current;
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!dialog) return;
    dialog.showModal();
    emailRef.current?.focus();
    return () => {
      if (dialog.open) dialog.close();
      previouslyFocused?.focus();
    };
  }, []);

  const switchMode = (nextMode: SignInModalMode) => {
    setError(undefined);
    setConflict(undefined);
    setPassword('');
    setPending(undefined);
    setMfaAttempt(0);
    open(nextMode);
    emailRef.current?.focus();
  };

  const handleError = (cause: unknown) => {
    if (cause instanceof KeyConflict) {
      setConflict(cause);
      setMfaAttempt(0);
      setError(t('account_key_changed'));
      return;
    }
    const code = getForgeAccountErrorCode(cause);
    if ((isLogin || editing) && (code === 'mfa_required' || code === 'invalid_mfa')) {
      setPending(undefined);
      setMfaAttempt((attempt) => attempt + 1);
      if (code === 'invalid_mfa') setError(t('invalid_mfa'));
    } else if (code === 'invalid_code') setError(t('invalid_mfa'));
    else if (code === 'email_unverified') setError(t('email_unverified'));
    else if (code === 'invalid_login') setError(t('invalid_login'));
    else if (code === 'email_taken') setError(t('email_taken'));
    else if (code === 'invalid_password' && [...password].length < PASSWORD_MIN_LENGTH) setError(t('password_min_length', { count: PASSWORD_MIN_LENGTH }));
    else if (code === 'invalid_service') setError(t('invalid_url_alert'));
    else if (code === 'antispam_failed') setError(t('forge_check_failed'));
    else if (code === 'connection_restricted') setError(t('signup_connection_restricted'));
    else if (code === 'connection_check_unavailable') setError(t('signup_connection_check_unavailable'));
    else if (code === 'address_limit') {
      const date = getRetryDay(cause, i18n.language);
      setError(date ? t('signup_address_limit', { date, interpolation: { escapeValue: false } }) : t('signup_address_limit_later'));
    } else setError(`${t('failed')} · ${code.replaceAll('_', ' ')}`);
  };

  const submit = async (event: FormEvent<HTMLFormElement>, resend = false) => {
    event.preventDefault();
    if (isBusy || !ready) return;
    const name = displayName.trim();
    if (isSignUp && !name) {
      setError(t('display_name_required'));
      return;
    }
    setError(undefined);
    setIsBusy(true);
    const form = event.currentTarget;
    try {
      const mfaCode = mfaAttempt ? String(new FormData(form).get('mfaCode') ?? '').trim() : '';
      const request = { email, password, ...(mfaCode && { mfaCode }), ...(host.trim() && { host: host.trim() }) };
      let result: SignUpResult | undefined;
      if (pending?.verify && !resend) result = await pending.verify(String(new FormData(form).get('code') ?? '').trim());
      else if (isImport) {
        await importAccountKey(String(new FormData(form).get('key') ?? ''));
        // Import alone restores publishing. The following credentials form is optional.
        setIsBusy(false);
        switchMode('credentials');
        return;
      } else if (editing) result = await changeCredentials(request);
      else if (isSignUp) result = await signUp({ ...request, displayName: name });
      else await logIn({ ...request, ...(conflict && { acceptedKeyChange: conflict }) });
      if (result?.profileError !== undefined) {
        // Registration already succeeded. Retrying it would submit the same address twice.
        setIsBusy(false);
        setPending(undefined);
        setPassword('');
        setProfileFailed(true);
        return;
      }
      if (result?.verify) {
        if (resend) form.reset();
        setPending(result);
        setMfaAttempt(0);
        setIsBusy(false);
        return;
      }
    } catch (cause) {
      handleError(cause);
      setIsBusy(false);
      return;
    }
    close();
  };
  const download = () => void downloadAccountKey(conflict?.previousAccountId ?? device?.id).catch(() => setError(t('failed')));

  const skipEmail = async () => {
    const name = displayName.trim();
    if (!name) {
      setError(t('display_name_required'));
      dialogRef.current?.querySelector<HTMLInputElement>('[name=displayName]')?.focus();
      return;
    }
    setError(undefined);
    setIsBusy(true);
    try {
      await continueWithoutEmail(name);
      close();
    } catch {
      setError(t('failed'));
      setIsBusy(false);
    }
  };

  const renderForm = () => {
    return (
      <form
        method='post'
        className={styles.form}
        onSubmit={(event) => void submit(event, (event.nativeEvent as SubmitEvent).submitter?.getAttribute('name') === 'resend')}
      >
        {pending ? (
          <div className={styles.field}>
            <p role='status'>
              {t(isSignUp ? 'pending_signup' : 'pending_credentials')} <bdi>{email}</bdi> · <bdi>{service}</bdi>
            </p>
            <label htmlFor={`${id}-code`} className={styles.label}>
              {t('verification_code')}
            </label>
            <input
              id={`${id}-code`}
              className={styles.input}
              name='code'
              type='text'
              autoComplete='one-time-code'
              autoCapitalize='none'
              spellCheck={false}
              pattern='[A-Za-z0-9]{8,64}'
              required
              readOnly={isBusy}
              ref={(element) => {
                if (element && !isBusy) element.focus();
              }}
            />
          </div>
        ) : isImport ? (
          <div className={styles.field}>
            <label className={styles.label} htmlFor={`${id}-key`}>
              {t('import_account_key')} · BSIP-26
            </label>
            <input id={`${id}-key`} className={styles.input} ref={emailRef} name='key' type='password' autoComplete='off' spellCheck={false} required readOnly={isBusy} />
          </div>
        ) : (
          <>
            <div className={styles.field}>
              <label className={styles.label} htmlFor={`${id}-email`}>
                <span className={styles.sentenceCase}>{t('email')}</span>
              </label>
              <input
                ref={emailRef}
                id={`${id}-email`}
                className={styles.input}
                type='text'
                inputMode='email'
                name='email'
                autoComplete='email'
                autoCapitalize='none'
                autoCorrect='off'
                spellCheck={false}
                required
                readOnly={isBusy}
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value);
                  setMfaAttempt(0);
                  setConflict(undefined);
                }}
              />
            </div>
            {isSignUp && (
              <div className={styles.field}>
                <label className={styles.label} htmlFor={`${id}-display-name`}>
                  <span className={styles.sentenceCase}>{t('display_name')}</span>
                </label>
                <input
                  id={`${id}-display-name`}
                  className={styles.input}
                  name='displayName'
                  autoComplete='nickname'
                  required
                  maxLength={DISPLAY_NAME_MAX_LENGTH}
                  readOnly={isBusy}
                  value={displayName}
                  onChange={(event) => setDisplayName(event.target.value)}
                />
              </div>
            )}
            <div className={styles.field}>
              <label className={styles.label} htmlFor={`${id}-password`}>
                <span className={styles.sentenceCase}>{t(editing ? 'new_password' : 'password')}</span>
              </label>
              <input
                id={`${id}-password`}
                className={styles.input}
                type='password'
                name='password'
                autoComplete={isLogin ? 'current-password' : 'new-password'}
                required
                minLength={PASSWORD_MIN_LENGTH}
                aria-describedby={isLogin ? undefined : `${passwordHintId} ${noticeId}`}
                readOnly={isBusy}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
              {!isLogin && (
                <p id={passwordHintId} className={styles.hint}>
                  {t('password_min_length', { count: PASSWORD_MIN_LENGTH })}
                </p>
              )}
            </div>
            {editing && bound ? (
              <p className={styles.hint}>
                {t('account_service')} · <bdi>{service}</bdi>
              </p>
            ) : (
              <details className={styles.service} open={!defaultAccountHost() || undefined}>
                <summary>
                  {t('account_service')} · <bdi>{service}</bdi>
                </summary>
                <label className={styles.label} htmlFor={`${id}-host`}>
                  {t('account_service')}
                </label>
                <input
                  id={`${id}-host`}
                  className={styles.input}
                  type='text'
                  inputMode='url'
                  name='host'
                  value={host}
                  readOnly={isBusy}
                  autoCapitalize='none'
                  autoComplete='off'
                  spellCheck={false}
                  placeholder={defaultAccountHost() || 'accounts.example'}
                  onChange={(event) => {
                    setHost(event.target.value);
                    setMfaAttempt(0);
                    setConflict(undefined);
                  }}
                />
              </details>
            )}
            {isSignUp && <p className={styles.hint}>{t('account_service_privacy')}</p>}
            {!isLogin && (
              <p id={noticeId} className={styles.notice}>
                {t('account_backup_notice')}
              </p>
            )}
          </>
        )}
        {mfaAttempt > 0 && (
          <div className={styles.field} key={mfaAttempt}>
            <label className={styles.label} htmlFor={`${id}-mfa`}>
              {t('mfa_code')}
            </label>
            <input
              id={`${id}-mfa`}
              name='mfaCode'
              className={styles.input}
              type='text'
              autoComplete='one-time-code'
              autoCapitalize='none'
              spellCheck={false}
              required
              readOnly={isBusy}
              ref={(element) => {
                if (element && !isBusy) element.focus();
              }}
            />
          </div>
        )}
        {error && (
          <p className={styles.error} role='alert'>
            {error}
          </p>
        )}
        {(isSignUp || conflict) && (
          <button type='button' disabled={!ready || isBusy} className={styles.linkButton} onClick={download}>
            {t('download_account_key')}
          </button>
        )}
        <button type='submit' className={styles.submit} disabled={!ready} aria-disabled={isBusy || undefined}>
          <span className={styles.sentenceCase}>{t(pending ? 'check' : isImport || conflict ? 'continue' : editing ? 'save' : isSignUp ? 'sign_up' : 'log_in')}</span>
        </button>
        <p className={styles.status} role='status'>
          {isBusy ? t(isSignUp ? 'signing_up' : isLogin ? 'logging_in' : 'loading') : !ready ? t('loading') : ''}
        </p>
        {pending && (
          <button type='submit' name='resend' formNoValidate className={styles.linkButton} disabled={isBusy}>
            {t('resend_code')}
          </button>
        )}
        {!pending && (isSignUp || isLogin) && (
          <p className={styles.switchMode}>
            <Trans
              i18nKey={isSignUp ? 'already_have_account' : 'no_bitsocial_account'}
              components={{
                1: <button key='switchMode' type='button' disabled={isBusy} className={styles.linkButton} onClick={() => switchMode(isSignUp ? 'login' : 'signup')} />,
              }}
            />
          </p>
        )}
        {isSignUp && !pending && (
          <div className={styles.switchMode}>
            <button type='button' disabled={!ready || isBusy} className={styles.linkButton} onClick={() => void skipEmail()}>
              {t('continue_without_email')}
            </button>
            <p className={styles.hint}>{t('continue_without_email_hint')}</p>
          </div>
        )}
        {isLogin && (
          <p className={styles.switchMode}>
            <button type='button' disabled={isBusy} className={styles.linkButton} onClick={() => switchMode('import')}>
              {t('import_account_key')}
            </button>
          </p>
        )}
        {editing && !bound && (
          <p className={styles.switchMode}>
            <button type='button' disabled={isBusy} className={styles.linkButton} onClick={close}>
              {t('close')}
            </button>
          </p>
        )}
      </form>
    );
  };

  return (
    <dialog
      ref={dialogRef}
      data-account-dialog=''
      className={`${styles.dialog} ${isModern ? styles.modern : styles.old}`}
      aria-labelledby={`${id}-title`}
      onCancel={(event) => {
        event.preventDefault();
        if (!isBusy) close();
      }}
      onClose={() => {
        if (!dialogRef.current?.open) close();
      }}
    >
      <div className={styles.header}>
        <h2 id={`${id}-title`} className={styles.title}>
          <span className={styles.sentenceCase}>{profileFailed ? t('profile') : title}</span>
        </h2>
        <button type='button' className={styles.closeButton} aria-label={t('close')} title={t('close')} disabled={isBusy} onClick={close}>
          {isModern && <CloseIcon />}
        </button>
      </div>
      {profileFailed && (
        <div className={styles.form}>
          <p role='status'>
            {t('logged_in_as')} <bdi>{email}</bdi>
          </p>
          <p role='alert' className={styles.error}>
            {t('create_profile_failed', { error: t('failed_publish_notice') })}
          </p>
          <a className={styles.linkButton} href='#/profile' onClick={close}>
            {t('view_profile')}
          </a>
        </div>
      )}
      <p className={styles.subtitle}>{t('seedit_is_bitsocial_app')}</p>
      {!profileFailed && renderForm()}
    </dialog>
  );
};

const SignInModal = ({ variant }: { variant: SignInModalVariant }) => {
  const mode = useSignInModalStore((state) => state.mode);
  return mode ? <SignInDialog mode={mode} variant={variant} /> : null;
};

export default SignInModal;
