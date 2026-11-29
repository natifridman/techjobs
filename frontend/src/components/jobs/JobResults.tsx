import { useEffect, useRef } from 'react';
import { usePostHog } from 'posthog-js/react';
import { useLocation } from 'react-router-dom';
import { Briefcase, ChevronLeft, ChevronRight } from 'lucide-react';
import type { JobsResponse } from '@/api/jobs';
import type { useAuth } from '@/hooks/useAuth';
import { useJobActions } from '@/hooks/useJobActions';
import { Button } from '@/components/ui/button';
import JobCard from './JobCard';
import JobsLoader from './JobsLoader';
import PreviewGate from './PreviewGate';
import { jobIdentityKey } from './jobsData';
import { useJobDescriptionReturn } from './useJobDescriptionReturn';

interface JobResultsProps {
  auth: ReturnType<typeof useAuth>;
  data?: JobsResponse;
  isLoading: boolean;
  isError: boolean;
  refetch: () => unknown;
  page: number;
  setPage: (page: number) => void;
  keyword?: string;
  onKeywordChange?: (keyword: string) => void;
}

export default function JobResults({ auth, data, isLoading, isError, refetch, page, setPage, keyword, onKeywordChange }: JobResultsProps) {
  const actions = useJobActions();
  const posthog = usePostHog();
  const continued = useRef(false);
  const scrollBehavior = (): ScrollBehavior => window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
  const location = useLocation();
  const guest = data?.access === 'guest';
  const jobs = guest ? data.jobs.slice(0, data.previewLimit ?? 10) : data?.jobs ?? [];
  const { descriptionReaderId, openJobIndex, onSignIn } = useJobDescriptionReturn({
    auth, jobs, access: data?.access, isLoading: isLoading || (isError && jobs.length === 0),
  });
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const showGate = guest && data.total > (data.previewLimit ?? 10);
  const correction = data?.total === 0 ? data.correction : undefined;

  useEffect(() => {
    if (data && !guest && page > totalPages) setPage(totalPages);
  }, [data, guest, page, totalPages, setPage]);

  useEffect(() => {
    if (openJobIndex >= 0) {
      continued.current = true;
      return;
    }
    if (data?.access !== 'authenticated' || location.hash !== '#continue-jobs' || isLoading || continued.current) return;
    const timer = setTimeout(() => {
      document.getElementById('continue-jobs')?.scrollIntoView?.({ block: 'start', behavior: scrollBehavior() });
      posthog.capture('jobs_preview_continued', { matching_jobs: data.total });
      continued.current = true;
    }, 50);
    return () => clearTimeout(timer);
  }, [data, location.hash, isLoading, openJobIndex, posthog]);

  const changePage = (next: number) => { setPage(next); window.scrollTo({ top: 0, behavior: scrollBehavior() }); };
  const visiblePages = [...new Set([1, page - 1, page, page + 1, totalPages])]
    .filter(value => value >= 1 && value <= totalPages).sort((a, b) => a - b);
  return <div aria-busy={isLoading}>
    {(data?.stale || (isError && jobs.length > 0)) && <div role="status" className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning-border bg-warning-bg px-4 py-3 text-sm text-warning"><span>Showing the last available jobs. The latest refresh is delayed.</span><button type="button" onClick={() => refetch()} className="min-h-8 underline">Retry</button></div>}
    {isLoading ? <JobsLoader /> : isError && jobs.length === 0 ? <div role="alert" className="rounded-xl border border-warm-200 bg-surface px-5 py-14 text-center"><Briefcase className="mx-auto mb-3 h-9 w-9 text-warm-300" aria-hidden="true" /><h2 className="text-lg font-semibold text-warm-800">Jobs could not be loaded</h2><p className="mt-2 mb-5 text-sm text-warm-500">Check your connection and try again.</p><Button onClick={() => refetch()}>Retry</Button></div>
      : jobs.length === 0 ? <div className="rounded-xl border border-dashed border-warm-200 bg-surface px-5 py-14 text-center">
        <Briefcase className="mx-auto mb-3 h-9 w-9 text-warm-300" aria-hidden="true" />
        <h2 className="text-lg font-semibold text-warm-800">No jobs found</h2>
        <p className="mt-2 text-sm text-warm-500">{keyword ? 'Try a different keyword or adjust your filters.' : 'Try adjusting your filters.'}</p>
        {keyword && onKeywordChange && <div className="mt-2 flex flex-wrap justify-center gap-x-2">
          {correction && <Button variant="link" onClick={() => onKeywordChange(correction)} className="text-iris-700"><span>Did you mean <bdi>{correction}</bdi>?</span></Button>}
          <Button variant="link" onClick={() => onKeywordChange('')} className="text-iris-700">Clear keyword</Button>
        </div>}
      </div>
        : <>
          <div className="space-y-3">
            {jobs.map((job, index) => (
              <div key={`${jobIdentityKey(job)}-${index}`} id={index === 10 ? 'continue-jobs' : undefined} className="scroll-mt-52">
                <JobCard
                  job={job}
                  descriptionReaderId={descriptionReaderId}
                  shouldOpenDescription={index === openJobIndex}
                  onDescriptionSignIn={onSignIn}
                  onSave={actions.saveJob}
                  isSaved={actions.isSaved(job)}
                  onApply={actions.markApplied}
                  isApplied={actions.isApplied(job)}
                  isSaving={actions.isSaving(job)}
                  isUpdating={actions.isUpdating(job)}
                />
              </div>
            ))}
            {showGate && <PreviewGate total={data.total} />}
          </div>
          {!guest && totalPages > 1 && <nav aria-label="Job results pages" className="mt-6 flex flex-wrap items-center justify-center gap-2"><Button variant="outline" size="sm" onClick={() => changePage(page - 1)} disabled={page <= 1} aria-label="Previous page"><ChevronLeft className="h-4 w-4" /></Button>{visiblePages.map((number, index) => <span className="flex items-center gap-2" key={number}>{index > 0 && number - visiblePages[index - 1] > 1 && <span className="text-warm-400">…</span>}<Button size="sm" variant={page === number ? 'default' : 'outline'} aria-label={`Page ${number}`} aria-current={page === number ? 'page' : undefined} onClick={() => changePage(number)}>{number}</Button></span>)}<Button variant="outline" size="sm" onClick={() => changePage(page + 1)} disabled={page >= totalPages} aria-label="Next page"><ChevronRight className="h-4 w-4" /></Button></nav>}
        </>}
  </div>;
}
