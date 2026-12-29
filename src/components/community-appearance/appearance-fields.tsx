import { useTranslation } from 'react-i18next';
import { isAppearanceColor } from '../../lib/utils/community-appearance';
import { useAppearanceDraft } from '../../hooks/use-community-settings-draft';
import styles from './appearance-fields.module.css';

const fields = [
  ['avatarUrl', 'community_icon_url'],
  ['primaryColor', 'community_title_color'],
  ['secondaryColor', 'community_title_background'],
  ['bannerUrl', 'community_banner_url'],
  ['backgroundUrl', 'community_background_url'],
] as const;

export const AppearanceFields = ({ inputClassName, buttonClassName }: { inputClassName?: string; buttonClassName?: string }) => {
  const { t } = useTranslation();
  const { suggested, update } = useAppearanceDraft();

  return (
    <div className={styles.fields}>
      <p id='appearance-format'>{t('community_appearance_format')}</p>
      {fields.map(([field, label]) => {
        const color = field === 'primaryColor' || field === 'secondaryColor';
        // A native picker never shows an empty value and won't emit a change when its initial color is chosen.
        const initialColor = field === 'primaryColor' ? '#000000' : '#ffffff';
        const value = typeof suggested?.[field] === 'string' ? suggested[field] : '';
        const id = `community-${field}`;
        return (
          <div className={styles.field} key={field}>
            <label htmlFor={id}>{t(label)}</label>
            <div className={styles.controls}>
              <input
                id={id}
                type='text'
                autoComplete='off'
                autoCapitalize='none'
                spellCheck={false}
                dir='ltr'
                inputMode={color ? 'text' : 'url'}
                placeholder={color ? '#RRGGBB' : 'https://'}
                name={field}
                className={inputClassName ?? styles.input}
                aria-describedby='appearance-format'
                value={value}
                onChange={(event) => update(field, event.target.value)}
              />
              {color &&
                (isAppearanceColor(value) ? (
                  <input aria-label={t(label)} className={styles.picker} type='color' value={value} onChange={(event) => update(field, event.target.value)} />
                ) : (
                  <button
                    type='button'
                    className={buttonClassName ? `${styles.useColor} ${buttonClassName}` : styles.useColor}
                    dir='ltr'
                    aria-label={`${t('add')} ${t(label)} ${initialColor}`}
                    onClick={() => {
                      update(field, initialColor);
                      document.getElementById(id)?.focus();
                    }}
                  >
                    + {initialColor}
                  </button>
                ))}
            </div>
          </div>
        );
      })}
    </div>
  );
};
