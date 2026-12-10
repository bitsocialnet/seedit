import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { logIn, signUp } from '../../hooks/use-sign-in';
import useSignInModalStore, { type SignInModalMode } from '../../stores/use-sign-in-modal-store';
import { CloseIcon } from '../modern-icons';
import styles from './sign-in-modal.module.css';

export const DISPLAY_NAME_MAX_LENGTH = 30;
export const PASSWORD_MIN_LENGTH = 8;

/** The modern dialog reads the modern layout's tokens, so it renders inside that shell; the old one anywhere else. */
export type SignInModalVariant = 'modern' | 'old';

const toMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

const SignInDialog = ({ mode, variant }: { mode: SignInModalMode; variant: SignInModalVariant }) => {
  const { t } = useTranslation();
  const open = useSignInModalStore((state) => state.open);
  const close = useSignInModalStore((state) => state.close);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const id = useId();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string>();
  const isSignUp = mode === 'signup';

  // A modal dialog sits in the top layer, above the sticky header's transform, and keeps focus inside until it closes.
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
    if (isBusy) return;
    setError(undefined);
    open(nextMode);
    emailRef.current?.focus();
  };

  // no finally clause: the React Compiler cannot compile one
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isBusy) return;
    const name = displayName.trim();
    if (isSignUp && !name) {
      setError(t('display_name_required'));
      return;
    }
    setError(undefined);
    setIsBusy(true);
    try {
      // A profile that could not be created is offered again on the profile page, so sign-up closes either way.
      if (isSignUp) await signUp({ email, password, displayName: name });
      else await logIn({ email, password });
    } catch (caught) {
      setError(toMessage(caught));
      setIsBusy(false);
      return;
    }
    close();
  };

  // A dialog the browser closed on its own (after repeated Escape presses) closes the store too; under StrictMode the
  // first mount's close event arrives after the dialog opened again, and that one is ignored.
  const handleClose = () => {
    if (!dialogRef.current?.open) close();
  };

  const isModern = variant === 'modern';
  const title = isSignUp ? t('create_bitsocial_account') : t('log_in_bitsocial_account');
  const passwordHintId = `${id}-password-hint`;
  const noticeId = `${id}-notice`;

  return (
    <dialog
      ref={dialogRef}
      className={`${styles.dialog} ${isModern ? styles.modern : styles.old}`}
      aria-labelledby={`${id}-title`}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onClose={handleClose}
    >
      <div className={styles.header}>
        <h2 id={`${id}-title`} className={styles.title}>
          <span className={styles.sentenceCase}>{title}</span>
        </h2>
        <button type='button' className={styles.closeButton} aria-label={t('close')} title={t('close')} onClick={close}>
          {isModern && <CloseIcon />}
        </button>
      </div>
      {/* The account belongs to Bitsocial, not to Seedit, so other Bitsocial apps can use it too. */}
      <p className={styles.subtitle}>{t('seedit_is_bitsocial_app')}</p>
      <form className={styles.form} onSubmit={submit}>
        <div className={styles.field}>
          <label className={styles.label} htmlFor={`${id}-email`}>
            <span className={styles.sentenceCase}>{t('email')}</span>
          </label>
          <input
            ref={emailRef}
            id={`${id}-email`}
            className={styles.input}
            type='email'
            name='email'
            autoComplete='email'
            autoCapitalize='none'
            spellCheck={false}
            required
            readOnly={isBusy}
            value={email}
            onChange={(event) => setEmail(event.target.value)}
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
              type='text'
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
            <span className={styles.sentenceCase}>{t('password')}</span>
          </label>
          <input
            id={`${id}-password`}
            className={styles.input}
            type='password'
            name='password'
            autoComplete={isSignUp ? 'new-password' : 'current-password'}
            required
            minLength={isSignUp ? PASSWORD_MIN_LENGTH : undefined}
            aria-describedby={isSignUp ? `${passwordHintId} ${noticeId}` : undefined}
            readOnly={isBusy}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
          {isSignUp && (
            <p id={passwordHintId} className={styles.hint}>
              {t('password_min_length', { count: PASSWORD_MIN_LENGTH })}
            </p>
          )}
        </div>
        {isSignUp && (
          <p id={noticeId} className={styles.notice}>
            {t('password_cannot_be_reset')}
          </p>
        )}
        {error && (
          <p className={styles.error} role='alert'>
            {error}
          </p>
        )}
        <button type='submit' className={styles.submit} aria-disabled={isBusy || undefined}>
          <span className={styles.sentenceCase}>{isSignUp ? t('sign_up') : t('log_in')}</span>
        </button>
        <p className={styles.status} role='status'>
          {isBusy ? t(isSignUp ? 'signing_up' : 'logging_in') : ''}
        </p>
        <p className={styles.switchMode}>
          <Trans
            i18nKey={isSignUp ? 'already_have_account' : 'no_bitsocial_account'}
            components={{
              1: <button key='switchMode' type='button' className={styles.linkButton} onClick={() => switchMode(isSignUp ? 'login' : 'signup')} />,
            }}
          />
        </p>
      </form>
    </dialog>
  );
};

/** The sign-up and log-in dialog, open while the sign-in modal store has a mode. */
const SignInModal = ({ variant }: { variant: SignInModalVariant }) => {
  const mode = useSignInModalStore((state) => state.mode);
  return mode ? <SignInDialog mode={mode} variant={variant} /> : null;
};

export default SignInModal;
