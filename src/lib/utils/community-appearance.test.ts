import { describe, expect, it } from 'vitest';
import { getCommunityAppearance, isValidAppearanceEdit } from './community-appearance';

describe('community appearance', () => {
  it('passes through readable pairs and fills in a contrasting missing color', () => {
    expect(getCommunityAppearance({ primaryColor: '#223355', secondaryColor: '#fafaff' }, false)?.title).toEqual({ color: '#223355', backgroundColor: '#fafaff' });
    expect(getCommunityAppearance({ primaryColor: '#000001' }, false)?.title?.backgroundColor).toBe('#ffffff');
    expect(getCommunityAppearance({ secondaryColor: '#ffffff' }, false)?.title?.color).toBe('#000000');
    expect(getCommunityAppearance({ primaryColor: '#777777', secondaryColor: '#777777' }, false)?.title).toEqual({ color: '#000000', backgroundColor: '#777777' });
    expect(getCommunityAppearance({ primaryColor: '#777777', secondaryColor: '#767676' }, false)?.title?.color).toBe('#000000');
    // On black text the neighboring gray shades fall just above and just below the 4.5:1 threshold.
    expect(getCommunityAppearance({ primaryColor: '#000000', secondaryColor: '#757575' }, false)?.title?.color).toBe('#000000');
    expect(getCommunityAppearance({ primaryColor: '#000000', secondaryColor: '#747474' }, false)?.title?.color).toBe('#ffffff');
  });

  it.each(['#12345678', 'transparent', 'url(https://art.test/cover)', 'var(--text)', 555, {}, null])('ignores unsupported colors %j', (value) => {
    const suggested = { primaryColor: value };
    expect(getCommunityAppearance(suggested, true)).toBeUndefined();
    expect(isValidAppearanceEdit(suggested)).toBe(false);
    expect(isValidAppearanceEdit({ ...suggested, secondaryColor: '#213142' }, suggested)).toBe(true);
  });

  it.each(['http://art.test/cover', '//art.test/cover', 'file:///local', 'https://', 'https://someone@art.test/one', 'data:image/png;base64,eA==', 23, {}, null])(
    'ignores unsupported image URLs %j',
    (value) => {
      const item = { bannerUrl: value, backgroundUrl: value, avatarUrl: value };
      expect(getCommunityAppearance(item, true)).toBeUndefined();
      expect(isValidAppearanceEdit(item)).toBe(false);
      expect(isValidAppearanceEdit({}, item)).toBe(true);
    },
  );

  it('keeps URL data out of the color fields and leaves all decoration URLs out in text-only mode', () => {
    const item = { avatarUrl: 'https://art.test/a', bannerUrl: 'https://art.test/b', backgroundUrl: 'https://art.test/c', primaryColor: '#405166' };
    expect(getCommunityAppearance(item, true)).toMatchObject({ icon: item.avatarUrl, banner: item.bannerUrl, background: item.backgroundUrl });
    expect(getCommunityAppearance(item, false)).toEqual({ title: { color: '#405166', backgroundColor: '#ffffff' } });
  });
});
