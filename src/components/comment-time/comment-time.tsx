import { useState } from 'react';
import { formatLocalizedUTCTimestamp } from '../../lib/utils/time-utils';
import styles from './comment-time.module.css';

/** Keep the hover date, and let touch and keyboard users toggle it in place. */
const CommentTime = ({ timestamp, language, children }: { timestamp?: number; language: string; children: string }) => {
  const [shownTimestamp, setShownTimestamp] = useState<number>();
  const date = timestamp && new Date(timestamp * 1000);
  if (!date || !Number.isFinite(date.getTime())) return <span>{children}</span>;

  const full = formatLocalizedUTCTimestamp(timestamp, language);
  const expanded = shownTimestamp === timestamp;
  return (
    <button type='button' className={styles.toggle} title={full} onClick={() => setShownTimestamp(expanded ? undefined : timestamp)}>
      <time dateTime={date.toISOString()}>{expanded ? full : children}</time>
    </button>
  );
};

export default CommentTime;
