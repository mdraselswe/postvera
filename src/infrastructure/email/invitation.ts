import type { PostveraRole } from "@/domain/postvera/types";
import type { EmailMessage } from "./send";

/**
 * Invitation email copy (bn/en). Pure builder so it is unit-testable and so
 * the accept token only ever travels inside this message (or the labelled
 * local dev outbox link) — it is never logged or stored in plaintext.
 */

export interface InvitationEmailInput {
  to: string;
  locale: "bn" | "en";
  organizationName: string;
  workspaceName: string | null;
  inviterName: string;
  role: PostveraRole;
  acceptUrl: string;
  expiresAt: string;
}

const ROLE_LABELS: Record<"bn" | "en", Record<PostveraRole, string>> = {
  en: {
    platform_admin: "Platform admin",
    agency_owner: "Agency owner",
    agency_manager: "Manager",
    content_creator: "Content creator",
    client_owner: "Client owner",
    client_approver: "Client approver",
    client_viewer: "Client viewer",
    business_owner: "Business owner",
  },
  bn: {
    platform_admin: "প্ল্যাটফর্ম অ্যাডমিন",
    agency_owner: "এজেন্সি ওনার",
    agency_manager: "ম্যানেজার",
    content_creator: "কনটেন্ট ক্রিয়েটর",
    client_owner: "ক্লায়েন্ট ওনার",
    client_approver: "ক্লায়েন্ট অ্যাপ্রুভার",
    client_viewer: "ক্লায়েন্ট ভিউয়ার",
    business_owner: "ব্যবসার ওনার",
  },
};

export function roleLabel(locale: "bn" | "en", role: PostveraRole): string {
  return ROLE_LABELS[locale][role];
}

const escapeHtml = (value: string) =>
  value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

export function buildInvitationEmail(input: InvitationEmailInput): EmailMessage {
  const role = roleLabel(input.locale, input.role);
  const expires = new Date(input.expiresAt).toLocaleDateString(input.locale === "bn" ? "bn-BD" : "en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Dhaka",
  });
  if (input.locale === "bn") {
    const scope = input.workspaceName
      ? `${input.organizationName}-এর “${input.workspaceName}” ওয়ার্কস্পেসে`
      : `${input.organizationName}-এ`;
    const text = [
      `আসসালামু আলাইকুম,`,
      ``,
      `${input.inviterName} আপনাকে Postvera-তে ${scope} ${role} হিসেবে যোগ দিতে ইনভাইট করেছেন।`,
      ``,
      `ইনভিটেশন গ্রহণ করতে এই লিংকে যান (লিংকটি একবারই ব্যবহার করা যাবে, মেয়াদ ${expires} পর্যন্ত):`,
      input.acceptUrl,
      ``,
      `গ্রহণ করার সময় এই ইমেইল ঠিকানা (${input.to}) দিয়েই সাইন ইন বা অ্যাকাউন্ট তৈরি করতে হবে।`,
      `আপনি যদি এই ইনভিটেশন আশা না করে থাকেন, তাহলে এই ইমেইলটি উপেক্ষা করুন।`,
    ].join("\n");
    const html = [
      `<p>আসসালামু আলাইকুম,</p>`,
      `<p>${escapeHtml(input.inviterName)} আপনাকে Postvera-তে ${escapeHtml(scope)} <strong>${escapeHtml(role)}</strong> হিসেবে যোগ দিতে ইনভাইট করেছেন।</p>`,
      `<p><a href="${escapeHtml(input.acceptUrl)}">ইনভিটেশন গ্রহণ করুন</a> (লিংকটি একবারই ব্যবহার করা যাবে, মেয়াদ ${escapeHtml(expires)} পর্যন্ত)।</p>`,
      `<p>গ্রহণ করার সময় এই ইমেইল ঠিকানা (${escapeHtml(input.to)}) দিয়েই সাইন ইন বা অ্যাকাউন্ট তৈরি করতে হবে। আপনি যদি এই ইনভিটেশন আশা না করে থাকেন, তাহলে এই ইমেইলটি উপেক্ষা করুন।</p>`,
    ].join("\n");
    return {
      to: input.to,
      subject: `${input.organizationName} আপনাকে Postvera-তে ইনভাইট করেছে`,
      text,
      html,
    };
  }
  const scope = input.workspaceName
    ? `the “${input.workspaceName}” workspace of ${input.organizationName}`
    : input.organizationName;
  const text = [
    `Hello,`,
    ``,
    `${input.inviterName} invited you to join ${scope} on Postvera as ${role}.`,
    ``,
    `Accept the invitation here (single-use link, expires ${expires}):`,
    input.acceptUrl,
    ``,
    `You must sign in or create your account with this email address (${input.to}) to accept.`,
    `If you were not expecting this invitation, you can ignore this email.`,
  ].join("\n");
  const html = [
    `<p>Hello,</p>`,
    `<p>${escapeHtml(input.inviterName)} invited you to join ${escapeHtml(scope)} on Postvera as <strong>${escapeHtml(role)}</strong>.</p>`,
    `<p><a href="${escapeHtml(input.acceptUrl)}">Accept the invitation</a> (single-use link, expires ${escapeHtml(expires)}).</p>`,
    `<p>You must sign in or create your account with this email address (${escapeHtml(input.to)}) to accept. If you were not expecting this invitation, you can ignore this email.</p>`,
  ].join("\n");
  return {
    to: input.to,
    subject: `${input.organizationName} invited you to Postvera`,
    text,
    html,
  };
}
