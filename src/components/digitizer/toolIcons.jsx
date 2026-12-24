/** The icons of the tools, in one thin line. */
const I = (d, extra) => (
  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}{extra}</svg>
);

export const TOOL_ICONS = {
  select: I(<path d="M5 3l14 7-6 2-2 6L5 3z" />),
  points: I(<><path d="M5.5 16.5C8 7 16 7 18.5 16.5" /><rect x="3.4" y="15.6" width="4.2" height="4.2" rx=".6" fill="var(--kb-surface, #fff)" /><rect x="16.4" y="15.6" width="4.2" height="4.2" rx=".6" fill="var(--kb-surface, #fff)" /><circle cx="12" cy="9.4" r="2.2" fill="var(--kb-surface, #fff)" /></>),
  knife: I(<><path d="M4 20 15.5 8.5" /><path d="M13.6 6.6 17 3.2c1.6 1.4 3.4 3.4 3.8 5.2-1.7 2.6-4.3 4.4-7.2 5.3L9.4 9.6" /></>),
  free: I(<><path d="M4 17c2-5 4-9 6.5-9s1.5 6 4 6 3-3.5 5.5-6.5" /><circle cx="4" cy="17.6" r="1.4" /></>),
  line: I(<><path d="M5 18L10 8l5 7 4.5-10" /><circle cx="5" cy="18" r="1.6" /><circle cx="19.5" cy="5" r="1.6" /></>),
  pairs: I(<><path d="M4 8c5-4 11-4 16 0" /><path d="M6 18c4-3 8-3 12 0" /><path d="M7 6.5l1.4 10.2M12 5v10.7M17 6.5l-1.4 10.2" /></>),
  add: I(<><path d="M13 3H6a1.5 1.5 0 0 0-1.5 1.5v15A1.5 1.5 0 0 0 6 21h12a1.5 1.5 0 0 0 1.5-1.5V9.5z" /><path d="M13 3v6.5h6.5M12 12v6M9 15h6" /></>),
  measure: I(<><path d="M3.5 15.5 15.5 3.5l5 5-12 12z" /><path d="M7 12l2 2M10 9l2.6 2.6M13 6l2 2" /></>),
  hand: I(<><path d="M9 11V5.5a1.5 1.5 0 013 0V10" /><path d="M12 10V4.5a1.5 1.5 0 013 0V10" /><path d="M15 10V6a1.5 1.5 0 013 0v7a6 6 0 01-6 6h-1a6 6 0 01-5-2.7L4 13.5a1.5 1.5 0 012.4-1.8L9 14" /></>),
  rect: I(<rect x="4" y="6" width="16" height="12" rx="1.5" />),
  ellipse: I(<ellipse cx="12" cy="12" rx="8" ry="6" />),
  text: I(<><path d="M5 6V4.5h14V6" /><path d="M12 4.5V19" /><path d="M9 19h6" /></>),
  pick: I(<><path d="M4 20L14.5 9.5" /><path d="M13 8l3 3" /><path d="M17.5 3v3.4M20.7 4.3l-2.4 2.4M22 7.7h-3.4M14.3 4.3l2 2M20.7 11.1l-2-2" /></>),
  trace: I(<><path d="M12 19l7-7 3 3-7 7-3-3z" /><path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z" /><path d="M2 2l7.586 7.586" /><circle cx="11" cy="11" r="2" /></>),
};
