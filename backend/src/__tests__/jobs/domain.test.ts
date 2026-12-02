import { parseJobsPayload } from '../../jobs/domain';
import { buildCatalog, filterJobs, parseJobsQuery, sortJobs } from '../../jobs/query';
import { jobsToCsv, csvFileName } from '../../jobs/exportCsv';
import { job, payload } from './fixtures';

describe('jobs payload boundary', () => {
  it.each([null, [], {}, { jobs: [] }, { jobs: [], updatedAt: 'nonsense' }, { jobs: [], updatedAt: '2026-10-25', schemaVersion: 2 }])('rejects incompatible envelope %j', raw => {
    expect(() => parseJobsPayload(raw)).toThrow();
  });

  it('normalizes scalars/arrays, strips bidi, restricts enums and dictionary keys, and projects only Job fields', () => {
    const source = job() as unknown as Record<string, unknown>;
    Object.assign(source, { title: 'Soft\u202eware', location: 42, technologies: ['Type\u200fScript', {}], cities: ['Haifa', '__proto__', 'toString', 8],
      regions: ['north', 'constructor'], city: 'toString', region: '__proto__', workModel: 'constructor', seniority: 2,
      employmentType: '__proto__', job_category: 'constructor', provenance: { jobs: [job()] }, secret: 'hidden' });
    const result = parseJobsPayload({ ...payload(), secret: 'hidden', jobs: [source], cityLabels: JSON.parse('{"Haifa":"חי\\u200fפה","constructor":"bad","__proto__":"bad","N":7}') });
    expect(result.jobs[0]).toMatchObject({ title: 'Software', location: null, technologies: ['TypeScript'], cities: ['Haifa'],
      regions: ['north'], city: null, region: null, workModel: null, seniority: null, employmentType: null, job_category: 'other' });
    expect(result.jobs[0]).not.toHaveProperty('secret');
    expect(result.jobs[0]).not.toHaveProperty('provenance');
    expect(result).not.toHaveProperty('secret');
    expect(Object.keys(result.cityLabels!)).toEqual(['Haifa']);
    expect(result.cityLabels!.Haifa).toBe('חיפה');
  });

  it('drops invalid records and unsafe hrefs and recalculates count', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const result = parseJobsPayload({ ...payload(), count: 10, jobs: [null, [], {}, job({ url: 'javascript:alert(1)' }), job({ url: 'data:text/html,test' }), job()] });
    expect(result.count).toBe(1);
    expect(result.jobs).toHaveLength(1);
    expect(warn).toHaveBeenCalled();
  });
});

describe('jobs filtering and order', () => {
  const data = payload([
    job({ url: 'https://jobs.example.com/a', title: 'QA Engineer', company: 'Acme', job_category: 'qa', workModel: 'remote', seniority: 'junior', employmentType: 'part-time',
      cities: ['Tel Aviv', 'Haifa'], regions: ['tel-aviv-gush-dan', 'haifa-krayot'], technologies: ['Playwright'], department: 'Quality' }),
    job({ url: 'https://jobs.example.com/b', title: 'מהנדס תוכנה', company: 'Beta', refreshState: 'closed', cities: ['Jerusalem'], regions: ['jerusalem'], city: 'Jerusalem' }),
    job({ url: 'https://jobs.example.com/c', company: 'Acme' }),
  ]);
  const matching = (query: Record<string, unknown>) => filterJobs(data, parseJobsQuery(query).filters).map(item => item.url);

  it('hides closed jobs by default and includes them only on explicit true', () => {
    expect(matching({})).toHaveLength(2);
    expect(matching({ showClosed: 'true' })).toHaveLength(3);
  });

  it.each(['QA Engineer', 'acme', 'Quality', 'Haifa', 'חיפה', 'playwright', 'תל אביב'])('searches renderer fields and all canonical/Hebrew cities: %s', search => {
    expect(matching({ search })).toContain('https://jobs.example.com/a');
  });

  it('matches any selected value within one facet and combines facets with AND', () => {
    expect(matching({ company: ['Missing', 'Acme'], category: ['qa', 'design'], city: ['Haifa', 'Jerusalem'], region: 'haifa-krayot',
      workModel: 'remote', employmentType: 'part-time', seniority: 'junior' })).toEqual(['https://jobs.example.com/a']);
    expect(matching({ city: 'Haifa', region: 'jerusalem' })).toEqual([]);
    expect(matching({ company: 'acme' })).toEqual([]);
  });

  it('sorts both languages by recency, invalid/undated last, and URL ties deterministically', () => {
    const jobs = [job({ title: 'מהנדס', updated: '2026-10-25', url: 'https://j/he' }), job({ updated: null, url: 'https://j/no' }),
      job({ updated: '2026-10-24', url: 'https://j/z' }), job({ updated: '2026-10-25', url: 'https://j/new' }),
      job({ updated: '2026-10-24', url: 'https://j/a' }), job({ updated: 'bad', url: 'https://j/invalid' })];
    const original = [...jobs];
    expect(sortJobs(jobs).map(item => item.url)).toEqual(['https://j/he', 'https://j/new', 'https://j/a', 'https://j/z', 'https://j/invalid', 'https://j/no']);
    expect(jobs).toEqual(original);
  });

  it('round-robins employers before pagination and preserves recency within each employer', () => {
    const records = [
      job({ company: 'A', updated: '2026-11-02', url: 'https://j/a1' }),
      job({ company: 'A', updated: '2026-11-01', url: 'https://j/a2' }),
      job({ company: 'B', title: 'מהנדס תוכנה', updated: '2026-10-31', url: 'https://j/b1' }),
      job({ company: 'C', updated: '2026-10-30', url: 'https://j/c1' }),
      job({ company: 'B', updated: '2026-10-29', url: 'https://j/b2' }),
    ];
    expect(sortJobs(records).map(row => row.url)).toEqual(['https://j/a1', 'https://j/b1', 'https://j/c1', 'https://j/a2', 'https://j/b2']);
    expect(sortJobs(records, 'recent').map(row => row.url)).toEqual(['https://j/a1', 'https://j/a2', 'https://j/b1', 'https://j/c1', 'https://j/b2']);
    expect(sortJobs([...records].reverse())).toEqual(sortJobs(records));
    expect(filterJobs(payload(records), parseJobsQuery({ company: 'A' }).filters)).toHaveLength(2);
  });

  it.each(['newest', ['balanced', 'recent'], {}])('rejects malformed sort %j', sort => {
    expect(() => parseJobsQuery({ sort })).toThrow('sort');
  });

  it.each(['0', '-1', '1.5', '1e2', 'Infinity', '', '9007199254740992', ['1', '2'], {}])('rejects invalid page %j', page => {
    expect(() => parseJobsQuery({ page })).toThrow();
  });

  it.each([{ search: ['a', 'b'] }, { showClosed: '1' }, { city: { city: 'Haifa' } }, { seniority: ['senior', 1] }])('rejects malformed filters %j', query => {
    expect(() => parseJobsQuery(query)).toThrow();
  });
});

describe('public catalog', () => {
  it('returns open-only aggregate summaries, all city facets, and no individual records', () => {
    const result = buildCatalog(payload([
      job({ title: 'SENSITIVE_TITLE', url: 'https://secret-url.example.com', description: 'SENSITIVE_DESCRIPTION', cities: ['Tel Aviv', 'Haifa', 'Haifa'] }),
      job({ company: 'Beta', cities: ['Haifa'], updated: '2026-10-25', department: 'Research', job_category: 'data-ai' }),
      job({ company: 'ClosedOnly', refreshState: 'closed', cities: ['Jerusalem'] }),
    ]), true);
    expect(result.stats).toEqual({ jobs: 2, companies: 2, cities: 2 });
    expect(result.categoryCounts).toEqual({ software: 1, 'data-ai': 1 });
    expect(result.facets.cities).toEqual(expect.arrayContaining(['Haifa', 'Tel Aviv', 'Jerusalem']));
    expect(result.stale).toBe(true);
    expect(result.companies).toHaveLength(2);
    expect(result.companies.find(item => item.name === 'Acme')).toMatchObject({ jobCount: 1, locations: ['Haifa', 'Tel Aviv'], categories: ['Engineering'], jobCategories: ['software'] });
    expect(result.cities.find(item => item.city === 'Haifa')).toMatchObject({ jobCount: 2, companies: ['Acme', 'Beta'] });
    const serialized = JSON.stringify(result);
    for (const secret of ['SENSITIVE_TITLE', 'secret-url', 'SENSITIVE_DESCRIPTION', '"jobs":[', '"url":', '"title":', '"description":']) expect(serialized).not.toContain(secret);
  });

  it('preserves real zero counts for empty feeds and excludes closed-only companies/cities', () => {
    expect(buildCatalog(payload([]), false).stats).toEqual({ jobs: 0, companies: 0, cities: 0 });
    const result = buildCatalog(payload([job({ refreshState: 'closed' })]), false);
    expect(result.stats).toEqual({ jobs: 0, companies: 0, cities: 0 });
    expect(result.categoryCounts).toEqual({});
    expect(result.companies).toEqual([]);
    expect(result.cities).toEqual([]);
    expect(result.facets.cities).toEqual(['Tel Aviv']);
  });
});

describe('CSV serialization', () => {
  it('preserves UTF-8 BOM, CRLF, Hebrew, quotes, multi-region cells and formula neutralization', () => {
    const csv = jobsToCsv([job({ title: ' =HYPERLINK("x")', company: 'Company,"Quoted"\nsecond', cityHe: 'חיפה', regions: ['north', 'haifa-krayot'] })]);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv).toContain('"\' =HYPERLINK(""x"")"');
    expect(csv).toContain('"Company,""Quoted""\nsecond"');
    expect(csv).toContain('חיפה,north; haifa-krayot');
    expect(csv.endsWith('\r\n')).toBe(true);
    expect(jobsToCsv([job({ title: '\t@SUM(1)' })])).toContain("'\t@SUM(1)");
  });

  it('dates filenames with the Israel calendar day', () => {
    expect(csvFileName(new Date('2026-06-01T22:30:00Z'))).toBe('techjobs-2026-06-02.csv');
  });
});

describe('salary estimate boundary', () => {
  const good = { basis: 'role_and_level', role: 'Software - Backend', level: 'Senior', p25: 39000, median: 42000, p75: 46000, currency: 'ILS', period: 'month', gross: true, source: 'Test survey', dataDate: '2026-10-20' };
  const parse = (salaryEstimate: unknown) => parseJobsPayload({ ...payload(), jobs: [{ ...job(), salaryEstimate }] }).jobs[0].salaryEstimate ?? null;
  it('keeps a well-formed survey estimate', () => {
    expect(parse(good)).toMatchObject({ p25: 39000, median: 42000, p75: 46000, source: 'Test survey', dataDate: '2026-10-20' });
  });
  it('rejects impossible calendar dates and accepts a real leap day', () => {
    expect(parse({ ...good, dataDate: '2026-02-30' })).toBeNull();
    expect(parse({ ...good, dataDate: '2026-13-01' })).toBeNull();
    expect(parse({ ...good, dataDate: '2026-04-31' })).toBeNull();
    expect(parse({ ...good, dataDate: '2027-02-29' })).toBeNull();
    expect(parse({ ...good, dataDate: '2024-02-29' })).toMatchObject({ dataDate: '2024-02-29' });
  });
  it('rejects a source that is blank after trimming', () => {
    expect(parse({ ...good, source: '   ' })).toBeNull();
    expect(parse({ ...good, source: '  Test survey ' })).toMatchObject({ source: 'Test survey' });
  });
  it('rejects explicitly non-gross figures and keeps the omitted default', () => {
    expect(parse({ ...good, gross: false })).toBeNull();
    const { gross: _omit, ...withoutGross } = good;
    expect(parse(withoutGross)).toMatchObject({ gross: true });
  });
  it('requires the role and level an exact estimate claims', () => {
    expect(parse({ ...good, role: undefined })).toBeNull();
    expect(parse({ ...good, role: '  ' })).toBeNull();
    expect(parse({ ...good, level: null })).toBeNull();
    expect(parse({ ...good, basis: 'role_all_levels', level: null })).toMatchObject({ basis: 'role_all_levels', level: null });
    expect(parse({ ...good, basis: 'role_all_levels', level: 'Senior' })).toBeNull(); // conflicting cohort: all levels with a level
    expect(parse({ ...good, basis: 'role_all_levels', role: '' , level: null })).toBeNull();
  });
  it('drops malformed, unordered or undated estimates', () => {
    expect(parse(undefined)).toBeNull();
    expect(parse('x')).toBeNull();
    expect(parse({ ...good, p25: 50000 })).toBeNull();
    expect(parse({ ...good, p25: '39000' })).toBeNull();
    expect(parse({ ...good, dataDate: 'yesterday' })).toBeNull();
    expect(parse({ ...good, source: '' })).toBeNull();
    expect(parse({ ...good, basis: 'guess' })).toBeNull();
    expect(parse({ ...good, currency: 'USD' })).toBeNull();
  });
  it('keeps p10/p90 only when they bracket the range', () => {
    expect(parse({ ...good, p10: 34000, p90: 51000 })).toMatchObject({ p10: 34000, p90: 51000 });
    expect(parse({ ...good, p10: 40000, p90: 51000 })).not.toHaveProperty('p10');
  });
});

describe('posted salary and rough tier boundary', () => {
  const rough = { basis: 'family_rough', family: 'Data', rolesUsed: 3, p25: 31000, median: 40000, p75: 48000, spreadLow: 40000, spreadHigh: 43000, currency: 'ILS', period: 'month', gross: true, source: 'S', dataDate: '2026-10-20' };
  const parse = (extra: Record<string, unknown>) => parseJobsPayload({ ...payload(), jobs: [{ ...job(), ...extra }] }).jobs[0];
  it('keeps a rough estimate only with a valid spread', () => {
    expect(parse({ salaryEstimate: rough }).salaryEstimate).toMatchObject({ basis: 'family_rough', spreadLow: 40000, spreadHigh: 43000 });
    expect(parse({ salaryEstimate: { ...rough, spreadLow: undefined } }).salaryEstimate).toBeUndefined();
  });
  it('requires the comparison family for a rough estimate', () => {
    expect(parse({ salaryEstimate: { ...rough, family: undefined } }).salaryEstimate).toBeUndefined();
    expect(parse({ salaryEstimate: { ...rough, family: '  ' } }).salaryEstimate).toBeUndefined();
  });
  it('never keeps description evidence on a posted range', () => {
    const kept = parse({ postedSalary: { scope: 'israel', compensationBasis: 'base', min: 1, max: 2, currency: 'USD', period: 'year', evidence: 'Private excerpt' } }).postedSalary;
    expect(kept).toEqual({ min: 1, max: 2, currency: 'USD', period: 'year', scope: 'israel', compensationBasis: 'base' });
  });
  it('keeps a posted range only with a verified Israeli scope and base compensation basis', () => {
    const base = { min: 90000, max: 110000, currency: 'USD', period: 'year' };
    expect(parse({ postedSalary: { ...base, scope: 'israel', compensationBasis: 'base' } }).postedSalary).toEqual({ ...base, scope: 'israel', compensationBasis: 'base' });
    for (const bad of [{}, { scope: 'israel' }, { compensationBasis: 'base' }, { scope: 'US', compensationBasis: 'base' }, { scope: 'israel', compensationBasis: 'includes_variable' }, { scope: 'unknown', compensationBasis: 'base' }]) {
      expect(parse({ postedSalary: { ...base, ...bad } }).postedSalary).toBeUndefined();
    }
  });
  it('keeps a posted range and drops bad ones', () => {
    expect(parse({ postedSalary: { scope: 'israel', compensationBasis: 'base', min: 1, max: 2, currency: 'USD', period: 'year' } }).postedSalary).toMatchObject({ min: 1, max: 2 });
    expect(parse({ postedSalary: { scope: 'israel', compensationBasis: 'base', min: 5, max: 2, currency: 'USD' } }).postedSalary).toBeUndefined();
    expect(parse({ postedSalary: { scope: 'israel', compensationBasis: 'base', min: 1, max: 2, currency: 'dollars' } }).postedSalary).toBeUndefined();
    expect(parse({ postedSalary: 'x' }).postedSalary).toBeUndefined();
  });
});


// Cases from the second review. The same table runs against the frontend parser in jobsData.test.ts.
describe('salary boundary: second review cases', () => {
  const good = { basis: 'role_and_level', role: 'Software - Backend', level: 'Senior', p25: 39000, median: 42000, p75: 46000, currency: 'ILS', period: 'month', gross: true, source: 'Test survey', dataDate: '2026-10-20' };
  const rough = { ...good, basis: 'family_rough', family: 'Data', rolesUsed: 3, spreadLow: 40000, spreadHigh: 43000 };
  const parse = (extra: Record<string, unknown>) => parseJobsPayload({ ...payload(), jobs: [{ ...job(), ...extra }] }).jobs[0];
  it('accepts only an omitted gross flag or literal true', () => {
    for (const bad of ['false', 0, null, 'true', 1]) expect(parse({ salaryEstimate: { ...good, gross: bad } }).salaryEstimate).toBeUndefined();
    expect(parse({ salaryEstimate: good }).salaryEstimate).toMatchObject({ gross: true });
  });
  it('drops survey data dated after the feed (Israel calendar date)', () => {
    const at = (updatedAt: string, dataDate: string) => parseJobsPayload({ ...payload(), updatedAt, jobs: [{ ...job(), salaryEstimate: { ...good, dataDate } }] }).jobs[0].salaryEstimate;
    expect(at('2026-10-20T10:00:00Z', '2026-10-21')).toBeUndefined();
    expect(at('2026-10-20T10:00:00Z', '2026-10-20')).toMatchObject({ dataDate: '2026-10-20' });
    // 22:30 UTC on 10-20 is already 12-01 in Israel (UTC+2).
    expect(at('2026-10-20T22:30:00Z', '2026-10-21')).toMatchObject({ dataDate: '2026-10-21' });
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
      expect(parseJobsPayload({ ...payload(), updatedAt: '2026-10-20T10:00:00Z', jobs: [{ ...job(), salaryEstimate: { ...good, dataDate: '2026-10-20' } }] }).jobs[0].salaryEstimate).toMatchObject({ dataDate: '2026-10-20' });
    } finally {
      Object.defineProperty(Intl.DateTimeFormat.prototype, 'format', original);
    }
  });
  it('requires a positive integer comparison count when supplied', () => {
    for (const bad of [undefined, 0, 1, -1, 1.5, '3', null]) expect(parse({ salaryEstimate: { ...rough, rolesUsed: bad } }).salaryEstimate).toBeUndefined();
    expect(parse({ salaryEstimate: { ...rough, rolesUsed: 2 } }).salaryEstimate).toMatchObject({ rolesUsed: 2 });
    expect(parse({ salaryEstimate: { ...rough, rolesUsed: 3 } }).salaryEstimate).toMatchObject({ rolesUsed: 3 });
  });
  it('keeps a large annual range in a high-denomination currency', () => {
    expect(parse({ postedSalary: { scope: 'israel', compensationBasis: 'base', min: 90_000_000, max: 120_000_000, currency: 'KRW', period: 'year' } }).postedSalary).toEqual({ min: 90_000_000, max: 120_000_000, currency: 'KRW', period: 'year', scope: 'israel', compensationBasis: 'base' });
    expect(parse({ postedSalary: { scope: 'israel', compensationBasis: 'base', min: 1, max: Infinity, currency: 'USD', period: 'year' } }).postedSalary).toBeUndefined();
  });
  it('drops placeholder or unknown currencies', () => {
    for (const bad of ['TBD', 'XXX', 'usd', 5]) expect(parse({ postedSalary: { scope: 'israel', compensationBasis: 'base', min: 800, max: 950, currency: bad, period: 'hour' } }).postedSalary).toBeUndefined();
  });
  it('keeps an explicit pay period and drops an uninterpretable one', () => {
    expect(parse({ postedSalary: { scope: 'israel', compensationBasis: 'base', min: 800, max: 950, currency: 'ILS', period: 'day' } }).postedSalary).toMatchObject({ period: 'day' });
    expect(parse({ postedSalary: { scope: 'israel', compensationBasis: 'base', min: 800, max: 950, currency: 'ILS', period: 'week' } }).postedSalary).toMatchObject({ period: 'week' });
    expect(parse({ postedSalary: { scope: 'israel', compensationBasis: 'base', min: 800, max: 950, currency: 'ILS' } }).postedSalary).toMatchObject({ period: 'unspecified' });
    expect(parse({ postedSalary: { scope: 'israel', compensationBasis: 'base', min: 800, max: 950, currency: 'ILS', period: 'fortnight' } }).postedSalary).toBeUndefined();
    expect(parse({ postedSalary: { scope: 'israel', compensationBasis: 'base', min: 800, max: 950, currency: 'ILS', period: 7 } }).postedSalary).toBeUndefined();
  });
});
