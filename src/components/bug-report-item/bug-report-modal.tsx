import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router-dom';
import { useAccount } from '@bitsocial/bitsocial-react-hooks';
import { getCommunityPath, getCommunityPostPath } from '../../lib/utils/community-route-utils';
import { getMediaHostingRuntime, getRuntimeProviders } from '../../lib/media-hosting';
import useBugReportDraftStore from '../../stores/use-bug-report-draft-store';
import { CloseIcon } from '../modern-icons';
import { getDetails, inbox, makeReport, type ReportDetails } from './report';
import { publishReport, spamOrigin, type Check, type ReportClient, type Receipt } from './publish';
import { screenshotTypes, uploadScreenshots, validScreenshots } from './screenshots';
import styles from './bug-report-modal.module.css';

type Challenge = { check: Check; answer: (value: string) => void };
type State = { kind: 'edit'; error?: string } | { kind: 'sending' } | { kind: 'check'; challenge: Challenge } | { kind: 'done'; receipt: Receipt };

const CommunityCheck = ({ check, answer }: Challenge) => {
  const { t } = useTranslation();
  const [consent, setConsent] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    if (check.kind !== 'spam' || !consent) return;
    const receive = (event: MessageEvent) => {
      if (event.origin !== spamOrigin || !event.source || event.source !== frame.current?.contentWindow) return;
      const data = event.data;
      if (data?.type !== 'challengeAnswer' || data.sessionId !== check.session) return;
      if (Array.isArray(data.challengeAnswers) && data.challengeAnswers.length === 1 && data.challengeAnswers[0] === '') answer('');
    };
    frame.current?.focus();
    window.addEventListener('message', receive);
    return () => window.removeEventListener('message', receive);
  }, [answer, check, consent]);

  if (check.kind === 'text')
    return (
      <form
        onSubmit={(event) => {
          event.preventDefault();
          answer(String(new FormData(event.currentTarget).get('answer')));
        }}
      >
        <label>
          {check.question} <input name='answer' autoComplete='off' required maxLength={4096} />
        </label>{' '}
        <button type='submit'>{t('submit')}</button>
      </form>
    );
  if (!consent)
    return (
      <>
        <p>{t('bug_privacy')}</p>
        <button type='button' onClick={() => setConsent(true)}>
          {t('open_challenge')}
        </button>
      </>
    );
  // Only the pinned, cross-origin SpamBlocker endpoint is allowed here.
  // Its own origin is required for origin-checked challenge messages.
  return (
    <iframe ref={frame} title='Bitsocial SpamBlocker' src={check.url} sandbox='allow-scripts allow-same-origin allow-forms allow-popups' referrerPolicy='no-referrer' />
  );
};

const Screenshot = ({ file, remove }: { file: File; remove: () => void }) => {
  const { t } = useTranslation();
  const ref = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const url = URL.createObjectURL(file);
    if (ref.current) ref.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return (
    <div>
      <img ref={ref} alt={file.name} />
      <button type='button' onClick={remove} aria-label={t('remove') + ' ' + file.name}>
        {t('remove')}
      </button>
    </div>
  );
};

const Attachments = ({ onError }: { onError: (error?: string) => void }) => {
  const { t } = useTranslation();
  const screenshots = useBugReportDraftStore((state) => state.screenshots);
  const addScreenshots = useBugReportDraftStore((state) => state.addScreenshots);
  const removeScreenshot = useBugReportDraftStore((state) => state.removeScreenshot);
  const canAttach = getRuntimeProviders(getMediaHostingRuntime()).some((provider) => provider.id === 'forge');
  const fileInput = useRef<HTMLInputElement>(null);
  if (!canAttach) return <p>{t('media_hosting_unavailable_on_site')}</p>;
  return (
    <>
      <input
        ref={fileInput}
        hidden
        type='file'
        accept={screenshotTypes.join(',')}
        multiple
        onChange={(event) => {
          const added = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = '';
          if (!validScreenshots([...screenshots.map((item) => item.file), ...added])) return onError('bug_attachments');
          onError();
          addScreenshots(added);
        }}
      />
      <div className={styles.attach}>
        <button type='button' disabled={screenshots.length >= 4} onClick={() => fileInput.current?.click()}>
          {t('bug_attach')}
        </button>{' '}
        <span>{t('optional')}</span>
      </div>
      {screenshots.length > 0 && (
        <>
          <div className={styles.images}>
            {screenshots.map(({ file, id }) => (
              <Screenshot key={id} file={file} remove={() => removeScreenshot(id)} />
            ))}
          </div>
          <p>{t('bug_attachments')}</p>
        </>
      )}
    </>
  );
};

type Submission = {
  pkc: ReportClient;
  message: string;
  details: ReportDetails;
  files: File[];
};

// The controller belongs to this attempt. Dismissal or timeout releases the
// form for another try, even if the previous upload has yet to settle.
const sendReport = async ({ pkc, message, details, files }: Submission, controller: AbortController, setState: (state: State) => void) => {
  const { signal } = controller;
  setState({ kind: 'sending' });
  useBugReportDraftStore.setState({ unconfirmed: false });
  let uploading = files.length > 0;
  let awaitingReceipt = false;
  const deliveryError = () => (awaitingReceipt ? 'bug_unconfirmed' : 'failed_publish_notice');
  // Give each network phase its own deadline. Reading consent and
  // answering the community challenge should not consume that time.
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const startDeadline = () => {
    clearTimeout(timeout);
    timeout = setTimeout(() => {
      controller.abort();
      setState({ kind: 'edit', error: deliveryError() });
    }, 210000);
  };
  // Once delivery starts, closing the dialog cannot retract the report.
  const onAbort = () => {
    clearTimeout(timeout);
    if (awaitingReceipt) useBugReportDraftStore.setState({ unconfirmed: true });
  };
  signal.addEventListener('abort', onAbort, { once: true });
  try {
    const urls = await uploadScreenshots(files, signal);
    signal.throwIfAborted();
    const report = makeReport(message, details, urls);
    if (!report) throw new Error('upload');
    uploading = false;
    startDeadline();
    const receipt = await publishReport(
      pkc,
      report,
      signal,
      (check, answer) => {
        if (signal.aborted) return;
        clearTimeout(timeout);
        setState({
          kind: 'check',
          challenge: {
            check,
            answer(value) {
              if (signal.aborted) return;
              startDeadline();
              setState({ kind: 'sending' });
              answer(value);
            },
          },
        });
      },
      (waiting) => {
        awaitingReceipt = waiting;
      },
    );
    if (!signal.aborted) {
      useBugReportDraftStore.getState().clearDraft();
      setState({ kind: 'done', receipt });
    }
  } catch (error) {
    if (signal.aborted) return;
    const key = uploading ? 'upload_failed' : error instanceof Error && error.message === 'declined' ? 'bug_declined' : deliveryError();
    useBugReportDraftStore.setState({ unconfirmed: key === 'bug_unconfirmed' });
    setState({ kind: 'edit', error: key });
  } finally {
    signal.removeEventListener('abort', onAbort);
    clearTimeout(timeout);
    controller.abort();
  }
};

const BugReportModal = ({ modern, onClose }: { modern: boolean; onClose: () => void }) => {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const pkc = useAccount()?.pkc;
  const message = useBugReportDraftStore((state) => state.message);
  const setMessage = useBugReportDraftStore((state) => state.setMessage);
  const [state, setState] = useState<State>(() => ({ kind: 'edit', error: useBugReportDraftStore.getState().unconfirmed ? 'bug_unconfirmed' : undefined }));
  // Consent applies only to the exact values previewed in this dialog.
  const [preview] = useState(() => Object.entries(getDetails(pathname, modern)));
  const [included, setIncluded] = useState(() => new Set<string>());
  const dialogRef = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = dialogRef.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  const request = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => request.current?.abort(), []);

  const close = () => {
    request.current?.abort();
    onClose();
  };

  const send = () => {
    if ((request.current && !request.current.signal.aborted) || !pkc || !message.trim()) return;
    const details = Object.fromEntries(preview.filter(([name]) => included.has(name)));
    if (!makeReport(message, details)) {
      setState({ kind: 'edit', error: 'bug_invalid' });
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    const files = useBugReportDraftStore.getState().screenshots.map((item) => item.file);
    void sendReport({ pkc, message, details, files }, controller, setState);
  };

  return (
    <dialog
      ref={dialogRef}
      data-bug-report=''
      aria-labelledby='bug-report-title'
      className={modern ? styles.modern : styles.old}
      onKeyDown={(event) => {
        // Escape dismisses the active dialog without also closing the navigation drawer.
        if (event.key === 'Escape') event.stopPropagation();
      }}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <div className={styles.header}>
        <h2 id='bug-report-title'>{t('report_a_bug')}</h2>
        <button type='button' className={styles.close} title={t('close')} aria-label={t('close')} onClick={close}>
          {modern && <CloseIcon />}
        </button>
      </div>
      <div className={styles.body}>
        {state.kind === 'edit' ? (
          <form
            aria-labelledby='bug-report-title'
            onSubmit={(event) => {
              event.preventDefault();
              send();
            }}
          >
            <textarea
              name='description'
              rows={6}
              required
              maxLength={3000}
              aria-label={t('bug_description')}
              placeholder={t('bug_description')}
              value={message}
              onChange={(event) => {
                setMessage(event.target.value);
                if (state.error) setState({ kind: 'edit' });
              }}
            />
            <p>
              <Link to={getCommunityPath(inbox)} onClick={close}>
                Bitsocial Bug Reports
              </Link>
              <br />
              {t('bug_public')}
            </p>
            <Attachments onError={(error) => setState({ kind: 'edit', error })} />
            <details>
              <summary>
                {t('bug_details')} ({included.size}/{preview.length})
              </summary>
              <div className={styles.diagnostics} dir='ltr'>
                {preview.map(([name, value]) => (
                  <label key={name}>
                    <input
                      type='checkbox'
                      checked={included.has(name)}
                      onChange={(event) => {
                        const checked = event.currentTarget.checked;
                        setIncluded((current) => {
                          const next = new Set(current);
                          if (checked) next.add(name);
                          else next.delete(name);
                          return next;
                        });
                      }}
                    />
                    <span>{name}</span>
                    <span>{value}</span>
                  </label>
                ))}
              </div>
            </details>
            {state.error && <p role='alert'>{t(state.error)}</p>}
            <div className={styles.footer}>
              <span>
                <Trans
                  i18nKey='bug_discuss'
                  components={{ 1: <a href='https://github.com/bitsocialnet/seedit/issues/new' target='_blank' rel='noopener noreferrer' /> }}
                />
              </span>
              <div className={styles.actions}>
                <button type='button' onClick={close}>
                  {t('cancel')}
                </button>
                <button type='submit' disabled={!pkc || !message.trim()}>
                  {t('bug_send')}
                </button>
              </div>
            </div>
          </form>
        ) : (
          <>
            {state.kind === 'sending' && <p role='status'>{t('bug_sending')}</p>}
            {state.kind === 'check' && <CommunityCheck {...state.challenge} />}
            {state.kind === 'done' && (
              <p role='status'>
                {state.receipt.status === 'pending' ? (
                  t('bug_pending')
                ) : (
                  <Link to={getCommunityPostPath(inbox, state.receipt.cid)} onClick={close}>
                    {t('bug_sent')}
                  </Link>
                )}
              </p>
            )}
            <div className={styles.actions}>
              <button type='button' onClick={close}>
                {t(state.kind === 'done' ? 'close' : 'cancel')}
              </button>
            </div>
          </>
        )}
      </div>
    </dialog>
  );
};

export default BugReportModal;
