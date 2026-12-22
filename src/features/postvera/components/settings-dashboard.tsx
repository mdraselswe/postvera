"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DashboardFrame } from "./postvera-dashboard";

export function SettingsDashboard() {
  const [workspaceId, setWorkspaceId] = useState("");
  return (
    <DashboardFrame title="Settings & social connections">
      {({ state, act, actor }) => {
        const selectedWorkspace = workspaceId || state.workspaces[0]?.id || "";
        return (
          <div className="grid gap-6">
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
                  onChange={(event) => setWorkspaceId(event.target.value)}
                >
                  {state.workspaces.map((workspace) => (
                    <option key={workspace.id} value={workspace.id}>
                      {workspace.name}
                    </option>
                  ))}
                </select>
              </label>
              <div className="mt-4 flex flex-wrap gap-2">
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
                {actor.demo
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
            <section className="grid gap-3" aria-label="Social connections">
              {state.connections.map((connection) => (
                <Card key={connection.id} className="p-4">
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
                    {connection.status !== "disconnected" ? (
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
