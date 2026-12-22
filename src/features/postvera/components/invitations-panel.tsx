"use client";

import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { ActorContext, PostveraRole, PostveraState } from "@/domain/postvera/types";
import { useFormatter, useLocale, useT } from "@/i18n/client";
import type { MessageKey } from "@/i18n/messages";
import { toastActionError, type PostveraContextValue } from "./postvera-state";

type Act = PostveraContextValue["act"];

interface InviteResult {
  result?: {
    delivery?: { status?: string };
    devAcceptUrl?: string;
  };
}

/** Roles the UI offers; the server re-checks every rule (invitation-service). */
function invitableRoles(actor: ActorContext): PostveraRole[] {
  const agency = actor.organizationType === "agency";
  if (actor.role === "platform_admin" || actor.role === "agency_owner") {
    return agency
      ? [
          "agency_owner",
          "agency_manager",
          "content_creator",
          "client_owner",
          "client_approver",
          "client_viewer",
        ]
      : ["business_owner", "agency_manager", "content_creator"];
  }
  if (actor.role === "business_owner") return ["business_owner", "agency_manager", "content_creator"];
  if (actor.role === "agency_manager") {
    return agency
      ? ["agency_manager", "content_creator", "client_owner", "client_approver", "client_viewer"]
      : ["agency_manager", "content_creator"];
  }
  if (actor.role === "client_owner") return ["client_approver", "client_viewer"];
  return [];
}

export function InvitationsPanel({
  state,
  actor,
  act,
}: {
  state: PostveraState;
  actor: ActorContext;
  act: Act;
}) {
  const t = useT();
  const locale = useLocale();
  const formatter = useFormatter();
  const roles = invitableRoles(actor);
  const [role, setRole] = useState<PostveraRole>(roles[0] ?? "client_viewer");
  const [devLink, setDevLink] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (roles.length === 0 && state.invitations.length === 0) return null;

  const ownerRole = role === "agency_owner" || role === "business_owner";
  const workspaceRequired = !ownerRole && role !== "agency_manager";
  const roleLabel = (value: PostveraRole) =>
    value === "platform_admin" ? value : t(`app.role.${value}` as MessageKey);

  const runInviteAction = async (payload: Record<string, unknown>, successToast: string) => {
    setBusy(true);
    try {
      const body = (await act(payload)) as unknown as InviteResult;
      setDevLink(body.result?.devAcceptUrl ?? null);
      toast.success(body.result?.delivery?.status === "sent" ? t("app.invite.sentToast") : successToast);
    } catch (error) {
      if (error instanceof Error) toastActionError(error);
      else toast.error(t("app.actionFailed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="p-5">
      <h2 className="font-heading text-lg font-bold">{t("app.invite")}</h2>
      <p className="mt-1 text-sm text-muted-foreground">{t("app.invite.help")}</p>
      {roles.length > 0 ? (
        <form
          className="mt-4 grid gap-3"
          onSubmit={(event: FormEvent<HTMLFormElement>) => {
            event.preventDefault();
            const formElement = event.currentTarget;
            const form = new FormData(formElement);
            runInviteAction(
              {
                type: "member.invite",
                email: String(form.get("email")),
                role,
                workspaceId: ownerRole ? null : String(form.get("workspaceId")) || null,
                locale: locale === "en" ? "en" : "bn",
              },
              t("app.invite.createdToast"),
            )
              .then(() => formElement.reset())
              .catch(() => undefined);
          }}
        >
          <Label>
            {t("app.email")}
            <Input name="email" type="email" required autoComplete="off" />
          </Label>
          <Label>
            {t("app.role")}
            <select
              value={role}
              onChange={(event) => setRole(event.target.value as PostveraRole)}
              className="min-h-11 w-full rounded-xl border border-input bg-card px-3"
            >
              {roles.map((value) => (
                <option key={value} value={value}>
                  {roleLabel(value)}
                </option>
              ))}
            </select>
          </Label>
          {ownerRole ? (
            <p className="text-sm text-muted-foreground">{t("app.invite.orgWide")}</p>
          ) : (
            <Label>
              {workspaceRequired ? t("app.invite.workspaceRequired") : t("app.workspaces")}
              <select
                name="workspaceId"
                required={workspaceRequired}
                className="min-h-11 w-full rounded-xl border border-input bg-card px-3"
              >
                {workspaceRequired ? null : <option value="">{t("app.invite.orgWide")}</option>}
                {state.workspaces.map((workspace) => (
                  <option key={workspace.id} value={workspace.id}>
                    {workspace.name}
                  </option>
                ))}
              </select>
            </Label>
          )}
          <Button type="submit" disabled={busy}>
            {t("app.sendInvite")}
          </Button>
        </form>
      ) : null}
      {devLink ? (
        <div className="mt-4 rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm">
          <p className="font-semibold">{t("app.invite.devLink")}</p>
          <a className="mt-1 block font-medium break-all text-primary underline" href={devLink}>
            {devLink}
          </a>
        </div>
      ) : null}
      <h3 className="mt-6 font-semibold">{t("app.invitations")}</h3>
      {state.invitations.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">{t("app.invite.none")}</p>
      ) : (
        <ul className="mt-2 grid gap-2">
          {state.invitations.map((invite) => (
            <li key={invite.id} className="rounded-xl border p-3 text-sm">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-semibold">{invite.email}</p>
                  <p className="text-muted-foreground">
                    {roleLabel(invite.role)} ·{" "}
                    {invite.workspaceId
                      ? (state.workspaces.find((item) => item.id === invite.workspaceId)?.name ??
                        invite.workspaceId)
                      : t("app.invite.orgWide")}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {t("app.invite.expires", { date: formatter.date(new Date(invite.expiresAt)) })} ·{" "}
                    {t("app.invite.delivery", {
                      status: t(`app.invite.delivery.${invite.deliveryStatus}` as MessageKey),
                    })}
                  </p>
                </div>
                <Badge>{invite.status}</Badge>
              </div>
              {invite.status === "pending" || invite.status === "expired" ? (
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={busy}
                    onClick={() =>
                      runInviteAction(
                        {
                          type: "member.invite_resend",
                          invitationId: invite.id,
                          locale: locale === "en" ? "en" : "bn",
                        },
                        t("app.invite.createdToast"),
                      ).catch(() => undefined)
                    }
                  >
                    {t("app.invite.resend")}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy}
                    onClick={() =>
                      runInviteAction(
                        { type: "member.invite_revoke", invitationId: invite.id },
                        t("app.invite.revokedToast"),
                      ).catch(() => undefined)
                    }
                  >
                    {t("app.invite.revoke")}
                  </Button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
