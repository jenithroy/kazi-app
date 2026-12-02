import { FilterChips as StatusFilter } from '@/components/ui/filter-chips';
import { STATUS_LABEL, STATUS_ORDER } from '@/data/tasks/mock';
import type { TaskStatus } from '@/data/tasks/types';

export type TaskFilter = TaskStatus | 'all';

export interface FilterChipsProps {
  active: TaskFilter;
  onChange: (filter: TaskFilter) => void;
  countFor: (filter: TaskFilter) => number;
  query?: string;
  onQueryChange?: (query: string) => void;
  searchPlaceholder?: string;
}

/**
 * The task list's status filter. Five statuses did not fit across a phone, so
 * this used to scroll sideways with "To do" cut off at the edge; it is now the
 * shared filter control (one bar that opens the full list).
 */
export function FilterChips({ active, onChange, countFor, query, onQueryChange, searchPlaceholder }: FilterChipsProps) {
  const filters: TaskFilter[] = ['all', ...STATUS_ORDER];

  return (
    <StatusFilter
      title="Show tasks"
      chips={filters.map((f) => ({ id: f, label: f === 'all' ? 'All' : STATUS_LABEL[f], count: countFor(f) }))}
      active={active}
      onChange={onChange}
      query={query}
      onQueryChange={onQueryChange}
      searchPlaceholder={searchPlaceholder}
    />
  );
}
