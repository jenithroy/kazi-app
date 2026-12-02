import { useState } from 'react';

import { OptionSheet } from '@/components/ui/option-sheet';
import { SwitcherButton } from '@/components/ui/switcher-button';
import type { OrdersFilter } from '@/data/sales/types';

export interface StageChipsProps {
  filters: { id: OrdersFilter; label: string; count: number }[];
  active: OrdersFilter;
  onChange: (f: OrdersFilter) => void;
}

/** Stage filter for the pipeline: the same bar as Finance's Section picker, opening the stage list. */
export function StageChips({ filters, active, onChange }: StageChipsProps) {
  const [open, setOpen] = useState(false);
  const current = filters.find((f) => f.id === active) ?? filters[0];

  return (
    <>
      <SwitcherButton label="Stage" value={current.label} count={current.count} onPress={() => setOpen(true)} />
      <OptionSheet visible={open} onClose={() => setOpen(false)} title="Stage" options={filters} active={active} onSelect={onChange} />
    </>
  );
}
