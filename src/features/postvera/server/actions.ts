import { z } from "zod";
import { PostveraError } from "@/domain/postvera/permissions";
import type { ActorContext, PostveraState } from "@/domain/postvera/types";
import {
  createWorkspace,
  inviteMember,
  loadState,
  persistState,
  scopedState,
  updateBrandKit,
  updateWorkspace,
} from "./service";

const approvalMode = z.enum(["direct", "approval", "notify"]);
const role = z.enum([
  "agency_owner",
  "agency_manager",
  "content_creator",
  "client_owner",
  "client_approver",
  "client_viewer",
  "business_owner",
]);

export const actionSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("organization.onboard"),
    organizationId: z.string().min(1),
    name: z.string().trim().min(2).max(120),
    organizationType: z.enum(["agency", "business"]),
    workspaceName: z.string().trim().min(2).max(120),
    timezone: z.string().max(80).default("Asia/Dhaka"),
  }),
  z.object({
    type: z.literal("workspace.create"),
    name: z.string().trim().min(2).max(120),
    industry: z.string().max(120).optional(),
    country: z.string().max(8).optional(),
    timezone: z.string().max(80).optional(),
    locale: z.enum(["bn", "en"]).optional(),
    approvalMode: approvalMode.optional(),
    quotaTotal: z.number().int().min(0).max(10000).optional(),
  }),
  z.object({
    type: z.literal("workspace.update"),
    workspaceId: z.string().min(1),
    name: z.string().trim().min(2).max(120).optional(),
    industry: z.string().max(120).optional(),
    timezone: z.string().max(80).optional(),
    approvalMode: approvalMode.optional(),
    paused: z.boolean().optional(),
    onboardingStep: z.number().int().min(0).max(10).optional(),
  }),
  z.object({
    type: z.literal("member.invite"),
    email: z.email(),
    role,
    workspaceId: z.string().min(1).nullable(),
  }),
  z.object({
    type: z.literal("brand_kit.update"),
    workspaceId: z.string().min(1),
    primaryColor: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .optional(),
    tone: z.string().max(500).optional(),
    dos: z.string().max(1000).optional(),
    donts: z.string().max(1000).optional(),
    hashtags: z.array(z.string().max(80)).max(30).optional(),
  }),
]);

export type PostveraAction = z.infer<typeof actionSchema>;

export async function runAction(actor: ActorContext, raw: unknown) {
  const action = actionSchema.parse(raw);
  if (action.type === "organization.onboard") {
    return onboardOrganization(actor, action);
  }
  if (!actor.organizationId) {
    throw new PostveraError("onboarding_required", "Create an organization first", 409);
  }
  const state: PostveraState = await loadState(actor);
  let result: unknown;
  switch (action.type) {
    case "workspace.create":
      result = createWorkspace(state, actor, action);
      break;
    case "workspace.update":
      result = updateWorkspace(state, actor, action.workspaceId, {
        name: action.name,
        industry: action.industry,
        timezone: action.timezone,
        approvalMode: action.approvalMode,
        paused: action.paused,
        onboardingStep: action.onboardingStep,
      });
      break;
    case "member.invite":
      result = inviteMember(state, actor, action);
      break;
    case "brand_kit.update":
      result = updateBrandKit(state, actor, action.workspaceId, {
        primaryColor: action.primaryColor,
        tone: action.tone,
        dos: action.dos,
        donts: action.donts,
        hashtags: action.hashtags,
      });
      break;
  }
  await persistState(actor, state);
  return { result, state: scopedState(state, actor), actor };
}

export async function getStateForActor(actor: ActorContext) {
  if (!actor.organizationId) {
    return { actor, onboardingRequired: true, state: null };
  }
  const state = await loadState(actor);
  return { actor, onboardingRequired: false, state: scopedState(state, actor) };
}

async function onboardOrganization(
  actor: ActorContext,
  action: Extract<PostveraAction, { type: "organization.onboard" }>,
) {
  const { eq } = await import("drizzle-orm");
  const { getDb, schema } = await import("@/infrastructure/db/client");
  const { audit, createWorkspace, id: makeId, nowIso } = await import("./service");
  if (!actor.demo) {
    const db = getDb();
    const [membership] = await db.select().from(schema.member).where(eq(schema.member.userId, actor.userId));
    if (!membership || membership.organizationId !== action.organizationId) {
      throw new PostveraError("forbidden", "Organization membership required", 403);
    }
  }
  const onboardedActor: ActorContext = {
    ...actor,
    organizationId: action.organizationId,
    organizationType: action.organizationType,
    role: action.organizationType === "agency" ? "agency_owner" : "business_owner",
    workspaceIds: [],
  };
  const state: PostveraState = actor.demo
    ? await loadState(actor)
    : {
        organizations: [],
        workspaces: [],
        members: [],
        invitations: [],
        brandKits: [],
        connections: [],
        media: [],
        contents: [],
        variants: [],
        publications: [],
        attempts: [],
        comments: [],
        packagePeriods: [],
        quotaLedger: [],
        postingSlots: [],
        notifications: [],
        auditLogs: [],
        outbox: [],
        planLimits: [],
      };
  if (!state.organizations.some((org) => org.id === action.organizationId)) {
    state.organizations.push({
      id: action.organizationId,
      name: action.name,
      slug: action.organizationId,
      type: action.organizationType,
      plan: action.organizationType === "agency" ? "agency-starter" : "business-starter",
      createdAt: nowIso(),
    });
    state.planLimits.push({
      organizationId: action.organizationId,
      plan: action.organizationType === "agency" ? "agency-starter" : "business-starter",
      maxWorkspaces: action.organizationType === "agency" ? 10 : 1,
      maxSocialAccounts: action.organizationType === "agency" ? 30 : 3,
      maxTeamMembers: action.organizationType === "agency" ? 10 : 3,
      maxStorageBytes: action.organizationType === "agency" ? 10737418240 : 2147483648,
      maxMonthlyContents: action.organizationType === "agency" ? 300 : 60,
    });
  }
  const workspace = createWorkspace(state, onboardedActor, {
    name: action.workspaceName,
    timezone: action.timezone,
    approvalMode: "direct",
  });
  state.members.push({
    id: makeId("member"),
    organizationId: action.organizationId,
    workspaceId: workspace.id,
    userId: actor.userId,
    email: actor.email,
    name: actor.name,
    role: onboardedActor.role,
    status: "active",
    createdAt: nowIso(),
  });
  audit(state, onboardedActor, "organization.onboarded", "organization", action.organizationId);
  await persistState(onboardedActor, state);
  return { result: workspace, state: scopedState(state, onboardedActor), actor: onboardedActor };
}
