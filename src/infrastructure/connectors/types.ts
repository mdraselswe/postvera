import type { Platform } from "@/domain/postvera/types";

export type ConnectorOutcome =
  | {
      kind: "published";
      externalPostId: string;
      externalUrl: string | null;
      providerRequestId: string | null;
    }
  | { kind: "processing"; providerJobId: string; providerRequestId: string | null }
  | { kind: "sent_to_inbox"; providerJobId: string; providerRequestId: string | null }
  | {
      kind:
        | "retryable_failure"
        | "permanent_failure"
        | "auth_failure"
        | "rate_limited"
        | "needs_user_action"
        | "uncertain";
      errorCode: string;
      errorMessage: string;
      retryAfterSeconds?: number;
      providerRequestId: string | null;
    };

export interface PublishInput {
  workspaceId: string;
  publicationId: string;
  idempotencyKey: string;
  platform: Platform;
  socialConnectionId: string | null;
  caption: string;
  hashtags: string[];
  firstComment: string;
  media: { id: string; mimeType: string; storageKey: string; fileName: string }[];
  options: Record<string, string | boolean>;
  /** Encrypted credential is decrypted only inside the connector call. */
  credential?: string | null;
}

export interface SocialConnector {
  platform: Platform;
  publish(input: PublishInput): Promise<ConnectorOutcome>;
  reconcile(input: PublishInput & { providerJobId: string }): Promise<ConnectorOutcome>;
  checkHealth(input: { credential: string; externalAccountId: string }): Promise<{
    healthy: boolean;
    errorCode?: string;
    errorMessage?: string;
  }>;
}

export function normalizeHttpError(status: number, body: unknown): ConnectorOutcome {
  const record = typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};
  const message = typeof record.message === "string" ? record.message : `Provider returned HTTP ${status}`;
  const code = typeof record.code === "string" ? record.code : `http_${status}`;
  if (status === 401 || status === 403)
    return { kind: "auth_failure", errorCode: code, errorMessage: message, providerRequestId: null };
  if (status === 429)
    return {
      kind: "rate_limited",
      errorCode: code,
      errorMessage: message,
      retryAfterSeconds: 900,
      providerRequestId: null,
    };
  if (status >= 500)
    return { kind: "retryable_failure", errorCode: code, errorMessage: message, providerRequestId: null };
  return { kind: "permanent_failure", errorCode: code, errorMessage: message, providerRequestId: null };
}
