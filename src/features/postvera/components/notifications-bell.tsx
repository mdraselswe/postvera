"use client";

import { Bell, Check } from "lucide-react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useFormatter, useLocale, useT } from "@/i18n/client";
import { localeHref } from "@/lib/locale-href";
import { cn } from "@/lib/utils";
import { notificationRoute, sortedNotifications, unreadNotificationCount } from "../shell-logic";
import { toastActionError, usePostvera } from "./postvera-state";

/**
 * Notification bell: unread badge, panel of the actor's scoped
 * notifications, per-user mark-read (one/all) through the action API,
 * and links into the relevant workspace page.
 */
export function NotificationsBell() {
  const t = useT();
  const locale = useLocale();
  const formatter = useFormatter();
  const router = useRouter();
  const { data, loading, errorStatus, act, setSelection } = usePostvera();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  const state = data?.state ?? null;
  const notifications = state ? sortedNotifications(state.notifications) : [];
  const unread = unreadNotificationCount(notifications);
  const workspaceName = (workspaceId: string | null) =>
    workspaceId ? state?.workspaces.find((workspace) => workspace.id === workspaceId)?.name : undefined;

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const markRead = async (notificationId?: string) => {
    setBusy(true);
    try {
      await act(
        notificationId ? { type: "notification.read", notificationId } : { type: "notification.read_all" },
      );
    } catch (error) {
      if (error instanceof Error) toastActionError(error);
      else toast.error(t("app.search.error"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div ref={rootRef} className="relative">
      <Button
        ref={buttonRef}
        type="button"
        variant="ghost"
        size="icon"
        aria-label={unread > 0 ? t("app.notifications.unread", { count: unread }) : t("app.notifications")}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="relative"
      >
        <Bell aria-hidden="true" />
        {unread > 0 ? (
          <span
            aria-hidden="true"
            className="text-destructive-foreground absolute -top-0.5 -right-0.5 grid min-h-5 min-w-5 place-items-center rounded-full bg-destructive px-1 text-[11px] font-bold"
          >
            {unread > 99 ? "99+" : unread}
          </span>
        ) : null}
      </Button>
      {open ? (
        <div
          role="dialog"
          aria-label={t("app.notifications")}
          className="absolute right-0 z-50 mt-2 w-[min(92vw,24rem)] overflow-hidden rounded-2xl border bg-card shadow-(--shadow-overlay)"
        >
          <div className="flex items-center justify-between gap-3 border-b px-4 py-3">
            <h2 className="font-heading text-base font-bold">{t("app.notifications")}</h2>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy || unread === 0}
              onClick={() => void markRead()}
            >
              {t("app.notifications.markAllRead")}
            </Button>
          </div>
          <div className="max-h-[min(70dvh,28rem)] overflow-y-auto">
            {loading ? (
              <p className="px-4 py-6 text-sm text-muted-foreground" role="status">
                {t("app.loading")}
              </p>
            ) : errorStatus !== null || !state ? (
              <p className="px-4 py-6 text-sm text-muted-foreground" role="status">
                {t("app.search.error")}
              </p>
            ) : notifications.length === 0 ? (
              <p className="px-4 py-6 text-sm text-muted-foreground">{t("app.notifications.empty")}</p>
            ) : (
              <ul className="divide-y">
                {notifications.map((notification) => {
                  const isUnread = !notification.readAt;
                  const name = workspaceName(notification.workspaceId);
                  return (
                    <li key={notification.id} className={cn(isUnread && "bg-primary/5")}>
                      <div className="flex items-start gap-2 px-4 py-3">
                        <span
                          aria-hidden="true"
                          className={cn(
                            "mt-1.5 size-2 shrink-0 rounded-full",
                            isUnread ? "bg-primary" : "bg-transparent",
                          )}
                        />
                        <button
                          type="button"
                          className="min-w-0 flex-1 text-left"
                          onClick={() => {
                            setOpen(false);
                            if (notification.workspaceId) setSelection(notification.workspaceId);
                            if (isUnread) void markRead(notification.id);
                            const route = notificationRoute(notification);
                            const query = notification.workspaceId
                              ? `?workspace=${encodeURIComponent(notification.workspaceId)}`
                              : "";
                            router.push(`${localeHref(locale, route)}${query}` as Route);
                          }}
                        >
                          <span className="block text-sm font-semibold">
                            {notification.title}
                            {isUnread ? (
                              <span className="sr-only"> ({t("app.notifications.unreadLabel")})</span>
                            ) : null}
                          </span>
                          {notification.body ? (
                            <span className="mt-0.5 block text-sm text-muted-foreground">
                              {notification.body}
                            </span>
                          ) : null}
                          <span className="mt-1 block text-xs text-muted-foreground">
                            {name ? `${name} · ` : ""}
                            {formatter.date(new Date(notification.createdAt))}
                          </span>
                        </button>
                        {isUnread ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            disabled={busy}
                            aria-label={`${t("app.notifications.markRead")}: ${notification.title}`}
                            onClick={() => void markRead(notification.id)}
                          >
                            <Check aria-hidden="true" />
                          </Button>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
