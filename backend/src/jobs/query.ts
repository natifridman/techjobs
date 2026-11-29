import type { Job, JobsPayload } from './domain';
import { isClosed } from './domain';
import { companyWebsite } from './companyWebsite';
import { findCorrection, getJobsSearchIndex, keywordRank, searchTerms, titleMatchRank } from './search';
import { searchCityAliases } from './cityAliases';

export interface JobsFilters {
  sort?: 'balanced' | 'recent' | 'relevance';
  search: string;
  company: string[];
  category: string[];
  city: string[];
  region: string[];
  workModel: string[];
  employmentType: string[];
  seniority: string[];
  showClosed: boolean;
}

export class InvalidJobsQuery extends Error {}

// Only these values affect access and filtering. Unknown parameters, including
// forged limit/offset/access values, cannot alter server-side pagination.
export function parseJobsQuery(query: Record<string, unknown>): { filters: JobsFilters; page: number } {
  const single = (key: string, fallback = ''): string => {
    const value = query[key];
    if (value === undefined) return fallback;
    if (typeof value !== 'string') throw new InvalidJobsQuery(`Invalid ${key}`);
    return value;
  };
  const multiple = (key: string): string[] => {
    const value = query[key];
    if (value === undefined) return [];
    if (typeof value === 'string') return value ? [value] : [];
    if (Array.isArray(value) && value.every(item => typeof item === 'string')) {
      return [...new Set(value.filter(Boolean))];
    }
    throw new InvalidJobsQuery(`Invalid ${key}`);
  };
  const rawPage = single('page', '1');
  if (!/^[1-9]\d*$/.test(rawPage) || !Number.isSafeInteger(Number(rawPage))) {
    throw new InvalidJobsQuery('page must be a positive integer');
  }
  const showClosed = single('showClosed', 'false');
  if (showClosed !== 'true' && showClosed !== 'false') {
    throw new InvalidJobsQuery('showClosed must be true or false');
  }
  const sort = query.sort === undefined ? undefined : single('sort');
  if (sort !== undefined && sort !== 'balanced' && sort !== 'recent' && sort !== 'relevance') {
    throw new InvalidJobsQuery('sort must be balanced, recent or relevance');
  }
  return {
    page: Number(rawPage),
    filters: {
      sort,
      search: single('search'), company: multiple('company').map(name => name.trim()), category: multiple('category'),
      city: multiple('city'), region: multiple('region'), workModel: multiple('workModel'),
      employmentType: multiple('employmentType'), seniority: multiple('seniority'),
      showClosed: showClosed === 'true',
    },
  };
}

const time = (value: string | null): number => value && Number.isFinite(Date.parse(value)) ? Date.parse(value) : 0;
const compareText = (a: string, b: string): number => a < b ? -1 : a > b ? 1 : 0;

export function sortJobs(jobs: Job[], sort: 'balanced' | 'recent' = 'balanced'): Job[] {
  const recent = [...jobs].sort((a, b) => time(b.updated) - time(a.updated) || compareText(a.company, b.company) || compareText(a.url, b.url));
  if (sort === 'recent') return recent;
  const groups = new Map<string, Job[]>();
  for (const job of recent) {
    const key = job.company.trim().toLowerCase();
    const group = groups.get(key) || [];
    group.push(job);
    groups.set(key, group);
  }
  const employers = [...groups.values()];
  const result: Job[] = [];
  for (let round = 0; result.length < recent.length; round++) {
    for (const group of employers) if (group[round]) result.push(group[round]);
  }
  return result;
}

function matchesFacets(job: Job, filters: JobsFilters): boolean {
  const includes = (selected: string[], value: string | null) => selected.length === 0 || (value !== null && selected.includes(value));
  return (filters.showClosed || !isClosed(job)) && includes(filters.company, job.company.trim()) &&
    includes(filters.category, job.job_category) && includes(filters.workModel, job.workModel) &&
    includes(filters.employmentType, job.employmentType) && includes(filters.seniority, job.seniority) &&
    (filters.city.length === 0 || job.cities.some(city => filters.city.includes(city))) &&
    (filters.region.length === 0 || job.regions.some(region => filters.region.includes(region)));
}

export function filterJobs(payload: JobsPayload, filters: JobsFilters): Job[] {
  const browseSort = filters.sort === 'recent' ? 'recent' : 'balanced';
  if (!filters.search.trim()) return sortJobs(payload.jobs.filter(job => matchesFacets(job, filters)), browseSort);
  const index = getJobsSearchIndex(payload);
  const terms = searchTerms(index, filters.search);
  if (!terms.length) return [];
  const useRelevance = filters.sort === undefined || filters.sort === 'relevance';
  const tiers = new Map<number, Job[]>();
  for (const entry of index.jobs) {
    if (!matchesFacets(entry.job, filters)) continue;
    const rank = keywordRank(entry, terms);
    if (rank < 0) continue;
    const tier = useRelevance ? rank : 0;
    const jobs = tiers.get(tier) || [];
    jobs.push(entry.job);
    tiers.set(tier, jobs);
  }
  return [...tiers.keys()].sort((a, b) => b - a).flatMap(tier => sortJobs(tiers.get(tier)!, browseSort));
}

export function suggestJobCorrection(payload: JobsPayload, filters: JobsFilters): string | undefined {
  const index = getJobsSearchIndex(payload);
  return findCorrection(index, filters.search, index.jobs.filter(({ job }) => matchesFacets(job, filters)));
}

export interface JobsCatalog {
  categoryCounts: Record<string, number>;
  updatedAt: string;
  stale: boolean;
  stats: { jobs: number; companies: number; cities: number };
  cityLabels: Record<string, string>;
  cityAliases: Record<string, string[]>;
  facets: { cities: string[] };
  companies: Array<{ name: string; websiteUrl: string | null; jobCount: number; categories: string[]; locations: string[]; jobCategories: string[]; latestUpdate: string | null }>;
  cities: Array<{ city: string; jobCount: number; companies: string[] }>;
}

export function buildCatalog(payload: JobsPayload, stale: boolean): JobsCatalog {
  const open = payload.jobs.filter(job => !isClosed(job));
  const categoryCounts: Record<string, number> = Object.create(null);
  for (const job of open) categoryCounts[job.job_category] = (categoryCounts[job.job_category] || 0) + 1;
  const companyMap = new Map<string, JobsCatalog['companies'][number]>();
  const cityMap = new Map<string, JobsCatalog['cities'][number]>();
  const allCities = new Set(payload.jobs.flatMap(job => job.cities));
  const addUnique = (items: string[], item: string | null) => { if (item && !items.includes(item)) items.push(item); };
  for (const job of open) {
    const name = job.company.trim();
    if (name) {
      let company = companyMap.get(name);
      if (!company) {
        company = { name, websiteUrl: null, jobCount: 0, categories: [], locations: [], jobCategories: [], latestUpdate: null };
        companyMap.set(name, company);
      }
      company.jobCount++;
      company.websiteUrl ||= companyWebsite(name, job.url);
      addUnique(company.categories, job.department);
      addUnique(company.jobCategories, job.job_category);
      for (const city of job.cities.length ? job.cities : job.city ? [job.city] : []) addUnique(company.locations, city);
      if (time(job.updated) > time(company.latestUpdate)) company.latestUpdate = job.updated;
    }
    for (const city of new Set(job.cities)) {
      let entry = cityMap.get(city);
      if (!entry) { entry = { city, jobCount: 0, companies: [] }; cityMap.set(city, entry); }
      entry.jobCount++;
      addUnique(entry.companies, name);
    }
  }
  const labels = payload.cityLabels || {};
  const byCity = (a: string, b: string) => (labels[a] || a).localeCompare(labels[b] || b);
  const companies = [...companyMap.values()].map(company => ({
    ...company, categories: company.categories.sort(compareText), locations: company.locations.sort(byCity), jobCategories: company.jobCategories.sort(compareText),
  })).sort((a, b) => b.jobCount - a.jobCount || compareText(a.name, b.name));
  const cities = [...cityMap.values()].map(city => ({ ...city, companies: city.companies.sort(compareText) }))
    .sort((a, b) => b.jobCount - a.jobCount || byCity(a.city, b.city));
  return { updatedAt: payload.updatedAt, stale, stats: { jobs: open.length, companies: companyMap.size, cities: cityMap.size },
    categoryCounts, cityLabels: labels, cityAliases: searchCityAliases,
    facets: { cities: [...allCities].sort(byCity) }, companies, cities };
}

export function suggestJobTitles(payload: JobsPayload, filters: JobsFilters): Array<{ text: string; count: number }> {
  const index = getJobsSearchIndex(payload);
  const terms = searchTerms(index, filters.search);
  if (!terms.length) return [];
  const counts = new Map<string, { text: string; count: number; rank: number }>();
  for (const entry of index.jobs) {
    if (!entry.canSuggestTitle || isClosed(entry.job) || !matchesFacets(entry.job, filters)) continue;
    const rank = titleMatchRank(entry, terms);
    if (!rank) continue;
    const key = entry.title.toLowerCase();
    const prior = counts.get(key);
    counts.set(key, {
      text: prior && compareText(prior.text, entry.title) <= 0 ? prior.text : entry.title,
      count: (prior?.count || 0) + 1,
      rank: Math.max(rank, prior?.rank || 0),
    });
  }
  return [...counts.values()].sort((a, b) => b.rank - a.rank || b.count - a.count || compareText(a.text, b.text))
    .slice(0, 6).map(({ text, count }) => ({ text, count }));
}
