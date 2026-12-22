import { z } from "zod";
import { RENDER_MODES } from "./schema.ts";

/**
 * The only place that reads process.env (ESLint enforces this).
 *
 * Phase 0 must build and run locally with no real secrets, so integration
 * variables are optional here. `assertProductionEnv` is the explicit gate
 * for staging/production once auth, database and connectors are enabled.
 * Never commit real values: this repository is public.
 */
const optionalString = z.string().trim().min(1).optional();
const optionalUrl = z.url().optional();
const optionalSecret = z.string().trim().min(16).optional();

const publicSchema = z.object({
  NEXT_PUBLIC_SITE_URL: optionalUrl,
});

const buildSchema = z.object({
  RENDER_MODE: z.enum(RENDER_MODES).optional(),
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
});

export const serverSchema = z.object({
  APP_ENV: z.enum(["local", "staging", "production"]).default("local"),
  APP_VERSION: optionalString,
  POSTVERA_DEMO_MODE: z.enum(["true", "false"]).default("false"),
  POSTVERA_PLATFORM_ADMIN_EMAILS: optionalString,

  // Required in production from Phase 1 (auth + database).
  DATABASE_URL: optionalString,
  BETTER_AUTH_SECRET: optionalSecret,
  BETTER_AUTH_URL: optionalUrl,
  TOKEN_ENCRYPTION_KEY: optionalSecret,
  TOKEN_ENCRYPTION_KEY_VERSION: z.coerce.number().int().positive().default(1),

  // Required when media upload is enabled.
  R2_ACCOUNT_ID: optionalString,
  R2_ACCESS_KEY_ID: optionalString,
  R2_SECRET_ACCESS_KEY: optionalSecret,
  R2_BUCKET: optionalString,
  R2_PUBLIC_BASE_URL: optionalUrl,
  // Generic S3-compatible storage (Supabase/Neon/etc.) for free tiers where
  // enabling R2 would require a payment method. Takes precedence over R2.
  S3_ENDPOINT: optionalUrl,
  S3_REGION: optionalString,
  S3_ACCESS_KEY_ID: optionalString,
  S3_SECRET_ACCESS_KEY: optionalSecret,
  S3_BUCKET: optionalString,
  S3_FORCE_PATH_STYLE: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),

  // Required when transactional email is enabled.
  EMAIL_FROM: optionalString,
  RESEND_API_KEY: optionalSecret,

  // Required when each social connector is enabled.
  META_APP_ID: optionalString,
  META_APP_SECRET: optionalSecret,
  META_REDIRECT_URI: optionalUrl,
  META_GRAPH_VERSION: optionalString,
  META_DATA_DELETION_CALLBACK_URL: optionalUrl,
  TIKTOK_CLIENT_KEY: optionalString,
  TIKTOK_CLIENT_SECRET: optionalSecret,
  TIKTOK_REDIRECT_URI: optionalUrl,
  TIKTOK_DIRECT_POST_ENABLED: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),

  // Optional observability.
  SENTRY_DSN: optionalUrl,
});

export type ServerEnv = z.infer<typeof serverSchema>;

export const PRODUCTION_REQUIRED_ENV = [
  "DATABASE_URL",
  "BETTER_AUTH_SECRET",
  "BETTER_AUTH_URL",
  "TOKEN_ENCRYPTION_KEY",
  // Email verification is required outside local and invitation links are
  // delivered by email, so a staging/production deploy without a provider
  // would strand every new member. Fail at boot instead.
  "EMAIL_FROM",
  "RESEND_API_KEY",
] as const satisfies readonly (keyof ServerEnv)[];

const valueOrUndefined = (value: string | undefined) => value?.trim() || undefined;

export const publicEnv = publicSchema.parse({
  NEXT_PUBLIC_SITE_URL: valueOrUndefined(process.env.NEXT_PUBLIC_SITE_URL),
});

export const buildEnv = buildSchema.parse({
  RENDER_MODE: valueOrUndefined(process.env.RENDER_MODE),
  NODE_ENV: process.env.NODE_ENV,
});

/** Server-only values. Never import this from a client component. */
export const serverEnv = (): ServerEnv =>
  serverSchema.parse({
    APP_ENV: valueOrUndefined(process.env.APP_ENV),
    APP_VERSION: valueOrUndefined(process.env.APP_VERSION),
    POSTVERA_DEMO_MODE: valueOrUndefined(process.env.POSTVERA_DEMO_MODE),
    POSTVERA_PLATFORM_ADMIN_EMAILS: valueOrUndefined(process.env.POSTVERA_PLATFORM_ADMIN_EMAILS),
    DATABASE_URL: valueOrUndefined(process.env.DATABASE_URL),
    BETTER_AUTH_SECRET: valueOrUndefined(process.env.BETTER_AUTH_SECRET),
    BETTER_AUTH_URL: valueOrUndefined(process.env.BETTER_AUTH_URL),
    TOKEN_ENCRYPTION_KEY: valueOrUndefined(process.env.TOKEN_ENCRYPTION_KEY),
    TOKEN_ENCRYPTION_KEY_VERSION: valueOrUndefined(process.env.TOKEN_ENCRYPTION_KEY_VERSION),
    R2_ACCOUNT_ID: valueOrUndefined(process.env.R2_ACCOUNT_ID),
    R2_ACCESS_KEY_ID: valueOrUndefined(process.env.R2_ACCESS_KEY_ID),
    R2_SECRET_ACCESS_KEY: valueOrUndefined(process.env.R2_SECRET_ACCESS_KEY),
    R2_BUCKET: valueOrUndefined(process.env.R2_BUCKET),
    R2_PUBLIC_BASE_URL: valueOrUndefined(process.env.R2_PUBLIC_BASE_URL),
    S3_ENDPOINT: valueOrUndefined(process.env.S3_ENDPOINT),
    S3_REGION: valueOrUndefined(process.env.S3_REGION),
    S3_ACCESS_KEY_ID: valueOrUndefined(process.env.S3_ACCESS_KEY_ID),
    S3_SECRET_ACCESS_KEY: valueOrUndefined(process.env.S3_SECRET_ACCESS_KEY),
    S3_BUCKET: valueOrUndefined(process.env.S3_BUCKET),
    S3_FORCE_PATH_STYLE: valueOrUndefined(process.env.S3_FORCE_PATH_STYLE),
    EMAIL_FROM: valueOrUndefined(process.env.EMAIL_FROM),
    RESEND_API_KEY: valueOrUndefined(process.env.RESEND_API_KEY),
    META_APP_ID: valueOrUndefined(process.env.META_APP_ID),
    META_APP_SECRET: valueOrUndefined(process.env.META_APP_SECRET),
    META_REDIRECT_URI: valueOrUndefined(process.env.META_REDIRECT_URI),
    META_GRAPH_VERSION: valueOrUndefined(process.env.META_GRAPH_VERSION),
    META_DATA_DELETION_CALLBACK_URL: valueOrUndefined(process.env.META_DATA_DELETION_CALLBACK_URL),
    TIKTOK_CLIENT_KEY: valueOrUndefined(process.env.TIKTOK_CLIENT_KEY),
    TIKTOK_CLIENT_SECRET: valueOrUndefined(process.env.TIKTOK_CLIENT_SECRET),
    TIKTOK_REDIRECT_URI: valueOrUndefined(process.env.TIKTOK_REDIRECT_URI),
    TIKTOK_DIRECT_POST_ENABLED: valueOrUndefined(process.env.TIKTOK_DIRECT_POST_ENABLED),
    SENTRY_DSN: valueOrUndefined(process.env.SENTRY_DSN),
  });

/**
 * Production gate for later phases. Error messages name variables only;
 * they never include values.
 */
export function isDemoMode(env: ServerEnv): boolean {
  // Fail closed: demo requires the explicit flag in local. Missing secrets on
  // a public deploy must never silently become unauthenticated demo access.
  return env.APP_ENV === "local" && env.POSTVERA_DEMO_MODE === "true";
}

export function assertProductionEnv(env: ServerEnv): void {
  if (env.APP_ENV !== "local" && env.POSTVERA_DEMO_MODE === "true") {
    throw new Error("POSTVERA_DEMO_MODE must never be enabled outside local development");
  }
  if (env.APP_ENV === "local") return;
  const missing: string[] = PRODUCTION_REQUIRED_ENV.filter((key) => !env[key]);
  // All-or-nothing groups. `inert` keys are safe to ship ahead of the
  // integration (deploy config always sets the OAuth redirect URIs so
  // they are ready when credentials arrive): an inert key alone means
  // "not configured yet", never a boot failure. Once a credential is
  // present the whole group is required.
  const groups: { keys: (keyof ServerEnv)[]; inert?: (keyof ServerEnv)[] }[] = [
    { keys: ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET"] },
    { keys: ["S3_ENDPOINT", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY", "S3_BUCKET"] },
    { keys: ["EMAIL_FROM", "RESEND_API_KEY"] },
    {
      keys: ["META_APP_ID", "META_APP_SECRET", "META_REDIRECT_URI"],
      inert: ["META_REDIRECT_URI"],
    },
    {
      keys: ["TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET", "TIKTOK_REDIRECT_URI"],
      inert: ["TIKTOK_REDIRECT_URI"],
    },
  ];
  for (const group of groups) {
    const started = group.keys.some((key) => env[key] && !group.inert?.includes(key));
    if (started) {
      missing.push(...group.keys.filter((key) => !env[key]));
    }
  }
  if (missing.length > 0) {
    throw new Error(
      `Missing required ${env.APP_ENV} environment variables: ${[...new Set(missing)].join(", ")}`,
    );
  }
}

export function hasObjectStorage(env: ServerEnv): boolean {
  return Boolean(
    (env.S3_ENDPOINT && env.S3_ACCESS_KEY_ID && env.S3_SECRET_ACCESS_KEY && env.S3_BUCKET) ||
    (env.R2_ACCOUNT_ID && env.R2_ACCESS_KEY_ID && env.R2_SECRET_ACCESS_KEY && env.R2_BUCKET),
  );
}

/** Safe booleans for health/status screens. Never returns secret values. */
export function integrationStatus(env: ServerEnv) {
  return {
    database: Boolean(env.DATABASE_URL),
    auth: Boolean(env.BETTER_AUTH_SECRET && env.BETTER_AUTH_URL),
    mediaStorage: hasObjectStorage(env),
    email: Boolean(env.EMAIL_FROM && env.RESEND_API_KEY),
    meta: Boolean(env.META_APP_ID && env.META_APP_SECRET && env.META_REDIRECT_URI),
    tiktok: Boolean(env.TIKTOK_CLIENT_KEY && env.TIKTOK_CLIENT_SECRET && env.TIKTOK_REDIRECT_URI),
    demoMode: isDemoMode(env),
  };
}
