/** What the Windows app offers this page, see desktop/preload.cjs. Undefined in a browser. */
export interface DesktopBridge {
  version: string;
  /** Opens exportify.app in its own window. Resolves with the export, or null when the window was closed. */
  connectSpotify(): Promise<{ bytes: Uint8Array; row: string; cells: string[]; progress: string[] } | null>;
}
declare global {
  interface Window { harmonyDesktop?: DesktopBridge }
}
export const desktop = window.harmonyDesktop;
export const EXPORTIFY = "https://exportify.app/";
