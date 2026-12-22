import { CalendarDays, FolderOpen, Send, Settings, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getT } from "@/i18n/server";
import { agencySeed } from "../seed";
import { StatusPill } from "./agency-home";

async function PageHeading({ titleKey, subKey }: { titleKey: string; subKey: string }) {
  const t = await getT();
  return (
    <section>
      <p className="text-xs font-bold tracking-[0.09em] text-primary uppercase">{t("app.foundation")}</p>
      <h1 className="mt-2 font-heading text-3xl font-bold tracking-tight sm:text-4xl">
        {t(titleKey as Parameters<typeof t>[0])}
      </h1>
      <p className="mt-2 max-w-3xl text-sm text-muted-foreground sm:text-base">
        {t(subKey as Parameters<typeof t>[0])}
      </p>
    </section>
  );
}

export async function CalendarFoundation() {
  const t = await getT();
  return (
    <div className="grid gap-6">
      <PageHeading titleKey="app.calendar.title" subKey="app.calendar.sub" />
      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-7" aria-label={t("app.calendar.title")}>
        {agencySeed.calendar.map((day, index) => (
          <Card
            key={day.day}
            className={index === 1 ? "rounded-[1.125rem] ring-2 ring-primary" : "rounded-[1.125rem]"}
          >
            <CardContent className="grid gap-3">
              <h2 className="text-xs font-bold tracking-wide text-muted-foreground uppercase">{day.day}</h2>
              {day.items.map((item) => (
                <p key={item} className="rounded-xl bg-secondary px-3 py-2 text-sm leading-5 font-semibold">
                  {item}
                </p>
              ))}
            </CardContent>
          </Card>
        ))}
      </section>
      <p className="text-sm text-muted-foreground">{t("app.foundationNote")}</p>
    </div>
  );
}

export async function ClientsFoundation() {
  const t = await getT();
  return (
    <div className="grid gap-6">
      <PageHeading titleKey="app.clients.title" subKey="app.clients.sub" />
      <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {agencySeed.clients.map((client) => (
          <Card key={client.id} className="rounded-[1.125rem]">
            <CardContent className="grid gap-4">
              <div className="flex items-center gap-3">
                <span className="grid size-12 place-items-center rounded-2xl bg-secondary text-lg font-bold text-primary">
                  {client.initials}
                </span>
                <div className="min-w-0 flex-1">
                  <h2 className="truncate font-bold">{client.name}</h2>
                  <p className="text-sm text-muted-foreground">{client.industry}</p>
                </div>
                <StatusPill mode={client.approvalMode} />
              </div>
              <div className="flex flex-wrap gap-2">
                {client.platforms.map((platform) => (
                  <Badge key={platform} variant="outline">
                    {platform}
                  </Badge>
                ))}
              </div>
              <p className="text-sm text-muted-foreground">
                {t("app.home.packageUsed", { used: client.packageUsed, total: client.packageTotal })}
              </p>
            </CardContent>
          </Card>
        ))}
      </section>
    </div>
  );
}

export async function MediaFoundation() {
  const t = await getT();
  return (
    <div className="grid gap-6">
      <PageHeading titleKey="app.media.title" subKey="app.media.sub" />
      <Card className="rounded-[1.125rem] border-dashed">
        <CardContent className="grid place-items-center gap-3 py-14 text-center">
          <span className="grid size-14 place-items-center rounded-2xl bg-secondary text-primary">
            <FolderOpen className="size-7" aria-hidden="true" />
          </span>
          <h2 className="font-heading text-xl font-bold">{t("app.empty.media")}</h2>
          <p className="max-w-xl text-sm text-muted-foreground">{t("app.foundationNote")}</p>
        </CardContent>
      </Card>
    </div>
  );
}

export async function PublishingFoundation() {
  const t = await getT();
  const statusKey = {
    scheduled: "app.status.scheduled",
    published: "app.status.published",
    failed: "app.status.failed",
    held: "app.status.held",
    inbox: "app.status.inbox",
  } as const;
  return (
    <div className="grid gap-6">
      <PageHeading titleKey="app.publishing.title" subKey="app.publishing.sub" />
      <Card className="rounded-[1.125rem]">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Send className="size-5 text-primary" aria-hidden="true" />
            {t("app.home.next")}
          </CardTitle>
        </CardHeader>
        <CardContent className="grid">
          {agencySeed.publishing.map((item) => (
            <article
              key={item.id}
              className="flex flex-wrap items-center gap-3 border-t py-4 first:border-t-0 first:pt-0"
            >
              <div className="min-w-0 flex-1">
                <h2 className="font-bold">{item.title}</h2>
                <p className="text-sm text-muted-foreground">
                  {item.platforms} · {item.time}
                </p>
              </div>
              <Badge variant="secondary">{t(statusKey[item.status])}</Badge>
              <StatusPill mode={item.mode} />
            </article>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

export async function SettingsFoundation() {
  const t = await getT();
  const rows = [
    { icon: Users, label: t("app.clients.title") },
    { icon: CalendarDays, label: t("app.calendar.title") },
    { icon: Settings, label: t("app.settings.title") },
  ];
  return (
    <div className="grid gap-6">
      <PageHeading titleKey="app.settings.title" subKey="app.settings.sub" />
      <Card className="rounded-[1.125rem]">
        <CardContent className="grid">
          {rows.map((row) => {
            const Icon = row.icon;
            return (
              <div
                key={row.label}
                className="flex items-center gap-3 border-t py-4 first:border-t-0 first:pt-0"
              >
                <span className="grid size-11 place-items-center rounded-xl bg-secondary text-primary">
                  <Icon className="size-5" aria-hidden="true" />
                </span>
                <div>
                  <h2 className="font-bold">{row.label}</h2>
                  <p className="text-sm text-muted-foreground">{t("app.empty.settings")}</p>
                </div>
              </div>
            );
          })}
        </CardContent>
      </Card>
    </div>
  );
}
