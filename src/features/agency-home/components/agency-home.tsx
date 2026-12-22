import { AlertTriangle, CalendarClock, CheckCircle2, Clock3 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getT } from "@/i18n/server";
import { cn } from "@/lib/utils";
import { agencySeed, packagePercent, type ApprovalMode } from "../seed";

const MODE_KEY = {
  direct: "app.status.direct",
  approval: "app.status.approval",
  notify: "app.status.notify",
} as const;

export function StatusPill({ mode }: { mode: ApprovalMode }) {
  return (
    <Badge
      variant="secondary"
      className={cn(
        mode === "direct" && "bg-success/15 text-success-foreground dark:text-success",
        mode === "approval" && "bg-warning/20 text-warning-foreground dark:text-warning",
      )}
    >
      <StatusLabel mode={mode} />
    </Badge>
  );
}

async function StatusLabel({ mode }: { mode: ApprovalMode }) {
  const t = await getT();
  return t(MODE_KEY[mode]);
}

export async function AgencyHome() {
  const t = await getT();
  const stats = [
    {
      label: t("app.home.scheduled"),
      value: agencySeed.stats.scheduledToday,
      sub: t("app.home.scheduledSub"),
      icon: CalendarClock,
      tone: "text-primary bg-secondary",
    },
    {
      label: t("app.home.published"),
      value: agencySeed.stats.published,
      sub: t("app.home.publishedSub"),
      icon: CheckCircle2,
      tone: "text-success-foreground bg-success/15 dark:text-success",
    },
    {
      label: t("app.home.approval"),
      value: agencySeed.stats.waitingApproval,
      sub: t("app.home.approvalSub"),
      icon: Clock3,
      tone: "text-warning-foreground bg-warning/20 dark:text-warning",
    },
    {
      label: t("app.home.attention"),
      value: agencySeed.stats.needsAttention,
      sub: t("app.home.attentionSub"),
      icon: AlertTriangle,
      tone: "text-destructive bg-destructive/10",
    },
  ];

  return (
    <div className="grid gap-6">
      <section>
        <p className="text-xs font-bold tracking-[0.09em] text-primary uppercase">{t("app.home.eyebrow")}</p>
        <h1 className="mt-2 font-heading text-3xl font-bold tracking-tight text-balance sm:text-4xl">
          {t("app.home.title")}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground sm:text-base">{t("app.home.sub")}</p>
        <p className="mt-3 inline-flex rounded-full bg-secondary px-3 py-1 text-xs font-bold text-secondary-foreground">
          {t("app.foundation")}
        </p>
      </section>

      <section className="grid grid-cols-2 gap-3 xl:grid-cols-4" aria-label={t("app.home.scheduled")}>
        {stats.map((stat) => {
          const Icon = stat.icon;
          return (
            <Card key={stat.label} className="rounded-[1.125rem]">
              <CardContent className="grid gap-3">
                <span className={cn("grid size-10 place-items-center rounded-xl", stat.tone)}>
                  <Icon className="size-5" aria-hidden="true" />
                </span>
                <div>
                  <p className="text-xs font-bold tracking-wide text-muted-foreground uppercase">
                    {stat.label}
                  </p>
                  <p className="mt-1 text-3xl font-bold tracking-tight tabular-nums">{stat.value}</p>
                  <p className="mt-1 text-sm text-muted-foreground">{stat.sub}</p>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </section>

      <section className="grid gap-4 lg:grid-cols-[1.55fr_1fr]">
        <Card className="rounded-[1.125rem]">
          <CardHeader>
            <CardTitle>{t("app.home.next")}</CardTitle>
          </CardHeader>
          <CardContent className="grid">
            {agencySeed.publishing.map((item) => {
              const client = agencySeed.clients.find((candidate) => candidate.id === item.clientId);
              return (
                <article
                  key={item.id}
                  className="flex items-center gap-3 border-t py-4 first:border-t-0 first:pt-0 last:pb-0"
                >
                  <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-secondary font-bold text-primary">
                    {client?.initials ?? "P"}
                  </span>
                  <div className="min-w-0 flex-1">
                    <h2 className="truncate text-sm font-bold sm:text-base">{item.title}</h2>
                    <p className="mt-0.5 text-sm text-muted-foreground">
                      {item.platforms} · {item.time}
                    </p>
                  </div>
                  <StatusPill mode={item.mode} />
                </article>
              );
            })}
          </CardContent>
        </Card>

        <Card className="rounded-[1.125rem]">
          <CardHeader>
            <CardTitle>{t("app.home.package")}</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-5">
            {agencySeed.clients.slice(0, 3).map((client) => {
              const percent = packagePercent(client);
              const remaining = client.packageTotal - client.packageUsed;
              return (
                <div key={client.id}>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h2 className="text-sm font-bold">{client.name}</h2>
                      <p className="mt-0.5 text-sm text-muted-foreground">
                        {t("app.home.packageUsed", {
                          used: client.packageUsed,
                          total: client.packageTotal,
                        })}
                      </p>
                    </div>
                    <Badge
                      variant="secondary"
                      className={cn(
                        remaining <= 1 && "bg-warning/20 text-warning-foreground dark:text-warning",
                      )}
                    >
                      {remaining <= 1 ? t("app.home.left", { count: remaining }) : t("app.home.onTrack")}
                    </Badge>
                  </div>
                  <div
                    className="mt-3 h-2 overflow-hidden rounded-full bg-secondary"
                    role="progressbar"
                    aria-valuenow={percent}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label={client.name}
                  >
                    <div
                      className={cn("h-full rounded-full bg-primary", remaining <= 1 && "bg-warning")}
                      style={{ width: `${percent}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
