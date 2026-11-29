import { useId, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { ChevronDown, Search, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { EMPTY_FILTERS, WORK_MODELS, EMPLOYMENT_TYPES, SENIORITIES, activeFilterCount, type Filters, type ListFilter } from './filters';
import { REGION_LABELS, CATEGORY_LABELS } from './jobsData';
import { findLocationMatches, locationLabel } from '@/lib/locations';
import { citiesInArea, needsLegacyLocationConsent, switchToCitySelection, selectedCities, toggleArea, toggleCity } from './geography';

interface FilterSidebarProps {
  filters: Filters;
  setFilters: React.Dispatch<React.SetStateAction<Filters>>;
  cities: string[];
  cityLabels?: Record<string, string>;
  cityAliases?: Record<string, string[]>;
  isOpen: boolean;
  onClose: () => void;
  isMobile: boolean;
}

function FilterFields({ filters, setFilters, cities, cityLabels, cityAliases }: Pick<FilterSidebarProps, 'filters' | 'setFilters' | 'cities' | 'cityLabels' | 'cityAliases'>) {
  const id = useId();
  const [citySearch, setCitySearch] = useState('');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const legacyIntersection = needsLegacyLocationConsent(filters, cities);
  const chosenCities = selectedCities(filters, cities);
  const toggle = (key: ListFilter, value: string) => setFilters(previous => key === 'cities' ? toggleCity(previous, value, cities) : ({
    ...previous, [key]: previous[key].includes(value) ? previous[key].filter(item => item !== value) : [...previous[key], value],
  }));
  const group = (title: string, key: ListFilter, values: string[], label: (value: string) => string = value => value.replace(/-/g, ' '), open = false) => (
    <details className="group border-b border-warm-100 py-4" open={open}>
      <summary className="flex min-h-11 sm:min-h-8 cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold text-warm-800">
        <span>{title}{filters[key].length > 0 && <span className="ml-2 text-xs font-normal text-iris-700">{filters[key].length}</span>}</span>
        <ChevronDown className="h-4 w-4 text-warm-400 transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      {key === 'cities' && <div className="relative mt-3"><Search className="absolute left-2.5 top-3 h-4 w-4 text-warm-400" aria-hidden="true" /><Input value={citySearch} onChange={event => setCitySearch(event.target.value)} placeholder="Find a location" aria-label="Find a city" className="h-10 pl-8 text-sm" /></div>}
      <div id={`${id}-${key}-options`} className="mt-2 space-y-1">
        {values.filter((value, index) => expanded[key] || index < 6 || (key === 'cities' ? chosenCities : filters[key]).includes(value)).map(value => <div key={value} className="flex min-h-11 sm:min-h-9 items-center gap-2.5">
          <Checkbox id={`${id}-${key}-${value}`} disabled={key === 'cities' && legacyIntersection} checked={(key === 'cities' ? chosenCities : filters[key]).includes(value)} onCheckedChange={() => toggle(key, value)} />
          <Label htmlFor={`${id}-${key}-${value}`} className="flex-1 cursor-pointer py-1.5 text-sm font-normal capitalize text-warm-600">{label(value)}</Label>
        </div>)}
        {values.length === 0 && <p className="py-2 text-sm text-warm-500">No matching locations</p>}
      </div>
      {values.length > 6 && <button type="button" aria-expanded={!!expanded[key]} aria-controls={`${id}-${key}-options`} onClick={() => setExpanded(previous => ({ ...previous, [key]: !previous[key] }))} className="mt-1 min-h-11 text-sm font-medium text-primary">{expanded[key] ? "Show less" : `Show all ${values.length}`}</button>}
    </details>
  );
  const matchingCities = findLocationMatches(citySearch, cities, cityLabels, cityAliases);
  return <>
    {legacyIntersection && <div role="note" className="my-3 rounded-lg border border-border p-3 text-sm leading-6">This old link uses area restrictions that cannot be safely converted to cities. Your current results are unchanged. To edit locations, remove the old area restrictions and switch to city selection. <Button variant="outline" className="mt-2 h-auto w-full whitespace-normal text-left" disabled={!cities.length} onClick={() => setFilters(previous => switchToCitySelection(previous, cities))}>Remove old area restrictions and select cities</Button></div>}
    {group('Job category', 'jobCategories', Object.keys(CATEGORY_LABELS), value => CATEGORY_LABELS[value] || value, true)}
    {group('Work model', 'workModels', WORK_MODELS, undefined, true)}
    {group('Seniority', 'seniorities', SENIORITIES)}
    <details className="group border-b border-warm-100 py-4" open>
      <summary className="flex min-h-11 sm:min-h-8 cursor-pointer items-center justify-between text-sm font-semibold text-warm-800"><span>Area - select cities</span><ChevronDown className="h-4 w-4" /></summary>
      <p className="my-2 text-xs leading-5 text-muted">Choose an area to select its cities, then add or remove cities below. Areas are not administrative districts.</p>
      <div className="space-y-1">{Object.entries(REGION_LABELS).map(([area, label]) => {
        const members = citiesInArea(area, cities);
        const count = members.filter(city => chosenCities.includes(city)).length;
        return <div key={area} className="flex min-h-11 sm:min-h-9 items-center gap-2.5">
          <Checkbox id={`${id}-area-${area}`} disabled={!members.length || legacyIntersection} checked={count === 0 ? false : count === members.length ? true : 'indeterminate'} onCheckedChange={() => setFilters(previous => toggleArea(previous, area, cities))} />
          <Label htmlFor={`${id}-area-${area}`} className="flex flex-1 cursor-pointer items-center justify-between gap-2 py-1.5 text-sm font-normal text-warm-600"><bdi>{label}</bdi><span dir="ltr" className="shrink-0 text-xs text-muted" aria-label={`${count} of ${members.length} cities selected`}>{count}/{members.length}</span></Label>
        </div>;
      })}</div>
      <p className="mt-2 text-xs leading-5 text-muted">Area selection includes mapped cities only. Jobs with no known city are not included.</p>
    </details>
    {group('Location', 'cities', matchingCities, value => locationLabel(value, cityLabels), true)}
    {group('Employment type', 'employmentTypes', EMPLOYMENT_TYPES)}
    <div className="flex items-start gap-2.5 py-5">
      <Checkbox id={`${id}-closed`} checked={filters.showClosed} onCheckedChange={checked => setFilters(previous => ({ ...previous, showClosed: checked === true }))} className="mt-0.5" />
      <Label htmlFor={`${id}-closed`} className="text-sm font-normal leading-5 text-warm-600">Include closed jobs</Label>
    </div>
  </>;
}

function MobileFilters({ filters, setFilters, cities, cityLabels, cityAliases, onClose }: FilterSidebarProps) {
  const [draft, setDraft] = useState(filters);
  return <Dialog.Portal>
    <Dialog.Overlay className="fixed inset-0 z-[60] bg-slate-950/60" />
    <Dialog.Content onCloseAutoFocus={event => { event.preventDefault(); document.querySelector<HTMLButtonElement>('[data-job-filter-trigger]')?.focus(); }} className="fixed inset-y-0 left-0 z-[60] flex h-dvh w-full max-w-md flex-col bg-surface shadow-xl focus:outline-none">
      <div className="flex items-center justify-between border-b border-warm-200 px-5 py-4">
        <div><Dialog.Title className="text-lg font-semibold text-warm-900">Filter jobs</Dialog.Title><Dialog.Description className="mt-0.5 text-xs text-warm-500">Choose filters, then show your results.</Dialog.Description></div>
        <Dialog.Close asChild><Button variant="ghost" size="icon" aria-label="Cancel filter changes"><X className="h-5 w-5" /></Button></Dialog.Close>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-5"><FilterFields filters={draft} setFilters={setDraft} cities={cities} cityLabels={cityLabels} cityAliases={cityAliases} /></div>
      <div className="border-t border-warm-200 bg-surface px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <div className="mb-3 flex justify-between"><Button variant="ghost" onClick={() => setDraft({ ...EMPTY_FILTERS, search: filters.search, sort: filters.sort })}>Reset</Button><Dialog.Close asChild><Button variant="ghost">Cancel</Button></Dialog.Close></div>
        <Button className="w-full bg-action text-action-foreground hover:bg-action-hover" onClick={() => { setFilters(previous => ({ ...draft, search: previous.search, sort: previous.sort })); onClose(); }}>Show results{activeFilterCount(draft) ? ` (${activeFilterCount(draft)} ${activeFilterCount(draft) === 1 ? 'filter' : 'filters'})` : ''}</Button>
      </div>
    </Dialog.Content>
  </Dialog.Portal>;
}

export default function FilterSidebar(props: FilterSidebarProps) {
  if (props.isMobile) return <Dialog.Root open={props.isOpen} onOpenChange={open => { if (!open) props.onClose(); }}>
    {props.isOpen && <MobileFilters {...props} />}
  </Dialog.Root>;
  return <aside className="hidden w-[260px] shrink-0 self-start rounded-xl border border-warm-200 bg-surface px-5 lg:block" aria-label="Job filters">
    <div className="flex items-center justify-between border-b border-warm-100 py-3"><h2 className="font-semibold text-warm-900">Filters</h2><Button variant="ghost" size="sm" className="text-xs text-warm-500" onClick={() => props.setFilters(previous => ({ ...EMPTY_FILTERS, search: previous.search, sort: previous.sort }))}>Reset</Button></div>
    <FilterFields {...props} />
  </aside>;
}
