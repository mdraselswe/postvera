import { featuresSchema, type FeaturesConfig } from "./schema.ts";

/**
 * Postvera is a private, authenticated SaaS. PWA/offline caching is disabled
 * in Phase 0 so client workspace data can never be stored by a service
 * worker on a shared device. Revisit only with a private-data cache audit.
 */
const features: FeaturesConfig = {
  themeToggle: true,
  pwa: false,
  installPrompt: { enabled: false, delaySeconds: 0, snoozeDays: 0 },
  offlineBanner: true,
  toaster: { enabled: true, position: "top-center" },
};

export const featuresConfig = featuresSchema.parse(features);
