/** Keep canonical English values in URLs while making Hebrew labels readable. */
export function locationLabel(city: string, labels: Record<string, string> | string = {}): string {
  const translated = typeof labels === 'string' ? labels : labels[city];
  if (!translated || translated === city) return city;
  if (translated.toLocaleLowerCase().includes(city.toLocaleLowerCase())) return translated;
  return `${city} / ${translated}`;
}

function normalizeLocation(value: string): string {
  return value.normalize('NFKD').toLowerCase()
    .replace(/\p{Mark}/gu, '')
    .replace(/['’"״׳]/gu, '')
    .replace(/[^\p{Letter}\p{Number}]+/gu, ' ')
    .trim();
}

/** Prefer exact names and aliases before offering partial city names. */
export function findLocationMatches(
  query: string, cities: string[], labels: Record<string, string> = {}, aliases: Record<string, string[]> = {},
): string[] {
  if (!query.trim()) return cities;
  const needle = normalizeLocation(query);
  if (!needle) return [];
  const canonical = cities.find(city => normalizeLocation(city) === needle);
  if (canonical) return [canonical];

  const exact: string[] = [];
  const partial: string[] = [];
  for (const city of cities) {
    const names = [city, labels[city], locationLabel(city, labels), ...(aliases[city] ?? [])]
      .filter(Boolean).map(normalizeLocation);
    if (names.includes(needle)) exact.push(city);
    else if (names.some(name => (' ' + name).includes(' ' + needle))) partial.push(city);
  }
  return exact.length ? exact : partial;
}

export function resolveLocation(
  query: string, cities: string[], labels?: Record<string, string>, aliases?: Record<string, string[]>,
): string | undefined {
  if (!query.trim()) return undefined;
  const matches = findLocationMatches(query, cities, labels, aliases);
  return matches.length === 1 ? matches[0] : undefined;
}
