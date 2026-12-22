#!/usr/bin/env node
/**
 * Local integration check against a running Postvera server in DB mode.
 * Usage: POSTVERA_BASE_URL=http://127.0.0.1:4173 node scripts/integration-check.mjs
 * Uses only throwaway accounts on a local/test database. Never run against production.
 */
const base = (process.env.POSTVERA_BASE_URL ?? "http://127.0.0.1:4173").replace(/\/$/, "");
if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(base)) {
  throw new Error("integration-check only runs against localhost");
}
const stamp = Date.now().toString(36);
const TEST_PASSWORD = `Throwaway-${stamp}-password!`;

function client() {
  let cookie = "";
  // Aggregate revision last seen by this client; strict actions send it as
  // expectedRevision exactly like the web UI does.
  let revision = null;
  async function request(path, options = {}) {
    const response = await fetch(`${base}${path}`, {
      ...options,
      headers: {
        "content-type": "application/json",
        origin: base,
        ...(cookie ? { cookie } : {}),
        ...options.headers,
      },
      redirect: "follow",
    });
    const setCookies = response.headers.getSetCookie?.() ?? [];
    if (setCookies.length) {
      const jar = new Map(
        cookie
          .split("; ")
          .filter(Boolean)
          .map((part) => part.split(/=(.*)/s).slice(0, 2)),
      );
      for (const value of setCookies) {
        const [pair] = value.split(";");
        const [name, val] = pair.split(/=(.*)/s).slice(0, 2);
        if (val) jar.set(name, val);
        else jar.delete(name);
      }
      cookie = [...jar.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
    }
    const text = await response.text();
    let body;
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
    if (body && typeof body === "object" && typeof body.revision === "number") {
      revision = body.revision;
    }
    return { status: response.status, body };
  }
  async function action(body, options = {}) {
    const payload =
      body.expectedRevision === undefined && revision !== null
        ? { ...body, expectedRevision: revision }
        : body;
    const result = await request("/api/postvera/action", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    // Like the web UI: on a state conflict from another writer, refresh
    // state and retry once — unless the caller pinned a revision on
    // purpose (concurrency checks) or opted out.
    if (
      result.status === 409 &&
      result.body?.code === "state_conflict" &&
      body.expectedRevision === undefined &&
      !options.noRetry
    ) {
      await request("/api/postvera/state");
      return request("/api/postvera/action", {
        method: "POST",
        body: JSON.stringify({ ...body, expectedRevision: revision }),
      });
    }
    return result;
  }
  return {
    get: (path) => request(path),
    post: (path, body) => request(path, { method: "POST", body: JSON.stringify(body) }),
    action,
    revision: () => revision,
  };
}

function assert(condition, label, detail) {
  if (!condition) throw new Error(`${label} failed: ${JSON.stringify(detail).slice(0, 500)}`);
  console.log(`ok - ${label}`);
}

async function signup(c, label) {
  const email = `integration-${label}-${stamp}@example.test`;
  const result = await c.post("/api/auth/sign-up/email", {
    name: `Integration ${label}`,
    email,
    password: TEST_PASSWORD,
  });
  assert(result.status === 200, `signup ${label}`, result);
  return email;
}

const owner = client();
await signup(owner, "owner");
const org = await owner.post("/api/auth/organization/create", {
  name: `Integration Agency ${stamp}`,
  slug: `integration-agency-${stamp}`,
});
assert(org.status === 200 && org.body?.id, "create organization", org);
const onboard = await owner.action({
  type: "organization.onboard",
  organizationId: org.body.id,
  name: `Integration Agency ${stamp}`,
  organizationType: "agency",
  workspaceName: "Integration Client A",
  timezone: "Asia/Dhaka",
});
assert(onboard.status === 200, "onboard organization", onboard);
const repeat = await owner.action({
  type: "organization.onboard",
  organizationId: org.body.id,
  name: "Again",
  organizationType: "agency",
  workspaceName: "Again",
  timezone: "Asia/Dhaka",
});
assert(repeat.status === 409, "repeat onboarding rejected", repeat);

let state = (await owner.get("/api/postvera/state")).body;
assert(
  typeof state.integrations?.meta === "boolean" && typeof state.integrations?.tiktok === "boolean",
  "state exposes safe integration-config booleans",
  state.integrations,
);
assert(
  !JSON.stringify(state.integrations).match(/secret|token|password/i),
  "integration booleans leak no secret material",
  state.integrations,
);
const workspaceA = state.state.workspaces[0];
assert(workspaceA, "workspace A exists", state);
const createdB = await owner.action({
  type: "workspace.create",
  name: "Integration Client B",
  timezone: "Asia/Dhaka",
  approvalMode: "approval",
  quotaTotal: 5,
});
assert(createdB.status === 200, "create workspace B", createdB);
state = (await owner.get("/api/postvera/state")).body;
const workspaceB = state.state.workspaces.find((w) => w.name === "Integration Client B");
assert(workspaceB, "workspace B in state", state.state.workspaces);

// Invitation flow: invite -> dev outbox link (local, email unconfigured) ->
// preview -> mismatch refused -> matching signup accepts -> scoped access.
const inviteeEmail = `integration-invitee-${stamp}@example.test`;
const invite = await owner.action({
  type: "member.invite",
  email: inviteeEmail,
  role: "client_owner",
  workspaceId: workspaceA.id,
  locale: "en",
});
assert(invite.status === 200, "create invitation", invite);
assert(
  invite.body.result.delivery.status === "not_configured" && invite.body.result.devAcceptUrl,
  "local invite reports not_configured with labelled dev link",
  invite.body.result,
);
assert(
  !JSON.stringify(invite.body.state).includes("tokenHash"),
  "scoped state never contains token hash",
  invite.body.state.invitations,
);
const inviteToken = invite.body.result.devAcceptUrl.split("/").at(-1);
const duplicateInvite = await owner.action({
  type: "member.invite",
  email: inviteeEmail,
  role: "client_viewer",
  workspaceId: workspaceA.id,
});
assert(duplicateInvite.status === 409, "duplicate pending invitation rejected", duplicateInvite);
const escalation = await owner.action({
  type: "member.invite",
  email: `integration-escalation-${stamp}@example.test`,
  role: "platform_admin",
  workspaceId: null,
});
assert(escalation.status !== 200, "platform_admin invite rejected", escalation);

const anon = client();
const preview = await anon.post("/api/postvera/invitations/preview", { token: inviteToken });
assert(
  preview.status === 200 && preview.body.status === "pending" && preview.body.email === inviteeEmail,
  "invitation preview pending",
  preview,
);
const mismatch = client();
await signup(mismatch, "mismatch");
const mismatchAccept = await mismatch.post("/api/postvera/invitations/accept", { token: inviteToken });
assert(mismatchAccept.status === 403, "email mismatch accept refused", mismatchAccept);

const invitee = client();
await signup(invitee, "invitee");
const inviteePreview = await invitee.post("/api/postvera/invitations/preview", { token: inviteToken });
assert(inviteePreview.body.emailMatches === true, "invitee preview matches email", inviteePreview);
const accepted = await invitee.post("/api/postvera/invitations/accept", { token: inviteToken });
assert(accepted.status === 200 && accepted.body.status === "accepted", "invitee accepts", accepted);
const inviteeState = (await invitee.get("/api/postvera/state")).body;
assert(
  inviteeState.state.workspaces.length === 1 && inviteeState.state.workspaces[0].id === workspaceA.id,
  "invitee sees only invited workspace",
  inviteeState.state.workspaces,
);
const reaccept = await invitee.post("/api/postvera/invitations/accept", { token: inviteToken });
assert(
  reaccept.status === 200 && reaccept.body.status === "already_accepted",
  "re-accept is idempotent for same user",
  reaccept,
);

// Resend rotates the token; revoke kills the link.
const secondInvite = await owner.action({
  type: "member.invite",
  email: `integration-second-${stamp}@example.test`,
  role: "client_viewer",
  workspaceId: workspaceB.id,
  locale: "en",
});
assert(secondInvite.status === 200, "second invitation", secondInvite);
const secondToken = secondInvite.body.result.devAcceptUrl.split("/").at(-1);
const resent = await owner.action({
  type: "member.invite_resend",
  invitationId: secondInvite.body.result.invitation.id,
  locale: "en",
});
assert(resent.status === 200 && resent.body.result.devAcceptUrl, "resend invitation", resent);
const resentToken = resent.body.result.devAcceptUrl.split("/").at(-1);
assert(resentToken !== secondToken, "resend rotates token", resent.body.result);
const oldPreview = await anon.post("/api/postvera/invitations/preview", { token: secondToken });
assert(oldPreview.body.status === "invalid", "old token invalid after resend", oldPreview);
const revoked = await owner.action({
  type: "member.invite_revoke",
  invitationId: secondInvite.body.result.invitation.id,
});
assert(revoked.status === 200, "revoke invitation", revoked);
const revokedPreview = await anon.post("/api/postvera/invitations/preview", { token: resentToken });
assert(revokedPreview.body.status === "revoked", "revoked preview state", revokedPreview);

const content = await owner.action({
  type: "content.create",
  workspaceId: workspaceA.id,
  title: "Integration post",
  approvalMode: "direct",
  variants: [{ platform: "facebook", caption: "Hello integration" }],
});
assert(content.status === 200, "create content", content);
const contentId = content.body.result.id;
const past = new Date(Date.now() - 60_000).toISOString();
const scheduled = await owner.action({
  type: "content.schedule",
  contentId,
  scheduledAtUtc: past,
  publishNow: true,
  platforms: ["facebook"],
});
assert(scheduled.status === 200, "schedule publish-now", scheduled);
const processed = await owner.action({ type: "publishing.process_due" });
assert(processed.status === 200, "process due", processed);
state = (await owner.get("/api/postvera/state")).body;
const publication = state.state.publications.find((p) => p.contentId === contentId);
assert(
  publication?.status === "failed" && publication.lastErrorCode === "social_not_connected",
  "real mode without connection fails instead of fake-publishing",
  publication,
);
const retry = await owner.action({ type: "publication.retry", publicationId: publication.id });
assert(retry.status === 200, "retry failed publication", retry);

// Approval-mode content in workspace B must wait for approval.
const approvalContent = await owner.action({
  type: "content.create",
  workspaceId: workspaceB.id,
  title: "Needs approval",
  approvalMode: "approval",
  variants: [{ platform: "instagram", caption: "Approve me" }],
});
assert(approvalContent.status === 200, "create approval content", approvalContent);
const future = new Date(Date.now() + 3_600_000).toISOString();
const approvalScheduled = await owner.action({
  type: "content.schedule",
  contentId: approvalContent.body.result.id,
  scheduledAtUtc: future,
  platforms: ["instagram"],
});
assert(approvalScheduled.status === 200, "schedule approval content", approvalScheduled);
state = (await owner.get("/api/postvera/state")).body;
const waiting = state.state.publications.find((p) => p.contentId === approvalContent.body.result.id);
assert(waiting?.status === "waiting_approval", "approval gate holds publication", waiting);

// Notifications: workspace notices are shared, read receipts are per-user.
const notifyContent = await owner.action({
  type: "content.create",
  workspaceId: workspaceA.id,
  title: "Notify me",
  approvalMode: "notify",
  variants: [{ platform: "facebook", caption: "Notify" }],
});
assert(notifyContent.status === 200, "create notify content", notifyContent);
const notifyScheduled = await owner.action({
  type: "content.schedule",
  contentId: notifyContent.body.result.id,
  scheduledAtUtc: future,
  platforms: ["facebook"],
});
assert(notifyScheduled.status === 200, "schedule notify content", notifyScheduled);
state = (await owner.get("/api/postvera/state")).body;
const sharedNotice = state.state.notifications.find(
  (n) => n.kind === "content_scheduled" && n.workspaceId === workspaceA.id && !n.readAt,
);
assert(sharedNotice, "owner sees unread workspace notification", state.state.notifications);
const inviteeBefore = (await invitee.get("/api/postvera/state")).body;
assert(
  inviteeBefore.state.notifications.some((n) => n.id === sharedNotice.id && !n.readAt),
  "invitee sees the same workspace notification unread",
  inviteeBefore.state.notifications,
);
assert(
  !inviteeBefore.state.notifications.some((n) => n.workspaceId === workspaceB.id),
  "invitee never sees workspace B notifications",
  inviteeBefore.state.notifications,
);
const marked = await owner.action({ type: "notification.read", notificationId: sharedNotice.id });
assert(marked.status === 200, "owner marks notification read", marked);
state = (await owner.get("/api/postvera/state")).body;
assert(
  state.state.notifications.find((n) => n.id === sharedNotice.id)?.readAt,
  "owner read state persisted",
  state.state.notifications,
);
const inviteeAfter = (await invitee.get("/api/postvera/state")).body;
assert(
  inviteeAfter.state.notifications.find((n) => n.id === sharedNotice.id)?.readAt === null,
  "owner marking read does not hide it for the invitee",
  inviteeAfter.state.notifications,
);
const foreignMark = await invitee.action({
  type: "notification.read",
  notificationId: state.state.notifications.find((n) => n.workspaceId === workspaceB.id)?.id ?? "missing",
});
assert(foreignMark.status === 404, "marking a foreign notification is refused", foreignMark);
const markAll = await invitee.action({ type: "notification.read_all" });
assert(markAll.status === 200, "invitee marks all read", markAll);
const inviteeFinal = (await invitee.get("/api/postvera/state")).body;
assert(
  inviteeFinal.state.notifications.every((n) => n.readAt),
  "invitee has no unread notifications after mark-all",
  inviteeFinal.state.notifications,
);

// --- Aggregate concurrency: same-revision writers, one wins, one 409s ---
const ownerSecondSession = client();
const ownerSignIn = await ownerSecondSession.post("/api/auth/sign-in/email", {
  email: `integration-owner-${stamp}@example.test`,
  password: TEST_PASSWORD,
});
assert(ownerSignIn.status === 200, "owner second session sign-in", ownerSignIn);
await owner.get("/api/postvera/state");
await ownerSecondSession.get("/api/postvera/state");
assert(
  owner.revision() !== null && owner.revision() === ownerSecondSession.revision(),
  "both sessions read the same aggregate revision",
  { a: owner.revision(), b: ownerSecondSession.revision() },
);
const sharedRevision = owner.revision();
const concurrentCreate = (c, title) =>
  c.action({
    type: "content.create",
    workspaceId: workspaceA.id,
    title,
    approvalMode: "direct",
    variants: [{ platform: "facebook", caption: title }],
    expectedRevision: sharedRevision,
  });
const concurrentResults = await Promise.all([
  concurrentCreate(owner, "Concurrent integration A"),
  concurrentCreate(ownerSecondSession, "Concurrent integration B"),
]);
assert(
  concurrentResults
    .map((r) => r.status)
    .sort()
    .join(",") === "200,409",
  "concurrent same-revision creates: one 200, one 409",
  concurrentResults,
);
const conflicted = concurrentResults.find((r) => r.status === 409);
assert(conflicted.body.code === "state_conflict", "loser gets state_conflict code", conflicted);
state = (await owner.get("/api/postvera/state")).body;
const concurrentTitles = state.state.contents
  .map((c) => c.title)
  .filter((title) => title.startsWith("Concurrent integration"));
assert(concurrentTitles.length === 1, "only the winning create persisted", concurrentTitles);
const loserTitle =
  concurrentTitles[0] === "Concurrent integration A"
    ? "Concurrent integration B"
    : "Concurrent integration A";
const loserRetry = await owner.action({
  type: "content.create",
  workspaceId: workspaceA.id,
  title: loserTitle,
  approvalMode: "direct",
  variants: [{ platform: "facebook", caption: loserTitle }],
});
assert(loserRetry.status === 200, "loser retries with fresh revision", loserRetry);
state = (await owner.get("/api/postvera/state")).body;
assert(
  state.state.contents.filter((c) => c.title.startsWith("Concurrent integration")).length === 2,
  "both concurrent contents exist after retry",
  state.state.contents.map((c) => c.title),
);

// Approval vs edit based on the same revision cannot both apply.
await owner.get("/api/postvera/state");
await ownerSecondSession.get("/api/postvera/state");
const approvalRevision = owner.revision();
const approvalVariant = state.state.variants.find((v) => v.contentId === approvalContent.body.result.id);
const approvalRace = await Promise.all([
  owner.action({
    type: "content.approval",
    contentId: approvalContent.body.result.id,
    decision: "approved",
    expectedRevision: approvalRevision,
  }),
  ownerSecondSession.action({
    type: "variant.update",
    variantId: approvalVariant.id,
    caption: "Edited during approval",
    expectedRevision: approvalRevision,
  }),
]);
assert(
  approvalRace
    .map((r) => r.status)
    .sort()
    .join(",") === "200,409",
  "approval vs edit race: one 200, one 409",
  approvalRace,
);

// Notification read is retryable: a stale revision still marks read.
state = (await owner.get("/api/postvera/state")).body;
const unreadNotice = state.state.notifications.find((n) => !n.readAt);
if (unreadNotice) {
  const staleRead = await owner.action({
    type: "notification.read",
    notificationId: unreadNotice.id,
    expectedRevision: 1,
  });
  assert(staleRead.status === 200, "stale notification.read retries instead of 409", staleRead);
}

// A second user with no membership must not see the first org's workspaces.
const outsider = client();
await signup(outsider, "outsider");
const outsiderState = await outsider.get("/api/postvera/state");
assert(
  outsiderState.status !== 200 || !JSON.stringify(outsiderState.body).includes("Integration Client A"),
  "workspace isolation for outsider",
  outsiderState,
);

// Cross-origin mutation is blocked.
const crossOrigin = await fetch(`${base}/api/postvera/action`, {
  method: "POST",
  headers: { "content-type": "application/json", origin: "https://evil.example" },
  body: JSON.stringify({ type: "publishing.process_due" }),
});
assert(crossOrigin.status === 403, "cross-origin action blocked", crossOrigin.status);

// --- Data deletion: Meta callback, status lookup, account deletion ---
const bogusStatus = await anon.get("/api/postvera/data-deletion/status?code=pv-del-bogus-bogus-bogus-bogus");
assert(bogusStatus.status === 404, "unknown deletion code is 404", bogusStatus);

const metaSecret = process.env.POSTVERA_TEST_META_SECRET;
if (metaSecret) {
  const { createHmac } = await import("node:crypto");
  const payload = Buffer.from(
    JSON.stringify({
      user_id: `integration-meta-${stamp}`,
      algorithm: "HMAC-SHA256",
      issued_at: Math.floor(Date.now() / 1000),
    }),
  ).toString("base64url");
  const signature = createHmac("sha256", metaSecret).update(payload).digest("base64url");
  const signedRequest = `${signature}.${payload}`;
  const callMeta = (value) =>
    fetch(`${base}/api/postvera/meta/data-deletion`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ signed_request: value }),
    });
  const first = await callMeta(signedRequest);
  const firstBody = await first.json();
  assert(
    first.status === 200 &&
      firstBody.confirmation_code &&
      firstBody.url.includes(firstBody.confirmation_code),
    "meta deletion callback returns url + confirmation_code",
    firstBody,
  );
  const repeat = await callMeta(signedRequest);
  const repeatBody = await repeat.json();
  assert(
    repeatBody.confirmation_code === firstBody.confirmation_code,
    "meta deletion callback is idempotent (same code)",
    repeatBody,
  );
  const status = await anon.get(
    `/api/postvera/data-deletion/status?code=${encodeURIComponent(firstBody.confirmation_code)}`,
  );
  assert(status.status === 200 && status.body.status === "completed", "deletion status completed", status);
  assert(!JSON.stringify(status.body).includes(stamp), "deletion status leaks no personal data", status.body);
  const tampered = await callMeta(`${signature}.${Buffer.from('{"user_id":"999"}').toString("base64url")}`);
  assert(tampered.status === 403, "tampered signed_request rejected", tampered.status);
} else {
  console.log("skip - meta deletion callback (set POSTVERA_TEST_META_SECRET to the server META_APP_SECRET)");
}

// Sole owner with other members is blocked.
const ownerEmail = `integration-owner-${stamp}@example.test`;
const blocked = await owner.post("/api/postvera/account/deletion", {
  action: "request",
  emailConfirmation: ownerEmail,
  password: TEST_PASSWORD,
});
assert(blocked.status === 409, "sole owner with members blocked from account deletion", blocked);

// Solo user: wrong confirmations rejected, schedule + cancel, then immediate.
const solo = client();
const soloEmail = await signup(solo, "solo");
const soloOrg = await solo.post("/api/auth/organization/create", {
  name: `Integration Solo ${stamp}`,
  slug: `integration-solo-${stamp}`,
});
assert(soloOrg.status === 200, "solo organization", soloOrg);
await solo.action({
  type: "organization.onboard",
  organizationId: soloOrg.body.id,
  name: `Integration Solo ${stamp}`,
  organizationType: "business",
  workspaceName: "Solo Workspace",
  timezone: "Asia/Dhaka",
});
const wrongEmail = await solo.post("/api/postvera/account/deletion", {
  action: "request",
  emailConfirmation: "not-the-email@example.test",
  password: TEST_PASSWORD,
});
assert(wrongEmail.status === 400, "account deletion email mismatch rejected", wrongEmail);
const wrongPassword = await solo.post("/api/postvera/account/deletion", {
  action: "request",
  emailConfirmation: soloEmail,
  password: "wrong-password-value",
});
assert(wrongPassword.status === 403, "account deletion wrong password rejected", wrongPassword);
const scheduledDeletion = await solo.post("/api/postvera/account/deletion", {
  action: "request",
  emailConfirmation: soloEmail,
  password: TEST_PASSWORD,
});
assert(
  scheduledDeletion.status === 200 && scheduledDeletion.body.request?.status === "pending",
  "account deletion scheduled with grace period",
  scheduledDeletion,
);
const cancelledDeletion = await solo.post("/api/postvera/account/deletion", { action: "cancel" });
assert(
  cancelledDeletion.status === 200 && cancelledDeletion.body.request === null,
  "account deletion cancelled in grace period",
  cancelledDeletion,
);
const accountExport = await solo.get("/api/postvera/export/account");
assert(
  accountExport.status === 200 && accountExport.body.account?.email === soloEmail,
  "account export",
  accountExport,
);
const immediateDeletion = await solo.post("/api/postvera/account/deletion", {
  action: "request",
  emailConfirmation: soloEmail,
  password: TEST_PASSWORD,
  executeNow: true,
});
assert(
  immediateDeletion.status === 200 && immediateDeletion.body.executed === true,
  "account deletion executed immediately",
  immediateDeletion,
);
const afterDeletion = await solo.get("/api/postvera/state");
assert(afterDeletion.status === 401, "sessions revoked after account deletion", afterDeletion);
const relogin = await client().post("/api/auth/sign-in/email", {
  email: soloEmail,
  password: TEST_PASSWORD,
});
assert(relogin.status !== 200, "deleted account cannot sign in", relogin);

console.log("integration-check: all checks passed");
