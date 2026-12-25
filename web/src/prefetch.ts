import { api } from "./api";
import { useOffline } from "./store/offline";

const here = (id: string) => useOffline.getState().ids.has(id);
const seen = new Map<string, number>();

/** Songs that are likely to be clicked: the server looks their addresses up ahead of time. Fire-and-forget. */
export function lookUp(...videoIds: string[]) {
  const ids = videoIds.filter((id) => !here(id) && (seen.get(id) ?? 0) < Date.now() - 30 * 60_000).slice(0, 4);
  if (!ids.length) return;
  ids.forEach((id) => seen.set(id, Date.now()));
  api("/stream/prefetch", { method: "POST", body: { ids } }).catch(() => ids.forEach((id) => seen.delete(id)));
}

/** The song that plays is safely buffered, so the server may get on with these. */
export function buffered(videoId: string, next: string[]) {
  api(`/stream/${videoId}/buffered`, { method: "POST", body: { next: next.filter((id) => !here(id)) } }).catch(() => {});
}
