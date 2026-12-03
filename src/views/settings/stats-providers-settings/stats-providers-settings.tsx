import { useTranslation } from 'react-i18next';
import { STATS_PROVIDERS } from '../../../lib/stats-providers';
import useStatsProvidersStore from '../../../stores/use-stats-providers-store';
import styles from './stats-providers-settings.module.css';

const RADIO_NAME = 'statsProvider';

const StatsProvidersSettings = () => {
  const { t } = useTranslation();
  const usePureP2PStats = useStatsProvidersStore((state) => state.usePureP2PStats);
  const setUsePureP2PStats = useStatsProvidersStore((state) => state.setUsePureP2PStats);

  return (
    <div className={styles.statsProvidersSettings}>
      <div className={styles.group}>
        <div role='radiogroup' aria-label={t('stats_providers')}>
          {STATS_PROVIDERS.map((provider) => (
            <div key={provider.id}>
              <label>
                {/* There is only one provider, so it is always selected and there is nothing to choose. */}
                <input type='radio' aria-label={provider.name} name={RADIO_NAME} value={provider.id} checked disabled />
                <a className={styles.providerLink} href={provider.siteUrl} target='_blank' rel='noopener noreferrer'>
                  {provider.name}
                </a>
              </label>
            </div>
          ))}
        </div>
        <div className={styles.tip}>{t('stats_providers_tip')}</div>
      </div>
      <div className={styles.group}>
        <label>
          <input type='checkbox' checked={usePureP2PStats} onChange={(event) => setUsePureP2PStats(event.target.checked)} />
          {t('use_pure_p2p_stats')}
        </label>
        <div className={styles.tip}>{t('pure_p2p_stats_tip')}</div>
      </div>
    </div>
  );
};

export default StatsProvidersSettings;
