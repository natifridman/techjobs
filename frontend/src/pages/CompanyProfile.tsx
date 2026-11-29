import { useQuery } from '@tanstack/react-query';
import { Link, useLocation } from 'react-router-dom';
import { ArrowLeft, MapPin, Globe } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { CATEGORY_LABELS } from '@/components/jobs/jobsData';
import JobResults from '@/components/jobs/JobResults';
import JobSearchInput from '@/components/jobs/JobSearchInput';
import CompanyLogo from '@/components/CompanyLogo';
import { useJobs, useJobsCatalog } from '@/hooks/useJobs';
import { useJobsFilters } from '@/hooks/useJobsFilters';
import { useAuth } from '@/hooks/useAuth';
import { createPageUrl } from '@/utils';
import { locationLabel } from '@/lib/locations';
import { jobsContinuationUrl } from '@/components/jobs/jobsNavigation';
import { companiesApi } from '@/api/storage';

function companyWebsiteUrl(value: unknown): string | null {
  if (typeof value !== 'string' || !/^https?:\/\//i.test(value.trim())) return null;
  try {
    return new URL(value.trim()).href;
  } catch {
    return null;
  }
}

export default function CompanyProfile() {
  const location = useLocation();
  const auth = useAuth();
  const catalog = useJobsCatalog();
  const state = useJobsFilters(catalog.data, auth.isLoading || auth.isAuthenticated, 'name');
  const name = state.company;
  const directory = location.state?.directoryUrl;
  const directoryUrl =
    typeof directory === 'string' && (directory === '/companies' || directory.startsWith('/companies?'))
      ? directory
      : '/companies';
  const company = catalog.data?.companies.find((item) => item.name === name);
  const metadata = useQuery({
    queryKey: ['company', name],
    queryFn: async () => (await companiesApi.get(name, { localFallback: false })) ?? null,
    enabled: Boolean(name),
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
  const websiteUrl = companyWebsiteUrl(metadata.isError ? null : metadata.data?.website_url)
    || companyWebsiteUrl(company?.websiteUrl);
  const waitingForCities = state.filters.cities.length > 0 && catalog.isLoading;
  const jobs = useJobs(state.query, Boolean(name) && !waitingForCities);
  const isLoadingJobs = waitingForCities || jobs.isLoading;
  const cityLabels = catalog.data?.cityLabels || {};
  if (!name)
    return (
      <div className="min-h-[60vh] bg-warm-50 px-4 py-20 text-center">
        <h1 className="mb-5 text-xl font-semibold text-warm-900">Company not found</h1>
        <Button asChild>
          <Link to={createPageUrl('Companies')}>Back to companies</Link>
        </Button>
      </div>
    );
  return (
    <div className="min-h-screen bg-warm-50">
      <header className="border-b border-warm-200 bg-surface">
        <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
          <Link
            to={directoryUrl}
            className="mb-5 inline-flex min-h-8 items-center gap-2 text-sm text-warm-500 hover:text-iris-700"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            All companies
          </Link>
          <div className="flex flex-wrap items-start justify-between gap-5">
            <div className="flex min-w-0 flex-1 items-start gap-4">
              <CompanyLogo
                name={name}
                className="h-14 w-14 shrink-0 border border-warm-200"
                textSize="text-xl"
              />
              <div className="min-w-0">
                <h1 className="break-words text-2xl font-bold text-warm-900 sm:text-3xl" dir="auto">
                  {name}
                </h1>
                <p className="mt-1 text-sm text-warm-500">
                  {catalog.isLoading
                    ? 'Loading company…'
                    : company
                      ? `${company.jobCount.toLocaleString()} open positions`
                      : 'Explore opportunities with this team'}
                </p>
                {company && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {company.jobCategories.slice(0, 5).map((category) => (
                      <Link
                        key={category}
                        to={`/jobs?company=${encodeURIComponent(name)}&category=${encodeURIComponent(category)}`}
                        className="inline-flex min-h-9 items-center rounded-md bg-iris-50 px-2 py-1 text-xs text-iris-700 hover:underline"
                      >
                        {CATEGORY_LABELS[category] || category.replace(/-/g, ' ')}
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            </div>
            {websiteUrl && (
              <Button asChild variant="outline" size="sm" className="gap-2">
                <a href={websiteUrl} target="_blank" rel="noopener noreferrer">
                  <Globe className="h-4 w-4" aria-hidden="true" />
                  Company website
                </a>
              </Button>
            )}
          </div>
          {!!company?.locations.length && (
            <p className="mt-4 flex items-start gap-2 text-sm text-warm-500">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="flex flex-wrap gap-x-3 gap-y-1">
                {company.locations.map((city) => (
                  <bdi key={city}>{locationLabel(city, cityLabels)}</bdi>
                ))}
              </span>
            </p>
          )}
        </div>
      </header>
      <section aria-label="Company jobs" className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        <div className="mb-5 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-lg font-semibold text-warm-900">Open positions</h2>
            <p role="status" className="mt-1 text-xs text-warm-500">
              {isLoadingJobs
                ? 'Loading jobs…'
                : `Showing ${jobs.data?.jobs.length || 0} of ${(jobs.data?.total || 0).toLocaleString()} matching jobs`}
            </p>
          </div>
          <div className="relative w-full sm:w-80">
            <JobSearchInput
              id="company-jobs-search"
              value={state.searchQuery}
              onChange={state.setSearchQuery}
              placeholder="Search this company's jobs"
              label="Search this company's jobs"
              className="h-11 bg-surface"
              scope={state.query}
            />
          </div>
        </div>
        {jobs.data?.access === 'guest' && jobs.data.requiresAuth && (
          <p className="mb-4 text-sm text-muted">
            Showing the first {jobs.data.jobs.length} matching jobs.{' '}
            <button
              type="button"
              onClick={() => auth.login(jobsContinuationUrl())}
              className="min-h-9 font-medium text-primary underline"
            >
              Sign in to see all {jobs.data.total.toLocaleString()} matches
            </button>
          </p>
        )}
        {catalog.isSuccess && !company && (
          <div
            role="status"
            className="mb-5 rounded-xl border border-border bg-surface p-5 text-sm text-muted"
          >
            No current openings were found for this company.{' '}
            <Link to={directoryUrl} className="font-medium text-primary underline">
              Explore hiring companies
            </Link>
          </div>
        )}
        {catalog.isError && (
          <div
            role="status"
            className="mb-4 flex items-center justify-between rounded-lg bg-warning-bg px-4 py-3 text-sm text-warning"
          >
            <span>Company details could not be refreshed.</span>
            <button type="button" onClick={() => catalog.refetch()} className="underline">
              Retry
            </button>
          </div>
        )}
        <JobResults
          auth={jobs.auth}
          data={jobs.data}
          isLoading={isLoadingJobs}
          isError={jobs.isError}
          refetch={jobs.refetch}
          page={state.page}
          setPage={state.setPage}
          keyword={state.filters.search}
          onKeywordChange={state.commitSearch}
        />
      </section>
    </div>
  );
}
