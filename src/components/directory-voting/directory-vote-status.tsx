import { Trans, useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import type { DirectoryVotingState } from './directory-voting-state';

// The test contests are gated by 5chan's free testnet pass, one per captcha.
const TESTNET_PASS_FAUCET_URL = 'https://testnet-5chan-pass.netlify.app/';

interface DirectoryVoteStatusProps {
  voting: DirectoryVotingState;
  directoryCode: string;
  className: string;
  linkClassName?: string;
}

const VoteMessage = ({ voting: { status, error, notice }, directoryCode, linkClassName }: Omit<DirectoryVoteStatusProps, 'className'>) => {
  const { t } = useTranslation();
  // React escapes the text; i18next escaping would show entities for apostrophes and slashes.
  const interpolation = { escapeValue: false };

  if (notice?.status === 'ineligible') {
    return (
      <Trans
        i18nKey={notice.testnet ? 'directory_vote_needs_test_pass' : 'directory_vote_needs_gold'}
        values={{ address: notice.address }}
        components={{
          address: <code style={{ overflowWrap: 'anywhere' }} />,
          goldLink: <Link to='/gold' className={linkClassName} />,
          faucetLink: <a href={TESTNET_PASS_FAUCET_URL} target='_blank' rel='noopener noreferrer' className={linkClassName} />,
        }}
      />
    );
  }
  if (notice?.status === 'not-found') return t('directory_vote_community_not_found', { address: notice.address, interpolation });
  if (notice?.status === 'failed') return t('directory_vote_failed', { error: notice.error.message, interpolation });
  if (status === 'unavailable' || notice?.status === 'unavailable') return t('directory_voting_unavailable');
  if (status === 'no-contest') return t('directory_voting_no_contest', { directoryCode });
  if (status === 'failed') return t('directory_vote_failed', { error: error?.message, interpolation });
  if (status === 'loading') return t('directory_votes_loading');
  return notice?.status === 'voted' ? t('directory_voted') : null;
};

/** Who can vote in this directory, and how its vote or the account's last ballot is doing. */
const DirectoryVoteStatus = ({ voting, directoryCode, className, linkClassName }: DirectoryVoteStatusProps) => (
  <div className={className} data-pubsub-vote-tally-state={voting.status}>
    {voting.isTestnet !== undefined && (
      <div>
        <Trans
          i18nKey={voting.isTestnet ? 'directory_votes_testnet' : 'directory_vote_holders'}
          components={{ goldLink: <Link to='/gold' className={linkClassName} /> }}
        />
      </div>
    )}
    <div role='status'>
      <VoteMessage voting={voting} directoryCode={directoryCode} linkClassName={linkClassName} />
    </div>
  </div>
);

export default DirectoryVoteStatus;
