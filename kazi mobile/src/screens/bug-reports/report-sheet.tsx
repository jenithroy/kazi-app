import { BottomSheet } from '@/components/ui/bottom-sheet';
import type { BugReportDraft } from '@/data/bug-reports/types';

import { ReportForm } from './report-form';

export interface ReportSheetProps {
  visible: boolean;
  draft: BugReportDraft | null;
  onClose: () => void;
  onChange: (patch: Partial<BugReportDraft>) => void;
  onSubmit: () => void;
}

/** The bug report form in a sheet, for the Bug Report page. */
export function ReportSheet({ visible, draft, onClose, onChange, onSubmit }: ReportSheetProps) {
  if (!draft) return null;

  return (
    <BottomSheet visible={visible} onClose={onClose} title="Report a bug">
      <ReportForm draft={draft} onChange={onChange} onSubmit={onSubmit} />
    </BottomSheet>
  );
}
