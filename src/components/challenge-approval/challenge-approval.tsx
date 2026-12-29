import { useTranslation } from 'react-i18next';
import type { ChallengeSetting } from '../../lib/utils/challenge-settings-utils';

interface ChallengeApprovalProps {
  challenge: ChallengeSetting;
  index: number;
  className: string;
  onChange?: (index: number, enabled: boolean) => void;
}

const ChallengeApproval = ({ challenge, index, className, onChange }: ChallengeApprovalProps) => {
  const { t } = useTranslation();
  if (!onChange) {
    return (
      <>
        {challenge.pendingApproval === true && <div className={className}>{t('pending_approval')}</div>}
        {challenge.caseInsensitive === true && <div className={className}>{t('challenge_case_insensitive')}</div>}
      </>
    );
  }
  return (
    <div className={className}>
      <label>
        <input
          id={`community-challenge-${index}-approval`}
          type='checkbox'
          checked={challenge.pendingApproval === true}
          onChange={(event) => onChange(index, event.target.checked)}
        />{' '}
        {t('challenge_require_approval')}
      </label>
    </div>
  );
};

export default ChallengeApproval;
