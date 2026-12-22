"use client";

import {
  Bell,
  CalendarDays,
  ChevronsLeft,
  ChevronsRight,
  Clapperboard,
  FolderOpen,
  Home,
  Plus,
  Search,
  Send,
  Settings,
  Users,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { LocaleSwitcher } from "@/components/layout/locale-switcher";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { Button } from "@/components/ui/button";
import { ButtonLink } from "@/components/ui/button-link";
import { site } from "@/config";
import { APP_NAV_LINKS } from "@/config/navigation";
import { ROUTES } from "@/config/routes";
import { useLocale, useT } from "@/i18n/client";
import { localeHref } from "@/lib/locale-href";
import { cn } from "@/lib/utils";
import { agencySeed } from "../seed";

const ICONS: Record<string, LucideIcon> = {
  [ROUTES.app]: Home,
  [ROUTES.calendar]: CalendarDays,
  [ROUTES.clients]: Users,
  [ROUTES.content]: Clapperboard,
  [ROUTES.media]: FolderOpen,
  [ROUTES.publishing]: Send,
  [ROUTES.settings]: Settings,
};

function isActive(pathname: string, href: string): boolean {
  const clean = pathname.replace(/\/$/, "") || "/";
  const target = href.replace(/\/$/, "") || "/";
  if (target.endsWith("/app")) return clean === target;
  return clean === target || clean.startsWith(`${target}/`);
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const locale = useLocale();
  const t = useT();
  const [collapsed, setCollapsed] = useState(false);
  const [clientId, setClientId] = useState("all");

  const nav = (mobile = false) =>
    APP_NAV_LINKS.filter((link) => !mobile || link.href !== ROUTES.media).map((link) => {
      const href = localeHref(locale, link.href);
      const Icon = ICONS[link.href] ?? Home;
      const active = isActive(pathname, href);
      return (
        <Link
          key={link.href}
          href={href}
          aria-current={active ? "page" : undefined}
          className={cn(
            mobile
              ? "flex min-h-11 flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[11px] font-semibold"
              : "flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-semibold transition-colors",
            mobile
              ? active
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground"
              : active
                ? "bg-sidebar-accent text-sidebar-accent-foreground"
                : "text-sidebar-foreground/70 hover:bg-sidebar-accent/70 hover:text-sidebar-accent-foreground",
          )}
        >
          <Icon className="size-5 shrink-0" aria-hidden="true" />
          <span className={cn(!mobile && collapsed && "lg:sr-only", !mobile && "md:max-lg:sr-only")}>
            {mobile && link.href === ROUTES.settings ? t("app.nav.more") : t(link.label)}
          </span>
        </Link>
      );
    });

  return (
    <div className="min-h-dvh bg-background text-foreground md:grid md:grid-cols-[5rem_1fr] lg:grid-cols-[16rem_1fr]">
      <aside
        className={cn(
          "sticky top-0 hidden h-dvh flex-col bg-[linear-gradient(180deg,var(--sidebar),var(--sidebar-accent))] px-3 py-5 text-sidebar-foreground md:flex",
          collapsed && "lg:px-2",
        )}
      >
        <Link
          href={localeHref(locale, ROUTES.app)}
          className="flex items-center gap-3 px-2 font-heading text-xl font-bold tracking-tight"
        >
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground shadow-(--shadow-primary)">
            P
          </span>
          <span className={cn(collapsed && "lg:sr-only", "md:max-lg:sr-only")}>{site.name}</span>
        </Link>

        <div
          className={cn(
            "mt-6 rounded-2xl border border-sidebar-border bg-white/5 p-3",
            collapsed && "lg:p-2",
          )}
        >
          <p
            className={cn(
              "text-[11px] font-bold tracking-[0.08em] text-sidebar-foreground/55 uppercase",
              collapsed && "lg:sr-only",
              "md:max-lg:sr-only",
            )}
          >
            {t("app.agency")}
          </p>
          <p
            className={cn(
              "mt-1 truncate text-sm font-semibold",
              collapsed && "lg:sr-only",
              "md:max-lg:sr-only",
            )}
          >
            {agencySeed.name}
          </p>
          <label className="mt-3 block">
            <span className="sr-only">{t("app.clientSwitcher")}</span>
            <select
              value={clientId}
              onChange={(event) => setClientId(event.target.value)}
              className="min-h-11 w-full rounded-xl border border-sidebar-border bg-sidebar px-3 text-sm font-semibold text-sidebar-foreground outline-none focus-visible:ring-3 focus-visible:ring-sidebar-ring/50"
            >
              <option value="all">{t("app.allClients")}</option>
              {agencySeed.clients.map((client) => (
                <option key={client.id} value={client.id}>
                  {client.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        <nav aria-label={t("nav.main")} className="mt-6 grid gap-1">
          {nav()}
        </nav>

        <div className="mt-auto grid gap-3">
          <p
            className={cn(
              "border-t border-sidebar-border px-2 pt-4 text-xs leading-5 text-sidebar-foreground/60",
              collapsed && "lg:sr-only",
              "md:max-lg:sr-only",
            )}
          >
            {site.description}
          </p>
          <Button
            type="button"
            variant="ghost"
            className="hidden justify-start text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground lg:flex"
            onClick={() => setCollapsed((value) => !value)}
            aria-label={collapsed ? t("app.expand") : t("app.collapse")}
          >
            {collapsed ? <ChevronsRight aria-hidden="true" /> : <ChevronsLeft aria-hidden="true" />}
            <span className={cn(collapsed && "sr-only")}>{t("app.collapse")}</span>
          </Button>
        </div>
      </aside>

      <div className="min-w-0">
        <header className="sticky top-0 z-40 border-b bg-background/85 backdrop-blur supports-[backdrop-filter]:bg-background/65">
          <div className="mx-auto flex min-h-16 w-full max-w-7xl items-center gap-2 px-4 sm:px-6 lg:px-8">
            <Link
              href={localeHref(locale, ROUTES.app)}
              className="flex items-center gap-2 font-heading text-lg font-bold tracking-tight md:hidden"
            >
              <span className="grid size-9 place-items-center rounded-xl bg-primary text-primary-foreground">
                P
              </span>
              {site.name}
            </Link>
            <label className="relative hidden min-w-0 flex-1 sm:block sm:max-w-sm">
              <span className="sr-only">{t("app.search")}</span>
              <Search
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <input
                type="search"
                placeholder={t("app.search")}
                className="min-h-11 w-full rounded-xl border border-input bg-card pr-3 pl-9 text-sm shadow-(--shadow-control) outline-none placeholder:text-muted-foreground focus-visible:ring-3 focus-visible:ring-ring/40"
              />
            </label>
            <span className="ml-auto hidden rounded-full bg-secondary px-3 py-1 text-xs font-bold text-secondary-foreground xl:inline-flex">
              {t("app.foundation")}
            </span>
            <LocaleSwitcher />
            <ThemeToggle />
            <Button type="button" variant="ghost" size="icon" aria-label={t("app.notifications")}>
              <Bell aria-hidden="true" />
            </Button>
            <ButtonLink href={localeHref(locale, ROUTES.content)} className="hidden sm:inline-flex">
              <Plus aria-hidden="true" />
              {t("app.newContent")}
            </ButtonLink>
          </div>
          <div className="border-t px-4 py-2 md:hidden">
            <label>
              <span className="sr-only">{t("app.clientSwitcher")}</span>
              <select
                value={clientId}
                onChange={(event) => setClientId(event.target.value)}
                className="min-h-11 w-full rounded-xl border border-input bg-card px-3 text-sm font-semibold outline-none focus-visible:ring-3 focus-visible:ring-ring/40"
              >
                <option value="all">
                  {t("app.allClients")} · {agencySeed.name}
                </option>
                {agencySeed.clients.map((client) => (
                  <option key={client.id} value={client.id}>
                    {client.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </header>

        <main id="content" className="mx-auto w-full max-w-7xl px-4 pt-6 pb-28 sm:px-6 md:pb-10 lg:px-8">
          {children}
        </main>
      </div>

      <nav
        aria-label={t("nav.mobile")}
        className="fixed inset-x-3 bottom-3 z-50 grid grid-cols-6 gap-1 rounded-2xl border bg-card/95 p-1.5 shadow-(--shadow-overlay) backdrop-blur md:hidden"
      >
        {nav(true)}
      </nav>
    </div>
  );
}
