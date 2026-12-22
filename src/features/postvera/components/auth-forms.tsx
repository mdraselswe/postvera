"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import Link from "next/link";
import { authClient } from "@/infrastructure/auth/client";
import { useLocale, useT } from "@/i18n/client";
import { localeHref } from "@/lib/locale-href";

export function SignInForm() {
  const t = useT();
  const locale = useLocale();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <Card className="mx-auto mt-16 w-full max-w-md p-6">
      <h1 className="font-heading text-2xl font-bold">{t("app.signIn")}</h1>
      <form
        className="mt-5 grid gap-4"
        onSubmit={async (event: FormEvent<HTMLFormElement>) => {
          event.preventDefault();
          setBusy(true);
          const form = new FormData(event.currentTarget);
          const result = await authClient.signIn.email({
            email: String(form.get("email")),
            password: String(form.get("password")),
          });
          setBusy(false);
          if (result.error) toast.error(result.error.message ?? t("app.auth.signInFailed"));
          else router.push(localeHref(locale, "/app"));
        }}
      >
        <Label>
          {t("app.email")}
          <Input name="email" type="email" required autoComplete="email" />
        </Label>
        <Label>
          {t("app.password")}
          <Input name="password" type="password" required autoComplete="current-password" />
        </Label>
        <Button type="submit" disabled={busy}>
          {t("app.signIn")}
        </Button>
      </form>
      <p className="mt-4 text-sm text-muted-foreground">
        {t("app.auth.noAccount")}{" "}
        <Link className="font-semibold text-primary underline" href={localeHref(locale, "/auth/sign-up")}>
          {t("app.signUp")}
        </Link>
      </p>
    </Card>
  );
}

export function SignUpForm() {
  const t = useT();
  const locale = useLocale();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <Card className="mx-auto mt-16 w-full max-w-md p-6">
      <h1 className="font-heading text-2xl font-bold">{t("app.signUp")}</h1>
      <form
        className="mt-5 grid gap-4"
        onSubmit={async (event: FormEvent<HTMLFormElement>) => {
          event.preventDefault();
          setBusy(true);
          const form = new FormData(event.currentTarget);
          const result = await authClient.signUp.email({
            name: String(form.get("name")),
            email: String(form.get("email")),
            password: String(form.get("password")),
            // Verification email lands on onboarding (create agency /
            // business organization), not the empty dashboard.
            callbackURL: `${window.location.origin}${localeHref(locale, "/auth/onboarding")}`,
          });
          setBusy(false);
          if (result.error) toast.error(result.error.message ?? t("app.auth.signUpFailed"));
          else router.push(localeHref(locale, "/auth/onboarding"));
        }}
      >
        <Label>
          {t("app.name")}
          <Input name="name" required autoComplete="name" />
        </Label>
        <Label>
          {t("app.email")}
          <Input name="email" type="email" required autoComplete="email" />
        </Label>
        <Label>
          {t("app.password")}
          <Input name="password" type="password" required minLength={8} autoComplete="new-password" />
        </Label>
        <Button type="submit" disabled={busy}>
          {t("app.signUp")}
        </Button>
      </form>
      <p className="mt-4 text-sm text-muted-foreground">
        {t("app.auth.haveAccount")}{" "}
        <Link className="font-semibold text-primary underline" href={localeHref(locale, "/auth/sign-in")}>
          {t("app.signIn")}
        </Link>
      </p>
    </Card>
  );
}

export function OnboardingForm() {
  const t = useT();
  const locale = useLocale();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <Card className="mx-auto mt-16 w-full max-w-lg p-6">
      <h1 className="font-heading text-2xl font-bold">{t("app.onboarding")}</h1>
      <form
        className="mt-5 grid gap-4"
        onSubmit={async (event: FormEvent<HTMLFormElement>) => {
          event.preventDefault();
          setBusy(true);
          const form = new FormData(event.currentTarget);
          const name = String(form.get("name"));
          const slug = name
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-|-$/g, "");
          // Reuse an organization from a partial earlier attempt (org
          // created, onboard step failed) instead of dying on a slug
          // conflict when the user retries onboarding.
          const existing = await authClient.organization.list();
          const reusable = existing.data?.[0];
          const created = reusable
            ? { data: reusable, error: null }
            : await authClient.organization.create({ name, slug });
          if (created.error || !created.data) {
            setBusy(false);
            toast.error(created.error?.message ?? t("app.auth.orgFailed"));
            return;
          }
          const response = await fetch("/api/postvera/action", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              type: "organization.onboard",
              organizationId: created.data.id,
              name,
              organizationType: String(form.get("organizationType")),
              workspaceName: String(form.get("workspaceName")),
              timezone: String(form.get("timezone")),
            }),
          });
          setBusy(false);
          if (!response.ok) {
            const body = (await response.json()) as { error?: string };
            toast.error(body.error ?? t("app.auth.onboardingFailed"));
            return;
          }
          router.push(localeHref(locale, "/app/clients"));
        }}
      >
        <Label>
          {t("app.orgName")}
          <Input name="name" required minLength={2} />
        </Label>
        <Label>
          {t("app.orgType")}
          <select
            name="organizationType"
            className="min-h-11 w-full rounded-xl border border-input bg-card px-3"
          >
            <option value="agency">{t("app.agency")}</option>
            <option value="business">{t("app.business")}</option>
          </select>
        </Label>
        <Label>
          {t("app.workspaceName")}
          <Input name="workspaceName" required minLength={2} />
        </Label>
        <Label>
          {t("app.timezone")}
          <Input name="timezone" defaultValue="Asia/Dhaka" required />
        </Label>
        <Button type="submit" disabled={busy}>
          {t("app.create")}
        </Button>
      </form>
    </Card>
  );
}
