"use client";

import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { hasPermission } from "@/domain/postvera/permissions";
import { quotaSummary } from "@/domain/postvera/quota";
import { useT } from "@/i18n/client";
import { DashboardFrame } from "./postvera-dashboard";

export function MediaDashboard() {
  const t = useT();
  const [workspaceId, setWorkspaceId] = useState("");
  return (
    <DashboardFrame title={t("app.media.title")}>
      {({ state, fullState, actor, act, selectedWorkspaceId, setSelection }) => {
        const selectedWorkspace = selectedWorkspaceId || workspaceId || fullState.workspaces[0]?.id || "";
        const canUpload =
          Boolean(selectedWorkspace) && hasPermission(actor, "media.upload", selectedWorkspace);
        const raw = state.media.filter((item) => item.source === "client_raw");
        const library = state.media.filter((item) => item.source !== "client_raw");
        const upload = async (event: FormEvent<HTMLFormElement>) => {
          event.preventDefault();
          try {
            const form = new FormData(event.currentTarget);
            const file = form.get("file");
            if (!(file instanceof File) || file.size === 0) return;
            const presign = await fetch("/api/postvera/uploads/presign", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "x-postvera-demo-actor": actor.userId,
              },
              body: JSON.stringify({
                workspaceId: selectedWorkspace,
                fileName: file.name,
                mimeType: file.type || "application/octet-stream",
                sizeBytes: file.size,
                source: String(form.get("source")),
                note: String(form.get("note") ?? ""),
              }),
            });
            const body = (await presign.json()) as {
              media?: { id: string };
              upload?: { uploadUrl: string; headers: Record<string, string> };
              error?: string;
            };
            if (!presign.ok || !body.media || !body.upload) {
              toast.error(body.error ?? "Upload failed");
              return;
            }
            const put = await fetch(body.upload.uploadUrl, {
              method: "PUT",
              headers: body.upload.headers,
              body: file,
            });
            if (!put.ok) {
              toast.error("Storage upload failed");
              return;
            }
            await act({ type: "media.complete", mediaId: body.media.id });
            toast.success(t("app.saved"));
          } catch (error) {
            toast.error(error instanceof Error ? error.message : "Upload failed");
          }
        };
        return (
          <div className="grid gap-6 xl:grid-cols-[1fr_1.4fr]">
            <Card className="h-fit p-5">
              <h2 className="font-heading text-lg font-bold">Upload media</h2>
              <form className="mt-4 grid gap-3" onSubmit={upload}>
                <Label>
                  {t("app.workspaces")}
                  <select
                    value={selectedWorkspace}
                    onChange={(event) => {
                      setWorkspaceId(event.target.value);
                      setSelection(event.target.value);
                    }}
                    className="min-h-11 w-full rounded-xl border border-input bg-card px-3"
                  >
                    {fullState.workspaces.map((workspace) => (
                      <option key={workspace.id} value={workspace.id}>
                        {workspace.name}
                      </option>
                    ))}
                  </select>
                </Label>
                <Label>
                  Source
                  <select
                    name="source"
                    className="min-h-11 w-full rounded-xl border border-input bg-card px-3"
                  >
                    <option value="client_raw">Client raw</option>
                    <option value="agency_final">Agency final</option>
                    <option value="imported">Imported</option>
                  </select>
                </Label>
                <Label>
                  File
                  <Input
                    name="file"
                    type="file"
                    accept="image/*,video/mp4,video/quicktime,video/webm"
                    required
                  />
                </Label>
                <Label>
                  Note
                  <Input name="note" />
                </Label>
                <Button type="submit" disabled={!canUpload}>
                  Upload
                </Button>
              </form>
            </Card>
            <div className="grid content-start gap-6">
              {[
                ["Raw Media Inbox", raw],
                ["Media library", library],
              ].map(([heading, items]) => (
                <section key={heading as string}>
                  <h2 className="font-heading text-lg font-bold">{heading as string}</h2>
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    {(items as typeof state.media).map((media) => (
                      <Card key={media.id} id={`pv-media-${media.id}`} className="p-4">
                        <div className="flex items-start justify-between gap-2">
                          <p className="font-semibold break-all">{media.fileName}</p>
                          <Badge>{media.status}</Badge>
                        </div>
                        <p className="mt-2 text-sm text-muted-foreground">
                          {state.workspaces.find((item) => item.id === media.workspaceId)?.name} ·{" "}
                          {media.mimeType} · {(media.sizeBytes / 1024 / 1024).toFixed(1)} MB
                        </p>
                        <p className="mt-1 text-sm">{media.note}</p>
                        {media.linkedFromId ? (
                          <p className="mt-1 text-xs text-muted-foreground">Final linked from raw media</p>
                        ) : null}
                        {hasPermission(actor, "media.manage", media.workspaceId) ? (
                          <Button
                            type="button"
                            variant="secondary"
                            className="mt-3"
                            onClick={() =>
                              act({ type: "media.archive", mediaId: media.id }).catch((error: Error) =>
                                toast.error(error.message),
                              )
                            }
                          >
                            Archive
                          </Button>
                        ) : null}
                      </Card>
                    ))}
                    {(items as typeof state.media).length === 0 ? (
                      <p className="text-sm text-muted-foreground">{t("app.empty.media")}</p>
                    ) : null}
                  </div>
                </section>
              ))}
            </div>
          </div>
        );
      }}
    </DashboardFrame>
  );
}

export function ContentDashboard() {
  const t = useT();
  const [workspaceId, setWorkspaceId] = useState("");
  return (
    <DashboardFrame title={t("app.content.title")}>
      {({ state, fullState, actor, act, selectedWorkspaceId, setSelection }) => {
        const selectedWorkspace = selectedWorkspaceId || workspaceId || fullState.workspaces[0]?.id || "";
        const canCreate =
          Boolean(selectedWorkspace) && hasPermission(actor, "content.create", selectedWorkspace);
        const readyMedia = fullState.media.filter(
          (item) => item.workspaceId === selectedWorkspace && item.status === "ready",
        );
        const period = fullState.packagePeriods.find((item) => item.workspaceId === selectedWorkspace);
        const quota = period ? quotaSummary(period, fullState.quotaLedger) : null;
        return (
          <div className="grid gap-6 xl:grid-cols-[1fr_1.4fr]">
            <Card id="pv-composer" className="h-fit p-5">
              <h2 className="font-heading text-lg font-bold">Master content</h2>
              {quota ? (
                <p className="mt-2 text-sm text-muted-foreground">
                  Package: {quota.used}/{quota.total} used · {quota.remaining} left
                </p>
              ) : null}
              <form
                className="mt-4 grid gap-3"
                onSubmit={(event: FormEvent<HTMLFormElement>) => {
                  event.preventDefault();
                  const form = new FormData(event.currentTarget);
                  const mediaId = String(form.get("mediaId") ?? "");
                  const caption = String(form.get("caption"));
                  const hashtags = String(form.get("hashtags")).split(/\s+/).filter(Boolean);
                  act({
                    type: "content.create",
                    workspaceId: selectedWorkspace,
                    title: String(form.get("title")),
                    internalNote: String(form.get("internalNote") ?? ""),
                    variants: ["facebook", "instagram", "tiktok"].map((platform) => ({
                      platform,
                      caption,
                      hashtags,
                      mediaIds: mediaId ? [mediaId] : [],
                    })),
                  })
                    .then(() => toast.success(t("app.saved")))
                    .catch((error: Error) => toast.error(error.message));
                }}
              >
                <Label>
                  {t("app.workspaces")}
                  <select
                    value={selectedWorkspace}
                    onChange={(event) => {
                      setWorkspaceId(event.target.value);
                      setSelection(event.target.value);
                    }}
                    className="min-h-11 w-full rounded-xl border border-input bg-card px-3"
                  >
                    {fullState.workspaces.map((workspace) => (
                      <option key={workspace.id} value={workspace.id}>
                        {workspace.name}
                      </option>
                    ))}
                  </select>
                </Label>
                <Label>
                  Title
                  <Input name="title" required />
                </Label>
                <Label>
                  Caption (copied to all platforms, editable per variant)
                  <Textarea name="caption" required rows={4} />
                </Label>
                <Label>
                  Hashtags
                  <Input name="hashtags" placeholder="#offer #dhaka" />
                </Label>
                <Label>
                  Ready media
                  <select
                    name="mediaId"
                    className="min-h-11 w-full rounded-xl border border-input bg-card px-3"
                  >
                    <option value="">No media</option>
                    {readyMedia.map((media) => (
                      <option key={media.id} value={media.id}>
                        {media.fileName}
                      </option>
                    ))}
                  </select>
                </Label>
                <Label>
                  Internal note
                  <Input name="internalNote" />
                </Label>
                <Button type="submit" disabled={!canCreate}>
                  {t("app.create")}
                </Button>
              </form>
            </Card>
            <section className="grid content-start gap-4">
              {state.contents.map((content) => (
                <Card key={content.id} id={`pv-content-${content.id}`} className="p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h2 className="font-heading text-xl font-bold">{content.title}</h2>
                      <p className="text-sm text-muted-foreground">
                        {state.workspaces.find((item) => item.id === content.workspaceId)?.name} ·{" "}
                        {content.approvalMode} · v{content.version}
                      </p>
                    </div>
                    <Badge>{content.status.replaceAll("_", " ")}</Badge>
                  </div>
                  <div className="mt-4 grid gap-3 md:grid-cols-3">
                    {state.variants
                      .filter((variant) => variant.contentId === content.id)
                      .map((variant) => (
                        <form
                          key={variant.id}
                          className="rounded-2xl border p-3"
                          onSubmit={(event: FormEvent<HTMLFormElement>) => {
                            event.preventDefault();
                            const form = new FormData(event.currentTarget);
                            act({
                              type: "variant.update",
                              variantId: variant.id,
                              caption: String(form.get("caption")),
                            })
                              .then(() => toast.success(t("app.saved")))
                              .catch((error: Error) => toast.error(error.message));
                          }}
                        >
                          <p className="font-semibold capitalize">{variant.platform} preview</p>
                          <Textarea
                            name="caption"
                            defaultValue={variant.caption}
                            rows={4}
                            className="mt-2"
                            aria-label={`${variant.platform} caption`}
                          />
                          <p className="mt-2 text-xs text-muted-foreground">
                            {variant.hashtags.join(" ")} · {variant.mediaIds.length} media
                          </p>
                          {hasPermission(actor, "content.edit", content.workspaceId) ? (
                            <Button type="submit" variant="secondary" className="mt-3 w-full">
                              {t("app.save")}
                            </Button>
                          ) : null}
                        </form>
                      ))}
                  </div>
                  <div className="mt-4 flex flex-wrap gap-2">
                    {hasPermission(actor, "content.create", content.workspaceId) ? (
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() =>
                          act({ type: "content.clone", contentId: content.id }).catch((error: Error) =>
                            toast.error(error.message),
                          )
                        }
                      >
                        Clone
                      </Button>
                    ) : null}
                    {hasPermission(actor, "content.edit", content.workspaceId) ? (
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() =>
                          act({
                            type: "variant.copy_all",
                            contentId: content.id,
                            sourcePlatform: "facebook",
                          }).catch((error: Error) => toast.error(error.message))
                        }
                      >
                        Copy Facebook to all
                      </Button>
                    ) : null}
                  </div>
                </Card>
              ))}
            </section>
          </div>
        );
      }}
    </DashboardFrame>
  );
}
