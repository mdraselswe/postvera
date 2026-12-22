"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { hasPermission } from "@/domain/postvera/permissions";
import { AccountDeletionPanel } from "./account-deletion-panel";
import { InvitationsPanel } from "./invitations-panel";
import { DashboardFrame } from "./postvera-dashboard";

export function SettingsDashboard() {
  const [workspaceId, setWorkspaceId] = useState("");
  return (
    <DashboardFrame title="Settings & social connections">
      {({ state, fullState, act, actor, selectedWorkspaceId, setSelection }) => {
        const selectedWorkspace = selectedWorkspaceId || workspaceId || fullState.workspaces[0]?.id || "";
        const canConnect =
          Boolean(selectedWorkspace) && hasPermission(actor, "social.connect", selectedWorkspace);
        return (
          <div className="grid gap-6">
            <InvitationsPanel key={actor.userId} state={state} actor={actor} act={act} />
            <AccountDeletionPanel state={fullState} actor={actor} />
            <Card className="p-5">
              <h2 className="font-heading text-lg font-bold">Connect accounts</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Clients connect their own accounts through official OAuth. Postvera never asks for social
                passwords. Meta Advanced Access and TikTok audit are external approvals.
              </p>
              <label className="mt-4 grid gap-1 text-sm font-medium">
                Client workspace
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
              <div className="mt-4 flex flex-wrap gap-2">
                {!actor.demo && canConnect ? (
                  <>
                    <a
                      className="inline-flex min-h-11 items-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground"
                      href={`/api/postvera/oauth/meta/start?workspaceId=${selectedWorkspace}`}
                    >
                      Connect Facebook + Instagram
                    </a>
                    <a
                      className="inline-flex min-h-11 items-center rounded-xl bg-secondary px-4 text-sm font-semibold text-secondary-foreground"
                      href={`/api/postvera/oauth/tiktok/start?workspaceId=${selectedWorkspace}`}
                    >
                      Connect TikTok
                    </a>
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
                          }).catch((error: Error) => toast.error(error.message))
                        }
                      >
                        Demo {platform}
                      </Button>
                    ))
                  : null}
              </div>
            </Card>
            <Card className="p-5">
              <h2 className="font-heading text-lg font-bold">Pilot onboarding checklist</h2>
              <ul className="mt-3 grid gap-2 text-sm">
                {state.workspaces.map((workspace) => {
                  const checks = [
                    ["Brand kit", state.brandKits.some((item) => item.workspaceId === workspace.id)],
                    ["Package quota", state.packagePeriods.some((item) => item.workspaceId === workspace.id)],
                    ["Posting slots", state.postingSlots.some((item) => item.workspaceId === workspace.id)],
                    [
                      "Social account",
                      state.connections.some(
                        (item) => item.workspaceId === workspace.id && item.status === "connected",
                      ),
                    ],
                    ["First content", state.contents.some((item) => item.workspaceId === workspace.id)],
                    ["First schedule", state.publications.some((item) => item.workspaceId === workspace.id)],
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
                          Export workspace data (no tokens)
                        </a>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </Card>
            <Card className="p-5">
              <h2 className="font-heading text-lg font-bold">Usage & plan</h2>
              {fullState.planLimits.map((limits) => (
                <p key={limits.organizationId} className="mt-2 text-sm text-muted-foreground">
                  Plan {limits.plan}: {fullState.workspaces.length}/{limits.maxWorkspaces} workspaces ·{" "}
                  {fullState.connections.length}/{limits.maxSocialAccounts} social accounts ·{" "}
                  {fullState.members.length}/{limits.maxTeamMembers} team members ·{" "}
                  {(fullState.media.reduce((sum, item) => sum + item.sizeBytes, 0) / 1048576).toFixed(1)} MB
                  storage · {fullState.contents.length}/{limits.maxMonthlyContents} contents ·{" "}
                  {fullState.publications.filter((item) => item.status === "published").length} published
                </p>
              ))}
              <p className="mt-2 text-sm text-muted-foreground">
                Manual onboarding is active. Online billing provider is not selected or purchased.
              </p>
            </Card>
            {actor.role === "platform_admin" ? (
              <Card className="p-5">
                <h2 className="font-heading text-lg font-bold">Admin support view</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  {fullState.organizations.length} organizations · {fullState.workspaces.length} workspaces ·{" "}
                  {fullState.connections.filter((item) => item.status !== "connected").length} connections
                  needing attention ·{" "}
                  {fullState.publications.filter((item) => ["failed", "held"].includes(item.status)).length}{" "}
                  failed/held publications · {fullState.outbox.length} outbox events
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
            <section className="grid gap-3" aria-label="Social connections">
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
                        Health: {connection.lastHealthCheckAt ?? "not checked"}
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
                          act({ type: "social.health", connectionId: connection.id }).catch((error: Error) =>
                            toast.error(error.message),
                          )
                        }
                      >
                        Check health
                      </Button>
                    ) : null}
                    {connection.status !== "disconnected" &&
                    hasPermission(actor, "social.disconnect", connection.workspaceId) ? (
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() =>
                          act({ type: "social.disconnect", connectionId: connection.id }).catch(
                            (error: Error) => toast.error(error.message),
                          )
                        }
                      >
                        Disconnect
                      </Button>
                    ) : null}
                  </div>
                </Card>
              ))}
              {state.connections.length === 0 ? (
                <p className="text-sm text-muted-foreground">No social accounts connected yet.</p>
              ) : null}
            </section>
          </div>
        );
      }}
    </DashboardFrame>
  );
}
