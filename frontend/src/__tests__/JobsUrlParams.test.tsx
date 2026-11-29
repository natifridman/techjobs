import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, render, screen, waitFor, cleanup, fireEvent, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Link, parsePath, useLocation, useNavigate } from 'react-router-dom';
import Jobs from '@/pages/Jobs';
import CompanyProfile from '@/pages/CompanyProfile';
import { parseJobsPayload, type Job } from '@/components/jobs/jobsData';

const LOGIN = vi.fn();
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ isLoading: false, isAuthenticated: false, user: null, login: LOGIN }) }));
vi.mock('posthog-js/react', () => ({ usePostHog: () => ({ capture: vi.fn() }) }));
const JOBS = parseJobsPayload({ jobs: [
  { company: 'A', title: 'Backend Engineer', url: 'https://x/1', job_category: 'software', cities: ['Tel Aviv'], updated: '2026-10-17' },
  { company: 'B', title: 'Product Designer', url: 'https://x/2', job_category: 'design', cities: ['Haifa'], updated: '2026-10-16' },
] }).jobs;

function mockApi(
  rows: Job[] = JOBS,
  cityLabels: Record<string, string> = { 'Tel Aviv': 'תל אביב', Haifa: 'חיפה' },
  companyResponse: (name: string) => Response | Promise<Response> = name => Response.json({
    id: name, name, website_url: `https://${name.toLowerCase()}.example/`,
  }),
  companyWebsites: Record<string, string | null> = {},
  options: { cityAliases?: Record<string, string[]>; corrections?: Record<string, string> } = {},
) {
  const calls: URL[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input), 'https://example.test'); calls.push(url);
    if (url.pathname.includes('/saved-jobs')) return { ok: false, status: 401, json: async () => ({}) } as Response;
    if (url.pathname === '/auth/me') return { ok: true, json: async () => ({ authenticated: false, user: null }) } as Response;
    if (url.pathname.endsWith('/suggestions')) return Response.json({ suggestions: [] });
    if (url.pathname.startsWith('/api/companies/by-name/')) {
      return companyResponse(decodeURIComponent(url.pathname.slice('/api/companies/by-name/'.length)));
    }
    if (url.pathname.endsWith('/catalog')) return { ok: true, json: async () => ({
      updatedAt: '2026-10-18', stale: false, cityLabels, cityAliases: options.cityAliases, facets: { cities: [...new Set(rows.flatMap(job => job.cities))] },
      stats: { jobs: rows.length, companies: 2, cities: 2 },
      companies: [...new Set(rows.map(job => job.company))].map(name => ({
        name, websiteUrl: companyWebsites[name], jobCount: rows.filter(job => job.company === name).length,
        categories: [], locations: ['Tel Aviv'], jobCategories: ['software'], latestUpdate: null,
      })), cities: [],
    }) } as Response;
    const p = url.searchParams;
    const filtered = rows.filter(job => (!p.get('company') || p.get('company') === job.company)
      && (!p.has('category') || p.getAll('category').includes(job.job_category))
      && (!p.has('city') || job.cities.some(city => p.getAll('city').includes(city)))
      && (!p.get('search') || `${job.title} ${job.company}`.toLowerCase().includes(p.get('search')!.toLowerCase())));
    return { ok: true, json: async () => ({ jobs: filtered.slice(0, 10), total: filtered.length, page: 1, pageSize: 10,
      correction: filtered.length ? undefined : options.corrections?.[p.get('search') || ''],
      previewLimit: 10, access: 'guest', requiresAuth: filtered.length > 10, stale: false, updatedAt: '2026-10-18' }) } as Response;
  })); return calls;
}
function Navigation() {
  const location = useLocation(); const navigate = useNavigate();
  return <><Link to="/jobs">plain-jobs</Link><Link to="/companyprofile?name=B">Company B</Link><Link to="/companyprofile?name=C">Company C</Link><button onClick={() => navigate(-1)}>Back in history</button><output data-testid="location">{location.pathname}{location.search}{location.hash}</output></>;
}
function renderJobs(route: string, profile = false, directoryUrl?: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const entry = directoryUrl ? { ...parsePath(route), state: { directoryUrl } } : route;
  return render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[entry]}><Navigation />{profile ? <CompanyProfile /> : <Jobs />}</MemoryRouter></QueryClientProvider>);
}
const getKeywordInput = () => screen.getByRole('combobox', { name: /Search jobs, companies, or keywords|Search this company's jobs/ });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); LOGIN.mockReset(); localStorage.clear(); });

describe('Jobs URL params', () => {
  it('preserves old city AND region URLs until explicit removal', async () => {
    mockApi([{...JOBS[0],cities:['Yavne']},{...JOBS[1],cities:['Petah Tikva']}]);
    renderJobs('/jobs?region=center&city=Yavne&workModel=remote');
    const remove=await screen.findByRole('button',{name:'Remove old area restrictions and select cities'});
    expect(screen.getByTestId('location').textContent).toContain('region=center');
    expect(screen.getByTestId('location').textContent).not.toContain('city=Petah');
    await waitFor(()=>expect(remove).toBeEnabled());
    fireEvent.click(remove);
    await waitFor(()=>expect(screen.getByTestId('location').textContent).not.toContain('region='));
    expect(screen.getByTestId('location').textContent).toContain('city=Yavne');
  });
  it('holds mixed mapped and unmapped regions until explicit city-mode switch',async()=>{
    mockApi([{...JOBS[0],cities:['Petah Tikva']},{...JOBS[1],cities:['Haifa']}]);
    renderJobs('/jobs?region=center&region=haifa-krayot&region=judea-samaria');
    const remove=await screen.findByRole('button',{name:'Remove old area restrictions and select cities'});
    expect(screen.getByTestId('location').textContent).toContain('region=judea-samaria');
    expect(screen.getByRole('checkbox',{name:/מרכז/})).toBeDisabled();
    await waitFor(()=>expect(remove).toBeEnabled());
    fireEvent.click(remove);
    await waitFor(()=>expect(screen.getByTestId('location').textContent).not.toContain('region='));
    expect(screen.getByTestId('location').textContent).toContain('city=Haifa');
    expect(screen.getByTestId('location').textContent).toContain('city=Petah+Tikva');
  });
  it('migrates legacy area links to city-only URLs after catalog loading', async () => {
    const rows = [{...JOBS[0], cities:['Yavne']}, {...JOBS[1], cities:['Petah Tikva']}];
    const calls=mockApi(rows, {Yavne:'יבנה','Petah Tikva':'פתח תקווה'});
    renderJobs('/jobs?region=center&workModel=remote');
    await waitFor(() => {
      const url=screen.getByTestId('location').textContent!;
      expect(url).not.toContain('region='); expect(url).not.toContain('city=Yavne'); expect(url).toContain('city=Petah+Tikva');
      expect(url).toContain('workModel=remote');
    });
    expect(calls.some(url=>url.pathname==='/api/jobs'&&!url.searchParams.has('region')&&url.searchParams.getAll('city').length===1)).toBe(true);
  });
  it('does not silently broaden legacy areas with no mapped cities', async () => {
    mockApi();renderJobs('/jobs?region=judea-samaria');await screen.findByText('Backend Engineer');
    expect(screen.getByTestId('location').textContent).toContain('region=judea-samaria');
  });
  it('uses mixed area state and allows city removal and adding another city', async () => {
    mockApi([{...JOBS[0],cities:['Yavne']},{...JOBS[1],cities:['Petah Tikva','Rosh HaAyin']}],{Yavne:'יבנה','Petah Tikva':'פתח תקווה','Rosh HaAyin':'ראש העין'});
    renderJobs('/jobs?city=Yavne');await screen.findByText('Backend Engineer');
    const center=screen.getByRole('checkbox',{name:/מרכז/});fireEvent.click(center);
    await waitFor(()=>expect(screen.getByTestId('location').textContent).toContain('city=Petah+Tikva'));
    expect(screen.getByTestId('location').textContent).not.toContain('region=');
    fireEvent.click(screen.getByRole('checkbox',{name:/פתח תקווה/}));
    await waitFor(()=>expect(screen.getByTestId('location').textContent).not.toContain('Petah'));
    expect(screen.getByRole('checkbox',{name:/יבנה/})).toHaveAttribute('aria-checked','true');
    expect(screen.getByRole('checkbox',{name:/מרכז/})).toHaveAttribute('aria-checked','mixed');
  });

  it('applies a valid category slug through the jobs API', async () => {
    const calls = mockApi(); renderJobs('/jobs?category=software'); await screen.findByText('Backend Engineer');
    expect(screen.queryByText('Product Designer')).toBeNull(); expect(calls.some(url => url.pathname === '/api/jobs' && url.searchParams.get('category') === 'software')).toBe(true);
  });
  it.each(['bogus-slug', 'toString', '__proto__'])('ignores invalid category %s instead of silently emptying the board', async category => {
    mockApi(); renderJobs(`/jobs?category=${category}`); await screen.findByText('Backend Engineer'); await screen.findByText('Product Designer');
    expect(screen.getByTestId('location').textContent).not.toContain('category=');
  });
  it('drops an unknown city once the catalog canonical city list loads', async () => {
    mockApi(); renderJobs('/jobs?city=BogusCity'); await screen.findByText('Backend Engineer'); await screen.findByText('Product Designer');
    // Results can settle before the catalog-driven URL replacement commits.
    await waitFor(() => expect(screen.getByTestId('location').textContent).not.toContain('city='));
  });
  it.each([
    ['/jobs', 'TLV'], ['/jobs', 'תל אביב'], ['/company?name=A', 'TLV'], ['/company?name=A', 'תל אביב'],
  ])('keeps %s scoped to %s from the first jobs request', async (route, alias) => {
    const rows = JOBS.map(job => ({ ...job, company: 'A' }));
    const calls = mockApi(rows, undefined, undefined, {}, { cityAliases: { 'Tel Aviv': ['TLV'] } });
    const profile = route.startsWith('/company');
    const params = new URLSearchParams({ city: alias });
    renderJobs(route + (profile ? '&' : '?') + params, profile);
    await screen.findByRole('article', { name: 'Backend Engineer at A' });
    expect(screen.queryByRole('article', { name: 'Product Designer at A' })).toBeNull();
    const expectedUrl = route + (profile ? '&' : '?') + 'city=Tel+Aviv';
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe(expectedUrl));
    const requests = calls.filter(url => url.pathname === '/api/jobs');
    expect(requests.length).toBeGreaterThan(0);
    expect(requests.map(url => url.searchParams.getAll('city'))).toEqual(requests.map(() => ['Tel Aviv']));
  });
  it('keeps a valid city parameter', async () => {
    mockApi(); renderJobs('/jobs?city=Tel Aviv'); await screen.findByText('Backend Engineer'); expect(screen.queryByText('Product Designer')).toBeNull();
  });
  it('finds and applies canonical cities from aliases in the sidebar', async () => {
    mockApi(undefined, undefined, undefined, {}, { cityAliases: { 'Tel Aviv': ['TLV'] } });
    renderJobs('/jobs');
    await screen.findByText('Backend Engineer');
    fireEvent.change(screen.getByRole('textbox', { name: 'Find a city' }), { target: { value: 'tlv' } });
    expect(screen.queryByRole('checkbox', { name: 'Haifa / חיפה' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Tel Aviv / תל אביב' }));
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('city=Tel+Aviv'));
    await waitFor(() => expect(screen.queryByText('Product Designer')).not.toBeInTheDocument());
  });
  it('keeps valid canonical cities missing from the translation table', async () => {
    mockApi([{ ...JOBS[0], cities: ['Ashdod'] }, JOBS[1]], { Haifa: 'חיפה' }); renderJobs('/jobs?city=Ashdod'); await screen.findByText('Backend Engineer');
    expect(screen.queryByText('Product Designer')).toBeNull(); expect(screen.getByTestId('location').textContent).toContain('city=Ashdod');
  });
  it.each(['category=software', 'city=Tel%20Aviv'])('clears the URL-derived %s filter when its parameter disappears', async query => {
    mockApi(); renderJobs(`/jobs?${query}`); await screen.findByText('Backend Engineer'); expect(screen.queryByText('Product Designer')).toBeNull();
    fireEvent.click(screen.getByText('plain-jobs')); await screen.findByText('Product Designer');
  });
  it('supports repeated facets and browser back/forward', async () => {
    mockApi(); renderJobs('/jobs?category=software&category=design&workModel=remote&seniority=senior'); await screen.findByText('Backend Engineer'); await screen.findByText('Product Designer');
    fireEvent.click(screen.getByRole('button', { name: 'Remove filter: Design' })); await waitFor(() => expect(screen.queryByText('Product Designer')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Back in history' })); await screen.findByText('Product Designer'); expect(screen.getByTestId('location').textContent).toContain('workModel=remote');
  });
  it('debounces keywords into the URL and resets a guest page to one', async () => {
    mockApi(); renderJobs('/jobs?page=3'); await screen.findByText('Backend Engineer'); expect(screen.getByTestId('location').textContent).not.toContain('page=');
    expect(screen.getByLabelText('Sort jobs')).toHaveDisplayValue('Employer variety (default)');
    fireEvent.change(getKeywordInput(), { target: { value: 'Designer' } }); expect(screen.getByTestId('location').textContent).not.toContain('search=Designer');
    await waitFor(() => expect(screen.getByTestId('location').textContent).toContain('search=Designer')); await waitFor(() => expect(screen.queryByText('Backend Engineer')).toBeNull());
    expect(screen.getByLabelText('Sort jobs')).toHaveDisplayValue('Best match (default)');
  });
  it.each([false, true])('preserves word separators across paused typing (company profile: %s)', async profile => {
    mockApi(); renderJobs(profile ? '/companyprofile?name=A' : '/jobs', profile);
    await screen.findByText('Backend Engineer');
    const user = userEvent.setup({ delay: 40 });
    const searchbox = getKeywordInput();
    await user.type(searchbox, 'software ');
    await act(() => new Promise(resolve => setTimeout(resolve, 300)));
    expect(screen.getByTestId('location')).toHaveTextContent('search=software');
    expect(searchbox).toHaveValue('software ');
    await user.type(searchbox, 'engineer');
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('search=software+engineer'));
    expect(searchbox).toHaveValue('software engineer');
    fireEvent.click(screen.getByRole('button', { name: 'Back in history' }));
    expect(searchbox).toHaveValue('software');
    await act(() => new Promise(resolve => setTimeout(resolve, 300)));
    expect(screen.getByTestId('location').textContent).not.toContain('engineer');
  });
  it('clears search, company and all chips together', async () => {
    mockApi(); renderJobs('/jobs?search=Engineer&category=software&company=A'); await screen.findByText('Backend Engineer');
    fireEvent.click(screen.getByRole('button', { name: /Clear all/ })); await screen.findByText('Product Designer'); expect(screen.getByTestId('location').textContent).toBe('/jobs'); expect(getKeywordInput()).toHaveValue('');
  });
  it('applies a correction and clears only the keyword from the empty state', async () => {
    mockApi(undefined, undefined, undefined, {}, { corrections: { Enginer: 'Engineer' } });
    renderJobs('/jobs?search=Enginer&company=A&sort=balanced&category=software&city=Tel+Aviv&workModel=remote');
    fireEvent.click(await screen.findByRole('button', { name: 'Did you mean Engineer?' }));
    await screen.findByText('Backend Engineer');
    expect(screen.getByTestId('location')).toHaveTextContent('/jobs?search=Engineer&company=A&sort=balanced&category=software&city=Tel+Aviv&workModel=remote');
    fireEvent.click(screen.getByRole('button', { name: 'Back in history' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Clear keyword' }));
    await screen.findByText('Backend Engineer');
    expect(screen.getByTestId('location')).toHaveTextContent('/jobs?company=A&sort=balanced&category=software&city=Tel+Aviv&workModel=remote');
    expect(getKeywordInput()).toHaveValue('');
  });
  it('restores company search on history navigation and cancels pending edits', async () => {
    const calls = mockApi(); renderJobs('/companyprofile?name=A', true);
    await screen.findByText('Backend Engineer');
    const searchbox = getKeywordInput();
    fireEvent.change(searchbox, { target: { value: 'Engineer' } });
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('search=Engineer'));
    fireEvent.change(searchbox, { target: { value: 'stale draft' } });
    fireEvent.click(screen.getByRole('button', { name: 'Back in history' }));
    expect(searchbox).toHaveValue('');
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/companyprofile?name=A'));
    fireEvent.change(searchbox, { target: { value: 'Backend' } });
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('search=Backend'));
    expect(calls.some(url => url.searchParams.get('search') === 'stale draft')).toBe(false);
  });
  it('uses the directory filters for company results, suggestions, and keyword changes', async () => {
    const calls = mockApi();
    const directoryUrl = '/companies?search=Backend&category=software&city=Tel+Aviv&sort=name&page=2';
    renderJobs('/company?name=A&search=Backend&sort=recent&category=design&category=software&city=Haifa&city=Tel+Aviv', true, directoryUrl);
    await screen.findByText('Backend Engineer');
    const input = getKeywordInput();
    fireEvent.focus(input);
    const scope = 'company=A&category=design&category=software&city=Haifa&city=Tel+Aviv';
    await waitFor(() => expect(calls.some(url => url.pathname === '/api/jobs/suggestions' && url.search === `?${scope}&q=Backend`)).toBe(true));
    fireEvent.change(input, { target: { value: 'bogus query' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Clear keyword' }));
    await screen.findByText('Backend Engineer');
    expect(screen.getByRole('link', { name: 'All companies' })).toHaveAttribute('href', directoryUrl);
    expect(screen.getByTestId('location')).toHaveTextContent('/company?name=A&sort=recent&category=design&category=software&city=Haifa&city=Tel+Aviv');
    expect(calls.some(url => url.pathname === '/api/jobs' && url.search === '?company=A&sort=recent&category=design&category=software&city=Haifa&city=Tel+Aviv')).toBe(true);
  });
});

describe('guest browsing', () => {
  const manyJobs = Array.from({ length: 24 }, (_, index) => ({ ...JOBS[0], title: `Engineer ${index + 1}`, url: `https://x/${index}` }));
  it('renders ten jobs followed by the inline gate with no pagination', async () => {
    mockApi(manyJobs); renderJobs('/jobs'); await screen.findByText('Engineer 10'); expect(screen.getAllByRole('article')).toHaveLength(10); expect(screen.queryByText('Engineer 11')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Keep exploring Israeli tech jobs' })).toBeInTheDocument(); expect(screen.getByText('Showing the first 10 matching jobs.')).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Job results pages' })).toBeNull(); fireEvent.click(screen.getByRole('button', { name: 'Continue with Google' }));
    expect(LOGIN).toHaveBeenCalledWith(expect.stringContaining('#continue-jobs'));
  });
  it('does not show a gate for ten or fewer results', async () => {
    mockApi(manyJobs.slice(0, 10)); renderJobs('/jobs'); await screen.findByText('Engineer 10'); expect(screen.queryByText('Keep exploring Israeli tech jobs')).toBeNull();
  });
  it('discards cancelled mobile changes and commits only Show results', async () => {
    mockApi(); renderJobs('/jobs'); await screen.findByText('Product Designer'); fireEvent.click(screen.getByRole('button', { name: 'Open filters' }));
    let dialog = screen.getByRole('dialog', { name: 'Filter jobs' }); fireEvent.click(within(dialog).getByLabelText('Software'));
    expect(screen.getByTestId('location').textContent).not.toContain('category='); fireEvent.click(within(dialog).getByRole('button', { name: /^Cancel$/ }));
    expect(screen.queryByRole('dialog')).toBeNull(); fireEvent.click(screen.getByRole('button', { name: 'Open filters' })); dialog = screen.getByRole('dialog');
    expect(within(dialog).getByLabelText('Software')).toHaveAttribute('data-state', 'unchecked'); fireEvent.click(within(dialog).getByLabelText('Software'));
    fireEvent.click(within(dialog).getByRole('button', { name: /Show results/ })); await waitFor(() => expect(screen.queryByText('Product Designer')).toBeNull()); expect(screen.getByTestId('location').textContent).toContain('category=software');
  });
  it('keeps save and mark-applied tracking available locally', async () => {
    mockApi(); renderJobs('/jobs'); await screen.findByText('Backend Engineer'); fireEvent.click(screen.getByRole('button', { name: 'Save Backend Engineer' }));
    await waitFor(() => expect(JSON.parse(localStorage.getItem('techjobs_saved_jobs') || '[]')).toHaveLength(1)); await screen.findByRole('button', { name: 'Remove Backend Engineer from saved jobs' });
    fireEvent.click(screen.getByRole('button', { name: 'Mark Backend Engineer as applied' })); await waitFor(() => expect(JSON.parse(localStorage.getItem('techjobs_saved_jobs') || '[]')[0].applied).toBe(true));
  });
  it('uses the same company preview gate and links directly to the company website', async () => {
    mockApi(manyJobs); renderJobs('/companyprofile?name=A', true); await screen.findByText('Engineer 10'); expect(screen.getAllByRole('article')).toHaveLength(10);
    expect(screen.getByText('Keep exploring Israeli tech jobs')).toBeInTheDocument();
    const website = await screen.findByRole('link', { name: 'Company website' });
    expect(website).toHaveAttribute('href', 'https://a.example/');
    expect(website).toHaveAttribute('target', '_blank');
    expect(website).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.queryByRole('link', { name: /Search for company website/ })).not.toBeInTheDocument();
    expect(screen.getAllByText('Software').length).toBeGreaterThan(0);
  });
});

describe('company websites', () => {
  it('uses catalog homepages for companies without stored metadata, including empty job searches', async () => {
    mockApi(JOBS, undefined, () => Response.json({}, { status: 404 }), { A: 'https://a.example/', B: 'https://b.example/' });
    renderJobs('/company?name=A', true);
    expect(await screen.findByRole('link', { name: 'Company website' })).toHaveAttribute('href', 'https://a.example/');
    fireEvent.change(getKeywordInput(), { target: { value: 'no matching job' } });
    await screen.findByText('No jobs found');
    expect(screen.getByRole('link', { name: 'Company website' })).toHaveAttribute('href', 'https://a.example/');
    fireEvent.click(screen.getByRole('link', { name: 'Company B' }));
    await screen.findByText('Product Designer');
    expect(screen.getByRole('link', { name: 'Company website' })).toHaveAttribute('href', 'https://b.example/');
    fireEvent.click(screen.getByRole('button', { name: 'Back in history' }));
    expect(await screen.findByRole('link', { name: 'Company website' })).toHaveAttribute('href', 'https://a.example/');
  });

  it('keeps the corporate homepage available when metadata fails', async () => {
    mockApi(JOBS, undefined, () => { throw new TypeError('Failed to fetch'); }, { A: 'https://a.example/' });
    renderJobs('/company?name=A', true);
    await screen.findByText('Backend Engineer');
    expect(await screen.findByRole('link', { name: 'Company website' })).toHaveAttribute('href', 'https://a.example/');
  });

  it('prefers a stored official homepage over the derived catalog URL', async () => {
    mockApi(JOBS, undefined, name => Response.json({ id: name, name, website_url: 'https://official.example/' }), { A: 'https://a.example/' });
    renderJobs('/company?name=A', true);
    await waitFor(() => expect(screen.getByRole('link', { name: 'Company website' })).toHaveAttribute('href', 'https://official.example/'));
  });

  it('hides invalid catalog destinations instead of falling back to a job or search page', async () => {
    mockApi(JOBS, undefined, () => Response.json({}, { status: 404 }), { A: 'javascript:alert(1)' });
    renderJobs('/company?name=A', true);
    await screen.findByText('Backend Engineer');
    expect(screen.queryByRole('link', { name: 'Company website' })).not.toBeInTheDocument();
  });

  it('loads the official Elbit homepage using its encoded company name', async () => {
    const rows = [{ ...JOBS[0], company: 'Elbit Systems' }];
    const calls = mockApi(rows, undefined, name => Response.json({
      id: 'elbit', name, website_url: '  https://www.elbitsystems.com/  ',
    }));
    renderJobs('/company?name=Elbit%20Systems', true);
    expect(await screen.findByRole('link', { name: 'Company website' })).toHaveAttribute('href', 'https://www.elbitsystems.com/');
    expect(calls.some(url => url.pathname === '/api/companies/by-name/Elbit%20Systems')).toBe(true);
    await screen.findByText('Backend Engineer');
  });

  it('supports absolute HTTP websites', async () => {
    mockApi(JOBS, undefined, name => Response.json({ id: name, name, website_url: ' http://a.example/ ' }));
    renderJobs('/company?name=A', true);
    expect(await screen.findByRole('link', { name: 'Company website' })).toHaveAttribute('href', 'http://a.example/');
  });

  it.each([
    undefined, null, '', '  ', 'not a url', '/relative', '//a.example/',
    'https:a.example', 'https://', 'javascript:alert(1)', 'ftp://a.example/', 42,
  ])('hides missing or invalid website %s while loading jobs', async website_url => {
    mockApi(JOBS, undefined, name => Response.json({ id: name, name, website_url }));
    renderJobs('/company?name=A', true);
    await screen.findByText('Backend Engineer');
    expect(screen.queryByRole('link', { name: 'Company website' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Search for company website/ })).not.toBeInTheDocument();
  });

  it.each([404, 500, 'network'])('keeps jobs and search working after a metadata %s failure', async failure => {
    localStorage.setItem('techjobs_companies', JSON.stringify([
      { id: 'local-a', name: 'A', website_url: 'https://stale.example/' },
    ]));
    mockApi(JOBS, undefined, () => {
      if (failure === 'network') throw new TypeError('Failed to fetch');
      return Response.json({ error: 'Company unavailable' }, { status: Number(failure) });
    });
    renderJobs('/company?name=A', true);
    await screen.findByText('Backend Engineer');
    expect(screen.queryByRole('link', { name: 'Company website' })).not.toBeInTheDocument();
    fireEvent.change(getKeywordInput(), { target: { value: 'Backend' } });
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('search=Backend'));
    expect(await screen.findByText('Backend Engineer')).toBeInTheDocument();
  });

  it('hides the previous website during company navigation and restores it on Back', async () => {
    let resolveB!: (response: Response) => void;
    const pendingB = new Promise<Response>(resolve => { resolveB = resolve; });
    mockApi(JOBS, undefined, name => {
      if (name === 'B') return pendingB;
      if (name === 'C') return Response.json({ error: 'Company not found' }, { status: 404 });
      return Response.json({ id: name, name, website_url: 'https://a.example/' });
    });
    renderJobs('/company?name=A', true);
    expect(await screen.findByRole('link', { name: 'Company website' })).toHaveAttribute('href', 'https://a.example/');
    fireEvent.click(screen.getByRole('link', { name: 'Company B' }));
    expect(screen.queryByRole('link', { name: 'Company website' })).not.toBeInTheDocument();
    await screen.findByText('Product Designer');
    await act(async () => { resolveB(Response.json({ id: 'b', name: 'B', website_url: 'https://b.example/' })); });
    expect(await screen.findByRole('link', { name: 'Company website' })).toHaveAttribute('href', 'https://b.example/');
    fireEvent.click(screen.getByRole('button', { name: 'Back in history' }));
    expect(await screen.findByRole('link', { name: 'Company website' })).toHaveAttribute('href', 'https://a.example/');
    fireEvent.click(screen.getByRole('link', { name: 'Company C' }));
    await screen.findByText('No jobs found');
    expect(screen.queryByRole('link', { name: 'Company website' })).not.toBeInTheDocument();
  });
});
