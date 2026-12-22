import { serverEnv } from "@/config/env";
import type { Platform } from "@/domain/postvera/types";
import { presignDownload } from "@/infrastructure/storage/storage";
import { normalizeHttpError, type ConnectorOutcome, type PublishInput, type SocialConnector } from "./types";

export const META_SCOPES = [
  "pages_show_list",
  "pages_manage_posts",
  "pages_read_engagement",
  "instagram_basic",
  "instagram_content_publish",
  "pages_read_user_content",
  "publish_video",
] as const;

export function metaGraphBase(): string {
  const version = serverEnv().META_GRAPH_VERSION ?? "v27.0";
  return `https://graph.facebook.com/${version}`;
}

export function metaAuthorizationUrl(state: string): string {
  const env = serverEnv();
  const params = new URLSearchParams({
    client_id: env.META_APP_ID ?? "",
    redirect_uri: env.META_REDIRECT_URI ?? "",
    state,
    scope: META_SCOPES.join(","),
    response_type: "code",
  });
  return `https://www.facebook.com/${env.META_GRAPH_VERSION ?? "v27.0"}/dialog/oauth?${params.toString()}`;
}

interface GraphError {
  error?: { message?: string; code?: number; error_subcode?: number; type?: string };
}

export function mapMetaError(status: number, body: unknown): ConnectorOutcome {
  const graph = body as GraphError;
  const code = graph.error?.code;
  const message = graph.error?.message ?? `Meta returned HTTP ${status}`;
  if (code === 190 || code === 102 || status === 401) {
    return {
      kind: "auth_failure",
      errorCode: `meta_${code ?? status}`,
      errorMessage: message,
      providerRequestId: null,
    };
  }
  if (code === 4 || code === 17 || code === 32 || code === 613 || status === 429) {
    return {
      kind: "rate_limited",
      errorCode: `meta_${code ?? status}`,
      errorMessage: message,
      retryAfterSeconds: 900,
      providerRequestId: null,
    };
  }
  if (code === 100 || code === 200 || code === 10) {
    return {
      kind: "permanent_failure",
      errorCode: `meta_${code}`,
      errorMessage: message,
      providerRequestId: null,
    };
  }
  return normalizeHttpError(status, { message, code: `meta_${code ?? status}` });
}

async function graph(
  path: string,
  init: RequestInit & { accessToken: string },
): Promise<{ ok: boolean; status: number; body: Record<string, unknown> }> {
  const { accessToken, ...rest } = init;
  const separator = path.includes("?") ? "&" : "?";
  const response = await fetch(
    `${metaGraphBase()}${path}${separator}access_token=${encodeURIComponent(accessToken)}`,
    rest,
  );
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: response.ok, status: response.status, body };
}

export interface MetaPage {
  id: string;
  name: string;
  accessToken: string;
  instagramId: string | null;
  instagramUsername: string | null;
}

export async function exchangeMetaCode(code: string): Promise<{
  userToken: string;
  /** App-scoped Meta user id that granted access (data-deletion key). */
  metaUserId: string;
  expiresInSeconds: number | null;
  pages: MetaPage[];
}> {
  const env = serverEnv();
  const tokenParams = new URLSearchParams({
    client_id: env.META_APP_ID ?? "",
    client_secret: env.META_APP_SECRET ?? "",
    redirect_uri: env.META_REDIRECT_URI ?? "",
    code,
  });
  const short = await fetch(`${metaGraphBase()}/oauth/access_token?${tokenParams.toString()}`);
  const shortBody = (await short.json()) as { access_token?: string };
  if (!short.ok || !shortBody.access_token) {
    throw new Error("Meta code exchange failed");
  }
  const longParams = new URLSearchParams({
    grant_type: "fb_exchange_token",
    client_id: env.META_APP_ID ?? "",
    client_secret: env.META_APP_SECRET ?? "",
    fb_exchange_token: shortBody.access_token,
  });
  const long = await fetch(`${metaGraphBase()}/oauth/access_token?${longParams.toString()}`);
  const longBody = (await long.json()) as { access_token?: string; expires_in?: number };
  const userToken = longBody.access_token ?? shortBody.access_token;
  const me = await graph("/me?fields=id", { method: "GET", accessToken: userToken });
  const metaUserId = typeof me.body.id === "string" ? me.body.id : "";
  if (!me.ok || !metaUserId) throw new Error("Meta user lookup failed");
  const accounts = await graph(
    "/me/accounts?fields=id,name,access_token,instagram_business_account{id,username}",
    { method: "GET", accessToken: userToken },
  );
  if (!accounts.ok) throw new Error("Meta Page listing failed");
  const data = (accounts.body.data ?? []) as Record<string, unknown>[];
  const pages = data.map((page) => {
    const instagram = page.instagram_business_account as { id?: string; username?: string } | undefined;
    return {
      id: String(page.id),
      name: String(page.name ?? "Facebook Page"),
      accessToken: String(page.access_token ?? ""),
      instagramId: instagram?.id ?? null,
      instagramUsername: instagram?.username ?? null,
    };
  });
  return { userToken, metaUserId, expiresInSeconds: longBody.expires_in ?? null, pages };
}

export class MetaConnector implements SocialConnector {
  constructor(
    readonly platform: Platform,
    private readonly externalAccountId: string,
  ) {}

  async publish(input: PublishInput): Promise<ConnectorOutcome> {
    if (!input.credential) {
      return {
        kind: "auth_failure",
        errorCode: "meta_missing_credential",
        errorMessage: "Meta account is not connected",
        providerRequestId: null,
      };
    }
    const caption = [input.caption, input.hashtags.join(" ")].filter(Boolean).join("\n\n");
    const firstMedia = input.media[0];
    try {
      if (this.platform === "facebook") {
        let path = `/${this.externalAccountId}/feed`;
        const form = new URLSearchParams({ message: caption });
        if (firstMedia?.mimeType.startsWith("image/")) {
          path = `/${this.externalAccountId}/photos`;
          form.set("caption", caption);
          form.set("url", await presignDownload(firstMedia.storageKey));
          form.delete("message");
        } else if (firstMedia?.mimeType.startsWith("video/")) {
          path = `/${this.externalAccountId}/videos`;
          form.set("description", caption);
          form.set("file_url", await presignDownload(firstMedia.storageKey));
          form.delete("message");
        }
        const result = await graph(path, {
          method: "POST",
          accessToken: input.credential,
          body: form,
        });
        if (!result.ok) return mapMetaError(result.status, result.body);
        const postId = String(result.body.post_id ?? result.body.id ?? "");
        return {
          kind: "published",
          externalPostId: postId,
          externalUrl: postId ? `https://www.facebook.com/${postId}` : null,
          providerRequestId: postId || null,
        };
      }

      // Instagram: create container, check status, publish.
      if (!firstMedia) {
        return {
          kind: "permanent_failure",
          errorCode: "instagram_media_required",
          errorMessage: "Instagram requires photo or video media",
          providerRequestId: null,
        };
      }
      const mediaUrl = await presignDownload(firstMedia.storageKey);
      const containerForm = new URLSearchParams({ caption });
      if (firstMedia.mimeType.startsWith("video/")) {
        containerForm.set("media_type", "REELS");
        containerForm.set("video_url", mediaUrl);
      } else {
        containerForm.set("image_url", mediaUrl);
      }
      const container = await graph(`/${this.externalAccountId}/media`, {
        method: "POST",
        accessToken: input.credential,
        body: containerForm,
      });
      if (!container.ok) return mapMetaError(container.status, container.body);
      const containerId = String(container.body.id ?? "");
      const status = await graph(`/${containerId}?fields=status_code`, {
        method: "GET",
        accessToken: input.credential,
      });
      const statusCode = String(status.body.status_code ?? "");
      if (statusCode === "IN_PROGRESS") {
        return { kind: "processing", providerJobId: containerId, providerRequestId: containerId };
      }
      if (statusCode === "ERROR" || statusCode === "EXPIRED") {
        return {
          kind: "permanent_failure",
          errorCode: `instagram_container_${statusCode.toLowerCase()}`,
          errorMessage: `Instagram media container ${statusCode}`,
          providerRequestId: containerId,
        };
      }
      return this.publishContainer(input.credential, containerId);
    } catch {
      return {
        kind: "uncertain",
        errorCode: "meta_network_timeout",
        errorMessage: "Meta request outcome is uncertain; reconcile before retry",
        providerRequestId: null,
      };
    }
  }

  private async publishContainer(credential: string, containerId: string): Promise<ConnectorOutcome> {
    const result = await graph(`/${this.externalAccountId}/media_publish`, {
      method: "POST",
      accessToken: credential,
      body: new URLSearchParams({ creation_id: containerId }),
    });
    if (!result.ok) return mapMetaError(result.status, result.body);
    const postId = String(result.body.id ?? "");
    return {
      kind: "published",
      externalPostId: postId,
      externalUrl: null,
      providerRequestId: containerId,
    };
  }

  async reconcile(input: PublishInput & { providerJobId: string }): Promise<ConnectorOutcome> {
    if (this.platform !== "instagram" || !input.credential) {
      return {
        kind: "uncertain",
        errorCode: "meta_reconcile_unavailable",
        errorMessage: "Check the platform manually before retrying",
        providerRequestId: input.providerJobId,
      };
    }
    const status = await graph(`/${input.providerJobId}?fields=status_code`, {
      method: "GET",
      accessToken: input.credential,
    });
    if (!status.ok) return mapMetaError(status.status, status.body);
    if (String(status.body.status_code) === "FINISHED") {
      return this.publishContainer(input.credential, input.providerJobId);
    }
    return {
      kind: "processing",
      providerJobId: input.providerJobId,
      providerRequestId: input.providerJobId,
    };
  }

  async checkHealth(input: { credential: string; externalAccountId: string }) {
    const result = await graph(`/${input.externalAccountId}?fields=id,name`, {
      method: "GET",
      accessToken: input.credential,
    });
    return result.ok
      ? { healthy: true }
      : { healthy: false, errorCode: `meta_${result.status}`, errorMessage: "Meta health check failed" };
  }
}
