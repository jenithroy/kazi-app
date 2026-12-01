import { Inventory } from '@/screens/inventory/inventory';

/** Materials & fabric as its own pushed page: the fabric and trim library, split out of Inventory. */
export default function MaterialsRoute() {
  return <Inventory mode="materials" />;
}
