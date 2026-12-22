import type { Metadata } from "next";
import { AcceptInvitation } from "@/features/postvera";

/** Token-bearing page: never indexed, never leak the URL via Referer. */
export const metadata: Metadata = {
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function AcceptInvitationPage({
  params,
}: {
  params: Promise<{ locale: string; token: string }>;
}) {
  const { token } = await params;
  return <AcceptInvitation token={token} />;
}
