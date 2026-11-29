import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useEffect } from 'react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AuthErrorToast from '@/components/AuthErrorToast';
import JobResults from '@/components/jobs/JobResults';
import { parseJobsPayload } from '@/components/jobs/jobsData';
import { jobDescriptionContinuationUrl, readJobDescriptionReturn } from '@/components/jobs/jobsNavigation';
import { useJobDescriptionReturn } from '@/components/jobs/useJobDescriptionReturn';
import { useJobsFilters } from '@/hooks/useJobsFilters';

vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));
vi.mock('posthog-js/react', () => ({ usePostHog: () => ({ capture: vi.fn() }) }));
vi.mock('@/hooks/useJobActions', () => ({
  useJobActions: () => ({
    saveJob: vi.fn(), markApplied: vi.fn(), isSaving: () => false, isUpdating: () => false,
    isSaved: () => false, isApplied: () => false,
  }),
}));

const JOB_URL = 'https://careers.example/מפתחת?team=data&role=1#overview';
const OTHER_URL = 'https://careers.example/other';
const selected = {
  url: JOB_URL, title: 'Selected Backend Role', company: 'Example', hasDescription: true, description: 'Build reliable backends.',
};
const other = { url: OTHER_URL, title: 'Other Role', company: 'Example', hasDescription: true, description: 'Lead a frontend team.' };
const login = vi.fn();
const open = vi.fn();
const guest = { isAuthenticated: false, isLoading: false, isUnavailable: false, login, user: null };
const member = {
  ...guest,
  isAuthenticated: true,
  user: { id: 'member', email: 'member@example.test', name: 'Member', picture: '' },
};

function Probe({
  jobs = [selected, other],
  access,
  isLoading = false,
  auth = guest,
}: Partial<Parameters<typeof useJobDescriptionReturn>[0]>) {
  const location = useLocation();
  const navigate = useNavigate();
  const { openJobIndex, onSignIn } = useJobDescriptionReturn({ jobs, access, isLoading, auth });
  useEffect(() => {
    if (openJobIndex >= 0) open(openJobIndex);
  }, [openJobIndex]);
  return (
    <>
      <button onClick={() => onSignIn(selected)}>Read description</button>
      <button onClick={() => navigate({ search: '?search=frontend', hash: location.hash })}>Change filters</button>
      <button onClick={() => navigate(-1)}>Back</button>
      <LocationProbe />
    </>
  );
}

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{location.pathname}{location.search}{location.hash}</output>;
}

function JobsCanonicalization() {
  useJobsFilters();
  return null;
}

function callback(path: string, { failed = false } = {}) {
  const destination = new URL(path, window.location.origin);
  const redirect = new URL(jobDescriptionContinuationUrl(destination, selected));
  if (failed) redirect.searchParams.set('authError', '1');
  return `${redirect.pathname}${redirect.search}${redirect.hash}`;
}

function renderReturn(route: string, initial: Parameters<typeof Probe>[0]) {
  const tree = (props: Parameters<typeof Probe>[0]) => (
    <MemoryRouter initialEntries={[route]}>
      <AuthErrorToast />
      <Probe {...props} />
    </MemoryRouter>
  );
  const { rerender } = render(tree(initial));
  return (props: Parameters<typeof Probe>[0]) => rerender(tree(props));
}

describe('job description sign-in return', () => {
  beforeEach(() => vi.clearAllMocks());

  it.each([
    '/#featured', '/jobs?search=back+end&category=software', '/company?name=Example&sort=recent',
  ])('keeps the same frontend page and query when signing in from %s', route => {
    renderReturn(route, { access: 'guest' });
    fireEvent.click(screen.getByRole('button', { name: 'Read description' }));
    const redirect = new URL(login.mock.calls[0][0]);
    const original = new URL(route, window.location.origin);
    expect(redirect.origin).toBe(original.origin);
    expect(redirect.pathname).toBe(original.pathname);
    expect(redirect.search).toBe(original.search);
    expect(readJobDescriptionReturn(redirect.hash)).toEqual({
      job: { url: JOB_URL, title: selected.title, company: selected.company }, originalHash: original.hash,
    });
  });

  it('waits for authenticated results, chooses the exact job and restores the original anchor', () => {
    const route = '/jobs?search=back+end&category=software#continue-jobs';
    const update = renderReturn(callback(route), { isLoading: true, auth: { ...guest, isLoading: true } });
    expect(open).not.toHaveBeenCalled();
    update({ isLoading: true, auth: member });
    expect(open).not.toHaveBeenCalled();
    update({ access: 'authenticated', auth: member, jobs: [other, selected] });
    expect(open).toHaveBeenCalledExactlyOnceWith(1);
    expect(screen.getByTestId('location')).toHaveTextContent(route);
    update({ access: 'guest' });
    update({ access: 'authenticated', auth: member });
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('clears the return when the server still reports guest access', () => {
    const route = '/company?name=Example';
    const update = renderReturn(callback(route), { access: 'guest', auth: member });
    expect(screen.getByTestId('location')).toHaveTextContent(route);
    update({ access: 'authenticated', auth: member });
    expect(open).not.toHaveBeenCalled();
  });

  it.each([[other], [other, { ...selected, description: null }]])('clears the return when the description is no longer available', (...jobs) => {
    const route = '/#featured';
    const update = renderReturn(callback(route), { access: 'authenticated', auth: member, jobs });
    expect(screen.getByTestId('location')).toHaveTextContent(route);
    update({ access: 'authenticated', auth: member });
    expect(open).not.toHaveBeenCalled();
  });

  it('clears a cancelled return even if another sign-in made the current session authenticated', () => {
    const route = '/jobs?search=backend&category=software#continue-jobs';
    render(
      <MemoryRouter initialEntries={[callback(route, { failed: true })]}>
        <AuthErrorToast />
        <JobsCanonicalization />
        <Probe access="authenticated" auth={member} />
      </MemoryRouter>,
    );
    expect(open).not.toHaveBeenCalled();
    expect(screen.getByTestId('location')).toHaveTextContent(route);
  });

  it('discards a pending return after changing filters, including after going Back', () => {
    const update = renderReturn(callback('/jobs?search=backend'), { isLoading: true, auth: member });
    fireEvent.click(screen.getByRole('button', { name: 'Change filters' }));
    expect(screen.getByTestId('location')).toHaveTextContent('/jobs?search=frontend');
    update({ access: 'authenticated', auth: member });
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByTestId('location')).toHaveTextContent('/jobs?search=backend');
    expect(screen.getByTestId('location').textContent).not.toContain('job-description');
    expect(open).not.toHaveBeenCalled();
  });

  it('treats edited fragment values as selectors and anchors only', () => {
    const route = '/jobs?search=backend#job-description=javascript%3Aalert%281%29&title=Backend&company=Example&anchor=%2F%2Felsewhere.example';
    renderReturn(route, { access: 'authenticated', auth: member });
    expect(open).not.toHaveBeenCalled();
    expect(screen.getByTestId('location').textContent).toBe('/jobs?search=backend');
  });

  it('opens and focuses the selected card when two jobs share an apply URL, then restores the preview anchor', () => {
    const route = '/jobs?search=backend#continue-jobs';
    const jobs = parseJobsPayload({ jobs: [
      { ...other, url: JOB_URL, job_category: 'software' },
      { ...selected, job_category: 'software' },
      ...Array.from({ length: 9 }, (_, index) => ({
        ...other, url: `${OTHER_URL}/${index}`, title: `Other Role ${index}`, job_category: 'software',
      })),
    ] }).jobs;
    const renderResults = (entry: string, auth: typeof member | typeof guest) => {
      const visibleJobs = auth.isAuthenticated ? jobs : jobs.slice(0, 10).map(job => ({ ...job, description: null }));
      return render(
        <MemoryRouter initialEntries={[entry]}>
          <JobResults
            auth={{ ...auth, isPending: false, isFetching: false, logout: vi.fn() }}
            data={{ jobs: visibleJobs, total: visibleJobs.length, page: 1, pageSize: 30,
              access: auth.isAuthenticated ? 'authenticated' : 'guest',
              previewLimit: auth.isAuthenticated ? null : 10, requiresAuth: false, updatedAt: '', stale: false }}
            isLoading={false} isError={false} refetch={vi.fn()} page={1} setPage={vi.fn()}
          />
          <LocationProbe />
        </MemoryRouter>,
      );
    };
    const guestView = renderResults(route, guest);
    const selectedGuestCard = within(screen.getByRole('article', { name: 'Selected Backend Role at Example' }));
    fireEvent.click(selectedGuestCard.getByRole('button', { name: 'Sign in to read the job description' }));
    const redirect = new URL(login.mock.calls[0][0]);
    guestView.unmount();

    const scroll = vi.fn();
    const originalScroll = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollIntoView');
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: scroll });
    vi.useFakeTimers();
    try {
      renderResults(`${redirect.pathname}${redirect.search}${redirect.hash}`, member);
      act(() => vi.advanceTimersByTime(100));
      const result = within(screen.getByRole('article', { name: 'Selected Backend Role at Example' }));
      const toggle = result.getByRole('button', { name: 'Hide description' });
      expect(result.getByText(selected.description)).toBeVisible();
      const otherResult = within(screen.getByRole('article', { name: 'Other Role at Example' }));
      expect(otherResult.getByRole('button', { name: 'Read description' })).toHaveAttribute('aria-expanded', 'false');
      expect(toggle).toHaveFocus();
      expect(scroll.mock.contexts).toEqual([toggle]);
      expect(screen.getByTestId('location').textContent).toBe(route);
    } finally {
      vi.useRealTimers();
      if (originalScroll) Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', originalScroll);
      else Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
    }
  });
});
