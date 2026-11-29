import type { Job } from '../../jobs/domain';
import { job, payload } from './fixtures';

// Keep the title, location and skill evidence independent so each judgment
// catches both missing openings and plausible-looking false positives.
const openings: [string, string, Partial<Job>][] = [
  ['sales', 'Go-to-Market Manager', { company: 'Google', job_category: 'sales' }],
  ['algo', 'Algo / AI Engineer', { technologies: ['MongoDB'] }],
  ['js', 'JavaScript Developer', { technologies: ['JavaScript'] }],
  ['go', 'Go Engineer', { cities: ['Tel Aviv'], technologies: ['Go'] }],
  ['backend', 'Senior Backend Engineer', { cities: ['Tel Aviv'], workModel: 'hybrid', technologies: ['TypeScript', 'Golang'] }],
  ['remote', 'Backend Engineer', { cities: ['Haifa'], workModel: 'remote', technologies: ['TypeScript'] }],
  ['platform', 'Platform Engineer', { description: 'Our services are written in Go.' }],
  ['java', 'Java Developer', { technologies: ['Java'] }],
  ['jvm', 'Payments Engineer', { description: 'Experience developing services in Java is required.' }],
  ['cpp', 'C++ Developer', { technologies: ['C++'] }],
  ['cs', 'C# Developer', { technologies: ['C#'] }],
  ['c', 'C Developer', { technologies: ['C'] }],
];

export const judgedPayload = payload(openings.map(([id, title, fields], index) => job({
  title, company: 'Example', city: fields.cities?.[0] ?? null, cityHe: null, cities: [],
  location: null, region: null, regions: [], department: null, workModel: null,
  seniority: null, technologies: [], description: null, url: `https://jobs.example.com/${id}`,
  updated: `2026-11-${String(28 - index).padStart(2, '0')}`, ...fields,
})));

// Each list enumerates the relevant openings. A subset can have stronger evidence.
export const judgments = [
  { search: 'Go', relevant: ['go', 'backend', 'platform'], strong: ['go'] },
  { search: 'Java', relevant: ['java', 'jvm'], strong: ['java'] },
  { search: 'hybrid backend Tel Aviv', relevant: ['backend'], strong: ['backend'] },
  { search: 'ת״א backend', relevant: ['backend'], strong: ['backend'] },
  { search: 'TypeScript backend', relevant: ['backend', 'remote'], strong: ['backend', 'remote'] },
  { search: 'TLV', relevant: ['go', 'backend'], strong: ['go', 'backend'] },
  { search: 'תל אביב', relevant: ['go', 'backend'], strong: ['go', 'backend'] },
  { search: 'C', relevant: ['c'], strong: ['c'] },
  { search: 'C++', relevant: ['cpp'], strong: ['cpp'] },
];
