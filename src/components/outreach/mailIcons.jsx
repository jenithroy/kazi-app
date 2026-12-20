/**
 * The few icons the Mail screen draws that this app's own set (components/ui.jsx `Icons`) has no twin for, drawn the same way (`Ico`), and the
 * one icon for each folder.
 */
import { Ico, Icons } from "../ui";

export const BanIcon = (p) => <Ico {...p} s={<><circle cx="12" cy="12" r="9" /><path d="M5.7 5.7l12.6 12.6" /></>} />;
export const StopIcon = (p) => <Ico {...p} s={<><circle cx="12" cy="12" r="9" /><rect x="9" y="9" width="6" height="6" rx="1" /></>} />;
export const ArrowLeftIcon = (p) => <Ico {...p} d="M19 12H5M11 6l-6 6 6 6" />;
export const ArrowUpRightIcon = (p) => <Ico {...p} d="M7 17L17 7M8 7h9v9" />;
export const LoopIcon = (p) => <Ico {...p} s={<><path d="M17 2l4 4-4 4" /><path d="M3 11V9a4 4 0 014-4h14" /><path d="M7 22l-4-4 4-4" /><path d="M21 13v2a4 4 0 01-4 4H3" /></>} />;
export const MailIcon = (p) => <Ico {...p} s={<><rect x="3" y="5.5" width="18" height="13" rx="2" /><path d="M3.5 7.5l8.5 6 8.5-6" /></>} />;
export const SlidersIcon = (p) => <Ico {...p} s={<><path d="M4 7h9M19 7h1M4 17h1M11 17h9" /><circle cx="16" cy="7" r="2.2" /><circle cx="8" cy="17" r="2.2" /></>} />;
export const PlugIcon = (p) => <Ico {...p} s={<><path d="M9 3v5M15 3v5" /><path d="M6 8h12v2a6 6 0 01-12 0V8z" /><path d="M12 16v5" /></>} />;

const FOLDER_ICON = {
  all: Icons.Send,
  waiting: Icons.Clock,
  replied: Icons.Reply,
  followed_up: LoopIcon,
  attention: Icons.AlertTriangle,
  bounced: BanIcon,
  auto: Icons.Bot,
};

export function FolderIcon({ id, ...props }) {
  const Icon = FOLDER_ICON[id] ?? MailIcon;
  return <Icon {...props} />;
}
