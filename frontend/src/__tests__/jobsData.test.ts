import { describe, it, expect } from 'vitest';
import { parseJobsPayload, selectSortedJobs, isClosed, isNewToday, type Job } from '@/components/jobs/jobsData';

let fixture: unknown;
const parseFixture = () => parseJobsPayload(fixture);
const sortedFixture = () => selectSortedJobs(parseFixture());

describe('parseJobsPayload normalization', () => {
  it('fills missing arrays so renderers never throw', async () => {
    fixture = {
      schemaVersion: 1, updatedAt: '2026-10-17T00:00:00Z', count: 2,
      jobs: [
        { company: 'A', title: 'Engineer', url: 'https://x/1', job_category: 'software' }, // no technologies/cities/regions
        { company: 'B', title: 'מהנדס', url: 'https://x/2', job_category: 'software', technologies: null, cities: 'tel-aviv' },
      ],
    };
    const payload = await parseFixture();
    expect(payload.jobs[0].technologies).toEqual([]);
    expect(payload.jobs[0].cities).toEqual([]);
    expect(payload.jobs[1].technologies).toEqual([]);
    expect(payload.jobs[1].cities).toEqual([]);
  });

  it('neutralizes prototype-polluting values in renderer lookup keys', async () => {
    // '__proto__' passes string validation but resolves through
    // Object.prototype in workModelIcons / CATEGORY_LABELS / cityLabels
    // lookups and crashes React. The boundary must coerce it away.
    fixture = {
      schemaVersion: 1,
      cityLabels: { 'Tel Aviv': 'תל אביב' },
      jobs: [{
        company: 'A', title: 'Engineer', url: 'https://x/1',
        job_category: '__proto__', workModel: '__proto__', seniority: '__proto__',
        employmentType: 'full-time', region: '__proto__',
        cities: ['__proto__', 'Tel Aviv'], regions: ['__proto__', 'center'], technologies: [],
      }],
    };
    const payload = await parseFixture();
    const job = payload.jobs[0];
    expect(job.job_category).toBe('other');
    expect(job.workModel).toBeNull();
    expect(job.seniority).toBeNull();
    expect(job.employmentType).toBe('full-time');
    expect(job.region).toBeNull();
    expect(job.cities).toEqual(['Tel Aviv']);
    expect(job.regions).toEqual(['center']);
  });

  it('neutralizes an unsafe singular city before dictionary lookups', async () => {
    fixture = {
      schemaVersion: 1,
      jobs: [{
        company: 'A', title: 'Engineer', url: 'https://x/1', job_category: 'software',
        city: 'constructor', cities: [], regions: [], technologies: [],
      }],
    };
    const payload = await parseFixture();
    expect(payload.jobs[0].city).toBeNull();
  });

  it('rejects a structurally incompatible payload instead of an empty board', async () => {
    fixture = {};
    expect(() => sortedFixture()).toThrow('missing jobs array');
  });

  it('rejects an unsupported schema version', async () => {
    fixture = { schemaVersion: 2, jobs: [] };
    expect(() => parseFixture()).toThrow('schemaVersion');
  });

  it('drops records missing required renderer fields instead of crashing JobCard', async () => {
    fixture = {
      schemaVersion: 1,
      jobs: [
        { company: 'A', title: 'Engineer', url: 'https://x/1' }, // no job_category
        { company: 'B', title: 'Designer', url: 'https://x/2', job_category: 'design' },
        null,
      ],
    };
    const jobs = await sortedFixture();
    expect(jobs).toHaveLength(1);
    expect(jobs[0].company).toBe('B');
  });

  it('normalizes malformed optional fields instead of crashing renderers', async () => {
    fixture = {
      schemaVersion: 1,
      jobs: [
        { company: 'A', title: 'Engineer', url: 'https://x/1', job_category: 'software', employmentType: 7, technologies: [{ name: 'React' }], cities: ['Tel Aviv', 42] },
      ],
    };
    const [job] = await sortedFixture();
    expect(job.employmentType).toBeNull();
    expect(job.technologies).toEqual([]);
    expect(job.cities).toEqual(['Tel Aviv']);
  });

  it('drops malformed cityLabels values at the boundary', async () => {
    fixture = {
      schemaVersion: 1,
      cityLabels: { Haifa: { he: 'חיפה' }, 'Tel Aviv': 'תל אביב' },
      jobs: [],
    };
    const payload = await parseFixture();
    expect(payload.cityLabels).toEqual({ 'Tel Aviv': 'תל אביב' });
  });

  it('does not mutate the shared payload when sorting', async () => {
    const payload = {
      schemaVersion: 1,
      jobs: [
        { company: 'A', title: 'Old Engineer', url: 'https://x/1', job_category: 'software', updated: '2026-01-01' },
        { company: 'B', title: 'New Engineer', url: 'https://x/2', job_category: 'software', updated: '2026-10-17' },
      ],
    };
    fixture = payload;
    const sorted = await sortedFixture();
    const again = await parseFixture();
    expect(sorted[0].company).toBe('B');
    // cached payload keeps its published order
    expect(again.jobs[0].company).toBe('A');
  });
});

describe('sortJobs ordering', () => {
  it('sorts English titles first, then newest; undated last within group', async () => {
    fixture = {
      jobs: [
        { company: 'A', title: 'מהנדס תוכנה', url: 'https://x/1', job_category: 'software', updated: '2026-10-17' },
        { company: 'B', title: 'Old Engineer', url: 'https://x/2', job_category: 'software', updated: '2026-01-01' },
        { company: 'C', title: 'New Engineer', url: 'https://x/3', job_category: 'software', updated: '2026-10-17' },
        { company: 'D', title: 'Undated Engineer', url: 'https://x/4', job_category: 'software', updated: null },
      ],
    };
    const titles = (await sortedFixture()).map(j => j.title);
    expect(titles).toEqual(['New Engineer', 'Old Engineer', 'Undated Engineer', 'מהנדס תוכנה']);
  });
});

describe('freshness helpers', () => {
  const base = { company: 'A', title: 'Engineer', url: 'https://x/1', job_category: 'software' } as Job;

  it('isClosed flags closed tombstones only', () => {
    expect(isClosed({ ...base, refreshState: 'closed', closedAt: '2026-10-17T00:00:00Z' })).toBe(true);
    expect(isClosed({ ...base, refreshState: 'fresh', closedAt: null })).toBe(false);
    expect(isClosed({ ...base, refreshState: null, closedAt: null })).toBe(false);
  });

  it('isNewToday is anchored to the Asia/Jerusalem calendar day', () => {
    const now = new Date();
    expect(isNewToday({ ...base, firstSeenAt: now.toISOString() })).toBe(true);
    expect(isNewToday({ ...base, firstSeenAt: '2020-01-01T00:00:00Z' })).toBe(false);
    expect(isNewToday({ ...base, firstSeenAt: null })).toBe(false);
    expect(isNewToday({ ...base, firstSeenAt: 'not-a-date' })).toBe(false);
  });
});

describe('adversarial payload hardening', () => {
  it('strips bidi control characters from titles, optional fields, arrays and city labels', async () => {
    fixture = {
      schemaVersion: 1,
      cityLabels: { 'Tel Aviv': 'תל אביב\u202E!' },
      jobs: [{
        company: 'A', title: 'Senior \u202EEngineer', url: 'https://x/1', job_category: 'software',
        city: 'Tel\u200FAviv', technologies: ['Re\u202Dact'], cities: ['Tel Aviv'], regions: [],
      }],
    };
    const payload = await parseFixture();
    expect(payload.jobs[0].title).toBe('Senior Engineer');
    expect(payload.jobs[0].city).toBe('TelAviv');
    expect(payload.jobs[0].technologies).toEqual(['React']);
    expect(payload.cityLabels?.['Tel Aviv']).toBe('תל אביב!');
  });

  it('accepts an empty feed without error', async () => {
    fixture = { schemaVersion: 1, jobs: [] };
    const payload = await parseFixture();
    expect(payload.jobs).toEqual([]);
  });

  it('survives prototype-pollution-shaped and giant-string records', async () => {
    const giant = 'x'.repeat(200_000);
    fixture = {
      schemaVersion: 1,
      jobs: [
        JSON.parse('{ "company": "A", "title": "T", "url": "https://x/1", "job_category": "software", "__proto__": { "polluted": true } }'),
        { company: 'B', title: giant, url: 'https://x/2', job_category: 'software', technologies: Array(5000).fill('t') },
      ],
    };
    const payload = await parseFixture();
    expect(payload.jobs).toHaveLength(2);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(payload.jobs[1].title).toHaveLength(200_000);
  });
});

describe('salary estimate boundary', () => {
  const good = { basis: 'role_and_level', role: 'Software - Backend', level: 'Senior', p25: 39000, median: 42000, p75: 46000, currency: 'ILS', period: 'month', gross: true, source: 'Test survey', dataDate: '2026-11-30' };
  const parse = (salaryEstimate: unknown) => {
    fixture = { schemaVersion: 1, updatedAt: '2026-11-30T00:00:00Z', count: 1, jobs: [{ company: 'A', title: 'E', url: 'https://x/1', job_category: 'software', salaryEstimate }] };
    return parseFixture().jobs[0].salaryEstimate ?? null;
  };
  it('keeps a well-formed estimate and drops bad ones', () => {
    expect(parse(good)).toMatchObject({ median: 42000, dataDate: '2026-11-30' });
    expect(parse(undefined)).toBeNull();
    expect(parse({ ...good, p75: 100 })).toBeNull();
    expect(parse({ ...good, source: 5 })).toBeNull();
    expect(parse({ ...good, dataDate: '30/11/2026' })).toBeNull();
  });
  it('rejects impossible dates, blank sources, non-gross figures and missing role or level', () => {
    expect(parse({ ...good, dataDate: '2026-02-30' })).toBeNull();
    expect(parse({ ...good, dataDate: '2024-02-29' })).toMatchObject({ dataDate: '2024-02-29' });
    expect(parse({ ...good, source: '   ' })).toBeNull();
    expect(parse({ ...good, gross: false })).toBeNull();
    expect(parse({ ...good, role: undefined })).toBeNull();
    expect(parse({ ...good, level: null })).toBeNull();
    expect(parse({ ...good, basis: 'role_all_levels', level: null })).toMatchObject({ level: null });
    expect(parse({ ...good, basis: 'role_all_levels', level: 'Senior' })).toBeNull(); // conflicting cohort: all levels with a level
  });
  it('requires the family of a rough estimate and drops posted evidence', () => {
    const rough = { ...good, basis: 'family_rough', spreadLow: 40000, spreadHigh: 43000, rolesUsed: 3 };
    expect(parse({ ...rough, family: 'Data' })).toMatchObject({ family: 'Data' });
    expect(parse(rough)).toBeNull();
    expect(parse({ ...rough, family: ' ' })).toBeNull();
    fixture = { schemaVersion: 1, updatedAt: '2026-11-30T00:00:00Z', count: 1, jobs: [{ company: 'A', title: 'E', url: 'https://x/1', job_category: 'software', postedSalary: { scope: 'israel', compensationBasis: 'base', min: 1, max: 2, currency: 'USD', period: 'year', evidence: 'Private excerpt' } }] };
    expect(parseFixture().jobs[0].postedSalary).toEqual({ min: 1, max: 2, currency: 'USD', period: 'year', scope: 'israel', compensationBasis: 'base' });
  });
});


// Same case table as backend/src/__tests__/jobs/domain.test.ts (second review).
describe('salary boundary: second review cases', () => {
  const good = { basis: 'role_and_level', role: 'Software - Backend', level: 'Senior', p25: 39000, median: 42000, p75: 46000, currency: 'ILS', period: 'month', gross: true, source: 'Test survey', dataDate: '2026-11-30' };
  const rough = { ...good, basis: 'family_rough', family: 'Data', rolesUsed: 3, spreadLow: 40000, spreadHigh: 43000 };
  const parse = (extra: Record<string, unknown>) => {
    fixture = { schemaVersion: 1, updatedAt: '2026-11-30T00:00:00Z', count: 1, jobs: [{ company: 'A', title: 'E', url: 'https://x/1', job_category: 'software', ...extra }] };
    return parseFixture().jobs[0];
  };
  it('accepts only an omitted gross flag or literal true', () => {
    for (const bad of ['false', 0, null, 'true', 1]) expect(parse({ salaryEstimate: { ...good, gross: bad } }).salaryEstimate).toBeUndefined();
    expect(parse({ salaryEstimate: good }).salaryEstimate).toMatchObject({ gross: true });
  });
  it('drops survey data dated after the feed (Israel calendar date)', () => {
    const at = (updatedAt: string, dataDate: string) => {
      fixture = { schemaVersion: 1, updatedAt, count: 1, jobs: [{ company: 'A', title: 'E', url: 'https://x/1', job_category: 'software', salaryEstimate: { ...good, dataDate } }] };
      return parseFixture().jobs[0].salaryEstimate;
    };
    expect(at('2026-11-30T10:00:00Z', '2026-12-01')).toBeUndefined();
    expect(at('2026-11-30T10:00:00Z', '2026-11-30')).toMatchObject({ dataDate: '2026-11-30' });
    expect(at('2026-11-30T22:30:00Z', '2026-12-01')).toMatchObject({ dataDate: '2026-12-01' });
  });
  it('requires the aggregate median to lie inside the comparison spread', () => {
    expect(parse({ salaryEstimate: { ...rough, median: 42000, spreadLow: 15000, spreadHigh: 19000 } }).salaryEstimate).toBeUndefined();
    expect(parse({ salaryEstimate: { ...rough, median: 42000, spreadLow: 43000, spreadHigh: 48000 } }).salaryEstimate).toBeUndefined();
    expect(parse({ salaryEstimate: { ...rough, median: 40000, spreadLow: 40000, spreadHigh: 43000 } }).salaryEstimate).toMatchObject({ spreadLow: 40000 });
    expect(parse({ salaryEstimate: { ...rough, median: 43000, spreadLow: 40000, spreadHigh: 43000 } }).salaryEstimate).toMatchObject({ spreadHigh: 43000 });
  });
  it('compares the survey date with the feed date without relying on the locale date format', () => {
    const original = Object.getOwnPropertyDescriptor(Intl.DateTimeFormat.prototype, 'format')!;
    Object.defineProperty(Intl.DateTimeFormat.prototype, 'format', { configurable: true, get: () => () => '10/21/2026' });
    try {
      fixture = { schemaVersion: 1, updatedAt: '2026-10-20T10:00:00Z', count: 1, jobs: [{ company: 'A', title: 'E', url: 'https://x/1', job_category: 'software', salaryEstimate: { ...good, dataDate: '2026-10-20' } }] };
      expect(parseFixture().jobs[0].salaryEstimate).toMatchObject({ dataDate: '2026-10-20' });
    } finally {
      Object.defineProperty(Intl.DateTimeFormat.prototype, 'format', original);
    }
  });
  it('requires a positive integer comparison count when supplied', () => {
    for (const bad of [undefined, 0, 1, -1, 1.5, '3', null]) expect(parse({ salaryEstimate: { ...rough, rolesUsed: bad } }).salaryEstimate).toBeUndefined();
    expect(parse({ salaryEstimate: { ...rough, rolesUsed: 2 } }).salaryEstimate).toMatchObject({ rolesUsed: 2 });
    expect(parse({ salaryEstimate: { ...rough, rolesUsed: 3 } }).salaryEstimate).toMatchObject({ rolesUsed: 3 });
  });
  it('keeps a posted range only with a verified Israeli scope and base compensation basis', () => {
    const base = { min: 90000, max: 110000, currency: 'USD', period: 'year' };
    expect(parse({ postedSalary: { ...base, scope: 'israel', compensationBasis: 'base' } }).postedSalary).toEqual({ ...base, scope: 'israel', compensationBasis: 'base' });
    for (const bad of [{}, { scope: 'israel' }, { compensationBasis: 'base' }, { scope: 'US', compensationBasis: 'base' }, { scope: 'israel', compensationBasis: 'includes_variable' }, { scope: 'unknown', compensationBasis: 'base' }]) {
      expect(parse({ postedSalary: { ...base, ...bad } }).postedSalary).toBeUndefined();
    }
  });
  it('keeps a large annual range in a high-denomination currency', () => {
    expect(parse({ postedSalary: { scope: 'israel', compensationBasis: 'base', min: 90_000_000, max: 120_000_000, currency: 'KRW', period: 'year' } }).postedSalary).toEqual({ min: 90_000_000, max: 120_000_000, currency: 'KRW', period: 'year', scope: 'israel', compensationBasis: 'base' });
  });
  it('drops placeholder or unknown currencies', () => {
    for (const bad of ['TBD', 'XXX', 'usd', 5]) expect(parse({ postedSalary: { scope: 'israel', compensationBasis: 'base', min: 800, max: 950, currency: bad, period: 'hour' } }).postedSalary).toBeUndefined();
  });
  it('keeps an explicit pay period and drops an uninterpretable one', () => {
    expect(parse({ postedSalary: { scope: 'israel', compensationBasis: 'base', min: 800, max: 950, currency: 'ILS', period: 'day' } }).postedSalary).toMatchObject({ period: 'day' });
    expect(parse({ postedSalary: { scope: 'israel', compensationBasis: 'base', min: 800, max: 950, currency: 'ILS' } }).postedSalary).toMatchObject({ period: 'unspecified' });
    expect(parse({ postedSalary: { scope: 'israel', compensationBasis: 'base', min: 800, max: 950, currency: 'ILS', period: 'fortnight' } }).postedSalary).toBeUndefined();
  });
});
