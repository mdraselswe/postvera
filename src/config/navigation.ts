import type { MessageKey } from "@/i18n";
import { ROUTES, type AppRoute } from "./routes";

export interface NavLink {
  href: AppRoute;
  label: MessageKey;
}

/** Public marketing navigation. */
export const NAV_LINKS: readonly NavLink[] = [
  { href: ROUTES.home, label: "nav.home" },
  { href: ROUTES.about, label: "nav.about" },
  { href: ROUTES.app, label: "nav.app" },
];

/** Authenticated agency workspace navigation (Phase 0 foundation shell). */
export const APP_NAV_LINKS: readonly NavLink[] = [
  { href: ROUTES.app, label: "app.nav.home" },
  { href: ROUTES.calendar, label: "app.nav.calendar" },
  { href: ROUTES.clients, label: "app.nav.clients" },
  { href: ROUTES.content, label: "app.nav.content" },
  { href: ROUTES.media, label: "app.nav.media" },
  { href: ROUTES.publishing, label: "app.nav.publishing" },
  { href: ROUTES.settings, label: "app.nav.settings" },
];
