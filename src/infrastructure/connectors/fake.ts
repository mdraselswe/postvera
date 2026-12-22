import type { Platform } from "@/domain/postvera/types";
import type { ConnectorOutcome, PublishInput, SocialConnector } from "./types";

/**
 * Deterministic fake connector for local/demo and tests.
 * Variant option `fakeOutcome` can simulate: published (default),
 * retryable, permanent, auth, rate_limited, uncertain, processing, inbox.
 */
export class FakeConnector implements SocialConnector {
  constructor(readonly platform: Platform) {}

  async publish(input: PublishInput): Promise<ConnectorOutcome> {
    const outcome = String(input.options.fakeOutcome ?? "published");
    const requestId = `fake-${input.publicationId}`;
    switch (outcome) {
      case "retryable":
        return {
          kind: "retryable_failure",
          errorCode: "fake_temporary",
          errorMessage: "Fake temporary provider failure",
          providerRequestId: requestId,
        };
      case "permanent":
        return {
          kind: "permanent_failure",
          errorCode: "fake_invalid_media",
          errorMessage: "Fake invalid media",
          providerRequestId: requestId,
        };
      case "auth":
        return {
          kind: "auth_failure",
          errorCode: "fake_token_expired",
          errorMessage: "Fake token expired; reconnect required",
          providerRequestId: requestId,
        };
      case "rate_limited":
        return {
          kind: "rate_limited",
          errorCode: "fake_rate_limit",
          errorMessage: "Fake rate limit",
          retryAfterSeconds: 900,
          providerRequestId: requestId,
        };
      case "uncertain":
        return {
          kind: "uncertain",
          errorCode: "fake_timeout",
          errorMessage: "Provider timed out; reconcile before retry",
          providerRequestId: requestId,
        };
      case "processing":
        return { kind: "processing", providerJobId: requestId, providerRequestId: requestId };
      case "inbox":
        return { kind: "sent_to_inbox", providerJobId: requestId, providerRequestId: requestId };
      default:
        return {
          kind: "published",
          externalPostId: `fake-${this.platform}-${input.publicationId}`,
          externalUrl: `https://example.invalid/${this.platform}/${input.publicationId}`,
          providerRequestId: requestId,
        };
    }
  }

  async reconcile(input: PublishInput & { providerJobId: string }): Promise<ConnectorOutcome> {
    return {
      kind: "published",
      externalPostId: `fake-${this.platform}-${input.publicationId}`,
      externalUrl: `https://example.invalid/${this.platform}/${input.publicationId}`,
      providerRequestId: input.providerJobId,
    };
  }

  async checkHealth() {
    return { healthy: true };
  }
}
