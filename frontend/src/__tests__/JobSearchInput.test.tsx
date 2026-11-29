import {act,render,screen,waitFor} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {describe,it,expect,vi,beforeEach} from 'vitest';
import JobSearchInput from '@/components/jobs/JobSearchInput';
import {fetchJobSuggestions} from '@/api/jobs';
import {useState} from 'react';
vi.mock('@/api/jobs', async importOriginal => ({ ...await importOriginal<typeof import('@/api/jobs')>(), fetchJobSuggestions: vi.fn() }));
function Demo(){const [value,setValue]=useState('');return <JobSearchInput id="demo" label="Search roles" value={value} onChange={setValue} placeholder="Search"/>;}
beforeEach(()=>{vi.mocked(fetchJobSuggestions).mockReset().mockResolvedValue([{text:'Product Manager',count:4},{text:'Product Designer',count:2}]);});
describe('job title suggestions',()=>{
 it('offers real API suggestions, fills with keyboard and dismisses with Escape',async()=>{
  const u=userEvent.setup();render(<Demo/>);const input=screen.getByRole('combobox');
  expect(input).toHaveAttribute('aria-expanded', 'false');
  await u.type(input,'product');await screen.findByRole('listbox');
  expect(input).toHaveAttribute('aria-expanded', 'true');
  expect(input).toHaveAttribute('aria-controls', screen.getByRole('listbox').id);
  expect(screen.getAllByRole('option')).toHaveLength(2);
  await u.keyboard('{ArrowDown}{Enter}');expect(input).toHaveValue('Product Manager');expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  await u.type(input,'x');await screen.findByRole('listbox');await u.keyboard('{Escape}');expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
 });
 it('resets selection after external query changes and a shorter result list',async()=>{
  vi.mocked(fetchJobSuggestions).mockImplementation(async query=>query==='unique'?[{text:'Unique Role',count:1}]:[{text:'Product Manager',count:4},{text:'Product Designer',count:2}]);
  const change=vi.fn(),u=userEvent.setup();const props={id:'history',label:'Search roles',onChange:change,placeholder:'Search'};
  const {rerender}=render(<JobSearchInput {...props} value="product"/>);const input=screen.getByRole('combobox');await u.click(input);await screen.findByRole('listbox');await u.keyboard('{ArrowDown}{ArrowDown}');expect(screen.getAllByRole('option')[1]).toHaveAttribute('aria-selected','true');
  rerender(<JobSearchInput {...props} value="unique"/>);await screen.findByRole('option',{name:'Unique Role'});expect(input).not.toHaveAttribute('aria-activedescendant');await u.keyboard('{Enter}');expect(change).not.toHaveBeenCalled();await u.keyboard('{ArrowDown}{Enter}');expect(change).toHaveBeenCalledWith('Unique Role');
 });
 it('keeps free text usable when suggestions fail',async()=>{
  let reject!: (reason:Error)=>void;vi.mocked(fetchJobSuggestions).mockImplementation(()=>new Promise((_,r)=>{reject=r;}));const u=userEvent.setup();render(<Demo/>);const input=screen.getByRole('combobox');await u.type(input,'מוצר');await waitFor(()=>expect(typeof reject).toBe('function'));await act(async()=>reject(new Error('unavailable')));expect(input).toHaveValue('מוצר');expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
 });
 it('fills a clicked suggestion without submitting and keeps arbitrary searches working',async()=>{
  const u=userEvent.setup();render(<Demo/>);const input=screen.getByRole('combobox');await u.type(input,'product');
  await u.click(await screen.findByRole('option',{name:/Product Designer/}));expect(input).toHaveValue('Product Designer');
  await u.clear(input);await u.type(input,'z');await waitFor(()=>expect(screen.queryByRole('listbox')).not.toBeInTheDocument());expect(input).toHaveValue('z');
 });
 it('replaces suggestions when the active facets change for the same text', async () => {
  vi.mocked(fetchJobSuggestions).mockImplementation(async (_, _signal, scope) =>
    scope === 'city=Haifa' ? [{ text: 'Haifa Engineer', count: 1 }] : [{ text: 'Other Engineer', count: 1 }]);
  const user = userEvent.setup();
  const props = { id: 'scoped', label: 'Search roles', onChange: vi.fn(), placeholder: 'Search', value: 'engineer' };
  const { rerender } = render(<JobSearchInput {...props} scope={{ city: ['Tel Aviv'] }} />);
  await user.click(screen.getByRole('combobox'));
  await screen.findByRole('option', { name: 'Other Engineer' });
  rerender(<JobSearchInput {...props} scope={{ city: ['Haifa'], search: 'old', page: 2, sort: 'recent' }} />);
  expect(screen.queryByRole('option', { name: 'Other Engineer' })).not.toBeInTheDocument();
  await screen.findByRole('option', { name: 'Haifa Engineer' });
 });
});
