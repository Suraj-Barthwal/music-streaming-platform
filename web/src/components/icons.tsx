import type { ReactNode, SVGProps } from "react";

const base = (children: ReactNode, props: SVGProps<SVGSVGElement>, fill = false) => (
  <svg viewBox="0 0 24 24" width="1em" height="1em" fill={fill ? "currentColor" : "none"} stroke={fill ? "none" : "currentColor"} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
    {children}
  </svg>
);
type P = SVGProps<SVGSVGElement>;

export const Play = (p: P) => base(<path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z" />, p, true);
export const Pause = (p: P) => base(<><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></>, p, true);
export const Next = (p: P) => base(<><path d="M6 5.5v13a1 1 0 0 0 1.5.86L16 13.2V18a1 1 0 0 0 2 0V6a1 1 0 0 0-2 0v4.8L7.5 4.64A1 1 0 0 0 6 5.5Z" /></>, p, true);
export const Prev = (p: P) => base(<><path d="M18 5.5v13a1 1 0 0 1-1.5.86L8 13.2V18a1 1 0 0 1-2 0V6a1 1 0 0 1 2 0v4.8l8.5-6.16A1 1 0 0 1 18 5.5Z" /></>, p, true);
export const Shuffle = (p: P) => base(<><path d="M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5" /></>, p);
export const Repeat = (p: P) => base(<><path d="m17 2 4 4-4 4" /><path d="M3 11v-1a4 4 0 0 1 4-4h14M7 22l-4-4 4-4" /><path d="M21 13v1a4 4 0 0 1-4 4H3" /></>, p);
export const Repeat1 = (p: P) => base(<><path d="m17 2 4 4-4 4" /><path d="M3 11v-1a4 4 0 0 1 4-4h14M7 22l-4-4 4-4" /><path d="M21 13v1a4 4 0 0 1-4 4H3M11 10h1v4" /></>, p);
export const Heart = (p: P) => base(<path d="M19 14c1.5-1.5 3-3.2 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.8 0-3 .5-4.5 2-1.5-1.5-2.7-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4 3 5.5l7 7Z" />, p);
export const HeartFill = (p: P) => base(<path d="M19 14c1.5-1.5 3-3.2 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.8 0-3 .5-4.5 2-1.5-1.5-2.7-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4 3 5.5l7 7Z" />, p, true);
export const Search = (p: P) => base(<><circle cx="11" cy="11" r="7" /><path d="m21 21-4.3-4.3" /></>, p);
export const Home = (p: P) => base(<><path d="m3 10.5 9-7.5 9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1Z" /></>, p);
export const Plus = (p: P) => base(<path d="M12 5v14M5 12h14" />, p);
export const Trash = (p: P) => base(<><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" /></>, p);
export const Volume = (p: P) => base(<><path d="M11 5 6 9H2v6h4l5 4Z" /><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" /></>, p);
export const Mute = (p: P) => base(<><path d="M11 5 6 9H2v6h4l5 4Z" /><path d="m22 9-6 6M16 9l6 6" /></>, p);
export const Music = (p: P) => base(<><path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" /></>, p);
export const Library = (p: P) => base(<path d="M4 4v16M9 4v16M14.5 5.5l4.5 15M14.5 5.5 19 4l1 4" />, p);
export const Edit = (p: P) => base(<><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></>, p);
export const Logo = (p: P) => base(<path d="M5 15V9m4 8V7m4 10V10m4 5v-4m4 3v-2" strokeWidth="2.6" />, p);
export const Check = (p: P) => base(<path d="m5 12.5 4.5 4.5L19 7.5" strokeWidth="2.6" />, p);
export const Close = (p: P) => base(<path d="M6 6l12 12M18 6 6 18" />, p);
export const Chevron = (p: P) => base(<path d="m6 9 6 6 6-6" />, p);
