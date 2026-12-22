"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useT } from "@/i18n/client";
import { cn } from "@/lib/utils";

const PLATFORMS = ["Master", "Facebook", "Instagram", "TikTok"] as const;

export function ComposerFoundation() {
  const t = useT();
  const [platform, setPlatform] = useState<(typeof PLATFORMS)[number]>("Master");
  return (
    <div className="grid gap-6">
      <section>
        <p className="text-xs font-bold tracking-[0.09em] text-primary uppercase">{t("app.foundation")}</p>
        <h1 className="mt-2 font-heading text-3xl font-bold tracking-tight sm:text-4xl">
          {t("app.content.title")}
        </h1>
        <p className="mt-2 max-w-3xl text-sm text-muted-foreground sm:text-base">{t("app.content.sub")}</p>
      </section>
      <section className="grid gap-4 lg:grid-cols-[1.25fr_0.85fr]">
        <Card className="rounded-[1.125rem]">
          <CardHeader>
            <div className="flex flex-wrap gap-2" role="tablist" aria-label={t("app.content.title")}>
              {PLATFORMS.map((item) => (
                <Button
                  key={item}
                  type="button"
                  role="tab"
                  aria-selected={platform === item}
                  variant={platform === item ? "default" : "outline"}
                  onClick={() => setPlatform(item)}
                >
                  {item}
                </Button>
              ))}
            </div>
          </CardHeader>
          <CardContent className="grid gap-4">
            <label className="grid gap-2 text-sm font-bold">
              Caption · {platform}
              <textarea
                rows={5}
                defaultValue="Winter collection ekhon live. Ajkei order korun, cash on delivery available."
                className="w-full rounded-xl border border-input bg-background px-3 py-3 font-normal outline-none focus-visible:ring-3 focus-visible:ring-ring/40"
              />
            </label>
            <div className="rounded-xl bg-muted p-4 text-sm">
              <p className="font-bold">winter-reel-final.mp4</p>
              <p className="mt-1 text-muted-foreground">0:28 · 1080 × 1920 · Ready</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Badge>{t("app.status.direct")}</Badge>
              <Badge variant="outline">{t("app.status.approval")}</Badge>
              <Badge variant="outline">{t("app.status.notify")}</Badge>
            </div>
            <Button type="button" disabled>
              {t("app.foundationNote")}
            </Button>
          </CardContent>
        </Card>
        <Card className="overflow-hidden rounded-[1.125rem]">
          <div className="grid aspect-[4/3] place-items-center bg-[linear-gradient(135deg,var(--primary),var(--success))] p-6 text-center text-white">
            <div>
              <p className="text-xs font-bold tracking-[0.12em] uppercase">9:16 Reel</p>
              <p className="mt-2 font-heading text-2xl font-bold">Client A</p>
            </div>
          </div>
          <CardContent className="grid gap-2 pt-5">
            <CardTitle>Winter collection</CardTitle>
            <p className="text-sm text-muted-foreground">
              Winter collection ekhon live. Ajkei order korun, cash on delivery available.
            </p>
            <p className={cn("text-sm font-semibold text-primary")}>#wintercollection #bangladesh</p>
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
