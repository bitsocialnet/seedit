import { useTranslation } from 'react-i18next';
import { isAppearanceColor, type AppearanceField } from '../../lib/utils/community-appearance';
import useCommunitySettingsStore from '../../stores/use-community-settings-store';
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
  const suggested = useCommunitySettingsStore((state) => state.suggested);
  const setDraft = useCommunitySettingsStore((state) => state.setCommunitySettingsStore);

  const update = (field: AppearanceField, value: string) => {
    // The node replaces suggested as a unit, including values this client doesn't edit.
    const next = { ...useCommunitySettingsStore.getState().suggested };
    if (value.trim()) next[field] = value.trim();
    else delete next[field];
    setDraft({ suggested: next });
  };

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
