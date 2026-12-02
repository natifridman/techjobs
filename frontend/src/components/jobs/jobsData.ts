import { locationLabel } from '@/lib/locations';
// Renderer-facing fields from the techjob_map 21-field schema (ops/provenance fields stay in the dataset) plus site-specific derived fields.
export interface SalaryEstimate {
  basis: 'role_and_level' | 'role_all_levels' | 'family_rough';
  family?: string;
  rolesUsed?: number;
  spreadLow?: number;
  spreadHigh?: number;
  role: string;
  level: string | null;
  p25: number;
  median: number;
  p75: number;
  p10?: number;
  p90?: number;
  currency: 'ILS';
  period: 'month';
  gross: boolean;
  source: string;
  dataDate: string;
}

// Range the employer wrote in the job description itself (explicit numbers only).
export interface PostedSalary {
  min: number;
  max: number;
  currency: string;
  period: 'year' | 'month' | 'week' | 'day' | 'hour' | 'unspecified';
  // Producer-verified: the range covers the Israeli posting and is base pay. Kept so the check survives publish and reload.
  scope: 'israel';
  compensationBasis: 'base';
}

export interface Job {
  company: string;
  title: string;
  location: string | null;
  url: string;
  city: string | null;           // canonical English city (normalized)
  department: string | null;
  hasDescription: boolean;
  description: string | null;
  employmentType: 'full-time' | 'part-time' | 'student' | 'intern' | 'temp' | 'contract' | null;
  workModel: 'remote' | 'hybrid' | 'on-site' | null;
  seniority: 'intern' | 'junior' | 'senior' | 'staff' | 'principal' | 'lead' | 'manager' | null;
  technologies: string[];
  postedAt: string | null;
  firstSeenAt: string | null;
  closedAt: string | null;       // set when the row is a closed tombstone (refreshState 'closed')
  refreshState: string | null;
  region: string | null;         // region slug (tel-aviv-gush-dan | sharon | center | shfela | jerusalem | haifa-krayot | north | south | negev | judea-samaria)
  cities: string[];              // all canonical cities (multi-location jobs)
  regions: string[];             // all regions matching `cities`
  // derived for the site
  cityHe: string | null;         // Hebrew display name when known
  job_category: string;          // role category derived from the title
  updated: string | null;        // postedAt || verifiedAt || firstSeenAt
  salaryEstimate?: SalaryEstimate | null; // survey-based range or rough family range, only when the publisher supplies one
  postedSalary?: PostedSalary | null;     // range written by the employer in the description
}

export type JobIdentity = Pick<Job, 'url' | 'title' | 'company'>;

export function jobIdentityKey({ url, title, company }: JobIdentity): string {
  return JSON.stringify([url, title, company]);
}

export interface JobsPayload {
  updatedAt: string;
  count: number;
  /** Versioned contract with the publisher (scripts/convert_jobs.mjs). */
  schemaVersion?: number;
  cityLabels?: Record<string, string>;
  jobs: Job[];
}

/** Closed tombstone: the owning source verified the posting is gone. */
export function isClosed(job: Job): boolean {
  return job.refreshState === 'closed';
}

/** First seen today (Asia/Jerusalem) - drives the "New" badge. */
export function isNewToday(job: Job): boolean {
  if (!job.firstSeenAt) return false;
  const seen = new Date(job.firstSeenAt);
  if (Number.isNaN(seen.getTime())) return false;
  const dayInIsrael = (d: Date) =>
    d.toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
  return dayInIsrael(seen) === dayInIsrael(new Date());
}

/** Best human-readable city label: Hebrew when known, else English, else raw location. */
export function displayCity(job: Job): string {
  const primary = job.city || job.cities[0];
  return primary ? locationLabel(primary, primary === job.city ? job.cityHe || '' : '') : job.cityHe || job.location || '';
}

export const REGION_LABELS: Record<string, string> = {
  'tel-aviv-gush-dan': 'תל אביב וגוש דן',
  sharon: 'השרון',
  center: 'מרכז',
  shfela: 'שפלה',
  jerusalem: 'ירושלים והסביבה',
  'haifa-krayot': 'חיפה והקריות',
  north: 'צפון',
  south: 'דרום',
  negev: 'נגב',
  'judea-samaria': 'יהודה ושומרון',
};

export const CATEGORY_LABELS: Record<string, string> = {
  software: 'Software',
  'data-ai': 'Data & AI',
  qa: 'QA',
  devops: 'DevOps & Infrastructure',
  security: 'Security',
  product: 'Product',
  design: 'Design',
  sales: 'Sales',
  marketing: 'Marketing',
  hr: 'HR',
  finance: 'Finance',
  'operations-logistics': 'Operations & Logistics',
  'customer-support': 'Customer Support',
  'hardware-electronics': 'Hardware & Electronics',
  'mechanical-manufacturing': 'Mechanical & Manufacturing',
  management: 'Management',
  admin: 'Admin',
  other: 'Other',
};

// The payload is published independently of the frontend deploy, so it is
// validated at the fetch boundary: a structurally incompatible response is
// rejected, and job records missing required renderer fields are dropped
// (with a warning) instead of crashing a card at render time.
export const JOBS_PAYLOAD_SCHEMA_VERSION = 1;

const REQUIRED_JOB_STRING_FIELDS = ['company', 'title', 'url', 'job_category'] as const;

// Optional renderer-facing fields are normalized, not just copied: a
// non-string scalar becomes null and arrays keep only string elements, so a
// malformed record renders as missing data instead of crashing a card
// (e.g. employmentType: 7 -> .replace crash, technologies: [{...}] ->
// invalid React child).
const OPTIONAL_STRING_FIELDS = [
  'location', 'city', 'department', 'employmentType', 'workModel',
  'seniority', 'postedAt', 'firstSeenAt', 'closedAt', 'refreshState', 'region',
  'cityHe', 'updated',
] as const;

// Bidi control characters can visually spoof rendered text (e.g. an RTL
// override reversing a title). They never belong in job data; strip them at
// the boundary rather than at every render site.
const BIDI_CONTROLS = /[\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;

// Enum and dictionary-key fields feed renderer lookups (workModelIcons,
// CATEGORY_LABELS, REGION_LABELS, cityLabels): a value like '__proto__'
// passes string-only validation but resolves through Object.prototype and
// crashes React when rendered. Restrict them to supported values here, at
// the boundary, so a malformed row degrades instead of taking down the page.
const EMPLOYMENT_TYPES = new Set(['full-time', 'part-time', 'student', 'intern', 'temp', 'contract']);
const WORK_MODELS = new Set(['remote', 'hybrid', 'on-site']);
const SENIORITIES = new Set(['intern', 'junior', 'senior', 'staff', 'principal', 'lead', 'manager']);
const KNOWN_CATEGORIES = new Set(Object.keys(CATEGORY_LABELS));

// A key that resolves through Object.prototype ('__proto__', 'toString',
// 'constructor', ...) poisons dictionary lookups at render time; real data
// never contains one. Unknown-but-ordinary values are harmless there (the
// lookups have fallbacks), so only inherited-property keys are rejected.
function isSafeLookupKey(value: string): boolean {
  return !(value in Object.prototype);
}

function cleanString(value: string): string {
  return value.replace(BIDI_CONTROLS, '');
}

// Real calendar date (YYYY-MM-DD): month lengths and leap years are checked without native Date parsing.
function isCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1) return false;
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1];
  return d <= days;
}

// Survey-based salary range. Anything malformed or out of order becomes null so
// a bad record renders without a salary block instead of a wrong number.
// Calendar date (YYYY-MM-DD) of the feed's updatedAt in Israel time, used to reject survey data dated after the feed.
function feedCalendarDate(updatedAt: string): string {
  // Built from date parts so the result does not depend on the runtime's locale date format.
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(Date.parse(updatedAt)));
  const get = (type: string) => parts.find((x) => x.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function cleanSalaryEstimate(value: unknown, feedDate: string): SalaryEstimate | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x > 0 && x < 1_000_000 ? x : null);
  const p25 = num(v.p25), median = num(v.median), p75 = num(v.p75);
  if (p25 === null || median === null || p75 === null || !(p25 <= median && median <= p75)) return null;
  if (v.basis !== 'role_and_level' && v.basis !== 'role_all_levels' && v.basis !== 'family_rough') return null;
  if (typeof v.source !== 'string' || cleanString(v.source).trim() === '' || !isCalendarDate(v.dataDate)) return null;
  // Survey data cannot be newer than the feed that carries it (compared as an Israel-time calendar date).
  if ((v.dataDate as string) > feedDate) return null;
  if (v.currency !== 'ILS' || v.period !== 'month') return null;
  // Amounts are gross base pay per month; an explicitly non-gross figure is not comparable, so drop it.
  if (v.gross !== undefined && v.gross !== true) return null;
  const role = typeof v.role === 'string' ? cleanString(v.role).trim() : '';
  const level = typeof v.level === 'string' ? cleanString(v.level).trim() : '';
  if (v.basis === 'role_and_level' && (role === '' || level === '')) return null;
  if (v.basis === 'role_all_levels' && role === '') return null;
  // An all-levels estimate must not carry a level: a conflicting cohort record is dropped.
  if (v.basis === 'role_all_levels' && level !== '') return null;
  const family = typeof v.family === 'string' ? cleanString(v.family).trim() : '';
  if (v.basis === 'family_rough' && family === '') return null;
  const out: SalaryEstimate = {
    basis: v.basis, role, level: level === '' ? null : level,
    p25, median, p75, currency: 'ILS', period: 'month', gross: true, source: cleanString(v.source).trim(), dataDate: v.dataDate as string,
  };
  if (v.basis === 'family_rough') {
    const lo = num(v.spreadLow), hi = num(v.spreadHigh);
    if (lo === null || hi === null || lo > hi) return null;
    // The aggregate median is the middle of the comparison roles' medians, so it must lie inside their spread.
    if (median < lo || median > hi) return null;
    out.spreadLow = lo; out.spreadHigh = hi;
    out.family = family;
    {
      if (typeof v.rolesUsed !== 'number' || !Number.isInteger(v.rolesUsed) || v.rolesUsed < 2) return null;
      out.rolesUsed = v.rolesUsed;
    }
  }
  const p10 = num(v.p10), p90 = num(v.p90);
  if (p10 !== null && p90 !== null && p10 <= p25 && p75 <= p90) { out.p10 = p10; out.p90 = p90; }
  return out;
}

// Currencies the card can state; placeholders such as 'TBD' or unknown codes are dropped.
const POSTED_CURRENCIES = new Set(['ILS', 'USD', 'EUR', 'GBP', 'CAD', 'AUD', 'CHF', 'SEK', 'NOK', 'DKK', 'PLN', 'CZK', 'HUF', 'RON', 'JPY', 'KRW', 'INR', 'SGD', 'BRL']);
const POSTED_PERIODS = new Set(['year', 'month', 'week', 'day', 'hour']);

function cleanPostedSalary(value: unknown): PostedSalary | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x > 0 && x <= Number.MAX_SAFE_INTEGER ? x : null);
  const min = num(v.min), max = num(v.max);
  if (min === null || max === null || min >= max) return null;
  if (typeof v.currency !== 'string' || !POSTED_CURRENCIES.has(v.currency)) return null;
  // Verified scope and basis: the range must be explicitly scoped to the Israeli posting and be base pay. Unknown or other values are dropped.
  if (v.scope !== 'israel' || v.compensationBasis !== 'base') return null;
  // An omitted or 'unspecified' period is unknown; any other explicit unit must be one the card can state.
  if (v.period !== undefined && v.period !== null && v.period !== 'unspecified' && (typeof v.period !== 'string' || !POSTED_PERIODS.has(v.period))) return null;
  const period = (typeof v.period === 'string' && POSTED_PERIODS.has(v.period) ? v.period : 'unspecified') as PostedSalary['period'];
  return { min, max, currency: v.currency, period, scope: 'israel', compensationBasis: 'base' };
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((x): x is string => typeof x === 'string').map(cleanString) : [];
}

export function parseJobsPayload(raw: unknown): JobsPayload {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Incompatible jobs payload: expected an object envelope');
  }
  const envelope = raw as Record<string, unknown>;
  if (
    envelope.schemaVersion !== undefined &&
    envelope.schemaVersion !== JOBS_PAYLOAD_SCHEMA_VERSION
  ) {
    throw new Error(`Unsupported jobs payload schemaVersion: ${String(envelope.schemaVersion)}`);
  }
  if (!Array.isArray(envelope.jobs)) {
    throw new Error('Incompatible jobs payload: missing jobs array');
  }
  const jobs: Job[] = [];
  const feedDate = Number.isFinite(Date.parse(String(envelope.updatedAt))) ? feedCalendarDate(String(envelope.updatedAt)) : '0000-00-00';
  let dropped = 0;
  for (const record of envelope.jobs) {
    // A job url becomes a rendered href: anything but http(s) (e.g. a
    // javascript: URL smuggled into the feed) would be an XSS link, so a
    // bad-scheme record is dropped like any other malformed row.
    const url = (record as Record<string, unknown>)?.url;
    const valid =
      record !== null &&
      typeof record === 'object' &&
      REQUIRED_JOB_STRING_FIELDS.every(
        (f) => typeof (record as Record<string, unknown>)[f] === 'string',
      ) &&
      typeof url === 'string' &&
      /^https?:\/\//i.test(url);
    if (!valid) {
      dropped += 1;
      continue;
    }
    const rec: Record<string, unknown> = { ...(record as Record<string, unknown>) };
    for (const f of REQUIRED_JOB_STRING_FIELDS) {
      rec[f] = cleanString(rec[f] as string);
    }
    for (const f of OPTIONAL_STRING_FIELDS) {
      const v = rec[f];
      rec[f] = typeof v === 'string' && v !== '' ? cleanString(v) : null;
    }
    rec.hasDescription = rec.hasDescription === true;
    rec.description = rec.hasDescription && typeof rec.description === 'string'
      ? cleanString(rec.description).trim() || null
      : null;
    const salaryEstimate = cleanSalaryEstimate(rec.salaryEstimate, feedDate);
    if (salaryEstimate) rec.salaryEstimate = salaryEstimate; else delete rec.salaryEstimate;
    const postedSalary = cleanPostedSalary(rec.postedSalary);
    if (postedSalary) rec.postedSalary = postedSalary; else delete rec.postedSalary;
    rec.technologies = stringArray(rec.technologies);
    // Dictionary lookups (cityLabels, REGION_LABELS) must never resolve an
    // inherited property, so drop prototype-polluting city/region values.
    rec.cities = stringArray(rec.cities).filter(isSafeLookupKey);
    rec.regions = stringArray(rec.regions).filter(isSafeLookupKey);
    if (rec.region !== null && !isSafeLookupKey(rec.region as string)) rec.region = null;
    if (rec.city !== null && !isSafeLookupKey(rec.city as string)) rec.city = null;
    if (rec.employmentType !== null && !EMPLOYMENT_TYPES.has(rec.employmentType as string)) rec.employmentType = null;
    if (rec.workModel !== null && !WORK_MODELS.has(rec.workModel as string)) rec.workModel = null;
    if (rec.seniority !== null && !SENIORITIES.has(rec.seniority as string)) rec.seniority = null;
    // An unknown category stays visible under 'other' instead of crashing
    // the card's CATEGORY_LABELS lookup.
    if (!KNOWN_CATEGORIES.has(rec.job_category as string)) rec.job_category = 'other';
    jobs.push(rec as unknown as Job);
  }
  if (dropped > 0) {
    console.warn(`Jobs payload: dropped ${dropped} record(s) missing required fields`);
  }
  // cityLabels is renderer-facing: only string values are admitted.
  const rawCityLabels = envelope.cityLabels;
  const cityLabels: Record<string, string> =
    rawCityLabels && typeof rawCityLabels === 'object' && !Array.isArray(rawCityLabels)
      ? Object.fromEntries(
          Object.entries(rawCityLabels)
            .filter((entry): entry is [string, string] => typeof entry[1] === 'string')
            .map(([k, v]) => [k, cleanString(v)]),
        )
      : {};
  return { ...(envelope as unknown as JobsPayload), cityLabels, jobs };
}

export function selectCityLabels(payload: JobsPayload): Record<string, string> {
  return payload.cityLabels || {};
}

export function sortJobs(jobs: Job[]): Job[] {
  // English-titled jobs first, then Hebrew-titled; newest first within each
  // group, undated jobs last inside their group. Copies before sorting - the
  // cached payload is shared across pages and must not be mutated.
  const langGroup = (title: string | null): number => {
    const m = (title || '').match(/[A-Za-zא-ת]/);
    return m && /[א-ת]/.test(m[0]) ? 1 : 0;
  };
  return [...jobs].sort((a, b) => {
    const g = langGroup(a.title) - langGroup(b.title);
    if (g !== 0) return g;
    const ta = a.updated ? new Date(a.updated).getTime() : 0;
    const tb = b.updated ? new Date(b.updated).getTime() : 0;
    return tb - ta;
  });
}

export function selectSortedJobs(payload: JobsPayload): Job[] {
  return sortJobs(payload.jobs || []);
}
