import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { organization } from "better-auth/plugins";
import { assertProductionEnv, serverEnv } from "@/config/env";
import { getDb, schema } from "@/infrastructure/db/client";
import { sendEmail } from "@/infrastructure/email/send";

type Auth = ReturnType<typeof createAuth>;
let cached: Auth | undefined;

function createAuth() {
  const env = serverEnv();
  assertProductionEnv(env);
  if (!env.BETTER_AUTH_SECRET || !env.BETTER_AUTH_URL || !env.DATABASE_URL) {
    throw new Error("Better Auth requires DATABASE_URL, BETTER_AUTH_SECRET and BETTER_AUTH_URL");
  }
  return betterAuth({
    appName: "Postvera",
    baseURL: env.BETTER_AUTH_URL,
    secret: env.BETTER_AUTH_SECRET,
    database: drizzleAdapter(getDb(), {
      provider: "pg",
      schema: {
        user: schema.user,
        session: schema.session,
        account: schema.account,
        verification: schema.verification,
        organization: schema.organization,
        member: schema.member,
        invitation: schema.invitation,
      },
    }),
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: env.APP_ENV !== "local",
      sendResetPassword: async ({ user, url }) => {
        await sendEmail({
          to: user.email,
          subject: "Reset your Postvera password",
          text: `Reset your Postvera password: ${url}`,
        });
      },
    },
    emailVerification: {
      sendVerificationEmail: async ({ user, url }) => {
        await sendEmail({
          to: user.email,
          subject: "Verify your Postvera email",
          text: `Verify your Postvera email: ${url}`,
        });
      },
    },
    plugins: [
      organization({
        allowUserToCreateOrganization: true,
        creatorRole: "owner",
        // Postvera invitations (workspace assignment, roles, single-use
        // token) are owned by invitation-service, not this plugin callback.
        // If a Better Auth organization invitation is ever created directly,
        // point at sign-in instead of a token URL we do not honour.
        sendInvitationEmail: async (data) => {
          await sendEmail({
            to: data.email,
            subject: `Join ${data.organization.name} on Postvera`,
            text: `${data.inviter.user.name} invited you to ${data.organization.name} on Postvera. Sign in with this email address to continue: ${env.BETTER_AUTH_URL}/auth/sign-in`,
          });
        },
      }),
    ],
    session: {
      expiresIn: 60 * 60 * 24 * 30,
      updateAge: 60 * 60 * 24,
      // No cookie cache: account deletion / session revocation must take
      // effect immediately, not up to a cache window later.
      cookieCache: { enabled: false },
    },
    advanced: {
      useSecureCookies: env.APP_ENV !== "local",
    },
    rateLimit: { enabled: env.APP_ENV !== "local", window: 60, max: 100 },
  });
}

/** Lazy so demo/build mode never needs auth secrets or a database. */
export function getAuth(): Auth {
  cached ??= createAuth();
  return cached;
}
