import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import JobCard from '@/components/jobs/JobCard';
import { parseJobsPayload } from '@/components/jobs/jobsData';

const english = 'Build reliable APIs.\nKeep services available.';
const hebrew = 'דרישות התפקיד\nניסיון עם Node.js';
const markup = '<img src=x onerror=alert(1)>';
const [job] = parseJobsPayload({
  jobs: [{
    company: 'Acme', title: 'Engineer', url: 'https://example.com/job', job_category: 'software',
    hasDescription: true, description: `${english}\n\n${hebrew}\n\n${markup}`,
    technologies: ['React', 'Node.js', 'Postgres', 'TypeScript'],
  }],
}).jobs;
const card = { job, descriptionReaderId: 'account-a', isSaved: false, onSave: () => {}, onDescriptionSignIn: () => {} };

describe('job descriptions', () => {
  it('offers sign-in only on guest cards with descriptions and keeps Apply available', async () => {
    const user = userEvent.setup();
    const signIn = vi.fn();
    const { rerender } = render(
      <JobCard {...card} descriptionReaderId={null} onDescriptionSignIn={signIn} />,
      { wrapper: MemoryRouter },
    );
    expect(screen.queryByText(/Build reliable APIs/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Read description' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Sign in to read the job description' }));
    expect(signIn).toHaveBeenCalledWith({ url: job.url, title: job.title, company: job.company });
    expect(screen.getByRole('link', { name: /Apply to Engineer/ })).toHaveAttribute('href', job.url);

    const noDescription = { ...job, hasDescription: false, description: null };
    rerender(<JobCard {...card} job={noDescription} descriptionReaderId={null} />);
    expect(screen.queryByRole('button', { name: /description/ })).toBeNull();
    rerender(<JobCard {...card} job={noDescription} />);
    expect(screen.queryByRole('button', { name: /description/ })).toBeNull();
  });

  it('supports keyboard disclosure, paragraph direction and safe text independently of the skills toggle', async () => {
    const user = userEvent.setup();
    render(<JobCard {...card} />, { wrapper: MemoryRouter });
    const disclosure = screen.getByRole('button', { name: 'Read description' });
    const panel = document.getElementById(disclosure.getAttribute('aria-controls')!);
    expect(disclosure).toHaveAttribute('aria-expanded', 'false');
    expect(panel).toHaveAttribute('hidden');
    expect(panel).toBeEmptyDOMElement();

    disclosure.focus();
    await user.keyboard('{Enter}');
    expect(disclosure).toHaveAccessibleName('Hide description');
    expect(disclosure).toHaveAttribute('aria-expanded', 'true');
    const paragraphs = Array.from(panel!.querySelectorAll('p'));
    expect(paragraphs.map((paragraph) => paragraph.textContent)).toEqual([english, hebrew, markup]);
    expect(paragraphs.every((paragraph) => paragraph.dir === 'auto')).toBe(true);
    expect(panel!.querySelector('img')).toBeNull();
    expect(screen.queryByText('TypeScript')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Show 1 more skills' }));
    expect(screen.getByText('TypeScript')).toBeVisible();
    expect(disclosure).toHaveAttribute('aria-expanded', 'true');
    await user.click(disclosure);
    expect(panel).toHaveAttribute('hidden');
    expect(panel).toBeEmptyDOMElement();
    expect(screen.getByText('TypeScript')).toBeVisible();
  });

  it('keeps the panel open across member refreshes and closes it when access changes', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<JobCard {...card} />, { wrapper: MemoryRouter });
    await user.click(screen.getByRole('button', { name: 'Read description' }));
    rerender(<JobCard {...card} job={{ ...job, description: 'Updated job description.' }} />);
    expect(screen.getByText('Updated job description.')).toBeVisible();

    rerender(<JobCard {...card} descriptionReaderId="account-b" />);
    expect(screen.getByRole('button', { name: 'Read description' })).toHaveAttribute('aria-expanded', 'false');
    await user.click(screen.getByRole('button', { name: 'Read description' }));
    rerender(<JobCard {...card} descriptionReaderId={null} />);
    expect(screen.queryByText(/Build reliable APIs/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Sign in to read the job description' })).toBeVisible();
    rerender(<JobCard {...card} />);
    expect(screen.getByRole('button', { name: 'Read description' })).toHaveAttribute('aria-expanded', 'false');
  });

  it('keeps the selected panel open and focused after the continuation is cleared', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<JobCard {...card} />, { wrapper: MemoryRouter });
    rerender(<JobCard {...card} shouldOpenDescription />);
    const disclosure = screen.getByRole('button', { name: 'Hide description' });
    expect(disclosure).toHaveFocus();
    rerender(<JobCard {...card} />);
    expect(disclosure).toHaveFocus();
    expect(disclosure).toHaveAttribute('aria-expanded', 'true');

    await user.click(disclosure);
    expect(disclosure).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText(/Build reliable APIs/)).toBeNull();
  });
});
