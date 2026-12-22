"use client";

import { Search } from "lucide-react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useId, useRef, useState, type KeyboardEvent } from "react";
import { useLocale, useT } from "@/i18n/client";
import type { MessageKey } from "@/i18n/messages";
import { localeHref } from "@/lib/locale-href";
import { cn } from "@/lib/utils";
import { searchPostvera, type SearchKind, type SearchResult } from "../shell-logic";
import { usePostvera } from "./postvera-state";

const KIND_LABEL: Record<SearchKind, MessageKey> = {
  workspace: "app.nav.clients",
  content: "app.nav.content",
  media: "app.nav.media",
  publication: "app.nav.publishing",
  connection: "app.nav.settings",
  comment: "app.nav.calendar",
};

/**
 * Global search over the actor's authorized scoped state (clients,
 * content, media, publications, connections, comments). Combobox +
 * listbox with arrow/enter/escape; choosing a result switches the
 * workspace context and highlights the entity on its page.
 */
export function GlobalSearch({ autoFocus = false }: { autoFocus?: boolean }) {
  const t = useT();
  const locale = useLocale();
  const router = useRouter();
  const { data, errorStatus, loading, setSelection, setHighlight } = usePostvera();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const optionId = (index: number) => `${listId}-option-${index}`;

  const state = data?.state ?? null;
  const results: SearchResult[] = state && query.trim() ? searchPostvera(state, query) : [];
  const showPanel = open && query.trim().length > 0;

  const choose = (result: SearchResult) => {
    setOpen(false);
    setQuery("");
    setSelection(result.workspaceId);
    setHighlight(result.key);
    router.push(
      `${localeHref(locale, result.route)}?workspace=${encodeURIComponent(result.workspaceId)}&highlight=${encodeURIComponent(result.key)}` as Route,
    );
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!showPanel) {
        setOpen(true);
        return;
      }
      if (results.length === 0) return;
      setActiveIndex((index) =>
        event.key === "ArrowDown"
          ? (index + 1) % results.length
          : (index - 1 + results.length) % results.length,
      );
    } else if (event.key === "Home" && showPanel && results.length > 0) {
      event.preventDefault();
      setActiveIndex(0);
    } else if (event.key === "End" && showPanel && results.length > 0) {
      event.preventDefault();
      setActiveIndex(results.length - 1);
    } else if (event.key === "Enter" && showPanel) {
      const result = results[activeIndex] ?? results[0];
      if (result) {
        event.preventDefault();
        choose(result);
      }
    } else if (event.key === "Escape") {
      setOpen(false);
    }
  };

  return (
    <div className="relative min-w-0 flex-1">
      <Search
        className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
        aria-hidden="true"
      />
      <input
        ref={inputRef}
        type="search"
        role="combobox"
        aria-label={t("app.search")}
        aria-expanded={showPanel}
        aria-controls={showPanel && results.length > 0 ? listId : undefined}
        aria-activedescendant={showPanel && results.length > 0 ? optionId(activeIndex) : undefined}
        aria-autocomplete="list"
        autoComplete="off"
        autoFocus={autoFocus}
        placeholder={t("app.search")}
        value={query}
        disabled={Boolean(data && !state)}
        onChange={(event) => {
          setQuery(event.target.value);
          setActiveIndex(0);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => window.setTimeout(() => setOpen(false), 120)}
        onKeyDown={onKeyDown}
        className="min-h-11 w-full rounded-xl border border-input bg-card pr-3 pl-9 text-sm shadow-(--shadow-control) outline-none placeholder:text-muted-foreground focus-visible:ring-3 focus-visible:ring-ring/40 disabled:opacity-60"
      />
      {showPanel ? (
        <div className="absolute inset-x-0 top-full z-50 mt-2 overflow-hidden rounded-2xl border bg-card shadow-(--shadow-overlay)">
          {loading || !state ? (
            <p className="px-4 py-3 text-sm text-muted-foreground" role="status">
              {errorStatus !== null ? t("app.search.error") : t("app.loading")}
            </p>
          ) : results.length === 0 ? (
            <p className="px-4 py-3 text-sm text-muted-foreground" role="status">
              {t("app.search.noResults", { query: query.trim() })}
            </p>
          ) : (
            <ul
              id={listId}
              role="listbox"
              aria-label={t("app.search.results")}
              className="max-h-80 overflow-y-auto py-1"
            >
              {results.map((result, index) => (
                <li
                  key={result.key}
                  id={optionId(index)}
                  role="option"
                  aria-selected={index === activeIndex}
                  className={cn(
                    "cursor-pointer px-4 py-2.5",
                    index === activeIndex && "bg-accent text-accent-foreground",
                  )}
                  onMouseEnter={() => setActiveIndex(index)}
                  onMouseDown={(event) => {
                    event.preventDefault();
                    choose(result);
                  }}
                >
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 truncate text-sm font-semibold">{result.title}</span>
                    <span className="shrink-0 text-[11px] font-bold tracking-wide text-muted-foreground uppercase">
                      {t(KIND_LABEL[result.kind])}
                    </span>
                  </span>
                  <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                    {result.workspaceName}
                    {result.subtitle ? ` · ${result.subtitle}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}
