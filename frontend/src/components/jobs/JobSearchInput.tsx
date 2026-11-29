import { useEffect, useId, useRef, useState } from 'react';
import { ArrowUpLeft, Search } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { fetchJobSuggestions, jobSuggestionScope, type JobSuggestion, type JobsQuery } from '@/api/jobs';

interface JobSearchInputProps {
  id: string;
  value: string;
  onChange: (value: string) => void;
  label: string;
  placeholder: string;
  className?: string;
  scope?: JobsQuery;
}

export default function JobSearchInput({
  id, value, onChange, label, placeholder, className = '', scope = {},
}: JobSearchInputProps) {
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const query = value.trim();
  const scopeKey = jobSuggestionScope(scope);
  const requestKey = JSON.stringify([scopeKey, query]);
  const [result, setResult] = useState<{ key: string; items: JobSuggestion[] }>();
  const [focused, setFocused] = useState(false);
  const [selection, setSelection] = useState<{ key: string; index: number }>();
  const [dismissed, setDismissed] = useState<string>();
  const items = result?.key === requestKey ? result.items : [];
  const active = selection?.key === requestKey ? selection.index : -1;
  const open = focused && dismissed !== requestKey && items.length > 0;

  useEffect(() => {
    if (!focused || dismissed === requestKey || query.length < 2 || query.length > 80) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const items = await fetchJobSuggestions(query, controller.signal, scopeKey);
        if (!controller.signal.aborted) setResult({ key: requestKey, items });
      } catch {
        if (!controller.signal.aborted) setResult({ key: requestKey, items: [] });
      }
    }, 180);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [dismissed, focused, query, requestKey, scopeKey]);

  useEffect(() => {
    if (open && active >= 0) document.getElementById(`${listId}-${active}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [active, listId, open]);

  const choose = (text: string) => {
    setDismissed(JSON.stringify([scopeKey, text.trim()]));
    setSelection(undefined);
    onChange(text);
    input.current?.focus();
  };

  return <div className="relative min-w-0">
    <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-muted" aria-hidden="true" />
    <Input ref={input} id={id} type="search" role="combobox" aria-label={label} value={value} placeholder={placeholder}
      className={`h-12 bg-page pl-10 ${className}`} autoComplete="off" aria-autocomplete="list"
      aria-expanded={open}
      aria-controls={open ? listId : undefined}
      aria-activedescendant={open && active >= 0 && active < items.length ? `${listId}-${active}` : undefined}
      onFocus={() => setFocused(true)} onBlur={() => { setFocused(false); setSelection(undefined); }}
      onChange={event => { setSelection(undefined); setDismissed(undefined); onChange(event.target.value); }}
      onKeyDown={event => {
        if (!open || event.nativeEvent.isComposing) return;
        if (event.key === 'Escape') {
          event.preventDefault();
          setDismissed(requestKey);
          setSelection(undefined);
        }
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          const index = event.key === 'ArrowDown' ? (active + 1) % items.length : (active <= 0 ? items.length - 1 : active - 1);
          setSelection({ key: requestKey, index });
        }
        if (event.key === 'Enter' && items[active]) {
          event.preventDefault();
          choose(items[active].text);
        }
      }} />
    {open && <div className="absolute left-0 right-0 top-full z-50 mt-2 overflow-hidden rounded-xl border border-border bg-surface text-left shadow-xl">
      <p className="border-b border-border px-3 py-2 text-xs font-medium text-muted">Suggested roles</p>
      <ul id={listId} role="listbox" aria-label="Suggested job titles" className="max-h-44 overflow-y-auto py-1 sm:max-h-72">
        {items.map((item, index) => <li key={item.text} id={`${listId}-${index}`} role="option" aria-selected={active === index}
          onPointerDown={event => event.preventDefault()} onClick={() => choose(item.text)}
          onMouseEnter={() => setSelection({ key: requestKey, index })}
          className={`flex min-h-11 cursor-pointer items-center gap-2 px-3 py-2 text-sm text-ink ${active === index ? 'bg-iris-100' : 'hover:bg-page'}`}>
          <Search className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
          <bdi className="min-w-0 flex-1 break-words">{item.text}</bdi>
          <ArrowUpLeft className="h-3.5 w-3.5 shrink-0 text-muted" aria-hidden="true" />
        </li>)}
      </ul>
      <p className="border-t border-border px-3 py-2 text-xs text-muted">↑ ↓ to choose · Enter to fill · Keep typing to search freely</p>
    </div>}
  </div>;
}
