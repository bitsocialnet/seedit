import { describe, expect, it } from 'vitest';
import { getPathWithoutTimeFilter, getTopTimeFilterPath } from './time-filter-utils';

describe('getTopTimeFilterPath', () => {
  it('adds or replaces a top time filter while preserving the query', () => {
    expect(getTopTimeFilterPath('/s/example.bso/top', undefined, 'all')).toBe('/s/example.bso/top?t=all');
    expect(getTopTimeFilterPath('/s/example.bso/top/1w', '1w', '1y', '?q=test')).toBe('/s/example.bso/top?q=test&t=1y');
    expect(getTopTimeFilterPath('/s/example.bso/top', undefined, 'all', '?t=1w&q=a%26b&t=1m')).toBe('/s/example.bso/top?t=all&q=a%26b');
    expect(getTopTimeFilterPath('/top/%31w/', '1w', '1m')).toBe('/top?t=1m');
  });
});

describe('getPathWithoutTimeFilter', () => {
  it('removes a legacy non-top time segment and preserves the query', () => {
    expect(getPathWithoutTimeFilter('/s/example.bso/hot/1w', '1w', '?q=test')).toBe('/s/example.bso/hot?q=test');
  });
});
