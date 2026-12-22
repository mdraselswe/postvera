"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { ActorContext, PostveraState } from "@/domain/postvera/types";
import { useT } from "@/i18n/client";

interface StateResponse {
  actor: ActorContext;
  onboardingRequired: boolean;
  state: PostveraState | null;
}

const DEMO_ACTORS = [
  ["demo-agency-owner", "Agency owner"],
  ["demo-creator", "Content creator (A+B only)"],
  ["demo-client-a", "Client A owner"],
  ["demo-business-owner", "Business owner"],
  ["demo-platform-admin", "Platform admin"],
] as const;

export function usePostveraState() {
  const [data, setData] = useState<StateResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [actorId, setActorId] = useState("demo-agency-owner");

  const load = async (nextActor = actorId) => {
    const response = await fetch("/api/postvera/state", {
      headers: { "x-postvera-demo-actor": nextActor },
      cache: "no-store",
    });
    if (!response.ok) throw new Error("state");
    setData((await response.json()) as StateResponse);
  };

  useEffect(() => {
    let cancelled = false;
    fetch("/api/postvera/state", {
      headers: { "x-postvera-demo-actor": "demo-agency-owner" },
      cache: "no-store",
    })
      .then(async (response) => {
        if (!response.ok) throw new Error("state");
        return (await response.json()) as StateResponse;
      })
      .then((body) => {
        if (!cancelled) setData(body);
      })
      .catch(() => {
        if (!cancelled) setError("state");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const act = async (payload: Record<string, unknown>) => {
    const response = await fetch("/api/postvera/action", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-postvera-demo-actor": actorId,
      },
      body: JSON.stringify(payload),
    });
    const body = (await response.json()) as StateResponse & { error?: string };
    if (!response.ok) throw new Error(body.error ?? "Action failed");
    setData(body);
    return body;
  };

  const switchActor = async (nextActor: string) => {
    setActorId(nextActor);
    await load(nextActor);
  };

  return { data, error, actorId, switchActor, act, reload: () => load() };
}

export function DashboardFrame({
  title,
  children,
}: {
  title: string;
  children: (ctx: {
    state: PostveraState;
    actor: ActorContext;
    act: ReturnType<typeof usePostveraState>["act"];
  }) => ReactNode;
}) {
  const t = useT();
  const { data, error, actorId, switchActor, act, reload } = usePostveraState();
  if (error) {
    return (
      <Card className="p-6">
        <h1 className="font-heading text-2xl font-bold">{title}</h1>
        <p className="mt-2 text-muted-foreground">{t("app.error")}</p>
        <Button className="mt-4" onClick={() => reload().catch(() => undefined)}>
          {t("app.retry")}
        </Button>
      </Card>
    );
  }
  if (!data) return <p className="text-muted-foreground">{t("app.loading")}</p>;
  if (data.onboardingRequired || !data.state) {
    return (
      <Card className="p-6">
        <h1 className="font-heading text-2xl font-bold">{title}</h1>
        <p className="mt-2 text-muted-foreground">{t("app.onboarding")}</p>
      </Card>
    );
  }
  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-heading text-3xl font-bold tracking-tight">{title}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {data.actor.name} · {data.actor.role.replaceAll("_", " ")}
          </p>
        </div>
        {data.actor.demo ? (
          <label className="grid gap-1 text-xs font-semibold text-muted-foreground">
            {t("app.actor")}
            <select
              value={actorId}
              onChange={(event) => switchActor(event.target.value).catch(() => undefined)}
              className="min-h-11 rounded-xl border border-input bg-card px-3 text-sm text-foreground"
            >
              {DEMO_ACTORS.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>
      {data.actor.demo ? (
        <p className="rounded-2xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm font-semibold">
          {t("app.demo")}
        </p>
      ) : null}
      {children({ state: data.state, actor: data.actor, act })}
    </div>
  );
}

export function ClientsDashboard() {
  const t = useT();
  return (
    <DashboardFrame title={t("app.clients.title")}>
      {({ state, act }) => (
        <div className="grid gap-6 xl:grid-cols-[1.4fr_1fr]">
          <section className="grid gap-3" aria-label={t("app.workspaces")}>
            {state.workspaces.map((workspace) => {
              const period = state.packagePeriods.find((item) => item.workspaceId === workspace.id);
              const kit = state.brandKits.find((item) => item.workspaceId === workspace.id);
              return (
                <Card key={workspace.id} className="p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h2 className="font-heading text-xl font-bold">{workspace.name}</h2>
                      <p className="text-sm text-muted-foreground">
                        {workspace.industry || "—"} · {workspace.timezone}
                      </p>
                    </div>
                    <Badge>{workspace.approvalMode}</Badge>
                  </div>
                  <p className="mt-3 text-sm">
                    {t("app.quota")}: {period?.quotaTotal ?? 0} · {t("app.brandKit")}: {kit?.tone || "—"}
                  </p>
                  <form
                    className="mt-4 flex flex-wrap gap-2"
                    onSubmit={(event: FormEvent<HTMLFormElement>) => {
                      event.preventDefault();
                      const form = new FormData(event.currentTarget);
                      act({
                        type: "workspace.update",
                        workspaceId: workspace.id,
                        approvalMode: String(form.get("approvalMode")),
                        paused: form.get("paused") === "on",
                      })
                        .then(() => toast.success(t("app.saved")))
                        .catch((error: Error) => toast.error(error.message));
                    }}
                  >
                    <select
                      name="approvalMode"
                      defaultValue={workspace.approvalMode}
                      aria-label={t("app.approvalMode")}
                      className="min-h-11 rounded-xl border border-input bg-card px-3 text-sm"
                    >
                      <option value="direct">Direct</option>
                      <option value="approval">Client Approval</option>
                      <option value="notify">Notify-only</option>
                    </select>
                    <label className="flex min-h-11 items-center gap-2 text-sm font-semibold">
                      <input type="checkbox" name="paused" defaultChecked={workspace.paused} />
                      Paused
                    </label>
                    <Button type="submit" variant="secondary">
                      {t("app.save")}
                    </Button>
                  </form>
                </Card>
              );
            })}
          </section>
          <div className="grid content-start gap-6">
            <Card className="p-5">
              <h2 className="font-heading text-lg font-bold">{t("app.createWorkspace")}</h2>
              <form
                className="mt-4 grid gap-3"
                onSubmit={(event: FormEvent<HTMLFormElement>) => {
                  event.preventDefault();
                  const formElement = event.currentTarget;
                  const form = new FormData(formElement);
                  act({
                    type: "workspace.create",
                    name: String(form.get("name")),
                    industry: String(form.get("industry")),
                    timezone: String(form.get("timezone")),
                    approvalMode: String(form.get("approvalMode")),
                    quotaTotal: Number(form.get("quotaTotal")),
                  })
                    .then(() => {
                      formElement.reset();
                      toast.success(t("app.saved"));
                    })
                    .catch((error: Error) => toast.error(error.message));
                }}
              >
                <Label>
                  {t("app.workspaceName")}
                  <Input name="name" required minLength={2} />
                </Label>
                <Label>
                  {t("app.industry")}
                  <Input name="industry" />
                </Label>
                <Label>
                  {t("app.timezone")}
                  <Input name="timezone" defaultValue="Asia/Dhaka" required />
                </Label>
                <Label>
                  {t("app.approvalMode")}
                  <select
                    name="approvalMode"
                    className="min-h-11 w-full rounded-xl border border-input bg-card px-3"
                  >
                    <option value="direct">Direct (default)</option>
                    <option value="approval">Client Approval</option>
                    <option value="notify">Notify-only</option>
                  </select>
                </Label>
                <Label>
                  {t("app.quota")}
                  <Input name="quotaTotal" type="number" min={0} defaultValue={12} />
                </Label>
                <Button type="submit">{t("app.create")}</Button>
              </form>
            </Card>
            <Card className="p-5">
              <h2 className="font-heading text-lg font-bold">{t("app.invite")}</h2>
              <form
                className="mt-4 grid gap-3"
                onSubmit={(event: FormEvent<HTMLFormElement>) => {
                  event.preventDefault();
                  const form = new FormData(event.currentTarget);
                  act({
                    type: "member.invite",
                    email: String(form.get("email")),
                    role: String(form.get("role")),
                    workspaceId: String(form.get("workspaceId")) || null,
                  })
                    .then(() => toast.success(t("app.saved")))
                    .catch((error: Error) => toast.error(error.message));
                }}
              >
                <Label>
                  {t("app.email")}
                  <Input name="email" type="email" required />
                </Label>
                <Label>
                  {t("app.role")}
                  <select name="role" className="min-h-11 w-full rounded-xl border border-input bg-card px-3">
                    <option value="content_creator">Content creator</option>
                    <option value="agency_manager">Agency manager</option>
                    <option value="client_owner">Client owner</option>
                    <option value="client_approver">Client approver</option>
                    <option value="client_viewer">Client viewer</option>
                  </select>
                </Label>
                <Label>
                  {t("app.workspaces")}
                  <select
                    name="workspaceId"
                    className="min-h-11 w-full rounded-xl border border-input bg-card px-3"
                  >
                    <option value="">Organization</option>
                    {state.workspaces.map((workspace) => (
                      <option key={workspace.id} value={workspace.id}>
                        {workspace.name}
                      </option>
                    ))}
                  </select>
                </Label>
                <Button type="submit">{t("app.sendInvite")}</Button>
              </form>
              <h3 className="mt-6 font-semibold">{t("app.members")}</h3>
              <ul className="mt-2 grid gap-1 text-sm text-muted-foreground">
                {state.members.map((member) => (
                  <li key={member.id}>
                    {member.name} · {member.role}
                  </li>
                ))}
              </ul>
              <h3 className="mt-4 font-semibold">{t("app.invitations")}</h3>
              <ul className="mt-2 grid gap-1 text-sm text-muted-foreground">
                {state.invitations.map((invite) => (
                  <li key={invite.id}>
                    {invite.email} · {invite.role} · {invite.status}
                  </li>
                ))}
              </ul>
            </Card>
          </div>
        </div>
      )}
    </DashboardFrame>
  );
}
