import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { useAccount, useCommunity } from '@bitsocial/bitsocial-react-hooks';
import { useCurrentCommunityName } from '../../hooks/use-community-display-name';
import { getCommunityIdentifier } from '../../hooks/use-community-identifier';
import { useFilteredDefaultSubscriptions } from '../../hooks/use-default-subscriptions';
import { getCommunitySuggestions, type CommunitySuggestion, type CommunitySuggestionCandidate } from '../../lib/utils/community-suggestions';
import { getShortDisplayAddress } from '../../lib/utils/address-utils';
import { getCommentCidPath, getCommunityPath, getDirectoryPath } from '../../lib/utils/community-route-utils';
import type { SeeditDirectoryCode } from '../../lib/utils/directory-codes';
import { getSearchPath, getTypedCommentCid, getTypedCommunityAddress } from '../../lib/utils/search-utils';
import useRecentCommunitiesStore from '../../stores/use-recent-communities-store';
import ModernCommunityAvatar from '../modern-community-avatar';
import { CloseIcon, CommentIcon, SearchIcon } from '../modern-icons';
import styles from './modern-layout.module.css';

const MAX_SUGGESTIONS = 8;
const LISTBOX_ID = 'modern-search-listbox';
const getOptionId = (index: number) => `modern-search-option-${index}`;

type SearchOption =
  | { kind: 'search'; query: string }
  // A typed address opens as typed, never by a directory that names it today and may name another community later.
  | { kind: 'community'; suggestion: CommunitySuggestion; isRecent: boolean; isTyped?: boolean }
  | { kind: 'comment'; cid: string };

/** Recently visited communities first, then subscriptions, then seedit's defaults, with what the defaults say of themselves. */
const useSuggestionCandidates = (): { candidates: CommunitySuggestionCandidate[]; recent: Set<string> } => {
  const recentAddresses = useRecentCommunitiesStore((state) => state.addresses);
  const subscriptions: string[] = useAccount()?.subscriptions ?? [];
  const defaults = useFilteredDefaultSubscriptions();
  const defaultsByAddress = new Map(defaults.map((community) => [community.address, community]));
  const withDetails = (address: string): CommunitySuggestionCandidate => {
    const known = defaultsByAddress.get(address);
    return { address, title: known?.title, description: known?.description };
  };
  return {
    candidates: [...recentAddresses.map(withDetails), ...subscriptions.map(withDetails), ...defaults],
    recent: new Set(recentAddresses),
  };
};

const SuggestionRow = ({ suggestion }: { suggestion: CommunitySuggestion }) => {
  // only what is cached: typing must not start a network load per suggestion
  const community = useCommunity({ community: getCommunityIdentifier(suggestion.address), onlyIfCached: true });
  const detail = suggestion.description || community?.title || suggestion.title;
  const { name, typedLength } = suggestion;
  return (
    <>
      <ModernCommunityAvatar address={suggestion.address} avatarUrl={community?.suggested?.avatarUrl} size='medium' />
      <span className={styles.searchOptionText}>
        <span className={styles.searchOptionName}>
          s/
          {typedLength > 0 ? (
            <>
              {name.slice(0, typedLength)}
              <strong>{name.slice(typedLength)}</strong>
            </>
          ) : (
            name
          )}
        </span>
        {detail && <span className={styles.searchOptionDetail}>{detail}</span>}
      </span>
    </>
  );
};

// Only the CID: a cached post's text would show before the post page applies the NSFW and hidden-post settings.
const CommentRow = ({ cid }: { cid: string }) => {
  const { t } = useTranslation();
  return (
    <>
      <span className={styles.searchOptionIcon}>
        <CommentIcon size={18} />
      </span>
      <span className={styles.searchOptionText}>
        <span className={`${styles.searchOptionName} ${styles.sentenceCase}`}>{t('go_to_post')}</span>
        <span className={styles.searchOptionDetail}>{cid}</span>
      </span>
    </>
  );
};

const getOptionKey = (option: SearchOption) => (option.kind === 'community' ? option.suggestion.address : option.kind);

interface SearchOptionRowProps {
  option: SearchOption;
  index: number;
  isActive: boolean;
  onChoose: (option: SearchOption) => void;
  onHover: (index: number) => void;
}

const SearchOptionRow = ({ option, index, isActive, onChoose, onHover }: SearchOptionRowProps) => (
  <div
    id={getOptionId(index)}
    role='option'
    aria-selected={isActive}
    className={`${styles.searchOption} ${isActive ? styles.searchOptionActive : ''}`}
    // keeps the focus in the field, so the list stays open until the click picks the option
    onMouseDown={(event) => event.preventDefault()}
    onClick={() => onChoose(option)}
    onMouseMove={() => onHover(index)}
  >
    {option.kind === 'search' ? (
      <>
        <span className={styles.searchOptionIcon}>
          <SearchIcon size={18} />
        </span>
        <span className={styles.searchOptionName}>{option.query}</span>
      </>
    ) : option.kind === 'comment' ? (
      <CommentRow cid={option.cid} />
    ) : (
      <SuggestionRow suggestion={option.suggestion} />
    )}
  </div>
);

/**
 * The header's search, with reddit's popup: while it has focus, it suggests communities, recently visited ones first,
 * and narrows them as the query is typed, its name's untyped rest in bold as the prediction. A typed community address
 * or comment CID is offered first, as 5chan's search offers a typed board address, and Enter opens it. Arrow keys move
 * through the suggestions, Enter opens one or searches the query, Escape closes them.
 */
const ModernSearch = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  const { candidates, recent } = useSuggestionCandidates();
  // A suggestion's name decides where it leads, so a directory names one only while its current list picks it.
  const getCommunityName = useCurrentCommunityName();
  const trimmedQuery = query.trim();
  // An address or CID is somewhere to go rather than words to find, so it comes before the search for it.
  const typedAddress = getTypedCommunityAddress(query);
  const typedCid = getTypedCommentCid(query);
  const directOption: SearchOption | undefined = typedAddress
    ? { kind: 'community', suggestion: { address: typedAddress, name: getShortDisplayAddress(typedAddress), typedLength: 0 }, isRecent: false, isTyped: true }
    : typedCid
      ? { kind: 'comment', cid: typedCid }
      : undefined;
  const suggestions = getCommunitySuggestions(
    candidates.filter(({ address }) => address.toLowerCase() !== typedAddress?.toLowerCase()),
    query,
    MAX_SUGGESTIONS,
    getCommunityName,
  );
  const options: SearchOption[] = [
    ...(directOption ? [directOption] : []),
    ...(trimmedQuery ? [{ kind: 'search' as const, query: trimmedQuery }] : []),
    ...suggestions.map((suggestion) => ({ kind: 'community' as const, suggestion, isRecent: !trimmedQuery && recent.has(suggestion.address) })),
  ];
  const isExpanded = isOpen && options.length > 0;

  const close = () => {
    setIsOpen(false);
    setActiveIndex(-1);
  };

  const choose = (option: SearchOption) => {
    if (option.kind === 'search') {
      navigate(getSearchPath(option.query));
    } else if (option.kind === 'comment') {
      navigate(getCommentCidPath(option.cid));
      setQuery('');
    } else {
      const { address, name } = option.suggestion;
      // a suggestion named by its directory opens the directory's route, as its links elsewhere do
      const isDirectoryName = !option.isTyped && name !== getShortDisplayAddress(address);
      navigate(isDirectoryName ? getDirectoryPath(name as SeeditDirectoryCode) : getCommunityPath(address));
      setQuery('');
    }
    close();
    inputRef.current?.blur();
  };

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const activeOption = isExpanded ? options[activeIndex] : undefined;
    if (activeOption) choose(activeOption);
    else if (directOption) choose(directOption);
    else if (trimmedQuery) choose({ kind: 'search', query: trimmedQuery });
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!isOpen) setIsOpen(true);
      if (options.length === 0) return;
      // -1 is the field itself: the keys cycle through the options and back to it
      const next = activeIndex + (event.key === 'ArrowDown' ? 1 : -1);
      setActiveIndex(next < -1 ? options.length - 1 : next >= options.length ? -1 : next);
    } else if (event.key === 'Escape' && isExpanded) {
      event.preventDefault();
      close();
    }
  };

  const recentOptions = options.filter((option) => option.kind === 'community' && option.isRecent);
  const otherOptions = options.filter((option) => option.kind === 'community' && !option.isRecent);
  const optionProps = (option: SearchOption) => {
    const index = options.indexOf(option);
    return { option, index, isActive: index === activeIndex, onChoose: choose, onHover: setActiveIndex };
  };

  return (
    <form
      role='search'
      className={styles.search}
      onSubmit={handleSubmit}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) close();
      }}
    >
      <SearchIcon size={18} />
      <input
        ref={inputRef}
        type='search'
        name='q'
        role='combobox'
        placeholder={t('search')}
        aria-label={t('search')}
        aria-expanded={isExpanded}
        aria-controls={LISTBOX_ID}
        aria-autocomplete='list'
        aria-activedescendant={isExpanded && activeIndex >= 0 ? getOptionId(activeIndex) : undefined}
        autoComplete='off'
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setIsOpen(true);
          setActiveIndex(-1);
        }}
        onFocus={() => setIsOpen(true)}
        onKeyDown={handleKeyDown}
      />
      {query && (
        <button
          type='button'
          className={styles.searchClear}
          aria-label={t('cancel')}
          onClick={() => {
            setQuery('');
            setActiveIndex(-1);
            inputRef.current?.focus();
          }}
        >
          <CloseIcon size={20} />
        </button>
      )}
      {isExpanded && (
        <div id={LISTBOX_ID} role='listbox' aria-label={t('search')} className={styles.searchPopup}>
          {trimmedQuery ? (
            options.map((option) => <SearchOptionRow key={getOptionKey(option)} {...optionProps(option)} />)
          ) : (
            <>
              {recentOptions.length > 0 && (
                <div role='group' aria-label={t('recent')}>
                  <div className={styles.searchPopupHeading} aria-hidden='true'>
                    {t('recent')}
                  </div>
                  {recentOptions.map((option) => (
                    <SearchOptionRow key={getOptionKey(option)} {...optionProps(option)} />
                  ))}
                </div>
              )}
              {otherOptions.length > 0 && (
                <div role='group' aria-label={t('communities')}>
                  <div className={styles.searchPopupHeading} aria-hidden='true'>
                    {t('communities')}
                  </div>
                  {otherOptions.map((option) => (
                    <SearchOptionRow key={getOptionKey(option)} {...optionProps(option)} />
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </form>
  );
};

export default ModernSearch;
