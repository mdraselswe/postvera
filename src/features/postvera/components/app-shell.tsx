"use client";

import {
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
import type { Route } from "next";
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
import { ALL_WORKSPACES } from "../shell-logic";
import { GlobalSearch } from "./global-search";
import { NotificationsBell } from "./notifications-bell";
import { PostveraStateProvider, usePostvera } from "./postvera-state";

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

function Shell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const locale = useLocale();
  const t = useT();
  const { data, loading, selection, setSelection, selectedWorkspaceId } = usePostvera();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);

  const state = data?.state ?? null;
  const organizationName = state?.organizations[0]?.name ?? site.name;
  const workspaces = state?.workspaces ?? [];
  const workspaceQuery = selectedWorkspaceId ? `?workspace=${encodeURIComponent(selectedWorkspaceId)}` : "";
  const newContentHref = `${localeHref(locale, ROUTES.content)}${workspaceQuery}` as Route;

  const nav = (mobile = false) =>
    APP_NAV_LINKS.map((link) => {
      const href = localeHref(locale, link.href);
      const Icon = ICONS[link.href] ?? Home;
      const active = isActive(pathname, href);
      return (
        <Link
          key={link.href}
          href={`${href}${workspaceQuery}` as Route}
          aria-current={active ? "page" : undefined}
          className={cn(
            mobile
              ? "flex min-h-11 min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl px-0.5 text-[10px] font-semibold"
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
          <span
            className={cn(
              mobile && "w-full truncate text-center",
              !mobile && collapsed && "lg:sr-only",
              !mobile && "md:max-lg:sr-only",
            )}
          >
            {t(link.label)}
          </span>
        </Link>
      );
    });

  const switcher = (id: string, className: string) =>
    workspaces.length === 0 ? (
      <p className={cn("flex min-h-11 items-center px-3 text-sm font-semibold", className)}>
        {loading ? t("app.loading") : t("app.noWorkspace")}
      </p>
    ) : workspaces.length === 1 ? (
      <p id={id} className={cn("flex min-h-11 items-center truncate px-3 text-sm font-semibold", className)}>
        {workspaces[0]?.name}
      </p>
    ) : (
      <select
        id={id}
        aria-label={t("app.clientSwitcher")}
        value={selection}
        onChange={(event) => setSelection(event.target.value)}
        className={cn("min-h-11 w-full rounded-xl border px-3 text-sm font-semibold outline-none", className)}
      >
        <option value={ALL_WORKSPACES}>{t("app.allClients")}</option>
        {workspaces.map((workspace) => (
          <option key={workspace.id} value={workspace.id}>
            {workspace.name}
          </option>
        ))}
      </select>
    );

  return (
    <div
      className={cn(
        "min-h-dvh bg-background text-foreground md:grid md:grid-cols-[5rem_1fr]",
        collapsed ? "lg:grid-cols-[5rem_1fr]" : "lg:grid-cols-[16rem_1fr]",
      )}
    >
      <aside
        className={cn(
          "sticky top-0 hidden h-dvh flex-col bg-[linear-gradient(180deg,var(--sidebar),var(--sidebar-accent))] px-3 py-5 text-sidebar-foreground md:flex",
          collapsed && "lg:px-2",
        )}
      >
        <Link
          href={`${localeHref(locale, ROUTES.app)}${workspaceQuery}` as Route}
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
            {t("app.organization")}
          </p>
          <p
            className={cn(
              "mt-1 truncate text-sm font-semibold",
              collapsed && "lg:sr-only",
              "md:max-lg:sr-only",
            )}
          >
            {organizationName}
          </p>
          <div className="mt-3">
            {switcher(
              "workspace-switcher",
              "border-sidebar-border bg-sidebar text-sidebar-foreground focus-visible:ring-3 focus-visible:ring-sidebar-ring/50",
            )}
          </div>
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
            aria-expanded={!collapsed}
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
              href={`${localeHref(locale, ROUTES.app)}${workspaceQuery}` as Route}
              className="flex items-center gap-2 font-heading text-lg font-bold tracking-tight md:hidden"
            >
              <span className="grid size-9 place-items-center rounded-xl bg-primary text-primary-foreground">
                P
              </span>
              {site.name}
            </Link>
            <div className="hidden min-w-0 flex-1 sm:block sm:max-w-sm">
              <GlobalSearch />
            </div>
            {data?.actor.demo ? (
              <span className="ml-auto hidden rounded-full bg-warning/15 px-3 py-1 text-xs font-bold text-foreground xl:inline-flex">
                {t("app.demoShort")}
              </span>
            ) : null}
            <div className="ml-auto flex items-center gap-1 sm:ml-0">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="sm:hidden"
                aria-label={t("app.search")}
                aria-expanded={mobileSearchOpen}
                onClick={() => setMobileSearchOpen((value) => !value)}
              >
                <Search aria-hidden="true" />
              </Button>
              <LocaleSwitcher />
              <ThemeToggle />
              <NotificationsBell />
              <ButtonLink
                href={newContentHref}
                size="icon"
                className="sm:hidden"
                aria-label={t("app.newContent")}
              >
                <Plus aria-hidden="true" />
              </ButtonLink>
              <ButtonLink href={newContentHref} className="hidden sm:inline-flex">
                <Plus aria-hidden="true" />
                {t("app.newContent")}
              </ButtonLink>
            </div>
          </div>
          {mobileSearchOpen ? (
            <div className="border-t px-4 py-2 sm:hidden">
              <GlobalSearch autoFocus />
            </div>
          ) : null}
          <div className="border-t px-4 py-2 md:hidden">
            <p className="mb-1 truncate text-xs font-semibold text-muted-foreground">{organizationName}</p>
            {switcher(
              "workspace-switcher-mobile",
              "border-input bg-card focus-visible:ring-3 focus-visible:ring-ring/40",
            )}
          </div>
        </header>

        <main id="content" className="mx-auto w-full max-w-7xl px-4 pt-6 pb-28 sm:px-6 md:pb-10 lg:px-8">
          {children}
        </main>
      </div>

      <nav
        aria-label={t("nav.mobile")}
        className="fixed inset-x-3 bottom-3 z-50 grid grid-cols-7 gap-1 rounded-2xl border bg-card/95 p-1.5 shadow-(--shadow-overlay) backdrop-blur md:hidden"
      >
        {nav(true)}
      </nav>
    </div>
  );
}

/** App shell with the shared Postvera state (switcher, search, bell). */
export function AppShell({ children }: { children: ReactNode }) {
  return (
    <PostveraStateProvider>
      <Shell>{children}</Shell>
    </PostveraStateProvider>
  );
}
