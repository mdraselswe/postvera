import { serverEnv } from "@/config/env";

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

/**
 * Transactional email adapter. Without EMAIL_FROM + RESEND_API_KEY it is a
 * safe no-op (invitations still exist in-app); it never logs message bodies
 * or tokens. Configure a verified sender domain before production use.
 */
export async function sendEmail(message: EmailMessage): Promise<EmailResult> {
  const env = serverEnv();
  if (!env.EMAIL_FROM || !env.RESEND_API_KEY) {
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
