import { useCallback, useEffect, useMemo, useState, type SetStateAction } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { jobsQueryParams, type JobsCatalog } from '@/api/jobs';
import { citiesInArea, selectedCities } from '@/components/jobs/geography';
import { EMPTY_FILTERS, filtersToQuery, readJobsFilters, type Filters } from '@/components/jobs/filters';

/** The URL owns committed filters; the text field alone waits 250ms before committing. */
export function useJobsFilters(catalog?: JobsCatalog, allowPagination = true, companyParam: 'company' | 'name' = 'company') {
  const location = useLocation();
  const navigate = useNavigate();
  const navigationType = useNavigationType();
  const parsed = useMemo(() => {
    const params = new URLSearchParams(location.search);
    const cities = catalog?.facets.cities;
    const result = readJobsFilters(params, catalog);
    if (companyParam === 'name') result.company = params.get('name')?.trim() || '';
    // Migrate legacy area URLs into explicit city selections once the catalog is ready.
    if (cities && result.filters.cities.length === 0 && result.filters.regions.length && result.filters.regions.every(area => citiesInArea(area, cities).length > 0)) {
      result.filters = { ...result.filters, cities: selectedCities(result.filters, cities).sort(), regions: [] };
    }
    return result;
  }, [location.search, catalog, companyParam]);
  const { filters, company } = parsed;
  const page = allowPagination ? parsed.page : 1;
  const [input, setInput] = useState({ key: location.key, company, value: filters.search, pendingSearch: null as string | null });
  // Keep whitespace through our own commit; history navigation restores URL text.
  const keepDraft = input.key === location.key || (navigationType !== 'POP' && input.company === company && input.pendingSearch === filters.search);
  const searchQuery = keepDraft ? input.value : filters.search;
  if (input.key !== location.key) setInput({ key: location.key, company, value: searchQuery, pendingSearch: null });
  const setSearchQuery = (value: string) => setInput({ key: location.key, company, value, pendingSearch: null });

  const serialize = useCallback((next: Filters, nextPage: number, nextCompany: string) => {
    const params = jobsQueryParams(filtersToQuery(next, nextPage, companyParam === 'company' ? nextCompany : ''));
    if (companyParam === 'name' && nextCompany) return new URLSearchParams([['name', nextCompany], ...params]).toString();
    return params.toString();
  }, [companyParam]);
  const write = useCallback((next: Filters, nextPage = 1, nextCompany = company, replace = false) => {
    const search = serialize(next, nextPage, nextCompany);
    navigate({ pathname: location.pathname, search: search ? `?${search}` : '', hash: location.hash }, { replace, state: location.state });
  }, [company, location.pathname, location.hash, location.state, navigate, serialize]);

  const commit = (next: Filters, nextPage = 1, nextCompany = company) => {
    setInput({ key: location.key, company: nextCompany, value: next.search, pendingSearch: next.search.trim() });
    write(next, nextPage, nextCompany);
  };

  // A history navigation changes the key, immediately restoring the URL's text.
  useEffect(() => {
    if (searchQuery.trim() === filters.search) return;
    const timer = setTimeout(() => {
      setInput({ key: location.key, company, value: searchQuery, pendingSearch: searchQuery.trim() });
      write({ ...filters, search: searchQuery });
    }, 250);
    return () => clearTimeout(timer);
  }, [searchQuery, filters, company, write, location.key]);

  useEffect(() => {
    const current = new URLSearchParams(location.search);
    if (current.has('authError')) return; // The sign-in error handler owns this callback URL.
    const canonical = serialize(filters, page, company);
    if (canonical !== current.toString()) write(filters, page, company, true);
  }, [filters, page, company, location.search, serialize, write]);

  const setFilters = (update: SetStateAction<Filters>) => {
    const next = typeof update === 'function' ? update({ ...filters, search: searchQuery }) : update;
    commit(next);
  };

  return {
    filters, setFilters, searchQuery, setSearchQuery, page, company,
    commitSearch: (search: string) => commit({ ...filters, search }),
    setCompany: (next: string) => commit({ ...filters, search: searchQuery }, 1, next),
    clearAll: () => commit({ ...EMPTY_FILTERS, sort: filters.sort }, 1, ''),
    setPage: (next: number) => {
      if (searchQuery.trim() !== filters.search) commit({ ...filters, search: searchQuery });
      else write(filters, next);
    },
    query: filtersToQuery(filters, page, company),
  };
}
