import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useHighlightCommentsSetting } from '../../hooks/use-highlight-comments-setting';
import { NewCommentsSince } from '../../hooks/use-new-comment';
import { recordVisit, visitSession, withVisitLock } from '../../lib/utils/comment-visits';
import { getShortTimeAgo, formatLocalizedUTCTimestamp } from '../../lib/utils/time-utils';
import styles from './comment-highlights.module.css';

type Visit = { key: string; previous: number[]; since?: number };

const CommentHighlights = ({ cid, modern = false, children }: { cid?: string; modern?: boolean; children: ReactNode }) => {
  const { t, i18n } = useTranslation();
  const { id, authorAddress, session } = useHighlightCommentsSetting();
  const key = id && cid && session ? JSON.stringify([id, cid, session]) : undefined;
  const [visit, setVisit] = useState<Visit>();
  const captured = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (!id || !cid || !key) {
      captured.current = undefined;
      return;
    }
    let active = true;
    const canCapture = () => active && document.visibilityState !== 'hidden' && captured.current !== key;
    const capture = () => {
      if (!canCapture()) return;
      void withVisitLock(id, () => {
        // The reader can hide or leave the thread while another tab holds the lock.
        if (!canCapture() || visitSession(id) !== session) return;
        const previous = recordVisit(id, cid);
        captured.current = key;
        setVisit({ key, previous, since: previous[0] });
      }).catch(() => {
        // A refused storage lock must not prevent the thread from rendering.
      });
    };
    capture();
    document.addEventListener('visibilitychange', capture);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', capture);
    };
  }, [cid, id, key, session]);

  const current = visit?.key === key ? visit : undefined;
  const since = current?.since;
  const comparison = useMemo(() => (since === undefined ? undefined : { since, authorAddress }), [since, authorAddress]);
  return (
    <NewCommentsSince.Provider value={comparison}>
      {current && current.previous.length > 0 && (
        <label className={modern ? styles.modern : styles.classic}>
          {t('highlight_comments_since')}
          <select
            aria-label={t('highlight_comments_since')}
            value={current.since ?? ''}
            onChange={(event) => setVisit({ ...current, since: event.target.value ? Number(event.target.value) : undefined })}
          >
            {current.previous.map((timestamp) => (
              <option key={timestamp} value={timestamp} title={formatLocalizedUTCTimestamp(timestamp, i18n.language)}>
                {getShortTimeAgo(timestamp, i18n.language)}
              </option>
            ))}
            <option value=''>{t('no_highlighting')}</option>
          </select>
        </label>
      )}
      {children}
    </NewCommentsSince.Provider>
  );
};
export default CommentHighlights;
