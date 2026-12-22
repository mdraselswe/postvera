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

function client() {
  let cookie = "";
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
    return { status: response.status, body };
  }
  return {
    get: (path) => request(path),
    post: (path, body) => request(path, { method: "POST", body: JSON.stringify(body) }),
    action: (body) => request("/api/postvera/action", { method: "POST", body: JSON.stringify(body) }),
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
    password: `Throwaway-${stamp}-password!`,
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

console.log("integration-check: all checks passed");
