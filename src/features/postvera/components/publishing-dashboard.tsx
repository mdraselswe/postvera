"use client";

import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { hasPermission } from "@/domain/postvera/permissions";
import { formatInTimezone } from "@/domain/postvera/scheduling";
import { useT } from "@/i18n/client";
import { DashboardFrame } from "./postvera-dashboard";
import { toastActionError } from "./postvera-state";

export function PublishingDashboard() {
  const t = useT();
  return (
    <DashboardFrame title={t("app.publishing.title")}>
      {({ state, actor, act }) => (
        <div className="grid gap-6">
          <div className="flex flex-wrap gap-2">
            {state.workspaces.some((workspace) => hasPermission(actor, "publishing.retry", workspace.id)) ? (
              <Button
                type="button"
                onClick={() =>
                  act({ type: "publishing.process_due" })
                    .then(() => toast.success(t("app.saved")))
                    .catch(toastActionError)
                }
              >
                {t("app.publishing.processDue")}
              </Button>
            ) : null}
          </div>
          <section className="grid gap-3" aria-label={t("app.publishing.publications")}>
            {state.publications.map((publication) => {
              const content = state.contents.find((item) => item.id === publication.contentId);
              const attempts = state.attempts.filter((item) => item.publicationId === publication.id);
              return (
                <Card key={publication.id} id={`pv-publication-${publication.id}`} className="p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="font-semibold">
                        {content?.title} · {publication.platform}
                      </p>
                      <p className="text-sm text-muted-foreground">
                        {formatInTimezone(publication.scheduledAtUtc, publication.timezone)} ·{" "}
                        {t("app.publishing.attempts", { count: publication.attemptCount })}
                      </p>
                      {publication.lastErrorMessage ? (
                        <p className="mt-1 text-sm text-destructive">
                          {publication.lastErrorCode}: {publication.lastErrorMessage}
                        </p>
                      ) : null}
                      {publication.externalUrl ? (
                        <p className="mt-1 text-sm">
                          <a
                            className="font-semibold text-primary underline"
                            href={publication.externalUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            {t("app.publishing.viewPost")}
                          </a>
                        </p>
                      ) : null}
                      {attempts.length > 0 ? (
                        <p className="mt-1 text-xs text-muted-foreground">
                          {t("app.publishing.lastAttempt", { status: attempts[0]?.status ?? "" })}
                          {attempts[0]?.errorCode ? ` (${attempts[0].errorCode})` : ""}
                        </p>
                      ) : null}
                    </div>
                    <Badge>{publication.status.replaceAll("_", " ")}</Badge>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {["failed", "held", "paused"].includes(publication.status) &&
                    hasPermission(actor, "publishing.retry", publication.workspaceId) ? (
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() =>
                          act({ type: "publication.retry", publicationId: publication.id }).catch(
                            toastActionError,
                          )
                        }
                      >
                        {t("app.publishing.retry")}
                      </Button>
                    ) : null}
                    {["scheduled", "waiting_approval", "held", "paused"].includes(publication.status) &&
                    hasPermission(actor, "content.schedule", publication.workspaceId) ? (
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() =>
                          act({ type: "publication.cancel", publicationId: publication.id }).catch(
                            toastActionError,
                          )
                        }
                      >
                        {t("app.publishing.cancel")}
                      </Button>
                    ) : null}
                  </div>
                </Card>
              );
            })}
            {state.publications.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("app.publishing.none")}</p>
            ) : null}
          </section>
          <Card className="p-5">
            <h2 className="font-heading text-lg font-bold">{t("app.publishing.notificationsAudit")}</h2>
            <ul className="mt-3 grid gap-2 text-sm">
              {state.notifications.slice(0, 8).map((item) => (
                <li key={item.id} className="rounded-xl bg-muted/50 px-3 py-2">
                  <strong>{item.title}</strong>
                  {item.readAt ? "" : ` · ${t("app.publishing.unread")}`} — {item.body}
                </li>
              ))}
              {state.auditLogs.slice(0, 8).map((item) => (
                <li key={item.id} className="rounded-xl border px-3 py-2">
                  {item.action} · {item.entityType} · {item.actorId}
                </li>
              ))}
            </ul>
          </Card>
        </div>
      )}
    </DashboardFrame>
  );
}

export function AgencyHomeDashboard() {
  const t = useT();
  return (
    <DashboardFrame title={t("app.nav.home")}>
      {({ state }) => {
        const scheduled = state.publications.filter((item) => item.status === "scheduled").length;
        const published = state.publications.filter((item) => item.status === "published").length;
        const waiting = state.contents.filter((item) => item.status === "waiting_approval").length;
        const attention = state.publications.filter((item) =>
          ["failed", "held"].includes(item.status),
        ).length;
        const stats = [
          [t("app.home.scheduled"), scheduled],
          [t("app.home.published"), published],
          [t("app.home.approval"), waiting],
          [t("app.home.attention"), attention],
        ] as const;
        return (
          <div className="grid gap-6">
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {stats.map(([label, value]) => (
                <Card key={label} className="p-5">
                  <p className="text-sm font-semibold text-muted-foreground">{label}</p>
                  <p className="mt-2 font-heading text-4xl font-bold tabular-nums">{value}</p>
                </Card>
              ))}
            </div>
            <Card className="p-5">
              <h2 className="font-heading text-lg font-bold">{t("app.home.next")}</h2>
              <ul className="mt-3 grid gap-2 text-sm">
                {state.publications
                  .filter((item) => item.status === "scheduled")
                  .slice(0, 8)
                  .map((item) => (
                    <li
                      key={item.id}
                      className="flex flex-wrap justify-between gap-2 rounded-xl border px-3 py-2"
                    >
                      <span>
                        {state.contents.find((content) => content.id === item.contentId)?.title} ·{" "}
                        {item.platform}
                      </span>
                      <span className="text-muted-foreground">
                        {formatInTimezone(item.scheduledAtUtc, item.timezone)}
                      </span>
                    </li>
                  ))}
              </ul>
            </Card>
            <Card className="p-5">
              <h2 className="font-heading text-lg font-bold">{t("app.home.package")}</h2>
              <ul className="mt-3 grid gap-2 text-sm">
                {state.workspaces.map((workspace) => {
                  const period = state.packagePeriods.find((item) => item.workspaceId === workspace.id);
                  return (
                    <li key={workspace.id} className="flex justify-between gap-2">
                      <span>
                        {workspace.name} · {workspace.approvalMode}
                      </span>
                      <span className="text-muted-foreground">
                        {t("app.home.quota", { count: period?.quotaTotal ?? 0 })}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </Card>
          </div>
        );
      }}
    </DashboardFrame>
  );
}
