import { describe, expect, it } from 'vitest';
import { getCommunitySuggestions } from './community-suggestions';

const candidates = [
  { address: 'funny-posting.bso', title: 'Funny' },
  { address: 'gaming-posting.bso', title: 'Gaming' },
  { address: 'pics-posting.bso', title: 'Pictures and Images' },
  { address: 'videogames.bso', title: 'Video Games' },
];

const names = (query: string, limit = 8) => getCommunitySuggestions(candidates, query, limit).map(({ name }) => name);

describe('getCommunitySuggestions', () => {
  it('suggests names starting with the query first, then titles starting with it, then any that contain it', () => {
    expect(names('ga')).toEqual(['gaming-posting.bso', 'videogames.bso']);
    expect(names('vid')).toEqual(['videogames.bso']);
    expect(names('games')).toEqual(['videogames.bso']);
    expect(names('posting')).toEqual(['funny-posting.bso', 'gaming-posting.bso', 'pics-posting.bso']);
  });

  it('marks how much of the name was typed, so the rest reads as the prediction', () => {
    expect(getCommunitySuggestions(candidates, 'Gam', 8)[0]).toMatchObject({ name: 'gaming-posting.bso', typedLength: 3 });
    expect(getCommunitySuggestions(candidates, 'images', 8)[0]).toMatchObject({ name: 'pics-posting.bso', typedLength: 0 });
  });

  it('ignores a leading s/, keeps the candidates order for an empty query, and lists each community once', () => {
    expect(names('s/fun')).toEqual(['funny-posting.bso']);
    expect(getCommunitySuggestions([...candidates, candidates[0]], '', 8).map(({ name }) => name)).toEqual([
      'funny-posting.bso',
      'gaming-posting.bso',
      'pics-posting.bso',
      'videogames.bso',
    ]);
    expect(names('', 2)).toHaveLength(2);
  });

  it("names a directory's winner by its directory, and still finds it by its address", () => {
    const directoryNames: Record<string, string> = { 'funny-posting.bso': 'funny', 'gaming-posting.bso': 'gaming' };
    const getName = (address: string) => directoryNames[address] ?? address;
    expect(getCommunitySuggestions(candidates, 'fun', 8, getName)[0]).toMatchObject({ address: 'funny-posting.bso', name: 'funny', typedLength: 3 });
    expect(getCommunitySuggestions(candidates, 'funny-post', 8, getName).map(({ name }) => name)).toEqual(['funny']);
  });
});
