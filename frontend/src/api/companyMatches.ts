import { checkedFetch, jobsQueryParams, type CatalogCompany, type JobsQuery } from './jobs';

type CompanyMatchesQuery = Pick<JobsQuery, 'search' | 'category' | 'city'>;

interface CompanyMatches {
  companies: Pick<CatalogCompany, 'name' | 'jobCount' | 'locations' | 'jobCategories'>[];
  updatedAt: string;
  stale: boolean;
}

export function companyMatchesParams(query: CompanyMatchesQuery): URLSearchParams {
  const { search, category, city } = query;
  return jobsQueryParams({ search, category, city });
}

export async function fetchCompanyMatches(params: URLSearchParams, signal?: AbortSignal): Promise<CompanyMatches> {
  const response = await checkedFetch(`/jobs/company-matches?${params}`, signal);
  const data = await response.json();
  if (!Array.isArray(data?.companies) || typeof data.updatedAt !== 'string' || typeof data.stale !== 'boolean') {
    throw new Error('Incompatible company matches response');
  }
  return data;
}
