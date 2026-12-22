/**
 * Provider-agnostic billing boundary. No provider is selected or purchased.
 * Manual onboarding sets plan limits directly until a provider decision is made.
 */
export interface BillingAdapter {
  createCustomer(input: { organizationId: string; email: string }): Promise<{ customerId: string }>;
  createCheckout(input: {
    organizationId: string;
    plan: string;
    successUrl: string;
    cancelUrl: string;
  }): Promise<{ checkoutUrl: string }>;
  handleWebhook(input: { signature: string; payload: string }): Promise<{
    organizationId: string;
    plan: string;
    status: "active" | "past_due" | "cancelled";
  }>;
}

export class ManualBillingAdapter implements BillingAdapter {
  async createCustomer(input: { organizationId: string; email: string }) {
    void input.email;
    return { customerId: `manual-${input.organizationId}` };
  }
  async createCheckout(): Promise<{ checkoutUrl: string }> {
    throw new Error("Online billing provider not selected; use manual onboarding");
  }
  async handleWebhook(): Promise<never> {
    throw new Error("Online billing provider not selected");
  }
}
