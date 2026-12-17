import { api } from "./api";
import { useOffline } from "./store/offline";

const seen = new Set<string>();

/** Ask the server to download a song into its cache ahead of time. Fire-and-forget. */
export function warm(videoId: string) {
  if (seen.has(videoId) || useOffline.getState().ids.has(videoId)) return;
  seen.add(videoId);
  api(`/stream/${videoId}/warm`, { method: "POST" }).catch(() => seen.delete(videoId));
}
