import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import Flair, { type FlairData } from './flair';
import styles from './flair.module.css';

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
