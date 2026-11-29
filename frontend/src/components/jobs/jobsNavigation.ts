import type { JobIdentity } from './jobsData';

const DESCRIPTION_RETURN_PREFIX = '#job-description=';

export function jobsContinuationUrl(): string {
  const url = new URL(window.location.href);
  url.hash = 'continue-jobs';
  return url.toString();
}

export function readJobDescriptionReturn(hash: string) {
  if (!hash.startsWith(DESCRIPTION_RETURN_PREFIX)) return null;
  const values = new URLSearchParams(hash.slice(1));
  const url = values.get('job-description');
  const title = values.get('title');
  const company = values.get('company');
  const anchor = values.get('anchor') ?? '';
  return {
    job: url && title !== null && company !== null ? { url, title, company } : null,
    originalHash: anchor.startsWith('#') && !anchor.startsWith(DESCRIPTION_RETURN_PREFIX) ? anchor : '',
  };
}

export function jobDescriptionContinuationUrl(
  { pathname, search, hash }: { pathname: string; search: string; hash: string },
  { url: jobUrl, title, company }: JobIdentity,
): string {
  const url = new URL(window.location.origin);
  url.pathname = pathname;
  url.search = search;
  const intent = new URLSearchParams({ 'job-description': jobUrl, title, company });
  const originalHash = readJobDescriptionReturn(hash)?.originalHash ?? hash;
  if (originalHash) intent.set('anchor', originalHash);
  url.hash = intent.toString();
  return url.href;
}
