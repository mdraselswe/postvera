"use client";

import { useEffect, useEffectEvent, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/i18n/client";

interface StatusView {
  kind: string;
  status: string;
  requestedAt: string;
  scheduledFor: string | null;
  completedAt: string | null;
  counts: Record<string, number>;
}

export function DeletionStatusLookup({ initialCode }: { initialCode: string }) {
  const t = useT();
  const [code, setCode] = useState(initialCode);
  const [result, setResult] = useState<StatusView | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [checking, setChecking] = useState(Boolean(initialCode));

  const lookup = async (value: string) => {
    if (!value.trim()) return;
    setChecking(true);
    setMessage(null);
    setResult(null);
    try {
      const response = await fetch(
        `/api/postvera/data-deletion/status?code=${encodeURIComponent(value.trim())}`,
        { cache: "no-store" },
      );
      if (response.status === 404) {
        setMessage(t("deletion.lookup.notFound"));
        return;
      }
      if (!response.ok) throw new Error("lookup");
      setResult((await response.json()) as StatusView);
    } catch {
      setMessage(t("deletion.lookup.error"));
    } finally {
      setChecking(false);
    }
  };

  const lookupInitial = useEffectEvent((value: string) => {
    fetch(`/api/postvera/data-deletion/status?code=${encodeURIComponent(value)}`, {
      cache: "no-store",
    })
      .then(async (response) => {
        if (response.status === 404) {
          setMessage(t("deletion.lookup.notFound"));
          return;
        }
        if (!response.ok) throw new Error("lookup");
        setResult((await response.json()) as StatusView);
      })
      .catch(() => setMessage(t("deletion.lookup.error")))
      .finally(() => setChecking(false));
  });
  useEffect(() => {
    if (initialCode) lookupInitial(initialCode);
  }, [initialCode]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void lookup(code);
  };

  return (
    <section className="grid gap-3 rounded-2xl border p-5">
      <h2 className="font-heading text-lg font-bold">{t("deletion.lookup.title")}</h2>
      <form className="flex flex-wrap items-end gap-2" onSubmit={submit}>
        <div className="grid min-w-64 flex-1 gap-1">
          <Label htmlFor="deletion-code">{t("deletion.lookup.label")}</Label>
          <Input
            id="deletion-code"
            value={code}
            onChange={(event) => setCode(event.target.value)}
            autoComplete="off"
            spellCheck={false}
          />
        </div>
        <Button type="submit" disabled={checking || !code.trim()}>
          {checking ? t("deletion.lookup.checking") : t("deletion.lookup.button")}
        </Button>
      </form>
      {message ? <p className="text-sm text-muted-foreground">{message}</p> : null}
      {result ? (
        <ul className="grid gap-1 text-sm">
          <li>{t("deletion.lookup.status", { status: result.status })}</li>
          <li>{t("deletion.lookup.requested", { date: result.requestedAt })}</li>
          {result.scheduledFor ? (
            <li>{t("deletion.lookup.scheduled", { date: result.scheduledFor })}</li>
          ) : null}
          {result.completedAt ? (
            <li>{t("deletion.lookup.completed", { date: result.completedAt })}</li>
          ) : null}
        </ul>
      ) : null}
    </section>
  );
}
