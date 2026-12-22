/**
 * Phase 0 seed data. This is intentionally isolated behind one module so
 * Phase 1/2 can replace it with workspace-scoped database queries without
 * rewriting the shell or screens. It is sample data, not client data.
 */
export type ApprovalMode = "direct" | "approval" | "notify";
export type PublicationStatus = "scheduled" | "published" | "failed" | "held" | "inbox";

export interface ClientWorkspaceSeed {
  id: string;
  name: string;
  initials: string;
  industry: string;
  approvalMode: ApprovalMode;
  platforms: readonly string[];
  packageUsed: number;
  packageTotal: number;
}

export interface PublishingSeed {
  id: string;
  clientId: string;
  title: string;
  platforms: string;
  time: string;
  mode: ApprovalMode;
  status: PublicationStatus;
}

export const agencySeed = {
  name: "OmniScope Digital",
  stats: { scheduledToday: 14, published: 9, waitingApproval: 3, needsAttention: 1 },
  clients: [
    {
      id: "client-a",
      name: "Client A",
      initials: "A",
      industry: "E-commerce",
      approvalMode: "direct",
      platforms: ["Facebook", "Instagram", "TikTok"],
      packageUsed: 18,
      packageTotal: 24,
    },
    {
      id: "client-b",
      name: "Client B",
      initials: "B",
      industry: "Retail",
      approvalMode: "direct",
      platforms: ["Facebook", "Instagram"],
      packageUsed: 11,
      packageTotal: 16,
    },
    {
      id: "client-c",
      name: "Client C",
      initials: "C",
      industry: "Restaurant",
      approvalMode: "notify",
      platforms: ["Facebook", "TikTok"],
      packageUsed: 15,
      packageTotal: 16,
    },
    {
      id: "client-d",
      name: "Client D",
      initials: "D",
      industry: "Services",
      approvalMode: "approval",
      platforms: ["Facebook", "Instagram", "TikTok"],
      packageUsed: 7,
      packageTotal: 12,
    },
    {
      id: "client-e",
      name: "Client E",
      initials: "E",
      industry: "Education",
      approvalMode: "direct",
      platforms: ["Instagram", "TikTok"],
      packageUsed: 9,
      packageTotal: 20,
    },
  ] satisfies readonly ClientWorkspaceSeed[],
  publishing: [
    {
      id: "pub-1",
      clientId: "client-a",
      title: "Client A · Winter offer reel",
      platforms: "Facebook + Instagram + TikTok",
      time: "7:00 PM",
      mode: "direct",
      status: "scheduled",
    },
    {
      id: "pub-2",
      clientId: "client-b",
      title: "Client B · Product carousel",
      platforms: "Facebook + Instagram",
      time: "7:30 PM",
      mode: "direct",
      status: "scheduled",
    },
    {
      id: "pub-3",
      clientId: "client-c",
      title: "Client C · Owner story",
      platforms: "TikTok inbox fallback",
      time: "8:00 PM",
      mode: "notify",
      status: "inbox",
    },
    {
      id: "pub-4",
      clientId: "client-d",
      title: "Client D · Weekend menu",
      platforms: "Facebook + Instagram",
      time: "8:30 PM",
      mode: "approval",
      status: "held",
    },
  ] satisfies readonly PublishingSeed[],
  calendar: [
    { day: "Mon 21", items: ["Client B · FB + IG · 7 PM"] },
    { day: "Tue 22", items: ["Client A · Reel · 7 PM", "Client C · TikTok · 8 PM"] },
    { day: "Wed 23", items: ["Client D · Carousel · 6 PM"] },
    { day: "Thu 24", items: ["Client A · Offer · 7 PM", "Client E · Story · 9 PM"] },
    { day: "Fri 25", items: ["Client B · Reel · 8 PM"] },
    { day: "Sat 26", items: ["Client C · Menu · 12 PM"] },
    { day: "Sun 27", items: ["Client D · Review · 7 PM"] },
  ],
} as const;

export function packagePercent(client: ClientWorkspaceSeed): number {
  if (client.packageTotal <= 0) return 0;
  return Math.min(100, Math.round((client.packageUsed / client.packageTotal) * 100));
}
