/** Pure helpers for the onboarding organization step (unit-tested). */

export function organizationSlug(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "organization";
}

/** Slug for a retry when the plain slug is taken by another account. */
export function suffixedSlug(slug: string, suffix: string): string {
  const clean =
    suffix
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "")
      .slice(0, 8) || "retry";
  return `${slug}-${clean}`;
}

export type OnboardingErrorKey =
  "app.auth.orgExists" | "app.auth.orgSession" | "app.auth.orgServer" | "app.auth.orgFailed";

/** Map a Better Auth error to a specific, localized message key. */
export function onboardingErrorKey(
  error:
    | {
        code?: string | null;
        status?: number | null;
        message?: string | null;
      }
    | null
    | undefined,
): OnboardingErrorKey {
  const code = error?.code ?? "";
  if (code === "ORGANIZATION_ALREADY_EXISTS") return "app.auth.orgExists";
  if (
    error?.status === 401 ||
    code === "UNAUTHORIZED" ||
    code === "SESSION_EXPIRED" ||
    code === "INVALID_ORIGIN"
  ) {
    return "app.auth.orgSession";
  }
  if ((error?.status ?? 0) >= 500) return "app.auth.orgServer";
  return "app.auth.orgFailed";
}

export function isSlugConflict(error: { code?: string | null } | null | undefined): boolean {
  return error?.code === "ORGANIZATION_ALREADY_EXISTS";
}
