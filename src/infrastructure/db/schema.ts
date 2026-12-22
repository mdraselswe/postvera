import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

/**
 * PostgreSQL schema. Better Auth owns user/session/account/verification and
 * organization/member/invitation; Postvera domain tables are prefixed
 * `postvera_` and always carry organization/workspace scope where relevant.
 * IDs are text so Better Auth and domain IDs share one format.
 */

const ts = (name: string) => timestamp(name, { withTimezone: true });
const createdAt = () => ts("created_at").notNull().defaultNow();
const updatedAt = () => ts("updated_at").notNull().defaultNow();

// --- Better Auth core ---
export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: ts("expires_at").notNull(),
    token: text("token").notNull().unique(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    activeOrganizationId: text("active_organization_id"),
  },
  (table) => [index("session_user_idx").on(table.userId)],
);

export const account = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: ts("access_token_expires_at"),
    refreshTokenExpiresAt: ts("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index("account_user_idx").on(table.userId)],
);

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: ts("expires_at").notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

// --- Better Auth organization plugin ---
export const organization = pgTable("organization", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  logo: text("logo"),
  metadata: text("metadata"),
  createdAt: createdAt(),
  updatedAt: ts("updated_at"),
});

export const member = pgTable(
  "member",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    role: text("role").notNull().default("member"),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("member_org_user_unique").on(table.organizationId, table.userId),
    index("member_user_idx").on(table.userId),
  ],
);

export const invitation = pgTable(
  "invitation",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    role: text("role").notNull(),
    status: text("status").notNull().default("pending"),
    expiresAt: ts("expires_at"),
    createdAt: createdAt(),
    inviterId: text("inviter_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (table) => [index("invitation_org_email_idx").on(table.organizationId, table.email)],
);

// --- Postvera tenancy ---
export const postveraOrganizations = pgTable("postvera_organizations", {
  id: text("id")
    .primaryKey()
    .references(() => organization.id, { onDelete: "cascade" }),
  type: text("type").notNull(), // agency | business
  plan: text("plan").notNull().default("starter"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const postveraWorkspaces = pgTable(
  "postvera_workspaces",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    industry: text("industry").notNull().default(""),
    country: text("country").notNull().default("BD"),
    timezone: text("timezone").notNull().default("Asia/Dhaka"),
    locale: text("locale").notNull().default("bn"),
    approvalMode: text("approval_mode").notNull().default("direct"),
    paused: boolean("paused").notNull().default(false),
    onboardingStep: integer("onboarding_step").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("workspace_org_slug_unique").on(table.organizationId, table.slug),
    index("workspace_org_idx").on(table.organizationId),
  ],
);

export const postveraWorkspaceMembers = pgTable(
  "postvera_workspace_members",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id").notNull(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => postveraWorkspaces.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    email: text("email").notNull(),
    name: text("name").notNull().default(""),
    role: text("role").notNull(),
    status: text("status").notNull().default("active"),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("workspace_member_unique").on(table.workspaceId, table.userId),
    index("workspace_member_user_idx").on(table.userId),
    index("workspace_member_org_idx").on(table.organizationId),
  ],
);

export const postveraInvitations = pgTable(
  "postvera_invitations",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id").notNull(),
    workspaceId: text("workspace_id"),
    email: text("email").notNull(),
    role: text("role").notNull(),
    status: text("status").notNull().default("pending"),
    tokenHash: text("token_hash").notNull(),
    expiresAt: ts("expires_at").notNull(),
    createdAt: createdAt(),
  },
  (table) => [index("postvera_invitation_email_idx").on(table.email)],
);

export const postveraBrandKits = pgTable("postvera_brand_kits", {
  workspaceId: text("workspace_id")
    .primaryKey()
    .references(() => postveraWorkspaces.id, { onDelete: "cascade" }),
  logoMediaId: text("logo_media_id"),
  primaryColor: text("primary_color").notNull().default("#6D4AFF"),
  tone: text("tone").notNull().default(""),
  dos: text("dos").notNull().default(""),
  donts: text("donts").notNull().default(""),
  hashtags: jsonb("hashtags").$type<string[]>().notNull().default([]),
  updatedAt: updatedAt(),
});

export const postveraPlanLimits = pgTable("postvera_plan_limits", {
  organizationId: text("organization_id").primaryKey(),
  plan: text("plan").notNull(),
  maxWorkspaces: integer("max_workspaces").notNull(),
  maxSocialAccounts: integer("max_social_accounts").notNull(),
  maxTeamMembers: integer("max_team_members").notNull(),
  maxStorageBytes: bigint("max_storage_bytes", { mode: "number" }).notNull(),
  maxMonthlyContents: integer("max_monthly_contents").notNull(),
  updatedAt: updatedAt(),
});

export const postveraAuditLogs = pgTable(
  "postvera_audit_logs",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id").notNull(),
    workspaceId: text("workspace_id"),
    actorId: text("actor_id").notNull(),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    metadata: jsonb("metadata")
      .$type<Record<string, string | number | boolean | null>>()
      .notNull()
      .default({}),
    createdAt: createdAt(),
  },
  (table) => [
    index("audit_org_created_idx").on(table.organizationId, table.createdAt),
    index("audit_workspace_idx").on(table.workspaceId),
  ],
);
