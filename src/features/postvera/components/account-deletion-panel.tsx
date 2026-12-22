"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { ActorContext, PostveraState } from "@/domain/postvera/types";
import { useT } from "@/i18n/client";
import { authClient } from "@/infrastructure/auth/client";

interface DeletionStatus {
  request: {
    status: string;
    scheduledFor: string | null;
    confirmationCode: string;
  } | null;
  blockers: { organizationId: string; name: string }[];
  graceDays: number;
}

export function AccountDeletionPanel({ state, actor }: { state: PostveraState; actor: ActorContext }) {
  const t = useT();
  const [status, setStatus] = useState<DeletionStatus | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (actor.demo) return;
    let cancelled = false;
    fetch("/api/postvera/account/deletion", { cache: "no-store" })
      .then(async (response) => (response.ok ? ((await response.json()) as DeletionStatus) : null))
      .then((body) => {
        if (!cancelled) setStatus(body);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [actor.demo]);

  const post = async (body: Record<string, unknown>) => {
    const response = await fetch("/api/postvera/account/deletion", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const payload = (await response.json().catch(() => ({}))) as DeletionStatus & {
      error?: string;
      executed?: boolean;
    };
    if (!response.ok) throw new Error(payload.error ?? "Request failed");
    return payload;
  };

  const request = async (executeNow: boolean) => {
    setBusy(true);
    try {
      const payload = await post({
        action: "request",
        emailConfirmation: email,
        ...(password ? { password } : {}),
        executeNow,
      });
      if (payload.executed) {
        setDone(true);
        await authClient.signOut().catch(() => undefined);
        return;
      }
      setStatus(payload);
      toast.success(t("app.deletion.scheduledToast"));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Request failed");
    } finally {
      setBusy(false);
    }
  };

  const cancel = async () => {
    setBusy(true);
    try {
      setStatus(await post({ action: "cancel" }));
      toast.success(t("app.deletion.cancelledToast"));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Request failed");
    } finally {
      setBusy(false);
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void request(false);
  };

  return (
    <Card className="p-5">
      <h2 className="font-heading text-lg font-bold">{t("app.deletion.title")}</h2>
      <p className="mt-1 text-sm text-muted-foreground">{t("app.deletion.body")}</p>
      {done ? (
        <p className="mt-3 text-sm font-semibold">{t("app.deletion.done")}</p>
      ) : actor.demo ? (
        <p className="mt-3 text-sm text-muted-foreground">{t("app.deletion.demo")}</p>
      ) : (
        <>
          <div className="mt-3 flex flex-wrap gap-3 text-sm font-semibold">
            <Link className="text-primary underline" href="/api/postvera/export/account">
              {t("app.deletion.exportAccount")}
            </Link>
            {state.workspaces.map((workspace) => (
              <a
                key={workspace.id}
                className="text-primary underline"
                href={`/api/postvera/export?workspaceId=${workspace.id}`}
              >
                {workspace.name}: {t("app.deletion.exportWorkspace")}
              </a>
            ))}
          </div>
          {status && status.blockers.length > 0 ? (
            <p className="mt-3 rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-sm">
              {t("app.deletion.blocked", {
                organizations: status.blockers.map((org) => org.name).join(", "),
              })}
            </p>
          ) : null}
          {status?.request?.status === "pending" ? (
            <div className="mt-3 grid gap-2">
              <p className="text-sm">
                {t("app.deletion.pending", {
                  date: status.request.scheduledFor ?? "",
                  code: status.request.confirmationCode,
                })}
              </p>
              <div>
                <Button type="button" variant="outline" disabled={busy} onClick={() => void cancel()}>
                  {t("app.deletion.cancel")}
                </Button>
              </div>
            </div>
          ) : (
            <form className="mt-4 grid max-w-md gap-3" onSubmit={submit}>
              <div className="grid gap-1">
                <Label htmlFor="deletion-email">{t("app.deletion.emailLabel")}</Label>
                <Input
                  id="deletion-email"
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  autoComplete="email"
                  required
                />
              </div>
              <div className="grid gap-1">
                <Label htmlFor="deletion-password">{t("app.deletion.passwordLabel")}</Label>
                <Input
                  id="deletion-password"
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="current-password"
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="submit" variant="outline" disabled={busy || !email}>
                  {t("app.deletion.schedule", { days: status?.graceDays ?? 7 })}
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  disabled={busy || !email}
                  onClick={() => void request(true)}
                >
                  {t("app.deletion.now")}
                </Button>
              </div>
            </form>
          )}
        </>
      )}
    </Card>
  );
}
