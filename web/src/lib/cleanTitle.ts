const BRACKET = /[\(\[\{][^\)\]\}]*\b(?:official|lyrical|lyrics?|full\s+(?:song|video)|video\s+song|music\s+video|audio|visuali[sz]er|(?:ultra\s+)?[48]k|uhd|hd|hq|1080p|60fps)\b[^\)\]\}]*[\)\]\}]/gi;
const LOOSE = /\b(?:official\s+(?:music\s+|lyric(?:al)?\s+|full\s+)?(?:video|audio|song|visuali[sz]er)|(?:full|video|music|lyric(?:al)?)\s+(?:song|video)|lyrical|(?:ultra\s+)?[48]k|uhd|hd|hq)\b/gi;

export function cleanTitle(raw: string): string {
  let s = raw.replace(BRACKET, " ").replace(LOOSE, " ");
  s = s.replace(/\(\s*\)|\[\s*\]/g, " ");
  s = s.replace(/\s{2,}/g, " ").replace(/\s+([:,;])/g, "$1");
  s = s.replace(/\s+([|I])(?:\s+[|I])+(?=\s|$)/g, " $1");
  for (let i = 0; i < 3; i++) {
    s = s.replace(/^[\s|:\-–—,]+/, "").replace(/[\s|:\-–—,]+$/, "").replace(/\s+I$/, "");
  }
  return s.trim() || raw;
}

/** Cleans the title of every track found anywhere inside an API response. */
export function cleanTracks<T>(data: T): T {
  if (Array.isArray(data)) {
    data.forEach(cleanTracks);
  } else if (data && typeof data === "object") {
    const o = data as Record<string, unknown>;
    if (typeof o.videoId === "string" && typeof o.title === "string") o.title = cleanTitle(o.title);
    for (const v of Object.values(o)) if (v && typeof v === "object") cleanTracks(v);
  }
  return data;
}