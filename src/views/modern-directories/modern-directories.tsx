import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import {
  useDirectoryCandidates,
  useDirectoryEntry,
  type DirectoryCandidate,
  useDirectoryIndex,
  useDirectoryRoute,
  useDirectorySearchQuery,
} from '../../hooks/use-directories';
import { getDisplayAddress } from '../../lib/utils/address-utils';
import { DIRECTORY_INDEX_PATH, getCommunityPath, getDirectoryCandidatesPath, getDirectoryPath } from '../../lib/utils/community-route-utils';
import type { SeeditDirectoryCode } from '../../lib/utils/directory-codes';
import { getDirectoryCommunityProposalUrl, getNewDirectoryProposalUrl } from '../../lib/utils/directory-proposal-utils';
import { deriveCommunityNsfw } from '../../lib/utils/nsfw-utils';
import DirectoryVoting, { DirectoryVoteForm, DirectoryVoteStatus, type DirectoryVotingState } from '../../components/directory-voting';
import ErrorDisplay from '../../components/error-display';
import { ModernJoinButton } from '../../components/modern-community-about';
import ModernCommunityRow from '../../components/modern-community-row';
import ModernNotFound from '../../components/modern-not-found';
import { ExternalLinkIcon, PlusIcon, SearchIcon, UpvoteIcon } from '../../components/modern-icons';
import { ModernColumns, ModernRailSection, modernStyles } from '../../components/modern-layout';
import styles from './modern-directories.module.css';

const capitalize = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;

/** Filters the list as it is typed; the text lives in the URL, so a filtered list can be shared. */
const SearchField = ({ label, query, onQueryChange }: { label: string; query: string; onQueryChange: (query: string) => void }) => (
  <form className={styles.search} role='search' onSubmit={(event) => event.preventDefault()}>
    <SearchIcon size={18} />
    <input type='search' value={query} aria-label={capitalize(label)} placeholder={capitalize(label)} onChange={(event) => onQueryChange(event.target.value)} />
  </form>
);

const Tags = ({ tags, onSelect }: { tags: string[] | undefined; onSelect?: (tag: string) => void }) =>
  tags?.length ? (
    <ul className={styles.tags}>
      {tags.map((tag) => (
        <li key={tag}>
          {onSelect ? (
            <button type='button' className={styles.tag} onClick={() => onSelect(tag)}>
              {tag}
            </button>
          ) : (
            <span className={styles.tag}>{tag}</span>
          )}
        </li>
      ))}
    </ul>
  ) : null;

/** Why the directories exist. */
const VoteNotice = () => {
  const { t } = useTranslation();
  return <p className={styles.notice}>{t('directory_vote_explanation')}</p>;
};

/** Proposing a directory, or a community for this one, happens on GitHub. */
const ProposalLink = ({ directoryCode, className }: { directoryCode?: SeeditDirectoryCode; className: string }) => {
  const { t } = useTranslation();
  return (
    <a
      href={directoryCode ? getDirectoryCommunityProposalUrl(directoryCode) : getNewDirectoryProposalUrl()}
      target='_blank'
      rel='noopener noreferrer'
      className={className}
    >
      {t(directoryCode ? 'submit_community' : 'propose_new_directory')}
      <ExternalLinkIcon size={16} />
    </a>
  );
};

const ProposalRail = ({ directoryCode }: { directoryCode?: SeeditDirectoryCode }) => {
  const { t } = useTranslation();
  return (
    <ModernRailSection title={<span className={modernStyles.sentenceCase}>{t('directories')}</span>}>
      <div className={styles.railActions}>
        <ProposalLink directoryCode={directoryCode} className={modernStyles.primaryButton} />
        <Link to='/communities/create' className={modernStyles.secondaryButton}>
          <PlusIcon size={16} />
          <span className={modernStyles.sentenceCase}>{t('create_community')}</span>
        </Link>
      </div>
    </ModernRailSection>
  );
};

const DirectoryCard = ({ directoryCode, query, onTagSelect }: { directoryCode: SeeditDirectoryCode; query: string; onTagSelect: (tag: string) => void }) => {
  const { t } = useTranslation();
  const { list, error, title, description, tags, winner, matchesSearch } = useDirectoryEntry(directoryCode, query);
  if (!matchesSearch) return null;

  return (
    <li className={styles.card}>
      <div className={styles.cardBody}>
        <Link to={getDirectoryCandidatesPath(directoryCode)} className={styles.identity}>
          <span className={styles.title}>s/{directoryCode}</span>
          {title && <span className={styles.subtitle}>{title}</span>}
        </Link>
        {description && <p className={styles.description}>{description}</p>}
        <Tags tags={tags} onSelect={onTagSelect} />
        <div className={styles.facts}>
          {winner && (
            <span>
              {capitalize(t('current_winner'))}{' '}
              <Link to={getCommunityPath(winner.address)} className={styles.factLink}>
                s/{getDisplayAddress(winner.address)}
              </Link>
            </span>
          )}
          {/* Directories published after this build have no bundled list until the fetch completes. */}
          <span>{list ? capitalize(t('directory_candidates_count', { count: list.communities.length })) : error ? t('failed') : `${t('loading')}…`}</span>
          {list && <span>{capitalize(t('directory_list_revision', { revision: list.revision }))}</span>}
        </div>
      </div>
      {winner && list && (
        <div className={styles.action}>
          <ModernJoinButton address={winner.address} directoryCode={directoryCode} directoryRevision={list.revision} />
        </div>
      )}
    </li>
  );
};

const DirectoryIndex = () => {
  const { t } = useTranslation();
  const { query, setQuery } = useDirectorySearchQuery();
  const { codes, hasMatch } = useDirectoryIndex(query);

  return (
    <>
      <header className={styles.header}>
        <div className={styles.headerRow}>
          <h1 className={styles.heading}>{capitalize(t('directories'))}</h1>
          {/* The rail holds the same link from 1200px. */}
          <ProposalLink className={`${modernStyles.secondaryButton} ${styles.headerAction}`} />
        </div>
      </header>
      <VoteNotice />
      <SearchField label={t('search_directories')} query={query} onQueryChange={setQuery} />
      <ul className={styles.cards}>
        {codes.map((directoryCode) => (
          <DirectoryCard key={directoryCode} directoryCode={directoryCode} query={query} onTagSelect={setQuery} />
        ))}
      </ul>
      {!hasMatch && <p className={styles.empty}>{capitalize(t('no_directories_found'))}</p>}
    </>
  );
};

const voteFormClasses = {
  form: styles.voteForm,
  label: styles.voteFormLabel,
  input: styles.voteFormInput,
  button: modernStyles.secondaryButton,
  buttonText: modernStyles.sentenceCase,
};

interface VoteButtonProps {
  voting: DirectoryVotingState;
  candidate: DirectoryCandidate;
}

const VoteButton = ({ voting, candidate: { candidate, votes, isVoteCountPending } }: VoteButtonProps) => {
  const { t } = useTranslation();
  const isVoted = voting.isVoted(candidate);
  const isPending = voting.isPending(candidate);
  const label = t(isVoted ? 'directory_unvote' : 'upvote');
  return (
    <div className={`${styles.vote} ${isVoted ? styles.voted : ''}`}>
      <button
        type='button'
        className={styles.voteButton}
        title={label}
        aria-label={label}
        aria-pressed={isVoted}
        aria-busy={isPending}
        disabled={!voting.canVote}
        onClick={() => voting.vote(candidate)}
      >
        <UpvoteIcon size={18} />
      </button>
      <span className={styles.voteCount} title={voting.isTestnet ? t('directory_test_votes') : undefined}>
        {isPending ? '…' : (votes?.toString() ?? candidate.score ?? '•')}
        {isVoteCountPending && (
          <sup title={t('pending')} aria-label={t('pending')}>
            ?
          </sup>
        )}
      </span>
    </div>
  );
};

interface CandidateRowsProps {
  directoryCode: SeeditDirectoryCode;
  query: string;
  voting: DirectoryVotingState;
}

const CandidateRows = ({ directoryCode, query, voting }: CandidateRowsProps) => {
  const { t } = useTranslation();
  const { list, error, winner, listedWinner, visibleCandidates } = useDirectoryCandidates(directoryCode, query, {
    tally: voting.tally,
    orderByVotes: voting.isTestnet === false,
  });

  if (!list) {
    return error ? (
      <div className={styles.error}>
        <ErrorDisplay error={error} />
      </div>
    ) : (
      <p className={styles.empty} role='status'>{`${t('loading')}…`}</p>
    );
  }

  return (
    <>
      <DirectoryVoteStatus voting={voting} directoryCode={directoryCode} className={`${styles.notice} ${styles.voteStatus}`} linkClassName={styles.textLink} />
      {/* The route follows the published list, so a vote it does not carry yet must not read as where s/ leads. */}
      {listedWinner && winner && winner.address !== listedWinner.address && (
        <p className={styles.notice}>
          {t('directory_vote_winner_pending', { directoryCode, address: getDisplayAddress(listedWinner.address), interpolation: { escapeValue: false } })}
        </p>
      )}
      {visibleCandidates.length === 0 ? (
        <p className={styles.empty}>{capitalize(t('nothing_found'))}</p>
      ) : (
        <ol className={styles.candidates}>
          {visibleCandidates.map((row) => {
            const { candidate, community, rankIndex, isWinner, nominated } = row;
            // Only the published winner is joined as the directory's choice, so any other row subscribes to its exact address.
            const isListedWinner = candidate.address === listedWinner?.address;
            return (
              <li key={candidate.address} className={styles.candidate}>
                <span className={styles.rank} aria-label={`Rank ${rankIndex + 1}`}>
                  {rankIndex + 1}
                </span>
                <VoteButton voting={voting} candidate={row} />
                <ModernCommunityRow
                  address={candidate.address}
                  community={community.createdAt ? community : undefined}
                  nsfw={deriveCommunityNsfw(community, candidate) === true}
                  tags={candidate.tags}
                  directoryCode={isListedWinner ? directoryCode : undefined}
                  directoryRevision={list.revision}
                  facts={
                    <>
                      {isWinner && <span className={`${styles.badge} ${modernStyles.sentenceCase}`}>{t('winner')}</span>}
                      {nominated && <span className={modernStyles.sentenceCase}>{t('directory_nominated')}</span>}
                      {candidate.owner && (
                        <span title={candidate.owner}>
                          <span className={modernStyles.sentenceCase}>{t('owner')}</span> u/{getDisplayAddress(candidate.owner)}
                        </span>
                      )}
                    </>
                  }
                />
              </li>
            );
          })}
        </ol>
      )}
      <DirectoryVoteForm voting={voting} classes={voteFormClasses} />
    </>
  );
};

const DirectoryCandidates = ({ directoryCode }: { directoryCode: SeeditDirectoryCode }) => {
  const { t } = useTranslation();
  const { query, setQuery } = useDirectorySearchQuery();
  const { list, title, description } = useDirectoryEntry(directoryCode);

  return (
    <>
      <header className={styles.header}>
        <Link to={DIRECTORY_INDEX_PATH} className={styles.backLink}>
          ← {capitalize(t('back_to_all_directories'))}
        </Link>
        <div className={styles.headerRow}>
          <h1 className={styles.heading}>
            <Link to={getDirectoryPath(directoryCode)}>s/{directoryCode}</Link>
            {title && <span className={styles.headingTitle}>{title}</span>}
          </h1>
          <ProposalLink directoryCode={directoryCode} className={`${modernStyles.secondaryButton} ${styles.headerAction}`} />
        </div>
        {description && <p className={styles.description}>{description}</p>}
        <Tags tags={list?.tags} />
        {list && <p className={styles.revision}>{capitalize(t('directory_list_revision', { revision: list.revision }))}</p>}
      </header>
      <VoteNotice />
      <SearchField label={t('search_communities')} query={query} onQueryChange={setQuery} />
      <DirectoryVoting directoryCode={directoryCode}>{(voting) => <CandidateRows directoryCode={directoryCode} query={query} voting={voting} />}</DirectoryVoting>
    </>
  );
};

/**
 * The directories in the modern interface: short s/ routes communities compete for. The index lists them; a directory
 * lists its ranked candidates, the first of which the route resolves to.
 */
const ModernDirectories = () => {
  const { t } = useTranslation();
  const { directoryCode, knownDirectoryCode, isUnknownDirectory } = useDirectoryRoute();

  const title = `${capitalize(t('directories'))}${knownDirectoryCode ? ` - s/${knownDirectoryCode}` : ''}`;
  useEffect(() => {
    document.title = `${title} - Seedit`;
  }, [title]);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [directoryCode]);

  if (isUnknownDirectory) return <ModernNotFound backTo={DIRECTORY_INDEX_PATH} backLabel={capitalize(t('back_to_all_directories'))} />;

  return (
    <ModernColumns rail={<ProposalRail directoryCode={knownDirectoryCode} />}>
      {knownDirectoryCode ? (
        <DirectoryCandidates directoryCode={knownDirectoryCode} />
      ) : directoryCode ? (
        <p className={styles.empty} role='status'>{`${t('loading')}…`}</p>
      ) : (
        <DirectoryIndex />
      )}
    </ModernColumns>
  );
};

export default ModernDirectories;
