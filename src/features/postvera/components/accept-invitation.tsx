"use client";

import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { PostveraRole } from "@/domain/postvera/types";
import { authClient } from "@/infrastructure/auth/client";
import { useFormatter, useLocale, useT } from "@/i18n/client";
import type { MessageKey } from "@/i18n/messages";
import { localeHref } from "@/lib/locale-href";

interface Preview {
  status: "pending" | "accepted" | "revoked" | "expired" | "invalid";
  email: string | null;
  role: PostveraRole | null;
  organizationName: string | null;
  workspaceName: string | null;
  expiresAt: string | null;
  demo: boolean;
  signedInEmail: string | null;
  emailMatches: boolean;
}

async function postJson(path: string, token: string) {
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token }),
  });
  const body = (await response.json()) as Record<string, unknown> & { error?: string };
  if (!response.ok) throw new Error(body.error ?? "Request failed");
  return body;
}

export function AcceptInvitation({ token }: { token: string }) {
  const t = useT();
  const locale = useLocale();
  const formatter = useFormatter();
  const [preview, setPreview] = useState<Preview | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [accepted, setAccepted] = useState<"accepted" | "already_accepted" | null>(null);
  const [verifyNote, setVerifyNote] = useState(false);
  const [mode, setMode] = useState<"signIn" | "signUp">("signIn");

  const loadPreview = async () => {
    const body = await postJson("/api/postvera/invitations/preview", token);
    setPreview(body as unknown as Preview);
  };

  useEffect(() => {
    let cancelled = false;
    postJson("/api/postvera/invitations/preview", token)
      .then((body) => {
        if (!cancelled) setPreview(body as unknown as Preview);
      })
      .catch(() => {
        if (!cancelled) setLoadError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const roleLabel = (role: PostveraRole | null) =>
    role && role !== "platform_admin" ? t(`app.role.${role}` as MessageKey) : (role ?? "");

  const accept = async () => {
    setBusy(true);
    try {
      const body = await postJson("/api/postvera/invitations/accept", token);
      setAccepted(body.status === "already_accepted" ? "already_accepted" : "accepted");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Accept failed");
      await loadPreview().catch(() => undefined);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="mx-auto mt-16 w-full max-w-md p-6">
      <h1 className="font-heading text-2xl font-bold">{t("app.accept.title")}</h1>
      {!preview && !loadError ? (
        <p className="mt-4 text-sm text-muted-foreground">{t("app.accept.loading")}</p>
      ) : null}
      {loadError || preview?.status === "invalid" ? (
        <p className="mt-4 text-sm text-muted-foreground">{t("app.accept.invalid")}</p>
      ) : null}
      {preview?.status === "expired" ? (
        <p className="mt-4 text-sm text-muted-foreground">{t("app.accept.expired")}</p>
      ) : null}
      {preview?.status === "revoked" ? (
        <p className="mt-4 text-sm text-muted-foreground">{t("app.accept.revoked")}</p>
      ) : null}
      {preview?.status === "accepted" && !accepted ? (
        <p className="mt-4 text-sm text-muted-foreground">{t("app.accept.already")}</p>
      ) : null}
      {accepted ? (
        <div className="mt-4 grid gap-4">
          <p className="text-sm">
            {accepted === "already_accepted"
              ? t("app.accept.already")
              : t("app.accept.done", { organization: preview?.organizationName ?? "Postvera" })}
          </p>
          <a
            className="inline-flex min-h-11 items-center justify-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground"
            href={localeHref(locale, "/app/clients")}
          >
            {t("app.accept.goToApp")}
          </a>
        </div>
      ) : null}
      {preview?.status === "pending" && !accepted ? (
        <div className="mt-4 grid gap-4">
          <p className="text-sm">
            {t("app.accept.invitedAs", {
              organization: preview.organizationName ?? "Postvera",
              email: preview.email ?? "",
              role: roleLabel(preview.role),
            })}
          </p>
          {preview.workspaceName ? (
            <p className="text-sm text-muted-foreground">
              {t("app.accept.workspace", { workspace: preview.workspaceName })}
            </p>
          ) : null}
          {preview.expiresAt ? (
            <p className="text-xs text-muted-foreground">
              {t("app.accept.expires", { date: formatter.date(new Date(preview.expiresAt)) })}
            </p>
          ) : null}
          {preview.demo ? (
            <>
              <p className="rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-sm">
                {t("app.accept.demoNote")}
              </p>
              <Button type="button" disabled={busy} onClick={() => accept().catch(() => undefined)}>
                {t("app.accept.accept")}
              </Button>
            </>
          ) : preview.emailMatches ? (
            <Button type="button" disabled={busy} onClick={() => accept().catch(() => undefined)}>
              {t("app.accept.accept")}
            </Button>
          ) : preview.signedInEmail ? (
            <>
              <p className="text-sm text-muted-foreground">
                {t("app.accept.mismatch", {
                  signedIn: preview.signedInEmail,
                  email: preview.email ?? "",
                })}
              </p>
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  await authClient.signOut();
                  await loadPreview().catch(() => undefined);
                  setBusy(false);
                }}
              >
                {t("app.accept.signOut")}
              </Button>
            </>
          ) : (
            <>
              <p className="text-sm text-muted-foreground">
                {mode === "signIn"
                  ? t("app.accept.signInFirst", { email: preview.email ?? "" })
                  : t("app.accept.createFirst", { email: preview.email ?? "" })}
              </p>
              {verifyNote ? <p className="text-sm">{t("app.accept.verifyNote")}</p> : null}
              <form
                className="grid gap-4"
                onSubmit={async (event: FormEvent<HTMLFormElement>) => {
                  event.preventDefault();
                  setBusy(true);
                  const form = new FormData(event.currentTarget);
                  const email = preview.email ?? "";
                  const password = String(form.get("password"));
                  const result =
                    mode === "signIn"
                      ? await authClient.signIn.email({ email, password })
                      : await authClient.signUp.email({
                          name: String(form.get("name")),
                          email,
                          password,
                          // After email verification, land back on this
                          // invitation so it can be accepted right away.
                          callbackURL: window.location.href,
                        });
                  setBusy(false);
                  if (result.error) {
                    toast.error(result.error.message ?? "Authentication failed");
                    return;
                  }
                  if (mode === "signUp") setVerifyNote(true);
                  await loadPreview().catch(() => undefined);
                }}
              >
                {mode === "signUp" ? (
                  <Label>
                    {t("app.name")}
                    <Input name="name" required autoComplete="name" />
                  </Label>
                ) : null}
                <Label>
                  {t("app.email")}
                  <Input value={preview.email ?? ""} readOnly type="email" autoComplete="email" />
                </Label>
                <Label>
                  {t("app.password")}
                  <Input
                    name="password"
                    type="password"
                    required
                    minLength={8}
                    autoComplete={mode === "signIn" ? "current-password" : "new-password"}
                  />
                </Label>
                <Button type="submit" disabled={busy}>
                  {mode === "signIn" ? t("app.signIn") : t("app.signUp")}
                </Button>
              </form>
              <Button
                type="button"
                variant="ghost"
                onClick={() => setMode(mode === "signIn" ? "signUp" : "signIn")}
              >
                {mode === "signIn" ? t("app.signUp") : t("app.signIn")}
              </Button>
            </>
          )}
        </div>
      ) : null}
    </Card>
  );
}
