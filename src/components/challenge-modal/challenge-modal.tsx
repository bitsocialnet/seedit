import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, type ButtonHTMLAttributes } from 'react';
import { FloatingFocusManager, FloatingOverlay, useClick, useDismiss, useFloating, useId, useInteractions, useRole } from '@floating-ui/react';
import { Challenge as ChallengeType, useComment, useAccount } from '@bitsocial/bitsocial-react-hooks';
import { useTranslation } from 'react-i18next';
import useChallengesStore from '../../stores/use-challenges-store';
import useTheme from '../../hooks/use-theme';
import { modernStyles } from '../modern-layout';
import legacyStyles from './challenge-modal.module.css';
import modernChallengeStyles from './modern-challenge-modal.module.css';
import { getPublicationPreview, getPublicationType, getVotePreview } from '../../lib/utils/challenge-utils';
import { getDisplayAddress } from '../../lib/utils/address-utils';

interface ChallengeHeaderProps {
  headingId: string;
  modern: boolean;
  publicationType: string | null;
  votePreview: string;
  parentCid?: string;
  parentAddress?: string;
  publicationContent: string;
  communityShortAddress?: string;
}

const useParentAddress = (parentCid?: string) => {
  const parentComment = useComment({ commentCid: parentCid, onlyIfCached: true });
  return parentComment?.author?.shortAddress;
};

const ChallengeHeader = ({
  headingId,
  modern,
  publicationType,
  votePreview,
  parentCid,
  parentAddress,
  publicationContent,
  communityShortAddress,
}: ChallengeHeaderProps) => {
  const { t } = useTranslation();
  const styles = modern ? modernChallengeStyles : legacyStyles;

  return (
    <>
      <div id={headingId} className={styles.title}>
        {t('challenge_from', { community: communityShortAddress })}
      </div>
      <div className={styles.subTitle}>
        {publicationType === 'vote' && votePreview + ' '}
        {parentCid
          ? t('challenge_for_reply', { parentAddress, publicationContent, interpolation: { escapeValue: false } })
          : t('challenge_for_post', { publicationContent, interpolation: { escapeValue: false } })}
      </div>
    </>
  );
};

interface ChallengeButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  modern: boolean;
  primary?: boolean;
}

// The modern interface's pill buttons, with its sentence-case labels; the old interface keeps the browser's buttons.
const ChallengeButton = ({ modern, primary, children, ...props }: ChallengeButtonProps) =>
  modern ? (
    <button type='button' className={primary ? modernStyles.primaryButton : modernStyles.secondaryButton} {...props}>
      <span className={modernStyles.sentenceCase}>{children}</span>
    </button>
  ) : (
    <button type='button' {...props}>
      {children}
    </button>
  );

interface ChallengeContentProps {
  challenge: ChallengeType;
  closeModal: () => void;
  abandonModal: () => void;
  headingId: string;
  modern: boolean;
}

const TRUSTED_IFRAME_HOSTNAMES = new Set(['mintpass.org', 'spamblocker.bitsocial.net']);

const IFRAME_SANDBOX = 'allow-scripts allow-forms allow-popups allow-same-origin allow-top-navigation-by-user-activation';

// The spam blocker links to Seedit Gold, which needs a normal tab for its dialogs and downloads. No other challenge
// gets this: in Firefox, a page opened that way can send this tab to another site.
const getIframeSandbox = (iframeOrigin?: string) =>
  iframeOrigin === 'https://spamblocker.bitsocial.net' ? `${IFRAME_SANDBOX} allow-popups-to-escape-sandbox` : IFRAME_SANDBOX;

const getChallengeDisplayUrl = (value?: string) => {
  if (!value) return '';
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return '';
  }

  if (TRUSTED_IFRAME_HOSTNAMES.has(url.hostname)) return url.host;
  try {
    return decodeURIComponent(url.href);
  } catch {
    // A literal percent sign is valid input to URL but can fail decoding.
    return url.href;
  }
};

const getIframeSessionId = (challengeUrl: string) => {
  try {
    return new URL(challengeUrl).pathname.match(/\/iframe\/([^/?#]+)/)?.[1] ?? '';
  } catch {
    return '';
  }
};

type PendingChallenge = { challenge?: string; type?: string; caseInsensitive?: boolean };
type ChallengeEntries = [challengeIndex: string, challenge: PendingChallenge][];

// A CHALLENGE keys the pending challenges by challenge index (the position in community.challenges)
// and leaves out pre-answered ones, so keys can be sparse ("1", "3"). Show them in numeric order.
const getChallengeEntries = (challenges: unknown): ChallengeEntries =>
  challenges && typeof challenges === 'object' ? (Object.entries(challenges) as ChallengeEntries).sort(([a], [b]) => Number(a) - Number(b)) : [];

// Answer every key of the CHALLENGE; an unanswered challenge gets '' rather than a missing key.
const getAnswersByChallengeIndex = (challengeEntries: ChallengeEntries, answers: string[]) =>
  Object.fromEntries(challengeEntries.map(([challengeIndex], position) => [challengeIndex, answers[position] ?? '']));

// The challenges store drops a challenge once its exchange ends, but an answer can still be sent as it ends, for
// example while pkc-js encrypts it, and pkc-js then rejects it. The publication's own verification or error already
// reported that outcome, so the rejection is only logged instead of going unhandled.
const sendChallengeAnswers = async (publication: ChallengeType[1], challengeAnswers: Record<string, string>) => {
  try {
    await publication.publishChallengeAnswers(challengeAnswers);
  } catch (error) {
    console.error('Failed to publish challenge answers:', error);
  }
};

// An iframe posts positional answers: the first answers the challenge shown, further ones the challenges after it.
const withIframeAnswers = (answers: string[], position: number, iframeAnswers: string[]) => {
  const updatedAnswers = [...answers];
  (iframeAnswers.length ? iframeAnswers : ['']).forEach((answer, offset) => {
    updatedAnswers[position + offset] = answer;
  });
  return updatedAnswers;
};

const RegularChallengeContent = ({ challenge, closeModal, abandonModal, headingId, modern }: ChallengeContentProps) => {
  const { t } = useTranslation();
  const styles = modern ? modernChallengeStyles : legacyStyles;
  const account = useAccount();
  const [theme] = useTheme();
  const challenges = challenge?.[0]?.challenges;
  const challengeEntries = useMemo(() => getChallengeEntries(challenges), [challenges]);
  const publicationTarget = challenge?.[2];
  const publicationType = getPublicationType(challenge?.[1]);
  const publicationContent = publicationType === 'vote' ? getPublicationPreview(publicationTarget) : getPublicationPreview(challenge?.[1]);
  const votePreview = getVotePreview(challenge?.[1]);

  const publication = challenge?.[1] as NonNullable<ChallengeType[1]> | undefined;
  const { parentCid, shortCommunityAddress, communityAddress } = publication || {};
  const parentAddress = getDisplayAddress(useParentAddress(parentCid) || '');

  const [currentChallengeIndex, setCurrentChallengeIndex] = useState(0);
  const [answers, setAnswers] = useState<string[]>([]);
  const [showIframeConfirmation, setShowIframeConfirmation] = useState(true);
  const [iframeUrlState, setIframeUrl] = useState<string>('');
  const [iframeOrigin, setIframeOrigin] = useState<string>('');
  const [isIframeCompletionManaged, setIsIframeCompletionManaged] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const loadedIframeRef = useRef<HTMLIFrameElement>(null);
  const handledIframeAutoCompleteRef = useRef(false);
  const onIframeAutoComplete = useEffectEvent((challengeAnswers: string[]) => {
    void sendChallengeAnswers(challenge[1], getAnswersByChallengeIndex(challengeEntries, withIframeAnswers(answers, currentChallengeIndex, challengeAnswers)));
    closeModal();
  });

  const currentChallenge = challengeEntries[currentChallengeIndex]?.[1];
  const isTextChallenge = currentChallenge?.type === 'text/plain';
  const isImageChallenge = currentChallenge?.type === 'image/png';
  const isIframeChallenge = currentChallenge?.type === 'url/iframe';

  const isValidAnswer = (index: number) => {
    return !!answers[index] && answers[index].trim() !== '';
  };

  const onAnswersChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setAnswers((prevAnswers) => {
      const updatedAnswers = [...prevAnswers];
      updatedAnswers[currentChallengeIndex] = e.target.value;
      return updatedAnswers;
    });
  };

  const onSubmit = useCallback(() => {
    void sendChallengeAnswers(challenge[1], getAnswersByChallengeIndex(challengeEntries, answers));
    setAnswers([]);
    closeModal();
  }, [challenge, challengeEntries, answers, closeModal]);

  const onIframeDone = useCallback(() => {
    // Submit empty string as answer for iframe challenges
    void sendChallengeAnswers(challenge[1], getAnswersByChallengeIndex(challengeEntries, withIframeAnswers(answers, currentChallengeIndex, [''])));
    closeModal();
  }, [challenge, challengeEntries, answers, currentChallengeIndex, closeModal]);

  const onEnterKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    if (!isValidAnswer(currentChallengeIndex)) return;
    if (challengeEntries[currentChallengeIndex + 1]) {
      setCurrentChallengeIndex((prev) => prev + 1);
    } else {
      onSubmit();
    }
  };

  const handleLoadIframe = () => {
    const iframeUrl = currentChallenge?.challenge;
    if (!iframeUrl) return;

    const rawUserAddress = account?.author?.address?.trim();
    const requiresUserAddress = iframeUrl.includes('{userAddress}');

    if (requiresUserAddress && !rawUserAddress) {
      alert(
        t('iframe_challenge_missing_user_address', {
          defaultValue: 'Error: Unable to load challenge without your address. Please sign in and try again.',
        }),
      );
      return;
    }

    const encodedAddress = rawUserAddress ? encodeURIComponent(rawUserAddress) : undefined;
    const replacedUrl = requiresUserAddress && encodedAddress ? iframeUrl.replace(/\{userAddress\}/g, encodedAddress) : iframeUrl;

    try {
      const validatedUrl = new URL(replacedUrl);

      // The provider needs its own origin for challenge messages. With scripts enabled the frame must be cross-origin.
      if (validatedUrl.protocol !== 'https:' || validatedUrl.origin === location.origin) {
        throw new Error('Iframe challenges require a different HTTPS origin');
      }

      validatedUrl.pathname = validatedUrl.pathname.replace(/\/{2,}/g, '/');
      validatedUrl.searchParams.set('theme', theme);

      const finalUrl = validatedUrl.toString();
      setIframeUrl(finalUrl);
      setIframeOrigin(validatedUrl.origin);
      setShowIframeConfirmation(false);
    } catch (error) {
      console.error('Invalid iframe challenge URL', { error });
      alert('Error: Invalid URL for authentication challenge');
      abandonModal();
    }
  };

  const sendThemeToIframe = useCallback(() => {
    // Until load, the frame can still hold the app's initial blank document.
    if (!iframeRef.current || iframeRef.current !== loadedIframeRef.current) return;

    try {
      iframeRef.current.contentWindow?.postMessage(
        {
          type: 'bitsocial-theme',
          theme,
          source: 'bitsocial-seedit',
        },
        iframeOrigin,
      );
    } catch (error) {
      console.warn('Could not send theme to iframe:', error);
    }
  }, [iframeOrigin, theme]);

  const handleIframeLoad = () => {
    loadedIframeRef.current = iframeRef.current;
    sendThemeToIframe();
  };

  useEffect(sendThemeToIframe, [sendThemeToIframe]);

  useEffect(() => {
    const expectedSessionId = getIframeSessionId(iframeUrlState);
    if (!iframeOrigin || !expectedSessionId || showIframeConfirmation) {
      handledIframeAutoCompleteRef.current = false;
      return;
    }

    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== iframeOrigin || handledIframeAutoCompleteRef.current) return;
      const data = event.data;
      if (!data || typeof data !== 'object') return;
      const { type, sessionId, challengeAnswers } = data as { type?: unknown; sessionId?: unknown; challengeAnswers?: unknown };
      if (sessionId !== expectedSessionId) return;
      if (type === 'challengeCompletionManaged') {
        setIsIframeCompletionManaged(true);
        return;
      }
      if (type !== 'challengeAnswer' || !Array.isArray(challengeAnswers)) return;

      const stringAnswers = challengeAnswers.filter((answer): answer is string => typeof answer === 'string');
      handledIframeAutoCompleteRef.current = true;
      onIframeAutoComplete(stringAnswers);
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [iframeOrigin, iframeUrlState, showIframeConfirmation]);

  const communityShortAddress = getDisplayAddress(shortCommunityAddress || communityAddress || '');

  // Render iframe challenge
  if (isIframeChallenge) {
    const displayUrl = getChallengeDisplayUrl(currentChallenge?.challenge);
    return (
      <>
        <ChallengeHeader
          headingId={headingId}
          modern={modern}
          publicationType={publicationType ?? null}
          votePreview={votePreview}
          parentCid={parentCid}
          parentAddress={parentAddress}
          publicationContent={publicationContent}
          communityShortAddress={communityShortAddress}
        />

        {showIframeConfirmation ? (
          <>
            <div className={styles.challengeMediaWrapper}>
              <div className={`${styles.challengeMedia} ${styles.iframeChallengeWarning}`}>
                {t('iframe_challenge_open_confirmation', {
                  community: communityShortAddress,
                  url: displayUrl,
                  defaultValue: `s/${communityShortAddress} challenge wants to open ${displayUrl}`,
                })}
              </div>
            </div>
            <div className={styles.challengeFooter}>
              <span className={styles.buttons}>
                {modern ? (
                  <>
                    <ChallengeButton modern onClick={abandonModal}>
                      {t('cancel')}
                    </ChallengeButton>
                    <ChallengeButton modern primary onClick={handleLoadIframe}>
                      {t('open', { defaultValue: 'open' })}
                    </ChallengeButton>
                  </>
                ) : (
                  <>
                    <button type='button' onClick={handleLoadIframe}>
                      {t('open', { defaultValue: 'open' })}
                    </button>
                    <button type='button' onClick={abandonModal}>
                      {t('cancel')}
                    </button>
                  </>
                )}
              </span>
            </div>
          </>
        ) : (
          <>
            <div className={`${styles.challengeMediaWrapper} ${styles.iframeWrapper}`}>
              <iframe
                ref={iframeRef}
                src={iframeUrlState}
                sandbox={getIframeSandbox(iframeOrigin)}
                onLoad={handleIframeLoad}
                className={styles.iframe}
                title={t('challenge_iframe', { defaultValue: 'Challenge authentication' })}
              />
            </div>
            <div className={`${styles.challengeFooter} ${styles.iframeFooter}`}>
              {!isIframeCompletionManaged && (
                <div className={styles.iframeInstruction}>
                  {t('iframe_challenge_keep_open', { defaultValue: 'Complete the challenge in the box above. Keep this window open until done.' })}
                </div>
              )}
              <div className={styles.iframeCloseButton}>
                {/* A page that submits the answer itself needs no Done, which would submit the challenge unfinished. */}
                {isIframeCompletionManaged ? (
                  <ChallengeButton modern={modern} onClick={abandonModal}>
                    {t('cancel')}
                  </ChallengeButton>
                ) : (
                  <ChallengeButton modern={modern} primary onClick={onIframeDone}>
                    {t('done', { defaultValue: 'done' })}
                  </ChallengeButton>
                )}
              </div>
            </div>
          </>
        )}
      </>
    );
  }

  const hasNextChallenge = !!challengeEntries[currentChallengeIndex + 1];
  const submitButton = !hasNextChallenge && (
    <ChallengeButton modern={modern} primary onClick={onSubmit} disabled={!isValidAnswer(currentChallengeIndex)}>
      {t('submit')}
    </ChallengeButton>
  );
  const cancelButton = (
    <ChallengeButton modern={modern} onClick={abandonModal}>
      {t('cancel')}
    </ChallengeButton>
  );
  const previousButton = currentChallengeIndex > 0 && (
    <ChallengeButton modern={modern} onClick={() => setCurrentChallengeIndex((prev) => prev - 1)}>
      {t('previous')}
    </ChallengeButton>
  );
  const nextButton = hasNextChallenge ? (
    <ChallengeButton modern={modern} primary={modern} onClick={() => setCurrentChallengeIndex((prev) => prev + 1)}>
      {t('next')}
    </ChallengeButton>
  ) : undefined;

  // Render regular text/image challenges
  return (
    <>
      <ChallengeHeader
        headingId={headingId}
        modern={modern}
        publicationType={publicationType ?? null}
        votePreview={votePreview}
        parentCid={parentCid}
        parentAddress={parentAddress}
        publicationContent={publicationContent}
        communityShortAddress={communityShortAddress}
      />
      <div className={styles.challengeMediaWrapper}>
        {isTextChallenge && <div className={styles.challengeMedia}>{currentChallenge?.challenge}</div>}
        {isImageChallenge && <img alt={t('loading')} className={styles.challengeMedia} src={`data:image/png;base64,${currentChallenge?.challenge}`} />}
      </div>
      <div>
        <input
          aria-describedby={currentChallenge?.caseInsensitive === true ? `${headingId}-case` : undefined}
          onKeyDown={onEnterKey}
          onChange={onAnswersChange}
          value={answers[currentChallengeIndex] || ''}
          className={styles.challengeInput}
          autoCorrect='off'
          autoComplete='off'
          spellCheck='false'
        />
        {currentChallenge?.caseInsensitive === true && <small id={`${headingId}-case`}>{t('challenge_case_insensitive')}</small>}
      </div>
      <div className={styles.challengeFooter}>
        {/* the modern interface counts only when there is more than one challenge */}
        {(!modern || challengeEntries.length > 1) && (
          <div className={styles.counter}>{t('challenge_counter', { index: currentChallengeIndex + 1, total: challengeEntries.length })}</div>
        )}
        <span className={styles.buttons}>
          {modern ? (
            <>
              {cancelButton}
              {previousButton}
              {nextButton ?? submitButton}
            </>
          ) : (
            <>
              {nextButton ?? submitButton}
              {previousButton}
              {cancelButton}
            </>
          )}
        </span>
      </div>
    </>
  );
};

const ChallengeContent = ({ challenge, ...props }: Omit<ChallengeContentProps, 'challenge'> & { challenge?: ChallengeType }) => {
  if (challenge) {
    return <RegularChallengeContent challenge={challenge} {...props} />;
  }

  return null;
};

/** `modern` renders it in the modern interface's style; it must then render inside the modern shell, for its tokens. */
const ChallengeModal = ({ modern = false }: { modern?: boolean }) => {
  const { challenges, removeChallenge, abandonCurrentChallenge } = useChallengesStore();

  const isOpen = !!challenges.length;
  const closeModal = () => removeChallenge();
  const abandonModal = () => {
    void abandonCurrentChallenge();
  };
  const currentChallenge = challenges[0];

  const { refs, context } = useFloating({
    open: isOpen,
    onOpenChange: (open) => {
      if (!open) abandonModal();
    },
  });
  const click = useClick(context);
  const dismiss = useDismiss(context, { outsidePress: false });
  const role = useRole(context);
  const headingId = useId();
  const { getFloatingProps } = useInteractions([click, dismiss, role]);

  if (!isOpen || !currentChallenge) return null;

  const content = (
    <ChallengeContent
      key={currentChallenge.id}
      challenge={currentChallenge.challenge}
      closeModal={closeModal}
      abandonModal={abandonModal}
      headingId={headingId}
      modern={modern}
    />
  );

  if (modern) {
    return (
      <FloatingOverlay lockScroll className={modernChallengeStyles.overlay}>
        <FloatingFocusManager context={context}>
          <div className={modernChallengeStyles.modal} ref={refs.setFloating} aria-labelledby={headingId} aria-modal='true' {...getFloatingProps()}>
            <div className={modernChallengeStyles.container}>{content}</div>
          </div>
        </FloatingFocusManager>
      </FloatingOverlay>
    );
  }

  return (
    <FloatingFocusManager context={context} modal={false}>
      <div className={legacyStyles.modal} ref={refs.setFloating} aria-labelledby={headingId} {...getFloatingProps()}>
        <div className={legacyStyles.container}>{content}</div>
      </div>
    </FloatingFocusManager>
  );
};

export default ChallengeModal;
