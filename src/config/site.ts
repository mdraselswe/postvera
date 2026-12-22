import { siteSchema, type SiteConfig } from "./schema.ts";

/**
 * Postvera brand and platform configuration. Colours are the locked
 * Calm Violet direction; secrets never belong in this public repository.
 */
const site: SiteConfig = {
  name: "Postvera",
  shortName: "Postvera",
  description: "Every client. Every platform. One calm calendar.",
  // Placeholder until the production domain is chosen; override per environment
  // with NEXT_PUBLIC_SITE_URL.
  url: "https://postvera.example.com",
  i18n: {
    defaultLocale: "bn",
    locales: ["bn", "en"],
    timeZone: "Asia/Dhaka",
    currency: "BDT",
  },
  render: "server",
  renderLocked: true,
  host: "other",
  privatePaths: ["/app", "/portal", "/account", "/admin", "/api", "/auth"],
  theme: {
    defaultMode: "system",
    primary: { light: "#6D4AFF", dark: "#9B82FF" },
    primaryForeground: { light: "#FFFFFF", dark: "#171321" },
    background: { light: "#F7F3EC", dark: "#120E1D" },
  },
  contact: {},
  socials: [{ kind: "github", url: "https://github.com/mdraselswe/postvera" }],
  seo: {
    title: "Postvera — Every client. Every platform. One calm calendar.",
    keywords: ["social media scheduling", "agency OS", "client calendar", "Postvera"],
  },
};

export const siteConfig = siteSchema.parse(site);
