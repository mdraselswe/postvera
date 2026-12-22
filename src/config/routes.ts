/**
 * Internal pages, without the locale prefix and without a trailing slash.
 * Link with `localeHref(locale, ROUTES.x)` so Bangla stays unprefixed and
 * English is served under `/en`.
 */
export const ROUTES = {
  home: "/",
  about: "/about",
  app: "/app",
  calendar: "/app/calendar",
  clients: "/app/clients",
  content: "/app/content",
  media: "/app/media",
  publishing: "/app/publishing",
  settings: "/app/settings",
  privacy: "/privacy",
  terms: "/terms",
  dataDeletion: "/data-deletion",
  /** Design-system preview, development only. */
  dev: "/dev",
} as const;

export type AppRoute = (typeof ROUTES)[keyof typeof ROUTES];

/** Public marketing pages listed in the sitemap. App routes are private. */
export const SITEMAP_ROUTES: readonly string[] = [
  ROUTES.home,
  ROUTES.about,
  ROUTES.privacy,
  ROUTES.terms,
  ROUTES.dataDeletion,
];

/** The served URL of a route (`/about` → `/about/`). */
export const pageUrl = (route: string) => (route.endsWith("/") ? route : `${route}/`);
