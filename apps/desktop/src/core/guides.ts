// The guides Help shows. An AI app reads the full text of each through `get_guide` (src-tauri/src/guides.rs), by the same id.
export const GUIDE_IDS = ["brand-rules", "carousel-pages", "news-collector", "phone-alerts"] as const;
export type GuideId = (typeof GUIDE_IDS)[number];
