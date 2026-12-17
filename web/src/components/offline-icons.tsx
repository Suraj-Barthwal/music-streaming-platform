import type { SVGProps } from "react";
const svg = (p: SVGProps<SVGSVGElement>, d: React.ReactNode) => (
  <svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...p}>{d}</svg>
);
export const DownloadIcon = (p: SVGProps<SVGSVGElement>) => svg(p, <path d="M12 4v11m0 0-4-4m4 4 4-4M5 20h14" />);
export const DownloadedIcon = (p: SVGProps<SVGSVGElement>) => svg(p, <><circle cx="12" cy="12" r="9" /><path d="m8 12.5 2.8 2.8L16 9.5" /></>);
