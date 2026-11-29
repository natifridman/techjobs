import { Router, type Request, type Response } from 'express';
import { requireAuth } from './auth';
import { jobsService, JobsUnavailable } from '../jobs/service';
import { buildCompanyMatches } from '../jobs/companyMatches';
import { buildCatalog, suggestJobCorrection, suggestJobTitles, filterJobs, InvalidJobsQuery, parseJobsQuery } from '../jobs/query';
import { csvFileName, jobsToCsv } from '../jobs/exportCsv';
import { normalizeJobDescription } from '../jobs/description';

export const GUEST_PREVIEW_LIMIT = 10;
export const AUTHENTICATED_PAGE_SIZE = 20;
const router = Router();

// Cookies determine which records a response may contain. Never reuse a
// signed-in response for a guest in a browser, proxy, or CDN cache.
router.use((_req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  res.vary('Cookie');
  next();
});

function fail(error: unknown, res: Response) {
  if (error instanceof InvalidJobsQuery) return res.status(400).json({ code: 'INVALID_QUERY', error: error.message });
  if (error instanceof JobsUnavailable) return res.status(503).json({ code: 'JOBS_UNAVAILABLE', error: error.message });
  console.error('Jobs API request failed');
  return res.status(500).json({ error: 'Failed to load jobs' });
}

router.get('/suggestions', async (req, res) => {
  try {
    const q = req.query.q;
    if (typeof q !== 'string' || q.length > 80) throw new InvalidJobsQuery('Invalid suggestion query');
    const { filters } = parseJobsQuery({ ...req.query, search: q });
    if (q.trim().length < 2) return res.json({ suggestions: [] });
    const { payload } = await jobsService.getSnapshot();
    return res.json({ suggestions: suggestJobTitles(payload, filters) });
  } catch (error) { return fail(error, res); }
});

router.get('/catalog', async (_req, res) => {
  try {
    const { payload, stale } = await jobsService.getSnapshot();
    return res.json(buildCatalog(payload, stale));
  } catch (error) { return fail(error, res); }
});

router.get('/company-matches', async (req, res) => {
  try {
    const { search, category, city } = req.query;
    const { filters } = parseJobsQuery({ search, category, city });
    const { payload, stale } = await jobsService.getSnapshot();
    return res.json(buildCompanyMatches(payload, stale, filters));
  } catch (error) { return fail(error, res); }
});

router.get('/export', requireAuth, async (req, res) => {
  try {
    const { filters } = parseJobsQuery(req.query);
    const { payload } = await jobsService.getSnapshot();
    res.set('Content-Disposition', `attachment; filename="${csvFileName()}"`);
    res.type('text/csv; charset=utf-8');
    return res.send(jobsToCsv(filterJobs(payload, filters)));
  } catch (error) { return fail(error, res); }
});

router.get('/', async (req: Request, res: Response) => {
  try {
    const { filters, page } = parseJobsQuery(req.query);
    const authenticated = req.isAuthenticated() && !!req.user;
    if (!authenticated && page > 1) {
      return res.status(401).json({ code: 'AUTH_REQUIRED', error: 'Sign in to view more jobs' });
    }
    const { payload, stale } = await jobsService.getSnapshot();
    const matching = filterJobs(payload, filters);
    const correction = !matching.length && filters.search ? suggestJobCorrection(payload, filters) : undefined;
    const pageSize = authenticated ? AUTHENTICATED_PAGE_SIZE : GUEST_PREVIEW_LIMIT;
    const start = (page - 1) * pageSize;
    const jobs = matching.slice(start, start + pageSize).map(job => {
      const description = normalizeJobDescription(job.description);
      return { ...job, hasDescription: description !== null, description: authenticated ? description : null };
    });
    return res.json({
      jobs, total: matching.length, page, pageSize,
      access: authenticated ? 'authenticated' : 'guest',
      previewLimit: authenticated ? null : GUEST_PREVIEW_LIMIT,
      requiresAuth: !authenticated && matching.length > GUEST_PREVIEW_LIMIT,
      updatedAt: payload.updatedAt, stale, correction,
    });
  } catch (error) { return fail(error, res); }
});

export default router;
