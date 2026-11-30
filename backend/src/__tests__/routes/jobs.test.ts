import * as fs from 'node:fs';
import * as path from 'node:path';
import * as parse5 from 'parse5';
import { createAuthenticatedRequest, createUnauthenticatedRequest } from '../helpers/testRequest';
import { jobsService, JobsUnavailable } from '../../jobs/service';
import { job, manyJobs, payload } from '../jobs/fixtures';
import type { TestUser } from '../helpers/auth';

const user: TestUser = { id: 'signed-in-user', google_id: 'google-id', email: 'user@example.com', name: 'User', picture: '', created_date: '', updated_date: '' };

describe('jobs access API', () => {
  beforeEach(() => { jest.spyOn(jobsService, 'getSnapshot').mockResolvedValue({ payload: payload(manyJobs(45)), stale: false }); });

  it.each([0, 9, 10, 11, 45])('caps guests at ten of %i matching records', async count => {
    jest.mocked(jobsService.getSnapshot).mockResolvedValue({ payload: payload(manyJobs(count)), stale: false });
    const response = await createUnauthenticatedRequest().get('/api/jobs').expect(200);
    expect(response.body).toMatchObject({ total: count, page: 1, pageSize: 10, access: 'guest', previewLimit: 10, requiresAuth: count > 10, stale: false, updatedAt: '2026-10-25T10:00:00Z' });
    expect(response.body.jobs).toHaveLength(Math.min(count, 10));
    expect(response.headers['cache-control']).toBe('private, no-store');
    expect(response.headers.vary).toContain('Cookie');
  });

  it('ignores forged limit/access/offset/identity headers and never embeds remaining records', async () => {
    const response = await createUnauthenticatedRequest()
      .get('/api/jobs?limit=99999&offset=10&access=authenticated&pageSize=99999&authenticated=true')
      .set('Authorization', 'Bearer made-up-token').set('X-Expected-User-Id', user.id).expect(200);
    expect(response.body.jobs).toHaveLength(10);
    expect(response.body.jobs[0].url).toBe('https://jobs.example.com/000');
    expect(response.body.access).toBe('guest');
    expect(response.body.jobs.every((row: { hasDescription: boolean; description: null }) =>
      row.hasDescription === true && row.description === null)).toBe(true);
    expect(JSON.stringify(response.body)).not.toContain('Private description');
    expect(JSON.stringify(response.body)).not.toContain('https://jobs.example.com/010');
    expect(Object.keys(response.body).sort()).toEqual(['jobs', 'total', 'page', 'pageSize', 'access', 'previewLimit', 'requiresAuth', 'updatedAt', 'stale'].sort());
  });

  it('keeps the posted salary range in guest responses and never leaks the description excerpt', async () => {
    const fixture = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../../fixtures/salary_enriched_job.json'), 'utf8'));
    jest.mocked(jobsService.getSnapshot).mockResolvedValue({ payload: payload([job({ ...fixture.source, description: fixture.source.description })]), stale: false });
    const guest = await createUnauthenticatedRequest().get('/api/jobs').expect(200);
    expect(guest.body.jobs[0]).toMatchObject({
      description: null,
      postedSalary: { min: 35000, max: 45000, currency: 'ILS', period: 'month' },
      salaryEstimate: { p25: 39000, median: 42000, p75: 46000, source: 'Test survey' },
    });
    expect(guest.body.jobs[0].postedSalary).not.toHaveProperty('evidence');
    expect(JSON.stringify(guest.body)).not.toContain(fixture.privateText);
    expect(JSON.stringify(guest.body)).not.toContain('Private description for signed-in readers');
  });

  it.each(['2', '99999'])('rejects guest page %s before accessing storage', async page => {
    const response = await createUnauthenticatedRequest().get(`/api/jobs?page=${page}`).expect(401);
    expect(response.body.code).toBe('AUTH_REQUIRED');
    expect(jobsService.getSnapshot).not.toHaveBeenCalled();
    expect(response.headers['cache-control']).toBe('private, no-store');
  });

  it.each(['0', '-1', '1.5', 'hello', '1e2', '1&page=2', '9007199254740992'])('rejects malformed page %s', async page => {
    const response = await createUnauthenticatedRequest().get(`/api/jobs?page=${page}`).expect(400);
    expect(response.body.code).toBe('INVALID_QUERY');
    expect(jobsService.getSnapshot).not.toHaveBeenCalled();
  });

  it('serves authenticated users all pages at twenty records per page', async () => {
    const first = await createAuthenticatedRequest(user).get('/api/jobs?limit=1000').expect(200);
    expect(first.body).toMatchObject({ total: 45, pageSize: 20, previewLimit: null, requiresAuth: false, access: 'authenticated' });
    expect(first.body.jobs).toHaveLength(20);
    const second = await createAuthenticatedRequest(user).get('/api/jobs?page=2').expect(200);
    expect(second.body.jobs).toHaveLength(20);
    expect(second.body.jobs[0].url).toBe('https://jobs.example.com/020');
    expect(second.body.jobs[0]).toMatchObject({ hasDescription: true, description: 'Private description' });
    const last = await createAuthenticatedRequest(user).get('/api/jobs?page=3').expect(200);
    expect(last.body.jobs).toHaveLength(5);
    const beyond = await createAuthenticatedRequest(user).get('/api/jobs?page=4').expect(200);
    expect(beyond.body.jobs).toEqual([]);
  });

  it('normalizes HTML descriptions for signed-in readers and redacts them from the same snapshot for guests', async () => {
    const description = `<h2>Backend &amp; Data</h2>
      <p>שלום&nbsp;עולם<br>Build &rarr; ship</p>
      <ul><li><strong>TypeScript</strong> experience<li>עבודה בצוות &#x1f680;</ul>
      <script>secretScript()</script><style>.secretStyle { display: none }</style>
      <template>secretTemplate</template><div hidden>secretHidden</div><!--secretComment-->
      <p><a href="https://private.example" title="1 > 0">Read &lt;more&gt;</a></p>`;
    const snapshot = payload([job({ description })]);
    Object.freeze(snapshot.jobs[0]);
    jest.mocked(jobsService.getSnapshot).mockResolvedValue({ payload: snapshot, stale: false });

    const guest = createUnauthenticatedRequest();
    const before = await guest.get('/api/jobs').expect(200);
    const signedIn = await createAuthenticatedRequest(user).get('/api/jobs').expect(200);
    const after = await guest.get('/api/jobs').expect(200);

    expect(before.body.jobs[0]).toMatchObject({ hasDescription: true, description: null });
    expect(after.body).toEqual(before.body);
    expect(signedIn.body.jobs[0]).toMatchObject({
      hasDescription: true,
      description: 'Backend & Data\n\nשלום עולם\nBuild → ship\n\nTypeScript experience\nעבודה בצוות 🚀\n\nRead <more>',
    });
    expect(signedIn.headers['cache-control']).toBe('private, no-store');
    expect(signedIn.headers.vary).toContain('Cookie');
    expect(snapshot.jobs[0].description).toBe(description);
  });

  it('accepts 64 KiB of UTF-8 HTML and skips parsing an oversized description while keeping its listing', async () => {
    const text = 'א' + 'x'.repeat(64 * 1024 - Buffer.byteLength('<p>א</p>'));
    const atLimit = `<p>${text}</p>`;
    const oversized = atLimit + ' ';
    const jobs = [job({ description: atLimit }), job({ description: oversized, url: 'https://jobs.example.com/2' })];
    jest.mocked(jobsService.getSnapshot).mockResolvedValue({ payload: payload(jobs), stale: false });
    const parse = jest.spyOn(parse5, 'parseFragment');

    const guest = await createUnauthenticatedRequest().get('/api/jobs').expect(200);
    const member = await createAuthenticatedRequest(user).get('/api/jobs').expect(200);
    expect(guest.body.jobs[0]).toMatchObject({ hasDescription: true, description: null });
    expect(member.body.jobs[0]).toMatchObject({ hasDescription: true, description: text });
    for (const result of [guest, member]) {
      expect(result.body.jobs[1]).toMatchObject({ url: jobs[1].url, hasDescription: false, description: null });
    }
    expect(parse).not.toHaveBeenCalledWith(oversized);
  });

  it('reuses both text and empty results across sessions and picks up changes in a fresh snapshot', async () => {
    const first = job({ description: '<p>Original text</p>' });
    const second = job({ description: '<br>', url: 'https://jobs.example.com/2' });
    const snapshot = jest.mocked(jobsService.getSnapshot);
    snapshot.mockResolvedValue({ payload: payload([first, second]), stale: false });
    const parse = jest.spyOn(parse5, 'parseFragment');
    const member = createAuthenticatedRequest(user);

    await createUnauthenticatedRequest().get('/api/jobs').expect(200);
    const cached = await member.get('/api/jobs').expect(200);
    expect(cached.body.jobs.map((row: { description: string | null }) => row.description)).toEqual(['Original text', null]);
    expect(parse).toHaveBeenCalledTimes(2);

    const nextPayload = payload([
      { ...first, description: '<br>' },
      { ...second, description: '<p>New text</p>' },
    ]);
    snapshot.mockResolvedValue({ payload: nextPayload, stale: false });
    const refreshed = await member.get('/api/jobs').expect(200);
    expect(refreshed.body.jobs.map((row: { description: string | null }) => row.description)).toEqual([null, 'New text']);
    expect(parse).toHaveBeenCalledTimes(4);
  });

  it('indicates availability only for descriptions with readable text', async () => {
    const source = [null, '', '  \r\n ', '<p>&nbsp;&#x200b;&zwj;</p><!--comment--><ul><li></li></ul>',
      '<img src="private" alt="metadata < here">', '  Use x<y &amp; z.\r\n\r\n  עבודה בצוות  ',
      'Familiar with List<T>, List<I>, and vector<int>. Check x<y and z>0.'];
    const jobs = source.map((description, i) => job({ description, url: `https://jobs.example.com/${i}` }));
    jest.mocked(jobsService.getSnapshot).mockResolvedValue({ payload: payload(jobs), stale: false });

    const guest = await createUnauthenticatedRequest().get('/api/jobs').expect(200);
    const signedIn = await createAuthenticatedRequest(user).get('/api/jobs').expect(200);

    for (const response of [guest, signedIn]) {
      expect(response.body.jobs.map((row: { hasDescription: boolean }) => row.hasDescription))
        .toEqual([false, false, false, false, false, true, true]);
      expect(response.body.jobs.slice(0, 5).map((row: { description: string | null }) => row.description))
        .toEqual([null, null, null, null, null]);
    }
    expect(guest.body.jobs[5].description).toBeNull();
    expect(signedIn.body.jobs[5].description).toBe('Use x<y & z.\n\nעבודה בצוות');
    expect(signedIn.body.jobs[6].description).toBe(source[6]);
  });

  it('applies all filters before computing the preview and total', async () => {
    jest.mocked(jobsService.getSnapshot).mockResolvedValue({ payload: payload([
      ...manyJobs(25),
      job({ url: 'https://jobs.example.com/target', company: 'Beta', title: 'QA Position', job_category: 'qa', city: 'Haifa', cities: ['Haifa', 'Tel Aviv'],
        regions: ['haifa-krayot'], workModel: 'remote', employmentType: 'contract', seniority: 'junior', technologies: ['Cypress'] }),
      job({ company: 'Beta', refreshState: 'closed' }),
    ]), stale: false });
    const response = await createUnauthenticatedRequest().get('/api/jobs').query({ search: 'חיפה', company: 'Beta', category: ['other', 'qa'], city: 'Haifa',
      region: 'haifa-krayot', workModel: 'remote', employmentType: 'contract', seniority: 'junior' }).expect(200);
    expect(response.body.total).toBe(1);
    expect(response.body.requiresAuth).toBe(false);
    expect(response.body.jobs[0].url).toBe('https://jobs.example.com/target');
    const closed = await createUnauthenticatedRequest().get('/api/jobs?company=Beta&showClosed=true').expect(200);
    expect(closed.body.total).toBe(2);
  });

  it.each(['software', 'SOFTWARE'])('matches company jobs by category with search=%s', async search => {
    const target = job({ title: 'Backend Engineer', company: 'Acme', department: 'Engineering', job_category: 'software' });
    jest.mocked(jobsService.getSnapshot).mockResolvedValue({ payload: payload([
      target,
      job({ company: 'Other', title: 'Backend Engineer', url: 'https://jobs.example.com/other' }),
      job({ company: 'Acme', title: 'Product Designer', job_category: 'design', url: 'https://jobs.example.com/design' }),
    ]), stale: false });

    const response = await createUnauthenticatedRequest().get('/api/jobs').query({ company: 'Acme', search }).expect(200);

    expect(response.body.total).toBe(1);
    expect(response.body.jobs).toEqual([{ ...target, hasDescription: true, description: null }]);
  });

  it('marks stale last-good results and exposes only a generic 503 for cold failures', async () => {
    jest.mocked(jobsService.getSnapshot).mockResolvedValueOnce({ payload: payload([job()]), stale: true });
    expect((await createUnauthenticatedRequest().get('/api/jobs').expect(200)).body.stale).toBe(true);
    jest.mocked(jobsService.getSnapshot).mockRejectedValueOnce(new JobsUnavailable('Jobs are temporarily unavailable'));
    const response = await createUnauthenticatedRequest().get('/api/jobs').expect(503);
    expect(response.body).toEqual({ code: 'JOBS_UNAVAILABLE', error: 'Jobs are temporarily unavailable' });
  });

  it('exposes catalog summaries to guests without job detail leakage', async () => {
    const response = await createUnauthenticatedRequest().get('/api/jobs/catalog').expect(200);
    expect(response.body.stats).toEqual({ jobs: 45, companies: 1, cities: 1 });
    expect(response.body.companies[0].jobCount).toBe(45);
    for (const marker of ['Engineer 0', 'jobs.example.com', 'Private description', '"jobs":[', '"url":', '"title":', '"description":']) {
      expect(JSON.stringify(response.body)).not.toContain(marker);
    }
  });

  it('groups all matching open postings and never combines filters across jobs', async () => {
    jest.mocked(jobsService.getSnapshot).mockResolvedValue({ payload: payload([
      ...Array.from({ length: 12 }, (_, index) => job({
        company: index === 0 ? ' Acme ' : 'Acme', title: 'Backend Engineer',
        technologies: ['Rust'], url: `https://jobs.example.com/match${index}`,
      })),
      job({ company: 'Acme', title: 'Closed Backend Engineer', technologies: ['Rust'], refreshState: 'closed' }),
      job({ company: 'Separate Keywords', title: 'Backend Engineer' }),
      job({ company: 'Separate Keywords', title: 'Infrastructure Engineer', technologies: ['Rust'] }),
      job({ company: 'Separate Facets', title: 'Backend Engineer', technologies: ['Rust'], city: 'Haifa', cities: ['Haifa'] }),
      job({ company: 'Separate Facets', title: 'Backend Engineer', technologies: ['Rust'], job_category: 'design' }),
    ]), stale: true });

    const response = await createUnauthenticatedRequest().get('/api/jobs/company-matches')
      .query({ search: 'Backend Rust', category: 'software', city: 'Tel Aviv', showClosed: true, page: 2 })
      .expect(200);
    expect(response.body).toEqual({
      companies: [{ name: 'Acme', jobCount: 12, locations: ['Tel Aviv'], jobCategories: ['software'] }],
      updatedAt: '2026-10-25T10:00:00Z', stale: true,
    });
    expect(response.headers['cache-control']).toBe('private, no-store');
    const profile = await createUnauthenticatedRequest().get('/api/jobs')
      .query({ company: response.body.companies[0].name, search: 'Backend Rust', category: 'software', city: 'Tel Aviv' })
      .expect(200);
    expect(profile.body.total).toBe(response.body.companies[0].jobCount);
  });

  it('rejects duplicate directory search strings before loading jobs', async () => {
    const response = await createUnauthenticatedRequest().get('/api/jobs/company-matches?search=backend&search=rust').expect(400);
    expect(response.body.code).toBe('INVALID_QUERY');
    expect(jobsService.getSnapshot).not.toHaveBeenCalled();
  });

  it('does not return an SPA shell or jobs for unknown API paths', async () => {
    const response = await createUnauthenticatedRequest().get('/api/jobs/unlisted').expect(404);
    expect(response.body).toEqual({ error: 'Not found' });
    expect(response.headers['content-type']).toContain('application/json');
    expect(jobsService.getSnapshot).not.toHaveBeenCalled();
  });
});

describe('jobs CSV export', () => {
  it('rejects guests, including forged access parameters, before reading storage', async () => {
    const read = jest.spyOn(jobsService, 'getSnapshot');
    const response = await createUnauthenticatedRequest().get('/api/jobs/export?access=authenticated&limit=100000').expect(401);
    expect(read).not.toHaveBeenCalled();
    expect(response.headers['cache-control']).toBe('private, no-store');
    expect(response.headers.vary).toContain('Cookie');
  });

  it('exports every matching authenticated record, preserving escaping and excluding closed jobs by default', async () => {
    jest.spyOn(jobsService, 'getSnapshot').mockResolvedValue({ payload: payload([
      ...manyJobs(45), job({ title: ' =SUM(1)', company: 'Quoted,"Company"', cityHe: 'חיפה', url: 'https://j/special' }),
      job({ title: 'Closed secret', refreshState: 'closed', url: 'https://j/closed' }),
    ]), stale: false });
    const response = await createAuthenticatedRequest(user).get('/api/jobs/export?limit=1&page=2').expect(200);
    expect(response.headers['content-type']).toContain('text/csv');
    expect(response.headers['content-disposition']).toMatch(/^attachment; filename="techjobs-\d{4}-\d{2}-\d{2}\.csv"$/);
    expect(response.headers['cache-control']).toBe('private, no-store');
    expect(response.headers.vary).toContain('Cookie');
    expect(response.text.charCodeAt(0)).toBe(0xfeff);
    expect(response.text.split('\r\n')).toHaveLength(48); // header + 46 jobs + trailing line
    expect(response.text).toContain("' =SUM(1)");
    expect(response.text).toContain('"Quoted,""Company"""');
    expect(response.text).toContain('חיפה');
    expect(response.text).not.toContain('Closed secret');
    const filtered = await createAuthenticatedRequest(user).get('/api/jobs/export?showClosed=true&search=Closed').expect(200);
    expect(filtered.text).toContain('Closed secret');
    expect(filtered.text).not.toContain('Engineer');
  });
});

describe('job discovery ordering', () => {
  const diverse = Array.from({ length: 12 }, (_, employer) => Array.from({ length: 3 }, (_, role) => job({
    company: `Employer ${String(employer).padStart(2, '0')}`, title: `Role ${employer}-${role}`,
    url: `https://jobs.example.com/${employer}/${role}`, updated: `2026-11-${String(28 - employer - role).padStart(2, '0')}`,
  }))).flat();
  beforeEach(() => { jest.spyOn(jobsService, 'getSnapshot').mockResolvedValue({ payload: payload(diverse), stale: false }); });
  it('keeps ten distinct employers in the guest preview without expanding access', async () => {
    const preview = await createUnauthenticatedRequest().get('/api/jobs?sort=balanced').expect(200);
    expect(preview.body.jobs).toHaveLength(10);
    expect(new Set(preview.body.jobs.map((row: { company: string }) => row.company)).size).toBe(10);
    expect(preview.body.total).toBe(36);
    await createUnauthenticatedRequest().get('/api/jobs?sort=recent&page=2').expect(401);
    const recent = await createUnauthenticatedRequest().get('/api/jobs?sort=recent').expect(200);
    expect(recent.body.jobs).toHaveLength(10);
    expect(recent.body.jobs.slice(0, 3).map((row: { company: string }) => row.company)).toEqual(['Employer 00', 'Employer 00', 'Employer 01']);
  });
  it('paginates a single stable order with no duplicated or missing jobs', async () => {
    const first = await createAuthenticatedRequest(user).get('/api/jobs?sort=balanced').expect(200);
    const second = await createAuthenticatedRequest(user).get('/api/jobs?sort=balanced&page=2').expect(200);
    const urls = [...first.body.jobs, ...second.body.jobs].map((row: { url: string }) => row.url);
    expect(urls).toHaveLength(36);
    expect(new Set(urls).size).toBe(36);
  });
  it('rejects invalid sort values and exports in the selected order', async () => {
    await createUnauthenticatedRequest().get('/api/jobs?sort=unknown').expect(400);
    const recent = await createAuthenticatedRequest(user).get('/api/jobs?sort=recent').expect(200);
    const csv = await createAuthenticatedRequest(user).get('/api/jobs/export?sort=recent').expect(200);
    const firstIndex = csv.text.indexOf(recent.body.jobs[0].url);
    const secondIndex = csv.text.indexOf(recent.body.jobs[1].url);
    expect(firstIndex).toBeGreaterThan(0); expect(secondIndex).toBeGreaterThan(firstIndex);
  });
});

describe('open-role autocomplete',()=>{
 it('returns bounded title aggregates to guests without URLs, closed rows or records',async()=>{
  jest.spyOn(jobsService,'getSnapshot').mockResolvedValue({payload:payload([
   job({title:'Product Manager'}),job({title:'Product Manager'}),job({title:'Product Designer'}),
   job({title:'Product Closed',refreshState:'closed'}),...Array.from({length:10},(_,i)=>job({title:`Product Role ${i}`}))
  ]),stale:false});
  const response=await createUnauthenticatedRequest().get('/api/jobs/suggestions?q=product').expect(200);
  expect(response.body.suggestions).toHaveLength(6);
  expect(response.body.suggestions[0]).toEqual({text:'Product Manager',count:2});
  expect(JSON.stringify(response.body)).not.toContain('https://');
  expect(JSON.stringify(response.body)).not.toContain('Product Closed');
 });
 it.each(['Product  Manager','Product\nManager','Product\u00a0Manager'])('selecting normalized title finds its source row: %s',async title=>{
  jest.spyOn(jobsService,'getSnapshot').mockResolvedValue({payload:payload([job({title})]),stale:false});
  const suggestions=await createUnauthenticatedRequest().get('/api/jobs/suggestions?q=product').expect(200);
  expect(suggestions.body.suggestions[0].text).toBe('Product Manager');
  const results=await createUnauthenticatedRequest().get('/api/jobs?search='+encodeURIComponent(suggestions.body.suggestions[0].text)).expect(200);expect(results.body.total).toBe(1);expect(results.body.jobs[0].title).toBe(title);
 });
 it.each(['q=a&q=b','q='+ 'x'.repeat(81)])('rejects malformed suggestion queries %s',async query=>{
  await createUnauthenticatedRequest().get('/api/jobs/suggestions?'+query).expect(400);
 });
 it('does not load the feed for short queries',async()=>{
  const spy=jest.spyOn(jobsService,'getSnapshot');
  await createUnauthenticatedRequest().get('/api/jobs/suggestions?q=p').expect(200,{suggestions:[]});
  expect(spy).not.toHaveBeenCalled();
 });
});
