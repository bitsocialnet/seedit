import { useTranslation } from 'react-i18next';
import type useMediaHostingOptions from '../../hooks/use-media-hosting-options';
import { getProviderLabel } from '../../lib/media-hosting';
import styles from './media-provider-order.module.css';

const MediaProviderOrder = ({ options }: { options: ReturnType<typeof useMediaHostingOptions> }) => {
  const { t } = useTranslation();
  const { providers, mode, selectedProviders, toggleProvider, moveProvider } = options;
  if (providers.length < 2 || (mode !== 'ordered' && mode !== 'random')) return null;
  const unselected = providers.map(({ id }) => id).filter((id) => !selectedProviders.includes(id));

  return (
    <fieldset className={styles.order}>
      <legend>{t('media_hosting_retry_notice')}</legend>
      {[...selectedProviders, ...unselected].map((id, index) => {
        const label = getProviderLabel(id);
        const checked = index < selectedProviders.length;
        return (
          <div className={styles.row} key={id}>
            <label>
              <input type='checkbox' value={id} checked={checked} onChange={() => toggleProvider(id)} />
              {checked && mode === 'ordered' ? `${index + 1}. ` : ''}
              {label}
            </label>
            {checked && selectedProviders.length > 1 && (
              <>
                <button type='button' aria-label={`${label} · ${t('media_hosting_move_up')}`} aria-disabled={index === 0} onClick={() => moveProvider(id, -1)}>
                  ↑
                </button>
                <button
                  type='button'
                  aria-label={`${label} · ${t('media_hosting_move_down')}`}
                  aria-disabled={index === selectedProviders.length - 1}
                  onClick={() => moveProvider(id, 1)}
                >
                  ↓
                </button>
              </>
            )}
          </div>
        );
      })}
      {!selectedProviders.length && <span>{t('media_hosting_none_tip')}</span>}
    </fieldset>
  );
};

export default MediaProviderOrder;
