import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { features, site } from "../../src/config/index.ts";
import { DEFAULT_LOCALE, localePath, PREFIXED_LOCALES } from "../../src/config/locale.ts";
import { CATALOGUE } from "../../src/i18n/messages/index.ts";

/** Served URL of a route in a locale (`/about` → `/en/about/`). */
const url = (locale: string, route: string) => {
  const p = localePath(locale, route);
  return p.endsWith("/") ? p : `${p}/`;
};
const text = (locale: string) => {
  const messages = CATALOGUE[locale];
  if (!messages) throw new Error(`No messages for ${locale}`);
  return messages;
};

const ROUTES = [
  "/",
  "/about",
  "/privacy",
  "/terms",
  "/data-deletion",
  "/auth/sign-in",
  "/app",
  "/app/calendar",
  "/app/clients",
  "/app/content",
  "/app/media",
  "/app/publishing",
  "/app/settings",
  "/portal",
];
const OTHER = PREFIXED_LOCALES[0];

test.describe("smoke", () => {
  for (const locale of site.i18n.locales) {
    for (const route of ROUTES) {
      const path = url(locale, route);
      test(`${path} renders in ${locale} with no accessibility violations`, async ({ page }) => {
        // Check the settled page: scroll reveals and transitions are off with reduced motion.
        await page.emulateMedia({ reducedMotion: "reduce" });
        await page.goto(path);
        await expect(page.locator("html")).toHaveAttribute("lang", locale);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        const { violations } = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag22aa"])
          .analyze();
        expect(
          violations.map((v) => `${v.id}: ${v.help} [${v.nodes.map((n) => n.target.join(" ")).join("; ")}]`),
        ).toEqual([]);
      });
    }
  }

  test("unknown pages show the 404", async ({ page }) => {
    for (const path of ["/no-such-page/", ...(OTHER ? [`/${OTHER}/no-such-page/`] : [])]) {
      const res = await page.goto(path);
      expect(res?.status(), path).toBe(404);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    }
    // A way out: home and back.
    const messages = text(DEFAULT_LOCALE);
    await page.goto("/no-such-page/");
    await expect(page.getByRole("button", { name: messages["notFound.back"] })).toBeVisible();
    await page.getByRole("link", { name: messages["notFound.cta"] }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("heading", { level: 1 })).not.toHaveText(messages["notFound.title"]);
  });

  test("links navigate inside the default language", async ({ page }) => {
    await page.goto("/");
    await page
      .getByRole("navigation", { name: text(DEFAULT_LOCALE)["nav.footer"] })
      .getByRole("link", { name: text(DEFAULT_LOCALE)["nav.about"] })
      .click();
    await expect(page).toHaveURL(/\/about\/$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(text(DEFAULT_LOCALE)["about.title"]);
  });

  test("language switcher keeps the page, the theme, and changes the language", async ({ page }) => {
    test.skip(!OTHER || site.i18n.locales.length !== 2, "needs exactly two languages");
    const other = OTHER ?? "";
    const html = page.locator("html");
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(url(DEFAULT_LOCALE, "/about"));
    const messages = text(DEFAULT_LOCALE);
    const theme = new RegExp(messages["theme.system"].split(":")[0] ?? "Theme");
    const button = page.getByRole("button", { name: theme });
    // A click before hydration is lost, so click again until the app reacts.
    await expect(async () => {
      if ((await button.getAttribute("aria-label")) === messages["theme.system"]) await button.click();
      await expect(button).toHaveAttribute("aria-label", messages["theme.light"], { timeout: 1000 });
    }).toPass(); // system → light
    await button.click(); // light → dark
    await expect(html).toHaveClass(/\bdark\b/);
    await page.getByRole("link", { name: new RegExp(text(DEFAULT_LOCALE)["locale.switch"]) }).click();
    await expect(page).toHaveURL(new RegExp(`/${other}/about/$`));
    await expect(page.locator("html")).toHaveAttribute("lang", other);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(text(other)["about.title"]);
    await expect(html).toHaveClass(/\bdark\b/); // the root layout swap must not reset the theme
    await page.getByRole("link", { name: new RegExp(text(other)["locale.switch"]) }).click();
    await expect(page).toHaveURL(/\/about\/$/);
    await expect(page.locator("html")).toHaveAttribute("lang", DEFAULT_LOCALE);
    await expect(html).toHaveClass(/\bdark\b/);
    expect(errors).toEqual([]);
  });

  test("theme toggle cycles and is remembered", async ({ page }) => {
    await page.goto("/");
    const html = page.locator("html");
    const theme = new RegExp(text(DEFAULT_LOCALE)["theme.system"].split(":")[0] ?? "Theme");
    const messages = text(DEFAULT_LOCALE);
    const button = page.getByRole("button", { name: theme });
    // A click before hydration is lost, so click again until the app reacts.
    await expect(async () => {
      if ((await button.getAttribute("aria-label")) === messages["theme.system"]) await button.click();
      await expect(button).toHaveAttribute("aria-label", messages["theme.light"], { timeout: 1000 });
    }).toPass(); // system → light
    await expect(html).not.toHaveClass(/\bdark\b/);
    await button.click(); // light → dark
    await expect(html).toHaveClass(/\bdark\b/);
    await page.reload();
    await expect(html).toHaveClass(/\bdark\b/);
  });

  test("connection banner shows offline, then back online, then hides", async ({ page, context }) => {
    test.skip(!features.offlineBanner, "offline banner is off");
    const messages = text(DEFAULT_LOCALE);
    await page.goto("/");
    const offline = features.pwa ? messages["connection.offlineCached"] : messages["connection.offline"];
    // Events before hydration are missed, so drop the connection again until the banner reacts.
    await expect(async () => {
      await context.setOffline(false);
      await context.setOffline(true);
      await expect(page.getByText(offline)).toBeVisible({ timeout: 1000 });
    }).toPass();
    await context.setOffline(false);
    const back = page.getByText(messages["connection.online"]);
    await expect(back).toBeVisible();
    await expect(back).toBeHidden({ timeout: 6000 });
  });

  test("generated SEO files exist and private PWA caching stays off", async ({ request }) => {
    for (const file of ["/robots.txt", "/sitemap.xml", "/icons/icon-192.png"]) {
      expect((await request.get(file)).status(), file).toBe(200);
    }
    expect(features.pwa).toBe(false);
    expect((await request.get("/manifest.webmanifest")).status()).toBe(404);
    expect((await request.get("/sw.js")).status()).toBe(404);
  });

  test("private app paths are kept out of robots and sitemap", async ({ request }) => {
    const robots = await (await request.get("/robots.txt")).text();
    const sitemap = await (await request.get("/sitemap.xml")).text();
    for (const path of site.privatePaths) {
      expect(robots).toContain(`Disallow: ${path}`);
      expect(sitemap).not.toContain(`${path}/`);
    }
    if (OTHER) expect(robots).toContain(`Disallow: /${OTHER}/app`);
  });

  test("agency shell navigation reaches app screens", async ({ page, isMobile }) => {
    const messages = text(DEFAULT_LOCALE);
    await page.goto("/app/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(messages["app.nav.home"]);
    await expect(page.getByText(messages["app.demo"]).first()).toBeVisible();
    const navName = isMobile ? messages["nav.mobile"] : messages["nav.main"];
    await page
      .getByRole("navigation", { name: navName })
      .getByRole("link", { name: messages["app.nav.calendar"] })
      .click();
    await expect(page).toHaveURL(/\/app\/calendar\/$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(messages["app.calendar.title"]);
  });

  test("dev route is not exposed in production", async ({ request }) => {
    const response = await request.get("/dev/");
    expect(response.status()).toBe(404);
  });

  test("auth catch-all returns JSON, not the HTML 404", async ({ request }) => {
    const response = await request.get("/api/auth/ok");
    expect(response.headers()["content-type"]).toContain("application/json");
  });

  test("demo invitation: invite, dev outbox link, accept, member appears", async ({ page }, testInfo) => {
    const email = `e2e-invitee-${testInfo.project.name}-${Date.now()}@example.test`;
    await page.goto("/en/app/settings/");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Role").selectOption("client_viewer");
    await page.getByLabel(/Workspace \(required/).selectOption({ label: "Client A" });
    await page.getByRole("button", { name: "Create invitation" }).click();
    const devLink = page.getByRole("link", { name: /accept-invitation/ });
    await expect(devLink).toBeVisible();
    await expect(page.getByText(email)).toBeVisible();
    await expect(page.getByText(/local dev outbox/).first()).toBeVisible();
    const href = await devLink.getAttribute("href");
    expect(href).toContain("/en/auth/accept-invitation/");
    await page.goto(href ?? "/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Accept invitation");
    await expect(page.getByText(new RegExp(email.replaceAll(".", "\\.")))).toBeVisible();
    await page.getByRole("button", { name: "Accept invitation" }).click();
    await expect(page.getByText(/You have joined/)).toBeVisible();
    await page.getByRole("link", { name: "Go to Postvera" }).click();
    await expect(page).toHaveURL(/\/en\/app\/clients\/$/);
    // The accepted demo member is switchable in the demo actor picker.
    await expect(page.locator("option", { hasText: "client viewer" }).first()).toBeAttached();
  });

  test("accept page shows invalid state for a bad token", async ({ page }) => {
    await page.goto("/en/auth/accept-invitation/not-a-real-token-1234567890/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Accept invitation");
    await expect(page.getByText(/not valid/)).toBeVisible();
  });

  test("data deletion page: status lookup rejects an unknown code", async ({ page }) => {
    await page.goto("/en/data-deletion/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Data deletion");
    await page.getByLabel("Confirmation code").fill("pv-del-bogus-bogus-bogus-bogus");
    await page.getByRole("button", { name: "Check status" }).click();
    await expect(page.getByText(/No deletion request was found/)).toBeVisible();
  });

  test("settings shows the account deletion panel", async ({ page }) => {
    await page.goto("/en/app/settings/");
    await expect(page.getByRole("heading", { name: "Delete account" })).toBeVisible();
    await expect(page.getByText(/disabled in local demo mode/)).toBeVisible();
  });

  test("dashboard and terms body copy is localized in Bangla", async ({ page }) => {
    const bn = text(DEFAULT_LOCALE);
    await page.goto("/terms/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(bn["terms.title"]);
    await expect(page.getByText(bn["terms.body1"])).toBeVisible();
    await page.goto("/app/settings/");
    await expect(page.getByRole("heading", { name: bn["app.settings.title"] })).toBeVisible();
    await expect(page.getByRole("heading", { name: bn["app.settings.connectAccounts"] })).toBeVisible();
    await page.goto("/app/calendar/");
    await expect(page.getByRole("heading", { name: bn["app.calendar.agenda"] })).toBeVisible();
    await expect(page.getByRole("heading", { name: bn["app.calendar.approvalInbox"] })).toBeVisible();
  });

  test("state exposes only safe integration-config booleans", async ({ request }) => {
    const response = await request.get("/api/postvera/state", {
      headers: { "x-postvera-demo-actor": "demo-agency-owner" },
    });
    expect(response.status()).toBe(200);
    const body = await response.json();
    expect(typeof body.integrations.meta).toBe("boolean");
    expect(typeof body.integrations.tiktok).toBe("boolean");
    expect(JSON.stringify(body.integrations)).not.toMatch(/secret|token|password|key/i);
  });

  test("health endpoint returns safe status", async ({ request }) => {
    const response = await request.get("/api/health");
    expect(response.status()).toBe(200);
    expect(response.headers()["cache-control"]).toBe("no-store");
    const body = await response.json();
    expect(body).toMatchObject({ status: "ok", service: "postvera-web", renderMode: "server" });
    expect(JSON.stringify(body)).not.toMatch(/secret|token|password/i);
  });
});

test.describe("server mode", () => {
  test.skip(site.render !== "server", "server mode only");

  test("the default language has one URL", async ({ request }) => {
    const res = await request.get(`/${DEFAULT_LOCALE}/about/`, { maxRedirects: 0 });
    expect(res.status()).toBe(308);
    expect(res.headers()["location"]).toMatch(/^\/about\/?$/);
  });

  test("security headers are sent", async ({ request }) => {
    const headers = (await request.get("/")).headers();
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["x-frame-options"]).toBe("DENY");
    expect(headers["strict-transport-security"]).toContain("max-age=");
  });
});
