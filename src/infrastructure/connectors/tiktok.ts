import type { ConnectorOutcome, PublishInput, SocialConnector } from "./types";

export class TikTokConnector implements SocialConnector {
  readonly platform = "tiktok" as const;
  constructor(
    private readonly externalAccountId: string,
    private readonly mode: "tiktok_inbox" | "tiktok_direct",
  ) {}
  async publish(input: PublishInput): Promise<ConnectorOutcome> {
    void input;
    void this.externalAccountId;
    void this.mode;
    return {
      kind: "permanent_failure",
      errorCode: "tiktok_not_configured",
      errorMessage: "TikTok connector is implemented in Phase 6",
      providerRequestId: null,
    };
  }
  async reconcile(input: PublishInput & { providerJobId: string }): Promise<ConnectorOutcome> {
    return {
      kind: "uncertain",
      errorCode: "tiktok_not_configured",
      errorMessage: "TikTok reconcile unavailable",
      providerRequestId: input.providerJobId,
    };
  }
  async checkHealth() {
    return { healthy: false, errorCode: "tiktok_not_configured" };
  }
}
