import type { JobsPayload } from './domain';
import { filterJobs, type JobsFilters } from './query';

export function buildCompanyMatches(payload: JobsPayload, stale: boolean, filters: JobsFilters) {
  const groups = new Map<string, { jobCount: number; locations: Set<string>; jobCategories: Set<string> }>();
  for (const job of filterJobs(payload, { ...filters, showClosed: false, sort: 'recent' })) {
    const name = job.company.trim();
    if (!name) continue;
    let company = groups.get(name);
    if (!company) {
      company = { jobCount: 0, locations: new Set(), jobCategories: new Set() };
      groups.set(name, company);
    }
    company.jobCount++;
    company.jobCategories.add(job.job_category);
    for (const city of job.cities.length ? job.cities : job.city ? [job.city] : []) {
      company.locations.add(city);
    }
  }

  const companies = [...groups].map(([name, company]) => ({
    name,
    jobCount: company.jobCount,
    locations: [...company.locations].sort((a, b) =>
      (payload.cityLabels?.[a] || a).localeCompare(payload.cityLabels?.[b] || b),
    ),
    jobCategories: [...company.jobCategories].sort(),
  })).sort((a, b) => b.jobCount - a.jobCount || a.name.localeCompare(b.name));

  return { companies, updatedAt: payload.updatedAt, stale };
}
