import { serverEnv } from "@/config/env";
import { presignDownload } from "@/infrastructure/storage/storage";
import type { ConnectorOutcome, PublishInput, SocialConnector } from "./types";

export const TIKTOK_SCOPES = [
  "user.info.basic",
  "user.info.profile",
  "video.upload",
  "video.publish",
] as const;
const API = "https://open.tiktokapis.com/v2";

export function tiktokAuthorizationUrl(state: string): string {
  const env = serverEnv();
  const params = new URLSearchParams({
    client_key: env.TIKTOK_CLIENT_KEY ?? "",
    scope: TIKTOK_SCOPES.join(","),
    response_type: "code",
    redirect_uri: env.TIKTOK_REDIRECT_URI ?? "",
    state,
  });
  return `https://www.tiktok.com/v2/auth/authorize/?${params.toString()}`;
}

interface TikTokBody {
  data?: Record<string, unknown>;
  error?: { code?: string; message?: string; log_id?: string };
}

export function mapTikTokError(status: number, body: unknown): ConnectorOutcome {
  const parsed = body as TikTokBody;
  const code = parsed.error?.code ?? `http_${status}`;
  const message = parsed.error?.message ?? `TikTok returned HTTP ${status}`;
  const providerRequestId = parsed.error?.log_id ?? null;
  if (code === "access_token_invalid" || code === "scope_not_authorized" || status === 401) {
    return { kind: "auth_failure", errorCode: code, errorMessage: message, providerRequestId };
  }
  if (code === "rate_limit_exceeded" || status === 429) {
    return {
      kind: "rate_limited",
      errorCode: code,
      errorMessage: message,
      retryAfterSeconds: 900,
      providerRequestId,
    };
  }
  if (status >= 500) {
    return { kind: "retryable_failure", errorCode: code, errorMessage: message, providerRequestId };
  }
  return { kind: "permanent_failure", errorCode: code, errorMessage: message, providerRequestId };
}

export function validateTikTokInput(input: PublishInput): string | null {
  const media = input.media[0];
  if (!media) return "TikTok requires a video";
  if (!media.mimeType.startsWith("video/")) return "TikTok requires video media";
  const caption = [input.caption, input.hashtags.join(" ")].join(" ");
  if (caption.length > 2200) return "TikTok caption exceeds 2200 characters";
  return null;
}

async function api(
  path: string,
  credential: string,
  body: unknown,
): Promise<{ ok: boolean; status: number; body: TikTokBody }> {
  const response = await fetch(`${API}${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${credential}`,
      "Content-Type": "application/json; charset=UTF-8",
    },
    body: JSON.stringify(body),
  });
  return {
    ok: response.ok,
    status: response.status,
    body: (await response.json().catch(() => ({}))) as TikTokBody,
  };
}

export async function exchangeTikTokCode(code: string): Promise<{
  accessToken: string;
  refreshToken: string | null;
  expiresInSeconds: number | null;
  openId: string;
  displayName: string;
  username: string | null;
}> {
  const env = serverEnv();
  const response = await fetch(`${API}/oauth/token/`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_key: env.TIKTOK_CLIENT_KEY ?? "",
      client_secret: env.TIKTOK_CLIENT_SECRET ?? "",
      code,
      grant_type: "authorization_code",
      redirect_uri: env.TIKTOK_REDIRECT_URI ?? "",
    }),
  });
  const body = (await response.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    open_id?: string;
  };
  if (!response.ok || !body.access_token || !body.open_id) {
    throw new Error("TikTok code exchange failed");
  }
  const infoResponse = await fetch(`${API}/user/info/?fields=open_id,display_name,username,avatar_url`, {
    headers: { Authorization: `Bearer ${body.access_token}` },
  });
  const info = (await infoResponse.json().catch(() => ({}))) as TikTokBody;
  const user = (info.data?.user ?? {}) as Record<string, unknown>;
  return {
    accessToken: body.access_token,
    refreshToken: body.refresh_token ?? null,
    expiresInSeconds: body.expires_in ?? null,
    openId: body.open_id,
    displayName: String(user.display_name ?? "TikTok account"),
    username: user.username ? String(user.username) : null,
  };
}

export async function refreshTikTokToken(refreshToken: string) {
  const env = serverEnv();
  const response = await fetch(`${API}/oauth/token/`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_key: env.TIKTOK_CLIENT_KEY ?? "",
      client_secret: env.TIKTOK_CLIENT_SECRET ?? "",
      grant_type: "refresh_token",
      refresh_token: refreshToken,
    }),
  });
  const body = (await response.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
  };
  if (!response.ok || !body.access_token) throw new Error("TikTok token refresh failed");
  return body;
}

export class TikTokConnector implements SocialConnector {
  readonly platform = "tiktok" as const;
  constructor(
    private readonly externalAccountId: string,
    private readonly mode: "tiktok_inbox" | "tiktok_direct",
  ) {}

  async publish(input: PublishInput): Promise<ConnectorOutcome> {
    void this.externalAccountId;
    const validation = validateTikTokInput(input);
    if (validation) {
      return {
        kind: "permanent_failure",
        errorCode: "tiktok_validation",
        errorMessage: validation,
        providerRequestId: null,
      };
    }
    if (!input.credential) {
      return {
        kind: "auth_failure",
        errorCode: "tiktok_missing_credential",
        errorMessage: "TikTok account is not connected",
        providerRequestId: null,
      };
    }
    const media = input.media[0];
    if (!media) throw new Error("unreachable");
    const videoUrl = await presignDownload(media.storageKey);
    const direct = this.mode === "tiktok_direct" && serverEnv().TIKTOK_DIRECT_POST_ENABLED;
    try {
      const result = direct
        ? await api("/post/publish/video/init/", input.credential, {
            post_info: {
              title: [input.caption, input.hashtags.join(" ")].filter(Boolean).join("\n"),
              privacy_level: String(input.options.privacyLevel ?? "PUBLIC_TO_EVERYONE"),
              disable_duet: input.options.disableDuet === true,
              disable_comment: input.options.disableComment === true,
              disable_stitch: input.options.disableStitch === true,
              brand_content_toggle: input.options.brandContent === true,
              brand_organic_toggle: input.options.brandOrganic === true,
              is_aigc: input.options.isAigc === true,
            },
            source_info: { source: "PULL_FROM_URL", video_url: videoUrl },
          })
        : await api("/post/publish/inbox/video/init/", input.credential, {
            source_info: { source: "PULL_FROM_URL", video_url: videoUrl },
          });
      if (!result.ok || (result.body.error?.code && result.body.error.code !== "ok")) {
        return mapTikTokError(result.status, result.body);
      }
      const publishId = String(result.body.data?.publish_id ?? "");
      if (!direct) {
        return { kind: "sent_to_inbox", providerJobId: publishId, providerRequestId: publishId };
      }
      return { kind: "processing", providerJobId: publishId, providerRequestId: publishId };
    } catch {
      return {
        kind: "uncertain",
        errorCode: "tiktok_network_timeout",
        errorMessage: "TikTok request outcome is uncertain; reconcile before retry",
        providerRequestId: null,
      };
    }
  }

  async reconcile(input: PublishInput & { providerJobId: string }): Promise<ConnectorOutcome> {
    if (!input.credential) {
      return {
        kind: "auth_failure",
        errorCode: "tiktok_missing_credential",
        errorMessage: "TikTok account is not connected",
        providerRequestId: input.providerJobId,
      };
    }
    const result = await api("/post/publish/status/fetch/", input.credential, {
      publish_id: input.providerJobId,
    });
    if (!result.ok) return mapTikTokError(result.status, result.body);
    const status = String(result.body.data?.status ?? "");
    if (status === "PUBLISH_COMPLETE") {
      const postId = String(result.body.data?.publicaly_available_post_id ?? input.providerJobId);
      return {
        kind: "published",
        externalPostId: postId,
        externalUrl: null,
        providerRequestId: input.providerJobId,
      };
    }
    if (status === "FAILED") {
      return {
        kind: "permanent_failure",
        errorCode: "tiktok_publish_failed",
        errorMessage: String(result.body.data?.fail_reason ?? "TikTok publishing failed"),
        providerRequestId: input.providerJobId,
      };
    }
    if (this.mode === "tiktok_inbox") {
      return {
        kind: "sent_to_inbox",
        providerJobId: input.providerJobId,
        providerRequestId: input.providerJobId,
      };
    }
    return {
      kind: "processing",
      providerJobId: input.providerJobId,
      providerRequestId: input.providerJobId,
    };
  }

  async checkHealth(input: { credential: string; externalAccountId: string }) {
    void input.externalAccountId;
    const response = await fetch(`${API}/user/info/?fields=open_id`, {
      headers: { Authorization: `Bearer ${input.credential}` },
    });
    return response.ok
      ? { healthy: true }
      : {
          healthy: false,
          errorCode: `tiktok_${response.status}`,
          errorMessage: "TikTok health check failed",
        };
  }
}
