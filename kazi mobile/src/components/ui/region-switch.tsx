import { setRegion, useRegion, type RegionId } from '@/lib/region-store';

import { Segmented } from './segmented';

const OPTIONS: { value: RegionId; label: string }[] = [
  { value: 'nepal', label: 'Nepal' },
  { value: 'uk', label: 'UK' },
];

/**
 * The Nepal / UK switch the website keeps in its page headers. Every money
 * figure on the screen it sits on follows it. Nepal is the default.
 */
export function RegionSwitch() {
  const region = useRegion();
  return <Segmented fill value={region} onChange={setRegion} options={OPTIONS} />;
}
