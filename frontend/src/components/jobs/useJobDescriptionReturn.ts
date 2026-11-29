import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import type { JobsResponse } from '@/api/jobs';
import type { useAuth } from '@/hooks/useAuth';
import type { Job, JobIdentity } from './jobsData';
import { jobDescriptionContinuationUrl, readJobDescriptionReturn } from './jobsNavigation';

interface JobDescriptionReturnOptions {
  jobs: readonly (JobIdentity & Pick<Job, 'hasDescription' | 'description'>)[];
  access: JobsResponse['access'] | undefined;
  isLoading: boolean;
  auth: Pick<ReturnType<typeof useAuth>, 'isAuthenticated' | 'isLoading' | 'isUnavailable' | 'login' | 'user'>;
}

export function useJobDescriptionReturn({ jobs, access, isLoading, auth }: JobDescriptionReturnOptions) {
  const location = useLocation();
  const navigate = useNavigate();
  const intent = readJobDescriptionReturn(location.hash);
  // OAuth loads a fresh page. Any intervening client navigation supersedes that return.
  const [returnKey, setReturnKey] = useState(intent ? location.key : null);
  const isReturnEntry = returnKey === location.key;
  if (returnKey !== null && !isReturnEntry) setReturnKey(null);

  const authReady = !auth.isLoading && !auth.isUnavailable;
  const descriptionReaderId = access === 'authenticated' && authReady && auth.isAuthenticated
    ? auth.user?.id ?? null
    : null;
  const awaitingReturn = !authReady || (auth.isAuthenticated && (isLoading || access === undefined));
  const failed = new URLSearchParams(location.search).has('authError');
  const selected = intent?.job;
  const openJobIndex = isReturnEntry && !failed && !awaitingReturn && descriptionReaderId && selected
    ? jobs.findIndex(job => job.url === selected.url && job.title === selected.title && job.company === selected.company
      && job.hasDescription && job.description)
    : -1;

  const originalHash = intent?.originalHash;
  const hasSelection = !!selected;
  useEffect(() => {
    // AuthErrorToast clears the failed callback and restores the anchor together.
    if (originalHash === undefined || failed || (hasSelection && isReturnEntry && awaitingReturn)) return;
    navigate({ pathname: location.pathname, search: location.search, hash: originalHash }, {
      replace: true,
      preventScrollReset: true,
      state: location.state,
    });
  }, [awaitingReturn, failed, hasSelection, isReturnEntry, location.pathname, location.search, location.state, navigate, originalHash]);

  const onSignIn = (job: JobIdentity) => auth.login(jobDescriptionContinuationUrl(location, job));
  return { descriptionReaderId, openJobIndex, onSignIn };
}
