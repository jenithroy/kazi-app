import { FilterChips } from '@/components/ui/filter-chips';
import type { OrdersFilter } from '@/data/sales/types';

export interface StageChipsProps {
  filters: { id: OrdersFilter; label: string; count: number }[];
  active: OrdersFilter;
  onChange: (f: OrdersFilter) => void;
}

/** Stage filter for the pipeline: a Filter button that opens the stage list, not a sideways row of pills. */
export function StageChips({ filters, active, onChange }: StageChipsProps) {
  return <FilterChips label="Stage" chips={filters} active={active} onChange={onChange} />;
}
