"use client";

import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { hasPermission } from "@/domain/postvera/permissions";
import { formatInTimezone } from "@/domain/postvera/scheduling";
import { useT } from "@/i18n/client";
import { DashboardFrame } from "./postvera-dashboard";

export function CalendarDashboard() {
  const t = useT();
  const [platformFilter, setPlatformFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  return (
    <DashboardFrame title={t("app.calendar.title")}>
      {({ state, fullState, actor, act, selection, setSelection }) => {
        const publications = state.publications
          .filter(
            (item) =>
              (platformFilter === "all" || item.platform === platformFilter) &&
              (statusFilter === "all" || item.status === statusFilter),
          )
          .sort((a, b) => a.scheduledAtUtc.localeCompare(b.scheduledAtUtc));
        const waiting = state.contents.filter((item) => item.status === "waiting_approval");
        const drafts = state.contents.filter((item) =>
          ["draft", "internal_ready", "changes_requested"].includes(item.status),
        );
        const bulkWorkspace =
          state.workspaces.find((workspace) => drafts.some((draft) => draft.workspaceId === workspace.id)) ??
          state.workspaces[0];
        const bulkDrafts = bulkWorkspace
          ? drafts.filter((draft) => draft.workspaceId === bulkWorkspace.id)
          : [];
        return (
          <div className="grid gap-6">
            <Card className="p-4">
              <div className="grid gap-3 sm:grid-cols-3">
                {[
                  [
                    "Client",
                    selection,
                    setSelection,
                    [
                      ...(fullState.workspaces.length > 1 ? ["all"] : []),
                      ...fullState.workspaces.map((w) => w.id),
                    ],
                  ],
                  ["Platform", platformFilter, setPlatformFilter, ["all", "facebook", "instagram", "tiktok"]],
                  [
                    "Status",
                    statusFilter,
                    setStatusFilter,
                    [
                      "all",
                      "scheduled",
                      "waiting_approval",
                      "published",
                      "failed",
                      "held",
                      "paused",
                      "sent_to_inbox",
                    ],
                  ],
                ].map(([label, value, setter, options]) => (
                  <Label key={label as string}>
                    {label as string}
                    <select
                      value={value as string}
                      onChange={(event) => (setter as (next: string) => void)(event.target.value)}
                      className="min-h-11 w-full rounded-xl border border-input bg-card px-3"
                    >
                      {(options as string[]).map((option) => (
                        <option key={option} value={option}>
                          {option === "all"
                            ? "All"
                            : (fullState.workspaces.find((w) => w.id === option)?.name ??
                              option.replaceAll("_", " "))}
                        </option>
                      ))}
                    </select>
                  </Label>
                ))}
              </div>
            </Card>

            <section aria-label="Agenda">
              <h2 className="font-heading text-lg font-bold">Agenda</h2>
              <div className="mt-3 grid gap-3">
                {publications.map((publication) => {
                  const content = state.contents.find((item) => item.id === publication.contentId);
                  const workspace = state.workspaces.find((item) => item.id === publication.workspaceId);
                  return (
                    <Card
                      key={publication.id}
                      id={`pv-publication-${publication.id}`}
                      className="p-4"
                      draggable
                      onDragStart={(event) => event.dataTransfer.setData("text/plain", publication.id)}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <p className="font-semibold">{content?.title ?? publication.id}</p>
                          <p className="text-sm text-muted-foreground">
                            {workspace?.name} · {publication.platform} ·{" "}
                            {formatInTimezone(publication.scheduledAtUtc, publication.timezone)} (
                            {publication.timezone})
                          </p>
                        </div>
                        <Badge>{publication.status.replaceAll("_", " ")}</Badge>
                      </div>
                      {hasPermission(actor, "content.schedule", publication.workspaceId) ? (
                        <form
                          className="mt-3 flex flex-wrap gap-2"
                          onSubmit={(event: FormEvent<HTMLFormElement>) => {
                            event.preventDefault();
                            const form = new FormData(event.currentTarget);
                            const local = String(form.get("when"));
                            act({
                              type: "publication.reschedule",
                              publicationId: publication.id,
                              scheduledAtUtc: new Date(local).toISOString(),
                            })
                              .then(() => toast.success(t("app.saved")))
                              .catch((error: Error) => toast.error(error.message));
                          }}
                        >
                          <Input
                            name="when"
                            type="datetime-local"
                            required
                            aria-label="Reschedule date and time"
                            className="w-auto"
                          />
                          <Button type="submit" variant="secondary">
                            Reschedule
                          </Button>
                        </form>
                      ) : null}
                    </Card>
                  );
                })}
                {publications.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    No publications match. Schedule a draft below.
                  </p>
                ) : null}
              </div>
              <div
                className="mt-4 rounded-2xl border border-dashed p-4 text-sm text-muted-foreground"
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => {
                  event.preventDefault();
                  const publicationId = event.dataTransfer.getData("text/plain");
                  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
                  tomorrow.setHours(19, 0, 0, 0);
                  act({
                    type: "publication.reschedule",
                    publicationId,
                    scheduledAtUtc: tomorrow.toISOString(),
                  }).catch((error: Error) => toast.error(error.message));
                }}
              >
                Drag a publication here to move it to tomorrow 7 PM, or use the accessible reschedule form on
                each card.
              </div>
            </section>

            <div className="grid gap-6 xl:grid-cols-2">
              <Card className="p-5">
                <h2 className="font-heading text-lg font-bold">Schedule draft / bulk planner</h2>
                <form
                  className="mt-4 grid gap-3"
                  onSubmit={(event: FormEvent<HTMLFormElement>) => {
                    event.preventDefault();
                    const form = new FormData(event.currentTarget);
                    act({
                      type: "content.schedule",
                      contentId: String(form.get("contentId")),
                      scheduledAtUtc: new Date(String(form.get("when"))).toISOString(),
                      overrideQuota: form.get("overrideQuota") === "on",
                    })
                      .then(() => toast.success(t("app.saved")))
                      .catch((error: Error) => toast.error(error.message));
                  }}
                >
                  <Label>
                    Draft
                    <select
                      name="contentId"
                      className="min-h-11 w-full rounded-xl border border-input bg-card px-3"
                    >
                      {drafts.map((content) => (
                        <option key={content.id} value={content.id}>
                          {content.title} · {content.approvalMode}
                        </option>
                      ))}
                    </select>
                  </Label>
                  <Label>
                    Date/time
                    <Input name="when" type="datetime-local" required />
                  </Label>
                  <label className="flex items-center gap-2 text-sm font-semibold">
                    <input type="checkbox" name="overrideQuota" /> Override quota (owner)
                  </label>
                  <Button type="submit" disabled={drafts.length === 0}>
                    Schedule
                  </Button>
                </form>
                <div className="mt-6 border-t pt-4">
                  <p className="text-sm text-muted-foreground">
                    Bulk: schedule drafts for {bulkWorkspace ? bulkWorkspace.name : "a workspace"} into
                    posting slots.
                  </p>
                  <div className="mt-3 flex gap-2">
                    {[7, 30].map((days) => (
                      <Button
                        key={days}
                        type="button"
                        variant="secondary"
                        disabled={!bulkWorkspace || bulkDrafts.length === 0}
                        onClick={() => {
                          if (!bulkWorkspace || bulkDrafts.length === 0) return;
                          act({
                            type: "content.bulk_schedule",
                            workspaceId: bulkWorkspace.id,
                            contentIds: bulkDrafts.map((item) => item.id),
                            days,
                          })
                            .then(() => toast.success(t("app.saved")))
                            .catch((error: Error) => toast.error(error.message));
                        }}
                      >
                        {days}-day bulk
                      </Button>
                    ))}
                  </div>
                </div>
                <div className="mt-6 border-t pt-4">
                  <h3 className="font-semibold">Pause all</h3>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {state.workspaces
                      .filter((workspace) => hasPermission(actor, "publishing.pause", workspace.id))
                      .map((workspace) => (
                        <Button
                          key={workspace.id}
                          type="button"
                          variant="secondary"
                          onClick={() =>
                            act({
                              type: "workspace.pause",
                              workspaceId: workspace.id,
                              paused: !workspace.paused,
                            }).catch((error: Error) => toast.error(error.message))
                          }
                        >
                          {workspace.name}: {workspace.paused ? "Resume" : "Pause"}
                        </Button>
                      ))}
                  </div>
                </div>
              </Card>

              <Card className="p-5">
                <h2 className="font-heading text-lg font-bold">Approval inbox</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Only Client Approval mode appears here. Direct is the default and never waits.
                </p>
                <div className="mt-4 grid gap-3">
                  {waiting.map((content) => (
                    <div key={content.id} className="rounded-2xl border p-4">
                      <p className="font-semibold">{content.title}</p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        {hasPermission(actor, "content.approve", content.workspaceId) ? (
                          <Button
                            type="button"
                            onClick={() =>
                              act({
                                type: "content.approval",
                                contentId: content.id,
                                decision: "approved",
                              }).catch((error: Error) => toast.error(error.message))
                            }
                          >
                            Approve
                          </Button>
                        ) : null}
                        {hasPermission(actor, "content.comment", content.workspaceId) ? (
                          <Button
                            type="button"
                            variant="secondary"
                            onClick={() =>
                              act({
                                type: "content.comment",
                                contentId: content.id,
                                body: "Please revise and resubmit.",
                                kind: "changes_requested",
                              }).catch((error: Error) => toast.error(error.message))
                            }
                          >
                            Request changes
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  ))}
                  {waiting.length === 0 ? (
                    <p className="text-sm text-muted-foreground">Nothing waiting for approval.</p>
                  ) : null}
                </div>
                <h3 className="mt-6 font-semibold">Comments</h3>
                <ul className="mt-2 grid gap-2 text-sm">
                  {state.comments.slice(0, 10).map((comment) => (
                    <li
                      key={comment.id}
                      id={`pv-comment-${comment.id}`}
                      className="rounded-xl bg-muted/50 px-3 py-2"
                    >
                      <strong>{comment.authorName}</strong> · {comment.kind}: {comment.body}
                    </li>
                  ))}
                </ul>
              </Card>
            </div>
          </div>
        );
      }}
    </DashboardFrame>
  );
}
