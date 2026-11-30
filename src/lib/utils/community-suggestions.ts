import { getShortDisplayAddress } from './address-utils';

export interface CommunitySuggestionCandidate {
  address: string;
  title?: string;
  description?: string;
}

export interface CommunitySuggestion extends CommunitySuggestionCandidate {
  /** The short name as shown, such as "gaming-posting.bso". */
  name: string;
  /** How many leading characters of the name the query typed; the rest is the prediction. 0 when the name does not start with it. */
  typedLength: number;
}

const getName = (address: string) => getShortDisplayAddress(address);

/**
 * How well a community answers what has been typed so far: its name starting with the query first, as the rest of
 * the name is a prediction of what is being typed, then its title starting with it, then either containing it.
 */
const getMatchRank = (name: string, title: string, query: string): number | undefined => {
  if (name.startsWith(query)) return 0;
  if (title.startsWith(query)) return 1;
  if (name.includes(query)) return 2;
  if (title.includes(query)) return 3;
  return undefined;
};

/**
 * The communities to suggest for a search query, best first, each once. Candidates come in the order they are
 * preferred for an equal match, such as recently visited first. An empty query suggests the candidates as they come.
 */
export const getCommunitySuggestions = (candidates: CommunitySuggestionCandidate[], query: string, limit: number): CommunitySuggestion[] => {
  const normalizedQuery = query.trim().toLowerCase().replace(/^s\//, '');
  const seen = new Set<string>();
  const ranked: { suggestion: CommunitySuggestion; rank: number; order: number }[] = [];

  candidates.forEach((candidate, order) => {
    if (!candidate.address || seen.has(candidate.address)) return;
    seen.add(candidate.address);
    const name = getName(candidate.address);
    const lowerName = name.toLowerCase();
    const rank = normalizedQuery ? getMatchRank(lowerName, (candidate.title ?? '').toLowerCase(), normalizedQuery) : 0;
    if (rank === undefined) return;
    const typedLength = normalizedQuery && lowerName.startsWith(normalizedQuery) ? normalizedQuery.length : 0;
    ranked.push({ suggestion: { ...candidate, name, typedLength }, rank, order });
  });

  return ranked
    .sort((a, b) => a.rank - b.rank || a.order - b.order)
    .slice(0, limit)
    .map(({ suggestion }) => suggestion);
};
