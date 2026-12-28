import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { Comment } from '@bitsocial/bitsocial-react-hooks';
import Flair, { type FlairData } from './flair';
import styles from './flair.module.css';

/** Some rows have only the legacy primary flair. Others repeat it at the start of the list. */
export const getPostFlairs = (post?: Comment): FlairData[] => {
  if (!post?.flair && !post?.flairs?.length) return [];
  const visible = new Map<string, FlairData>();
  const now = Date.now() / 1000;
  for (const item of [post.flair, ...(Array.isArray(post.flairs) ? post.flairs : [])]) {
    if (typeof item?.text !== 'string' || !item.text.trim() || visible.has(item.text)) continue;
    if (item.expiresAt && item.expiresAt < now) continue;
    visible.set(item.text, item);
  }
  return [...visible.values()];
};

const MoreFlairs = ({ flairs }: { flairs: FlairData[] }) => {
  const { t } = useTranslation();
  const id = useId();
  const remaining = flairs.length - 1;
  return (
    <>
      <button type='button' className={styles.more} popoverTarget={id} aria-label={`${t('view_more')} · ${flairs[0].text} +${remaining}`}>
        +{remaining}
      </button>
      <span id={id} popover='auto' className={styles.popup} role='list' aria-label={flairs[0].text}>
        {flairs.map(({ text, backgroundColor, textColor }) => (
          <span key={text} role='listitem' style={{ backgroundColor, color: textColor }} dir='auto'>
            {text}
          </span>
        ))}
      </span>
    </>
  );
};

export const PostFlairs = ({ flairs, className }: { flairs: FlairData[]; className?: string }) => {
  const first = flairs[0];
  if (!first) return null;
  return (
    <>
      {className ? (
        <span className={className} style={{ backgroundColor: first.backgroundColor, color: first.textColor }}>
          {first.text}
        </span>
      ) : (
        <Flair flair={first} />
      )}
      {flairs.length > 1 && <MoreFlairs flairs={flairs} />}
    </>
  );
};
