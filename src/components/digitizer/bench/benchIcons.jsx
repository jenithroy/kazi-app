/** The icons of the tabs and the bars, in the same thin line as those of the tools (TOOL_ICONS). */
const I = ({ children, size = 18 }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
);

export const PictureIcon = (p) => <I {...p}><rect x="3.5" y="5" width="17" height="14" rx="2" /><circle cx="9" cy="10" r="1.7" /><path d="M4 17l5-4 3 2.4L16 11l4.5 4.5" /></I>;
export const DrawIcon = (p) => <I {...p}><path d="M4 20l1.2-4.6L16 4.6a1.6 1.6 0 012.3 0l1.1 1.1a1.6 1.6 0 010 2.3L8.6 18.8z" /><path d="M14 6.6l3.4 3.4" /></I>;
export const PatternIcon = (p) => <I {...p}><path d="M4 8.5c2.7-4 5.3-4 8 0s5.3 4 8 0" /><path d="M4 14.5c2.7-4 5.3-4 8 0s5.3 4 8 0" /><path d="M4 20.5c2.7-4 5.3-4 8 0s5.3 4 8 0" /></I>;
export const WordsIcon = (p) => <I {...p}><path d="M3.5 18L8.2 6l4.7 12" /><path d="M5.2 14h6" /><path d="M20 11.5V18" /><circle cx="17.2" cy="14.8" r="2.9" /></I>;
export const ShapeIcon = (p) => <I {...p}><rect x="3.5" y="9" width="10.5" height="10.5" rx="1.5" /><circle cx="15.5" cy="9" r="5" /></I>;
export const ColoursIcon = (p) => <I {...p}><path d="M7 4.5h10" /><path d="M8.3 4.5v15M15.7 4.5v15" /><path d="M7 19.5h10" /><path d="M8.3 8l7.4 2.2M8.3 11.4l7.4 2.2M8.3 14.8l7.4 2.2" /></I>;
export const HoopIcon = (p) => <I {...p}><ellipse cx="12" cy="13" rx="8.5" ry="7.5" /><ellipse cx="12" cy="13" rx="5.8" ry="5" /><path d="M10.4 5.7V3.5h3.2v2.2" /></I>;
export const StitchIcon = (p) => <I {...p}><path d="M4 7l5 5-5 5" /><path d="M9.5 7l5 5-5 5" /><path d="M15 7l5 5-5 5" /></I>;
export const DownloadIcon = (p) => <I {...p}><path d="M12 4v11" /><path d="M7.5 11L12 15.5 16.5 11" /><path d="M5 19.5h14" /></I>;
export const DownIcon = (p) => <I {...p}><path d="M6 9.5l6 6 6-6" /></I>;
export const FirstIcon = (p) => <I {...p}><path d="M5 5h14" /><path d="M12 20V9" /><path d="M7.5 13L12 8.5 16.5 13" /></I>;
export const LastIcon = (p) => <I {...p}><path d="M5 19h14" /><path d="M12 4v11" /><path d="M7.5 11l4.5 4.5 4.5-4.5" /></I>;
export const EarlierIcon = (p) => <I {...p}><path d="M12 19V6" /><path d="M7 11l5-5 5 5" /></I>;
export const LaterIcon = (p) => <I {...p}><path d="M12 5v13" /><path d="M7 13l5 5 5-5" /></I>;
export const CopyIcon = (p) => <I {...p}><rect x="8.5" y="8.5" width="11" height="11" rx="2" /><path d="M15.5 8.5V6a1.5 1.5 0 00-1.5-1.5H6A1.5 1.5 0 004.5 6v8A1.5 1.5 0 006 15.5h2.5" /></I>;
export const FlipIcon = (p) => <I {...p}><path d="M12 3.5v17" strokeDasharray="2.4 2.4" /><path d="M9 7.5L3.5 17H9z" /><path d="M15 7.5l5.5 9.5H15z" /></I>;
export const MoreIcon = (p) => <I {...p}><circle cx="5.5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="18.5" cy="12" r="1" /></I>;
export const CropIcon = (p) => <I {...p}><path d="M7 3v14h14" /><path d="M3 7h14v14" /></I>;
export const JumpIcon = (p) => <I {...p}><path d="M4 17c2-9 14-9 16 0" strokeDasharray="2.6 2.8" /><circle cx="4" cy="17.5" r="1.3" /><circle cx="20" cy="17.5" r="1.3" /></I>;
export const SpotIcon = (p) => <I {...p}><circle cx="12" cy="12" r="8" /><circle cx="10" cy="11" r=".8" /><circle cx="13.4" cy="10.4" r=".8" /><circle cx="12.4" cy="13.8" r=".8" /></I>;
