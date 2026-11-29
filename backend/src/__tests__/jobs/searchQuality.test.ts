import { filterJobs, parseJobsQuery } from '../../jobs/query';
import { judgedPayload, judgments } from './searchJudgments';

describe('first ten results on judged queries', () => {
  it.each(judgments)('$search', ({ search, relevant, strong }) => {
    const matches = filterJobs(judgedPayload, parseJobsQuery({ search }).filters);
    const top = matches.slice(0, 10).map(job => new URL(job.url).pathname.slice(1));
    expect([...top].sort()).toEqual([...relevant].sort());
    expect(strong).toContain(top[0]);
  });
});
