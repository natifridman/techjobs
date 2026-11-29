import { describe, expect, it } from 'vitest';
import { findLocationMatches, resolveLocation } from '@/lib/locations';

const cities = ['Tel Aviv', 'Ramat Gan', 'Ramat HaSharon', "Ra'anana"];
const labels = { 'Tel Aviv': 'תל אביב-יפו', 'Ramat Gan': 'רמת גן' };
const aliases = { 'Tel Aviv': ['tlv', 'ת"א'] };

describe('location searches', () => {
  it.each(['TLV', 'ת״א', 'תֵּל אָבִיב', 'Tel-Aviv', 'Tel Aviv / תל אביב-יפו'])(
    'resolves %s to the canonical city', term => {
      expect(resolveLocation(term, cities, labels, aliases)).toBe('Tel Aviv');
    },
  );

  it('offers every ambiguous match and resolves the selected city', () => {
    expect(findLocationMatches('ramat', cities, labels)).toEqual(['Ramat Gan', 'Ramat HaSharon']);
    expect(resolveLocation('ramat', cities, labels)).toBeUndefined();
    expect(resolveLocation('Ramat Gan', cities, labels, { 'Tel Aviv': ['Ramat Gan'] })).toBe('Ramat Gan');
  });

  it('limits matches to available cities and tolerates a catalog without aliases', () => {
    expect(resolveLocation('tlv', ['Ramat Gan'], labels, aliases)).toBeUndefined();
    expect(resolveLocation('raanana', cities)).toBe("Ra'anana");
    expect(resolveLocation('gan', cities)).toBe('Ramat Gan');
    expect(resolveLocation('', ['Tel Aviv'])).toBeUndefined();
  });
});
