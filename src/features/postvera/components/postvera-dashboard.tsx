"use client";

import { useRouter } from "next/navigation";
import { useEffect, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ButtonLink } from "@/components/ui/button-link";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { hasPermission } from "@/domain/postvera/permissions";
import type { ActorContext, PostveraState } from "@/domain/postvera/types";
import { useLocale, useT } from "@/i18n/client";
import { localeHref } from "@/lib/locale-href";
import type { WorkspaceSelection } from "../shell-logic";
import { InvitationsPanel } from "./invitations-panel";
import { usePostvera, type PostveraContextValue, toastActionError } from "./postvera-state";

const DEMO_ACTORS = [
  ["demo-agency-owner", "app.role.agency_owner"],
  ["demo-agency-manager", "app.role.agency_manager"],
  ["demo-creator", "app.demoActor.creator"],
  ["demo-client-a", "app.demoActor.clientA"],
  ["demo-business-owner", "app.role.business_owner"],
  ["demo-platform-admin", "app.demoActor.platformAdmin"],
] as const;

export interface DashboardContext {
  /** Scoped state filtered to the shell's workspace selection. */
  state: PostveraState;
  /** Full authorized scoped state (usage totals, actor options). */
  fullState: PostveraState;
  actor: ActorContext;
  act: PostveraContextValue["act"];
  selection: WorkspaceSelection;
  setSelection: PostveraContextValue["setSelection"];
  selectedWorkspaceId: string | null;
  /** Safe integration-config booleans (no secret values). */
  integrations: { meta: boolean; tiktok: boolean };
}

export function DashboardFrame({
  title,
  children,
}: {
  title: string;
  children: (ctx: DashboardContext) => ReactNode;
}) {
  const t = useT();
  const locale = useLocale();
  const router = useRouter();
  const {
    data,
    errorStatus,
    actorId,
    switchActor,
    act,
    reload,
    selection,
    setSelection,
    selectedWorkspaceId,
    filteredState,
  } = usePostvera();
  // Signed in but no organization/workspace yet: go straight to the
  // create-organization flow instead of stranding the user on a
  // dashboard they cannot use. The card below is the no-JS fallback.
  const needsOnboarding = Boolean(data?.onboardingRequired);
  useEffect(() => {
    if (needsOnboarding) router.replace(localeHref(locale, "/auth/onboarding"));
  }, [needsOnboarding, locale, router]);
  if (errorStatus !== null && !data) {
    return (
      <Card className="p-6">
        <h1 className="font-heading text-2xl font-bold">{title}</h1>
        <p className="mt-2 text-muted-foreground">
          {errorStatus === 401 ? t("app.signInRequired") : t("app.error")}
        </p>
        {errorStatus === 401 ? (
          <ButtonLink href={localeHref(locale, "/auth/sign-in")} className="mt-4">
            {t("app.signIn")}
          </ButtonLink>
        ) : (
          <Button className="mt-4" onClick={() => reload().catch(() => undefined)}>
            {t("app.retry")}
          </Button>
        )}
      </Card>
    );
  }
  if (!data) return <p className="text-muted-foreground">{t("app.loading")}</p>;
  if (data.onboardingRequired || !data.state || !filteredState) {
    return (
      <Card className="p-6">
        <h1 className="font-heading text-2xl font-bold">{title}</h1>
        <p className="mt-2 text-muted-foreground">{t("app.onboarding")}</p>
        <ButtonLink href={localeHref(locale, "/auth/onboarding")} className="mt-4">
          {t("app.onboardingCta")}
        </ButtonLink>
      </Card>
    );
  }
  const fullState = data.state;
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
          <label className="grid max-w-full min-w-0 gap-1 text-xs font-semibold text-muted-foreground">
            {t("app.actor")}
            <select
              value={actorId}
              onChange={(event) => switchActor(event.target.value).catch(() => undefined)}
              className="min-h-11 w-full max-w-full truncate rounded-xl border border-input bg-card px-3 text-sm text-foreground"
            >
              {DEMO_ACTORS.map(([value, label]) => (
                <option key={value} value={value}>
                  {t(label)}
                </option>
              ))}
              {/* Members who joined by accepting a demo invitation. */}
              {fullState.members
                .filter(
                  (member, index, rows) =>
                    member.status === "active" &&
                    !DEMO_ACTORS.some(([value]) => value === member.userId) &&
                    rows.findIndex((row) => row.userId === member.userId) === index,
                )
                .map((member) => (
                  <option key={member.userId} value={member.userId}>
                    {member.name} ({member.role.replaceAll("_", " ")})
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
      {children({
        state: filteredState,
        fullState,
        actor: data.actor,
        act,
        selection,
        setSelection,
        selectedWorkspaceId,
        integrations: {
          meta: data.integrations?.meta ?? false,
          tiktok: data.integrations?.tiktok ?? false,
        },
      })}
    </div>
  );
}

export function ClientsDashboard() {
  const t = useT();
  return (
    <DashboardFrame title={t("app.clients.title")}>
      {({ state, act, actor }) => (
        <div className="grid gap-6 xl:grid-cols-[1.4fr_1fr]">
          <section className="grid gap-3" aria-label={t("app.workspaces")}>
            {state.workspaces.map((workspace) => {
              const period = state.packagePeriods.find((item) => item.workspaceId === workspace.id);
              const kit = state.brandKits.find((item) => item.workspaceId === workspace.id);
              return (
                <Card key={workspace.id} id={`pv-workspace-${workspace.id}`} className="p-5">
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
                  {hasPermission(actor, "workspace.manage", workspace.id) ? (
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
                          .catch(toastActionError);
                      }}
                    >
                      <select
                        name="approvalMode"
                        defaultValue={workspace.approvalMode}
                        aria-label={t("app.approvalMode")}
                        className="min-h-11 rounded-xl border border-input bg-card px-3 text-sm"
                      >
                        <option value="direct">{t("app.mode.direct")}</option>
                        <option value="approval">{t("app.mode.approval")}</option>
                        <option value="notify">{t("app.mode.notify")}</option>
                      </select>
                      <label className="flex min-h-11 items-center gap-2 text-sm font-semibold">
                        <input type="checkbox" name="paused" defaultChecked={workspace.paused} />
                        {t("app.paused")}
                      </label>
                      <Button type="submit" variant="secondary">
                        {t("app.save")}
                      </Button>
                    </form>
                  ) : null}
                </Card>
              );
            })}
          </section>
          <div className="grid content-start gap-6">
            {hasPermission(actor, "workspace.create") ? (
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
                      .catch(toastActionError);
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
                      <option value="direct">{t("app.mode.directDefault")}</option>
                      <option value="approval">{t("app.mode.approval")}</option>
                      <option value="notify">{t("app.mode.notify")}</option>
                    </select>
                  </Label>
                  <Label>
                    {t("app.quota")}
                    <Input name="quotaTotal" type="number" min={0} defaultValue={12} />
                  </Label>
                  <Button type="submit">{t("app.create")}</Button>
                </form>
              </Card>
            ) : null}
            <InvitationsPanel key={actor.userId} state={state} actor={actor} act={act} />
            <Card className="p-5">
              <h2 className="font-heading text-lg font-bold">{t("app.members")}</h2>
              <ul className="mt-2 grid gap-1 text-sm text-muted-foreground">
                {state.members.map((member) => (
                  <li key={member.id}>
                    {member.name} · {member.email} · {member.role.replaceAll("_", " ")}
                    {member.workspaceId
                      ? ` · ${state.workspaces.find((item) => item.id === member.workspaceId)?.name ?? ""}`
                      : ""}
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
