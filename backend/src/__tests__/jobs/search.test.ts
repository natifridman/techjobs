import { filterJobs, parseJobsQuery, suggestJobTitles } from '../../jobs/query';
import * as search from '../../jobs/search';
import { createJobsService, JOBS_CACHE_TTL_MS, JOBS_RETRY_DELAY_MS, jobsService } from '../../jobs/service';
import { createAuthenticatedRequest, createUnauthenticatedRequest } from '../helpers/testRequest';
import type { TestUser } from '../helpers/auth';
import { job, payload } from './fixtures';

const user: TestUser = {
  id: 'search-test', google_id: 'search-test', email: 'search@example.com', name: 'Search Tester',
  picture: '', created_date: '', updated_date: '',
};

const record = (id: string, overrides: Parameters<typeof job>[0]) => job({
  company: 'Acme', title: 'Open Role', department: null, description: null, technologies: [],
  city: null, cities: [], cityHe: null, seniority: null, url: `https://jobs.example.com/${id}`, ...overrides,
});

function matches(data: ReturnType<typeof payload>, query: Record<string, unknown>) {
  return filterJobs(data, parseJobsQuery(query).filters).map(row => row.url.split('/').pop());
}

describe('keyword matching', () => {
  it('requires every term on one record and accepts terms across structured fields', () => {
    const data = payload([
      record('target', { title: 'Back-End Developer', company: 'Tech Corp', technologies: ['TypeScript'],
        city: 'Tel Aviv', cities: ['Tel Aviv', 'Haifa'], workModel: 'hybrid', seniority: 'senior', employmentType: 'full-time' }),
      record('other-city', { title: 'Backend Developer', technologies: ['TypeScript'], city: 'Jerusalem', cities: ['Jerusalem'] }),
      record('city-only', { city: 'Tel Aviv', cities: ['Tel Aviv'] }),
      record('title-city-only', { title: 'QA in TLV', city: 'Haifa', cities: ['Haifa'] }),
      record('description-prose', { description: 'Backend Developer seeking an enthusiastic teammate in Tel Aviv' }),
    ]);
    expect(matches(data, { search: '  HYBRID   backend Tel Aviv full-time senior Tech TypeScript   ' })).toEqual(['target']);
    expect(matches(data, { search: 'typescript backend' })).toEqual(['other-city', 'target']);
    expect(matches(data, { search: 'backend TLV', city: 'Haifa' })).toEqual(['target']);
    expect(matches(data, { search: 'backend developer in Tel Aviv' })).toEqual(['target']);
    expect(matches(data, { search: 'בקאנד ת״א' })).toEqual(['target']);
    expect(matches(data, { search: 'backend חֵיפָה' })).toEqual(['target']);
    expect(matches(data, { search: 'enthusiastic' })).toEqual([]);
    expect(matches(data, { search: 'tech Jerusalem' })).toEqual([]);
    expect(matches(data, { search: 'backend TLV', city: 'Jerusalem' })).toEqual([]);
    expect(matches(data, { search: 'QA in Tel Aviv' })).toEqual([]);
    expect(matches(data, { search: 'Israel' })).toEqual([]);
    expect(matches(data, { search: '#!? 🔍' })).toEqual([]);
  });

  it('matches recognized technologies in descriptions and separates punctuation and word boundaries', () => {
    const data = payload([
      record('cpp', { title: 'C++ Developer' }), record('csharp', { technologies: ['C#'] }),
      record('dotnet', { description: 'Develop tooling with .NET and Node.js.' }),
      record('javascript', { title: 'JavaScript Developer' }), record('java', { technologies: ['Java'] }),
      record('net', { title: 'Net Revenue Analyst' }), record('c', { title: 'C Developer' }),
      record('c-description', { description: 'Experience with C is required.' }),
      record('c-tag', { technologies: ['C'] }),
      record('other-languages', { description: 'We use C# and C++.' }),
      record('funding', { description: 'Support C-level executives at our Series C startup.' }),
    ]);
    expect(matches(data, { search: 'C++' })).toEqual(['cpp', 'other-languages']);
    expect(matches(data, { search: 'C#' })).toEqual(['csharp', 'other-languages']);
    expect(matches(data, { search: 'C' })).toEqual(['c', 'c-tag', 'c-description']);
    expect(matches(data, { search: 'Java' })).toEqual(['java']);
    expect(matches(data, { search: 'dotnet nodejs' })).toEqual(['dotnet']);
    expect(matches(data, { search: '.NET' })).toEqual(['dotnet']);
    expect(matches(data, { search: 'Net' })).toEqual(['net']);
  });

  it('uses technical Go evidence while accepting an explicit go-to-market phrase', () => {
    const data = payload([
      record('title', { title: 'Senior Go Backend Engineer' }), record('tag', { technologies: ['Go'] }),
      record('golang', { description: 'Write our microservices with Golang.' }),
      record('context', { description: 'Prior experience with Go and Java.' }),
      record('market', { title: 'Go-To-Market Engineer', company: 'Go', description: 'We go to market quickly.' }),
      record('verb', { description: 'We like to go above and beyond.' }),
      record('bigger-word', { company: 'Google' }),
    ]);
    expect(matches(data, { search: 'GO' })).toEqual(['title', 'tag', 'context', 'golang']);
    expect(matches(data, { search: 'Golang backend' })).toEqual(['title']);
    expect(matches(data, { search: 'go to market' })).toEqual(['market']);
  });

  it('finds and suggests Go team leads from the title alone', () => {
    const data = payload([
      record('lead', { title: 'Go Team Lead' }),
      record('reversed', { title: 'Team Lead (Go)' }),
      record('developer', { title: 'Go Developer' }),
      record('sales', { title: 'Go-to-Market Team Lead' }),
    ]);
    expect(matches(data, { search: 'Go' }).sort()).toEqual(['developer', 'lead', 'reversed']);
    expect(matches(data, { search: 'Go Team Lead' })[0]).toBe('lead');
    const { filters } = parseJobsQuery({ search: 'Go Team' });
    expect(suggestJobTitles(data, filters).map(item => item.text)).toContain('Go Team Lead');
  });

  it('recognizes conventional abbreviations and limits employer prefixes to the final ordinary term', () => {
    const data = payload([
      record('microsoft', { title: 'QA Engineer', company: 'Microsoft', technologies: ['JS', 'TS'] }),
      record('exact-employer', { title: 'Sr. QA Engineer', company: 'Micros' }),
      record('technology-employer', { title: 'QA Engineer', company: 'JavaScript Consulting' }),
      record('go-employer', { title: 'QA Engineer', company: 'GolangPartners' }),
    ]);
    expect(matches(data, { search: 'Microsof' })).toEqual(['microsoft']);
    expect(matches(data, { search: 'QA Micros' })).toEqual(['exact-employer', 'microsoft']);
    expect(matches(data, { search: 'Micros QA' })).toEqual(['exact-employer']);
    expect(matches(data, { search: 'Senior QA' })).toEqual(['exact-employer']);
    expect(matches(data, { search: 'JavaScript TypeScript QA' })).toEqual(['microsoft']);
    expect(matches(data, { search: 'QA Java' })).toEqual([]);
    expect(matches(data, { search: 'QA Go' })).toEqual([]);
  });

  it('ranks exact and phrase title matches above structured and description evidence', () => {
    const data = payload([
      record('description', { title: 'Backend Engineer', company: 'D', description: 'Python is used.', updated: '2026-11-28' }),
      record('structured', { title: 'Backend Engineer', technologies: ['Python'], company: 'C', updated: '2026-11-27' }),
      record('all-title', { title: 'Backend Engineer, Python', company: 'A', updated: '2026-11-26' }),
      record('phrase-a1', { title: 'Senior Python Backend Developer', company: 'A', updated: '2026-11-25' }),
      record('phrase-a2', { title: 'Junior Python Backend Developer', company: 'A', updated: '2026-11-24' }),
      record('phrase-b', { title: 'Junior Python Backend Developer', company: 'B', updated: '2026-11-23' }),
      record('exact', { title: 'Python Backend', company: 'A', updated: '2026-11-22' }),
    ]);
    const expected = ['exact', 'phrase-a1', 'phrase-b', 'phrase-a2', 'all-title', 'structured', 'description'];
    expect(matches(data, { search: 'python backend' })).toEqual(expected);
    expect(matches(data, { search: 'python backend', sort: 'relevance' })).toEqual(expected);
    expect(matches(data, { search: 'python backend', sort: 'recent' })).toEqual([
      'description', 'structured', 'all-title', 'phrase-a1', 'phrase-a2', 'phrase-b', 'exact',
    ]);
    expect(matches(data, { search: 'python backend', sort: 'balanced' })).toEqual([
      'description', 'structured', 'all-title', 'phrase-b', 'phrase-a1', 'phrase-a2', 'exact',
    ]);
    expect(matches(data, { search: ' ', sort: 'relevance' })).toEqual(matches(data, {}));
  });
});

describe('keyword API consistency', () => {
  it('ranks before pagination and uses the same order for the guest preview and CSV', async () => {
    const rows = Array.from({ length: 25 }, (_, index) => record(`result-${index}`, {
      title: index < 4 ? 'Python' : 'Python Engineer', company: `Employer ${index % 3}`,
    }));
    const data = payload(rows);
    jest.spyOn(jobsService, 'getSnapshot').mockResolvedValue({ payload: data, stale: false });
    const guest = await createUnauthenticatedRequest().get('/api/jobs?search=python').expect(200);
    expect(guest.body).toMatchObject({ total: 25, requiresAuth: true, previewLimit: 10 });
    await createUnauthenticatedRequest().get('/api/jobs?search=python&page=2').expect(401);
    const first = await createAuthenticatedRequest(user).get('/api/jobs?search=python').expect(200);
    const next = await createAuthenticatedRequest(user).get('/api/jobs?search=python&page=2').expect(200);
    const urls = [...first.body.jobs, ...next.body.jobs].map(row => row.url);
    expect(new Set(urls).size).toBe(25);
    expect(guest.body.jobs.map((row: { url: string }) => row.url)).toEqual(urls.slice(0, 10));
    const csv = await createAuthenticatedRequest(user).get('/api/jobs/export?search=python&page=2').expect(200);
    expect(csv.text.match(/https:\/\/jobs\.example\.com\/result-\d+/g)).toEqual(urls);
  });

  it('counts only open title suggestions under the active filters', async () => {
    const data = payload([
      record('same-title-1', { title: 'Backend Engineer', cities: ['Haifa'], workModel: 'remote' }),
      record('same-title-2', { title: 'Backend   Engineer', cities: ['Haifa'], workModel: 'remote' }),
      record('closed', { title: 'Backend Engineer', cities: ['Haifa'], workModel: 'remote', refreshState: 'closed' }),
      record('wrong-city', { title: 'Backend Developer', cities: ['Tel Aviv'], workModel: 'remote' }),
      record('wrong-model', { title: 'Backend Specialist', cities: ['Haifa'], workModel: 'hybrid' }),
      record('not-title', { title: 'Software Developer', technologies: ['Backend'], cities: ['Haifa'], workModel: 'remote' }),
    ]);
    jest.spyOn(jobsService, 'getSnapshot').mockResolvedValue({ payload: data, stale: false });
    const response = await createUnauthenticatedRequest().get('/api/jobs/suggestions')
      .query({ q: 'back', city: 'Haifa', workModel: 'remote', showClosed: 'true' }).expect(200);
    expect(response.body).toEqual({ suggestions: [{ text: 'Backend Engineer', count: 2 }] });
  });

  it('offers a unique correction only for zero matches and keeps the active location filter', async () => {
    const data = payload([
      record('target', { title: 'Backend Engineer', technologies: ['TypeScript'], cities: ['Haifa'] }),
      record('closed', { title: 'Backend Developer', technologies: ['TypeScript'], cities: ['Jerusalem'], refreshState: 'closed' }),
      record('out-of-filter', { title: 'Backend Engineer', technologies: ['TypeScript'], cities: ['Tel Aviv'] }),
      record('ambiguous-one', { title: 'Root Engineer', cities: ['Haifa'] }),
      record('ambiguous-two', { title: 'Route Engineer', cities: ['Haifa'] }),
    ]);
    jest.spyOn(jobsService, 'getSnapshot').mockResolvedValue({ payload: data, stale: false });
    const request = createUnauthenticatedRequest();
    const correctable = await request.get('/api/jobs').query({ search: 'typescrpit backend', city: 'Haifa' }).expect(200);
    expect(correctable.body).toMatchObject({ total: 0, jobs: [], correction: 'typescript backend' });
    const corrected = await request.get('/api/jobs').query({ search: correctable.body.correction, city: 'Haifa' }).expect(200);
    expect(corrected.body.total).toBe(1);
    expect(corrected.body.correction).toBeUndefined();
    const outOfScope = await request.get('/api/jobs').query({ search: 'typescrpit backend', city: 'Jerusalem' }).expect(200);
    expect(outOfScope.body.correction).toBeUndefined();
    const ambiguous = await request.get('/api/jobs').query({ search: 'rout engineer', city: 'Haifa' }).expect(200);
    expect(ambiguous.body.correction).toBeUndefined();
  });
});

it('builds and reuses the search index for each successfully validated snapshot', async () => {
  let now = 0;
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  const read = jest.fn().mockResolvedValueOnce(payload([record('old', { title: 'Python' })]))
    .mockResolvedValueOnce({ jobs: [] }).mockResolvedValueOnce(payload([record('new', { title: 'Ruby' })]));
  const build = jest.spyOn(search, 'getJobsSearchIndex');
  const service = createJobsService(read, () => now);
  const first = await service.getSnapshot();
  expect(build).toHaveBeenCalledTimes(1);
  const firstIndex = build.mock.results[0].value;
  expect((await service.getSnapshot()).payload).toBe(first.payload);
  now += JOBS_CACHE_TTL_MS;
  const stale = await service.getSnapshot();
  expect(stale.payload).toBe(first.payload);
  expect(stale.stale).toBe(true);
  expect(build).toHaveBeenCalledTimes(1);
  expect(search.getJobsSearchIndex(stale.payload)).toBe(firstIndex);
  now += JOBS_RETRY_DELAY_MS;
  const fresh = await service.getSnapshot();
  expect(build).toHaveBeenCalledTimes(3);
  expect(build.mock.results[2].value).not.toBe(firstIndex);
  expect(matches(fresh.payload, { search: 'ruby' })).toEqual(['new']);
});
