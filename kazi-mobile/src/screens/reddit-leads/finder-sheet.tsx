import { BottomSheet } from '@/components/ui/bottom-sheet';
import type { LeadEmail } from '@/data/reddit-leads/types';

import { Hint } from './common';
import { EmailFinder } from './email-finder';

export interface FinderSheetProps {
  visible: boolean;
  known: Map<string, LeadEmail>;
  canEdit: boolean;
  onSaved: (rows: LeadEmail[]) => void;
  onClose: () => void;
}

/** "Find from a website": the email finder on its own, for a brand that did not come from a Reddit post. */
export function FinderSheet({ visible, known, canEdit, onSaved, onClose }: FinderSheetProps) {
  return (
    <BottomSheet visible={visible} onClose={onClose} title="Find from a website" maxHeight={720}>
      <Hint>Type a brand&apos;s website to read its public contact pages and keep the addresses worth keeping.</Hint>
      <EmailFinder known={known} canEdit={canEdit} onSaved={onSaved} />
    </BottomSheet>
  );
}
