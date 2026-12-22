import { serverEnv, type ServerEnv } from "@/config/env";

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export interface EmailResult {
  delivered: boolean;
  provider: "resend" | "unconfigured";
  id: string | null;
}

/** True only when a real provider can deliver. Never infer from APP_ENV. */
export function emailConfigured(env: ServerEnv): boolean {
  return Boolean(env.EMAIL_FROM && env.RESEND_API_KEY);
}

/**
 * Transactional email adapter. Without EMAIL_FROM + RESEND_API_KEY it is a
 * safe no-op that reports `unconfigured` — callers must surface that status
 * instead of claiming delivery (invitations fail closed in production, see
 * invitation-service). It never logs message bodies or tokens. Configure a
 * verified sender domain before production use.
 */
export async function sendEmail(message: EmailMessage): Promise<EmailResult> {
  const env = serverEnv();
  if (!emailConfigured(env)) {
    return { delivered: false, provider: "unconfigured", id: null };
  }
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: env.EMAIL_FROM,
      to: [message.to],
      subject: message.subject,
      text: message.text,
      ...(message.html ? { html: message.html } : {}),
    }),
  });
  if (!response.ok) {
    throw new Error(`Email provider rejected message (${response.status})`);
  }
  const body = (await response.json()) as { id?: string };
  return { delivered: true, provider: "resend", id: body.id ?? null };
}
