"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { hasPermission } from "@/domain/postvera/permissions";
import { useT } from "@/i18n/client";
import { AccountDeletionPanel } from "./account-deletion-panel";
import { InvitationsPanel } from "./invitations-panel";
import { DashboardFrame } from "./postvera-dashboard";
import { toastActionError } from "./postvera-state";

export function SettingsDashboard() {
  const t = useT();
  const [workspaceId, setWorkspaceId] = useState("");
  return (
    <DashboardFrame title={t("app.settings.title")}>
      {({ state, fullState, act, actor, selectedWorkspaceId, setSelection, integrations }) => {
        const selectedWorkspace = selectedWorkspaceId || workspaceId || fullState.workspaces[0]?.id || "";
        const canConnect =
          Boolean(selectedWorkspace) && hasPermission(actor, "social.connect", selectedWorkspace);
        return (
          <div className="grid gap-6">
            <InvitationsPanel key={actor.userId} state={state} actor={actor} act={act} />
            <AccountDeletionPanel state={fullState} actor={actor} />
            <Card className="p-5">
              <h2 className="font-heading text-lg font-bold">{t("app.settings.connectAccounts")}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{t("app.settings.connectHint")}</p>
              <label className="mt-4 grid gap-1 text-sm font-medium">
                {t("app.settings.clientWorkspace")}
                <select
                  className="min-h-11 rounded-xl border bg-background px-3"
                  value={selectedWorkspace}
                  onChange={(event) => {
                    setWorkspaceId(event.target.value);
                    setSelection(event.target.value);
                  }}
                >
                  {fullState.workspaces.map((workspace) => (
                    <option key={workspace.id} value={workspace.id}>
                      {workspace.name}
                    </option>
                  ))}
                </select>
              </label>
              {!actor.demo && !canConnect ? (
                <p className="mt-4 text-sm text-muted-foreground">{t("app.settings.noConnectPermission")}</p>
              ) : null}
              <div className="mt-4 flex flex-wrap gap-2">
                {!actor.demo && canConnect ? (
                  <>
                    {integrations.meta ? (
                      <a
                        className="inline-flex min-h-11 items-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground"
                        href={`/api/postvera/oauth/meta/start?workspaceId=${selectedWorkspace}`}
                      >
                        {t("app.settings.connectMeta")}
                      </a>
                    ) : (
                      <Button type="button" disabled aria-describedby="pv-meta-not-configured">
                        {t("app.settings.connectMeta")}
                      </Button>
                    )}
                    {integrations.tiktok ? (
                      <a
                        className="inline-flex min-h-11 items-center rounded-xl bg-secondary px-4 text-sm font-semibold text-secondary-foreground"
                        href={`/api/postvera/oauth/tiktok/start?workspaceId=${selectedWorkspace}`}
                      >
                        {t("app.settings.connectTiktok")}
                      </a>
                    ) : (
                      <Button
                        type="button"
                        variant="secondary"
                        disabled
                        aria-describedby="pv-tiktok-not-configured"
                      >
                        {t("app.settings.connectTiktok")}
                      </Button>
                    )}
                  </>
                ) : null}
                {actor.demo && canConnect
                  ? (["facebook", "instagram", "tiktok"] as const).map((platform) => (
                      <Button
                        key={platform}
                        type="button"
                        variant="outline"
                        onClick={() =>
                          act({
                            type: "social.demo_connect",
                            workspaceId: selectedWorkspace,
                            platform,
                          }).catch(toastActionError)
                        }
                      >
                        {t("app.settings.demoPlatform", { platform })}
                      </Button>
                    ))
                  : null}
              </div>
              {!actor.demo && canConnect && !integrations.meta ? (
                <p id="pv-meta-not-configured" className="mt-3 text-sm text-muted-foreground">
                  {t("app.settings.metaNotConfigured")}
                </p>
              ) : null}
              {!actor.demo && canConnect && !integrations.tiktok ? (
                <p id="pv-tiktok-not-configured" className="mt-3 text-sm text-muted-foreground">
                  {t("app.settings.tiktokNotConfigured")}
                </p>
              ) : null}
            </Card>
            <Card className="p-5">
              <h2 className="font-heading text-lg font-bold">{t("app.settings.checklist")}</h2>
              <ul className="mt-3 grid gap-2 text-sm">
                {state.workspaces.map((workspace) => {
                  const checks = [
                    [
                      t("app.settings.check.brandKit"),
                      state.brandKits.some((item) => item.workspaceId === workspace.id),
                    ],
                    [
                      t("app.settings.check.packageQuota"),
                      state.packagePeriods.some((item) => item.workspaceId === workspace.id),
                    ],
                    [
                      t("app.settings.check.postingSlots"),
                      state.postingSlots.some((item) => item.workspaceId === workspace.id),
                    ],
                    [
                      t("app.settings.check.socialAccount"),
                      state.connections.some(
                        (item) => item.workspaceId === workspace.id && item.status === "connected",
                      ),
                    ],
                    [
                      t("app.settings.check.firstContent"),
                      state.contents.some((item) => item.workspaceId === workspace.id),
                    ],
                    [
                      t("app.settings.check.firstSchedule"),
                      state.publications.some((item) => item.workspaceId === workspace.id),
                    ],
                  ] as const;
                  return (
                    <li key={workspace.id} className="rounded-xl border p-3">
                      <strong>{workspace.name}</strong>
                      <span className="mt-1 block text-muted-foreground">
                        {checks.map(([label, done]) => `${done ? "✓" : "○"} ${label}`).join(" · ")}
                      </span>
                      {hasPermission(actor, "data.export", workspace.id) ? (
                        <a
                          className="mt-2 inline-block font-semibold text-primary underline"
                          href={`/api/postvera/export?workspaceId=${workspace.id}`}
                        >
                          {t("app.deletion.exportWorkspace")}
                        </a>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </Card>
            <Card className="p-5">
              <h2 className="font-heading text-lg font-bold">{t("app.settings.usagePlan")}</h2>
              {fullState.planLimits.map((limits) => (
                <p key={limits.organizationId} className="mt-2 text-sm text-muted-foreground">
                  {t("app.settings.planLine", {
                    plan: limits.plan,
                    workspaces: fullState.workspaces.length,
                    maxWorkspaces: limits.maxWorkspaces,
                    social: fullState.connections.length,
                    maxSocial: limits.maxSocialAccounts,
                    members: fullState.members.length,
                    maxMembers: limits.maxTeamMembers,
                    storage: (
                      fullState.media.reduce((sum, item) => sum + item.sizeBytes, 0) / 1048576
                    ).toFixed(1),
                    contents: fullState.contents.length,
                    maxContents: limits.maxMonthlyContents,
                    published: fullState.publications.filter((item) => item.status === "published").length,
                  })}
                </p>
              ))}
              <p className="mt-2 text-sm text-muted-foreground">{t("app.settings.manualBilling")}</p>
            </Card>
            {actor.role === "platform_admin" ? (
              <Card className="p-5">
                <h2 className="font-heading text-lg font-bold">{t("app.settings.adminSupport")}</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  {t("app.settings.adminLine", {
                    organizations: fullState.organizations.length,
                    workspaces: fullState.workspaces.length,
                    attention: fullState.connections.filter((item) => item.status !== "connected").length,
                    failedHeld: fullState.publications.filter((item) =>
                      ["failed", "held"].includes(item.status),
                    ).length,
                    outbox: fullState.outbox.length,
                  })}
                </p>
                <ul className="mt-3 grid gap-1 text-sm">
                  {fullState.auditLogs.slice(0, 10).map((log) => (
                    <li key={log.id}>
                      {log.action} · {log.entityType} · {log.createdAt}
                    </li>
                  ))}
                </ul>
              </Card>
            ) : null}
            <section className="grid gap-3" aria-label={t("app.settings.socialConnections")}>
              {state.connections.map((connection) => (
                <Card key={connection.id} id={`pv-connection-${connection.id}`} className="p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="font-semibold">
                        {connection.displayName} · {connection.platform}
                      </p>
                      <p className="text-sm text-muted-foreground">
                        {state.workspaces.find((item) => item.id === connection.workspaceId)?.name}
                        {" · "}
                        {connection.mode.replaceAll("_", " ")}
                        {connection.username ? ` · @${connection.username}` : ""}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {t("app.settings.health", {
                          value: connection.lastHealthCheckAt ?? t("app.settings.notChecked"),
                        })}
                      </p>
                    </div>
                    <Badge>{connection.status.replaceAll("_", " ")}</Badge>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {hasPermission(actor, "social.connect", connection.workspaceId) ? (
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() =>
                          act({ type: "social.health", connectionId: connection.id }).catch(toastActionError)
                        }
                      >
                        {t("app.settings.checkHealth")}
                      </Button>
                    ) : null}
                    {connection.status !== "disconnected" &&
                    hasPermission(actor, "social.disconnect", connection.workspaceId) ? (
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() =>
                          act({ type: "social.disconnect", connectionId: connection.id }).catch(
                            toastActionError,
                          )
                        }
                      >
                        {t("app.settings.disconnect")}
                      </Button>
                    ) : null}
                  </div>
                </Card>
              ))}
              {state.connections.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t("app.settings.noSocial")}</p>
              ) : null}
            </section>
          </div>
        );
      }}
    </DashboardFrame>
  );
}
