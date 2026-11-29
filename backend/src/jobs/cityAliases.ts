import registry from './cityRegistry.json';

/** The converter and search use the same spellings for every canonical city. */
export const searchCityAliases: Record<string, string[]> = Object.fromEntries(
  Object.entries(registry).map(([city, { label, aliases }]) => [city, [city, label, ...aliases]]),
);
