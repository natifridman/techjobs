import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import JobCard from '@/components/jobs/JobCard';
import type { Job } from '@/components/jobs/jobsData';

vi.mock('posthog-js/react', () => ({ usePostHog: () => ({ capture: vi.fn() }) }));

const base = {
  company: 'Acme', title: 'Backend Engineer', location: null, url: 'https://x/1', city: 'Tel Aviv', department: null, description: null, hasDescription: false,
  employmentType: null, workModel: null, seniority: null, technologies: [], postedAt: null, firstSeenAt: null, closedAt: null,
  refreshState: null, region: null, cities: ['Tel Aviv'], regions: [], cityHe: null, job_category: 'software', updated: null,
} as Job;
const est = { basis: 'role_and_level', role: 'Software - Backend', level: 'Senior', p25: 39000, median: 42000, p75: 46000, currency: 'ILS', period: 'month', gross: true, source: 'Test survey', dataDate: '2026-11-30' } as const;
const props = { descriptionReaderId: null, onDescriptionSignIn: vi.fn(), onSave: vi.fn(), isSaved: false, onApply: vi.fn(), isApplied: false, isSaving: false, isUpdating: false };
const view = (job: Job) => render(<MemoryRouter><JobCard job={job} {...props} /></MemoryRouter>);

describe('JobCard salary block', () => {
  it('shows range, label, source and data date for an exact level band', () => {
    view({ ...base, salaryEstimate: est });
    const box = screen.getByTestId('salary-estimate');
    expect(box.textContent).toContain('Estimated salary range (survey-based)');
    expect(box.textContent).toContain('₪39,000 to ₪46,000 per month, gross');
    expect(box.textContent).toContain('median ₪42,000');
    expect(box.textContent).toContain('this role and level');
    expect(box.textContent).toContain('Source: Test survey, data as of 2026-11-30');
  });
  it('says all levels for a role-wide band', () => {
    view({ ...base, salaryEstimate: { ...est, basis: 'role_all_levels', level: null } });
    expect(screen.getByTestId('salary-estimate').textContent).toContain('all levels');
  });
  it('renders nothing without an estimate', () => {
    view(base);
    expect(screen.queryByTestId('salary-estimate')).toBeNull();
  });
  it('labels the rough family tier as low confidence with its spread', () => {
    view({ ...base, salaryEstimate: { ...est, basis: 'family_rough', family: 'Data', rolesUsed: 3, spreadLow: 40000, spreadHigh: 48000, level: null } });
    const box = screen.getByTestId('salary-rough');
    expect(box.textContent).toContain('Rough estimate, low confidence');
    expect(box.textContent).toContain('₪40,000 to ₪48,000');
    expect(screen.queryByTestId('salary-estimate')).toBeNull();
  });
  it('shows an employer-posted range separately, with its currency and period', () => {
    view({ ...base, postedSalary: { min: 190000, max: 240000, currency: 'USD', period: 'year', evidence: 'x' } });
    const box = screen.getByTestId('posted-salary');
    expect(box.textContent).toContain('Salary posted by the employer');
    expect(box.textContent).toContain('$190,000 to $240,000 per year');
    expect(screen.queryByTestId('salary-estimate')).toBeNull();
  });
  it('hides the period when the description does not state one', () => {
    view({ ...base, postedSalary: { min: 110000, max: 140000, currency: 'USD', period: 'unspecified', evidence: '' } });
    expect(screen.getByTestId('posted-salary').textContent).not.toContain('per ');
  });
});
