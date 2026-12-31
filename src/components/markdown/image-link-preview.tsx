import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import styles from './markdown.module.css';

const ImageLinkPreview = ({ href, host }: { href: string; host: string }) => {
  const { t } = useTranslation();
  const [state, setState] = useState<'closed' | 'open' | 'failed'>('closed');
  const open = state === 'open';
  const action = open ? t('hide') : state === 'failed' ? t('retry') : t('preview');
  return (
    <>
      {' '}
      <button type='button' className={styles.previewButton} aria-expanded={open} aria-label={`${action} ${host}`} onClick={() => setState(open ? 'closed' : 'open')}>
        [{action}]
      </button>
      {state === 'failed' && <span role='status'> {t('failed')}</span>}
      {open && (
        <img
          className={styles.previewImage}
          alt={`${t('preview')} ${host}`}
          crossOrigin='anonymous'
          referrerPolicy='no-referrer'
          src={href}
          onError={() => setState('failed')}
        />
      )}
    </>
  );
};

export default ImageLinkPreview;
