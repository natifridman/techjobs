import { searchCityAliases } from './cityAliases';
import { CATEGORY_LABELS, type Job, type JobsPayload } from './domain';

const TOKEN = /(?<![\p{L}\p{N}])(?:(?:asp)?\.net|[\p{L}\p{N}]+\.js|[\p{L}\p{N}]+(?:\+\+|#)\d*)(?![\p{L}\p{N}])|[\p{L}\p{N}]+/giu;
const WORD = /^[\p{L}\p{N}]+$/u;

function normalize(value: string): string {
  return value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
}

function tokens(value: string | null): string[] {
  return value ? (normalize(value).match(TOKEN) || []).map(term => term.replace(/^(c(?:\+\+|#))\d+$/, '$1')) : [];
}

interface Alias {
  from: string[];
  to: string;
}

type Aliases = Map<string, Alias[]>;

function addAliases(aliases: Aliases, to: string, values: string[]) {
  for (const value of values) {
    const from = tokens(value);
    if (from.length === 0) continue;
    const group = aliases.get(from[0]) || [];
    if (!group.some(alias => sameTermsAt(from, alias.from, 0) && from.length === alias.from.length)) {
      group.push({ from, to });
      group.sort((a, b) => b.from.length - a.from.length);
      aliases.set(from[0], group);
    }
  }
}

const skills = new Set([
  'angular', 'ansible', 'aws', 'azure', 'bash', 'c', 'c#', 'c++', 'ci/cd', 'cobol', 'css',
  'cypress', 'dart', 'databricks', 'django', 'docker', 'dotnet', 'elasticsearch', 'elixir', 'express.js',
  'f#', 'fastapi', 'figma', 'flask', 'flutter', 'gcp', 'git', 'gitlab', 'golang', 'graphql', 'grpc',
  'html', 'java', 'javascript', 'jenkins', 'jira', 'kafka', 'kibana', 'kotlin', 'kubernetes', 'laravel',
  'linux', 'matlab', 'mongodb', 'mysql', 'nestjs', 'next.js', 'node.js', 'nosql', 'numpy', 'oauth',
  'objective-c', 'oracle', 'pandas', 'perl', 'php', 'playwright', 'postgresql', 'powerbi', 'pyspark',
  'python', 'pytorch', 'rails', 'react', 'react-native', 'redis', 'ruby', 'rust', 'scala', 'selenium',
  'snowflake', 'spark', 'splunk', 'spring', 'sql', 'swift', 'tableau', 'tensorflow', 'terraform',
  'typescript', 'unity', 'verilog', 'vhdl', 'vue.js', 'webpack',
]);

const skillAliases: Aliases = new Map();
addAliases(skillAliases, 'ci/cd', ['CI/CD', 'CICD']);
addAliases(skillAliases, 'dotnet', ['.NET', 'ASP.NET', 'dotnet', 'dot net']);
addAliases(skillAliases, 'express.js', ['Express.js', 'ExpressJS']);
addAliases(skillAliases, 'gcp', ['GCP', 'Google Cloud Platform']);
addAliases(skillAliases, 'javascript', ['JavaScript', 'JS']);
addAliases(skillAliases, 'kubernetes', ['Kubernetes', 'K8s']);
addAliases(skillAliases, 'nestjs', ['Nest.js', 'NestJS']);
addAliases(skillAliases, 'next.js', ['Next.js', 'NextJS', 'Next JS']);
addAliases(skillAliases, 'node.js', ['Node.js', 'NodeJS', 'Node JS']);
addAliases(skillAliases, 'objective-c', ['Objective-C']);
addAliases(skillAliases, 'postgresql', ['PostgreSQL', 'Postgres']);
addAliases(skillAliases, 'powerbi', ['Power BI', 'PowerBI']);
addAliases(skillAliases, 'rails', ['Ruby on Rails', 'RoR']);
addAliases(skillAliases, 'react', ['React.js', 'ReactJS']);
addAliases(skillAliases, 'react-native', ['React Native']);
addAliases(skillAliases, 'typescript', ['TypeScript', 'TS']);
addAliases(skillAliases, 'vue.js', ['Vue.js', 'VueJS', 'Vue JS']);

const roleAliases: Aliases = new Map();
addAliases(roleAliases, 'backend', ['Back End', 'Backend', 'בקאנד', 'בק אנד', 'באקאנד', 'באק אנד']);
addAliases(roleAliases, 'frontend', ['Front End', 'Frontend', 'פרונטאנד', 'פרונט אנד']);
addAliases(roleAliases, 'fullstack', ['Full Stack', 'Fullstack', 'פולסטאק', 'פול סטאק']);
addAliases(roleAliases, 'devops', ['DevOps', 'דבאופס', 'דב אופס']);
addAliases(roleAliases, 'developer', ['מפתח', 'מפתחת', 'מתכנת', 'מתכנתת']);
addAliases(roleAliases, 'engineer', ['מהנדס', 'מהנדסת']);
addAliases(roleAliases, 'software', ['תוכנה']);
addAliases(roleAliases, 'qa', ['QA', 'קיואיי', 'קיו איי']);
addAliases(roleAliases, 'onsite', ['On-site', 'Onsite']);
addAliases(roleAliases, 'fulltime', ['Full-time', 'Fulltime']);
addAliases(roleAliases, 'parttime', ['Part-time', 'Parttime']);
addAliases(roleAliases, 'senior', ['Sr.', 'Senior']);
addAliases(roleAliases, 'junior', ['Jr.', 'Junior']);

type Field = 'query' | 'title' | 'technology' | 'structured' | 'description';

const programmingRoles = new Set(['backend', 'developer', 'development', 'engineer', 'engineering', 'fullstack',
  'programmer', 'programming', 'software']);

function programmingGo(terms: string[], index: number, field: Field): boolean {
  const before = terms[index - 1];
  const after = terms[index + 1];
  if (after === 'to') return false;
  if (field === 'query' || field === 'technology') return true;
  if (field === 'structured') return false;
  if (skills.has(before) || skills.has(after)) return true;
  if (field === 'title') {
    return programmingRoles.has(before) || programmingRoles.has(after) ||
      sameTermsAt(terms, ['team', 'lead'], index + 1) || sameTermsAt(terms, ['team', 'lead'], index - 2);
  }
  return after === 'programming' || after === 'language' ||
    (before === 'in' && ['written', 'programming', 'coding', 'developed'].includes(terms[index - 2])) ||
    (before === 'with' && ['experience', 'proficiency'].includes(terms[index - 2]));
}

function sameTermsAt(terms: string[], phrase: string[], start: number): boolean {
  return phrase.every((term, offset) => terms[start + offset] === term);
}

function isDescriptionSkill(term: string, index: number, terms: string[]): boolean {
  if (term === 'c' && (terms[index - 1] === 'series' || ['level', 'suite'].includes(terms[index + 1]))) return false;
  return skills.has(term);
}

function foldAliases(terms: string[], field: Field, cities?: Aliases): string[] {
  const folded: string[] = [];
  for (let index = 0; index < terms.length;) {
    const term = terms[index];
    const alias = skillAliases.get(term)?.find(({ from }) => sameTermsAt(terms, from, index)) ||
      (field !== 'description' && (roleAliases.get(term)?.find(({ from }) => sameTermsAt(terms, from, index)) ||
        cities?.get(term)?.find(({ from }) => sameTermsAt(terms, from, index))));
    if (alias) {
      folded.push(alias.to);
      index += alias.from.length;
    } else {
      folded.push(term === 'go' && programmingGo(terms, index, field) ? 'golang' : term);
      index++;
    }
  }
  return folded;
}

function addField(target: Set<string>, value: string | null, field: Field) {
  const raw = tokens(value);
  for (const term of raw) target.add(term);
  for (const term of foldAliases(raw, field)) target.add(term);
}

const cityTerm = (city: string) => `city:${city}`;
const isCityTerm = (term: string) => term.startsWith('city:');
const locationConnectors = new Set(['in', 'at']);

function queryTerms(raw: string[], cities: Aliases): string[] {
  const terms = foldAliases(raw, 'query', cities);
  return terms.filter((term, index) => !locationConnectors.has(term) || !isCityTerm(terms[index + 1] || ''));
}

export interface SearchJob {
  job: Job;
  title: string;
  titlePhrase: string[];
  titleTerms: Set<string>;
  companyWords: string[];
  structured: Set<string>;
  descriptionSkills: Set<string>;
  canSuggestTitle: boolean;
}

interface SearchIndex {
  jobs: SearchJob[];
  cities: Aliases;
}

const indexes = new WeakMap<JobsPayload, SearchIndex>();

export function getJobsSearchIndex(payload: JobsPayload): SearchIndex {
  const cached = indexes.get(payload);
  if (cached) return cached;

  const cities: Aliases = new Map();
  const locations = new Map<string, string[]>();
  for (const [city, variants] of Object.entries(searchCityAliases)) locations.set(city, variants);
  for (const [city, label] of Object.entries(payload.cityLabels || {})) {
    locations.set(city, [...(locations.get(city) || []), city, label]);
  }
  for (const [city, variants] of locations) addAliases(cities, cityTerm(city), variants);

  const jobs = payload.jobs.map(job => {
    const title = job.title.replace(/\s+/g, ' ').trim();
    const rawTitleTerms = tokens(title);
    const titlePhrase = foldAliases(rawTitleTerms, 'title', cities);
    const titleTerms = new Set([...rawTitleTerms, ...titlePhrase]);
    const companyWords = tokens(job.company);
    const structured = new Set([...rawTitleTerms, ...foldAliases(rawTitleTerms, 'title')]);
    for (const value of [job.company, job.department, job.job_category, CATEGORY_LABELS[job.job_category],
      job.workModel, job.seniority, job.employmentType]) {
      addField(structured, value, 'structured');
    }
    const actualCities = new Set(job.city ? [...job.cities, job.city] : job.cities);
    for (const city of actualCities) {
      const variants = locations.get(city);
      if (variants) structured.add(cityTerm(city));
      addField(structured, city, 'structured');
      addField(structured, payload.cityLabels?.[city] || null, 'structured');
    }
    if (!actualCities.size && job.cityHe) {
      addField(structured, job.cityHe, 'structured');
      const labelTerms = queryTerms(tokens(job.cityHe), cities);
      if (labelTerms.length === 1 && isCityTerm(labelTerms[0])) structured.add(labelTerms[0]);
    }
    for (const technology of job.technologies) addField(structured, technology, 'technology');

    const description = job.description?.replace(/<\/?[a-z][^>]*>/gi, ' ') || null;
    const descriptionSkills = new Set(foldAliases(tokens(description), 'description').filter(isDescriptionSkill));
    const canSuggestTitle = queryTerms(rawTitleTerms, cities).every(term => structured.has(term) || descriptionSkills.has(term));
    return { job, title, titlePhrase, titleTerms, companyWords, structured, descriptionSkills, canSuggestTitle };
  });
  const index = { jobs, cities };
  indexes.set(payload, index);
  return index;
}

export function searchTerms(index: SearchIndex, search: string): string[] {
  return queryTerms(tokens(search), index.cities);
}

export function keywordRank(entry: SearchJob, terms: string[]): number {
  let descriptionMatch = false;
  let companyPrefix = false;
  let titleHits = 0;
  for (const [index, term] of terms.entries()) {
    if (entry.structured.has(term)) {
      if (entry.titleTerms.has(term)) titleHits++;
    } else if (index === terms.length - 1 && term.length >= 3 && WORD.test(term) && !skills.has(term) &&
      entry.companyWords.some(word => word.startsWith(term))) {
      companyPrefix = true;
    } else if (entry.descriptionSkills.has(term)) {
      descriptionMatch = true;
    } else {
      return -1;
    }
  }
  if (descriptionMatch) return 0;
  if (companyPrefix) return 1;
  if (titleHits === terms.length) {
    if (terms.length === entry.titlePhrase.length && sameTermsAt(entry.titlePhrase, terms, 0)) return 6;
    if (entry.titlePhrase.some((_, index) => sameTermsAt(entry.titlePhrase, terms, index))) return 5;
    return 4;
  }
  return titleHits > 0 ? 3 : 2;
}

export function titleMatchRank(entry: SearchJob, terms: string[]): number {
  if (sameTermsAt(entry.titlePhrase, terms, 0)) return 3;
  if (entry.titlePhrase.some((_, index) => sameTermsAt(entry.titlePhrase, terms, index))) return 2;
  const last = terms[terms.length - 1];
  if (!terms.slice(0, -1).every(term => entry.titleTerms.has(term))) return 0;
  if (entry.titleTerms.has(last)) return 2;
  return WORD.test(last) && !skills.has(last) && [...entry.titleTerms].some(term => term.startsWith(last)) ? 1 : 0;
}

const MAX_CORRECTION_LENGTH = 80;

function oneEditApart(left: string, right: string): boolean {
  const [shorter, longer] = left.length <= right.length ? [left, right] : [right, left];
  if (longer.length - shorter.length > 1 || shorter === longer) return false;
  let difference = 0;
  while (difference < shorter.length && shorter[difference] === longer[difference]) difference++;
  if (shorter.length !== longer.length) return shorter.slice(difference) === longer.slice(difference + 1);
  return shorter.slice(difference + 1) === longer.slice(difference + 1) ||
    (shorter[difference] === longer[difference + 1] && shorter[difference + 1] === longer[difference] &&
      shorter.slice(difference + 2) === longer.slice(difference + 2));
}

export function findCorrection(index: SearchIndex, search: string, entries: SearchJob[]): string | undefined {
  const input = search.trim();
  if (input.length > MAX_CORRECTION_LENGTH) return;
  const terms = searchTerms(index, input);
  if (!terms.length) return;
  const words = [...input.matchAll(TOKEN)].filter(match => WORD.test(match[0]) && match[0].length >= 4);
  const replacements = new Map(words.map(match => [normalize(match[0]), match]));
  let correction: string | undefined;
  for (const entry of entries) {
    const missing = terms.filter(term => !entry.structured.has(term) && !entry.descriptionSkills.has(term));
    if (missing.length !== 1) continue;
    const [typo] = missing;
    const match = replacements.get(typo);
    if (!match) continue;
    for (const candidate of entry.structured) {
      if (!WORD.test(candidate) || !oneEditApart(typo, candidate)) continue;
      const changed = input.slice(0, match.index) + candidate + input.slice(match.index + match[0].length);
      if (changed === correction || keywordRank(entry, searchTerms(index, changed)) < 0) continue;
      if (correction) return;
      correction = changed;
    }
  }
  return correction;
}
