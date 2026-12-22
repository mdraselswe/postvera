import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * App shell: real workspace switcher, global search and notification
 * bell against the demo state. Tests are race-safe across the desktop /
 * mobile projects sharing one demo server: selection/search are
 * client-side, and the bell test creates its own unique notification.
 */

const visibleSwitcher = (page: Page) => page.locator('select[aria-label="Client workspace"]:visible');

async function openSearch(page: Page, isMobile: boolean) {
  if (isMobile) {
    await page.getByRole("button", { name: "Search clients or content" }).click();
  }
  return page.getByRole("combobox", { name: "Search clients or content" });
}

test.describe("app shell", () => {
  test("workspace switcher filters pages, persists, and preselects the composer", async ({
    page,
    isMobile,
  }) => {
    await page.goto("/en/app/clients/");
    await expect(page.getByText("OmniScope Digital (demo)").filter({ visible: true }).first()).toBeVisible();
    await expect(page.getByRole("heading", { name: "Client A" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Client B" })).toBeVisible();

    await visibleSwitcher(page).selectOption("ws-client-b");
    await expect(page).toHaveURL(/workspace=ws-client-b/);
    await expect(page.getByRole("heading", { name: "Client B" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Client A" })).toBeHidden();

    // Persists across reload (URL + localStorage) and navigation.
    await page.reload();
    await expect(visibleSwitcher(page)).toHaveValue("ws-client-b");
    await expect(page.getByRole("heading", { name: "Client A" })).toBeHidden();
    const navName = isMobile ? "Mobile" : "Main";
    await page.getByRole("navigation", { name: navName }).getByRole("link", { name: "Calendar" }).click();
    await expect(page).toHaveURL(/\/en\/app\/calendar\/?\?workspace=ws-client-b/);

    // New content opens the composer with the workspace preselected.
    await page.getByRole("link", { name: "New content" }).first().click();
    await expect(page).toHaveURL(/\/en\/app\/content\/?\?workspace=ws-client-b/);
    await expect(page.locator("#pv-composer select").first()).toHaveValue("ws-client-b");

    // Back to all clients.
    await visibleSwitcher(page).selectOption("all");
    await page.goto("/en/app/clients/");
    await expect(page.getByRole("heading", { name: "Client A" })).toBeVisible();
  });

  test("client actor sees only their own workspace, with no all-clients option", async ({ page }) => {
    await page.goto("/en/app/");
    await page.getByLabel("Viewing as").selectOption("demo-client-a");
    await expect(page.getByText("Demo Client A Owner")).toBeVisible();
    // Single authorized workspace: plain label, no switcher select.
    await expect(visibleSwitcher(page)).toHaveCount(0);
    await expect(page.getByText("Client A", { exact: true }).filter({ visible: true }).first()).toBeVisible();
    await page.goto("/en/app/clients/");
    await expect(page.getByRole("heading", { name: "Client A" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Client B" })).toBeHidden();
  });

  test("global search: keyboard navigation lands on the highlighted entity", async ({ page, isMobile }) => {
    await page.goto("/en/app/");
    const search = await openSearch(page, isMobile);
    await search.fill("winter");
    const listbox = page.getByRole("listbox", { name: "Search results" });
    await expect(listbox).toBeVisible();
    await expect(listbox.getByRole("option").first()).toContainText("Winter offer reel");
    await search.press("ArrowDown");
    await expect(search).toHaveAttribute("aria-activedescendant", /option-1/);
    await search.press("Enter");
    await expect(page).toHaveURL(/\/en\/app\/media\/?\?workspace=ws-client-a&highlight=media%3A/);
    await expect(page.locator('[id^="pv-media-"]').first()).toBeVisible();
  });

  test("global search: escape closes and unknown terms show an empty state", async ({ page, isMobile }) => {
    await page.goto("/en/app/");
    const search = await openSearch(page, isMobile);
    await search.fill("zzz-no-such-thing");
    await expect(page.getByText(/No results for/)).toBeVisible();
    await search.press("Escape");
    await expect(page.getByText(/No results for/)).toBeHidden();
  });

  test("notification bell: unread badge, mark one read, accessible panel", async ({ page }, testInfo) => {
    const title = `Bell check ${testInfo.project.name} ${Date.now()}`;
    await page.goto("/en/app/");
    // Create a unique workspace notification through the real action API.
    await page.evaluate(async (contentTitle) => {
      const headers = {
        "Content-Type": "application/json",
        "x-postvera-demo-actor": "demo-agency-owner",
      };
      const created = await fetch("/api/postvera/action", {
        method: "POST",
        headers,
        body: JSON.stringify({
          type: "content.create",
          workspaceId: "ws-client-a",
          title: contentTitle,
          approvalMode: "notify",
          variants: [{ platform: "facebook", caption: "bell" }],
        }),
      });
      const body = (await created.json()) as { result: { id: string } };
      await fetch("/api/postvera/action", {
        method: "POST",
        headers,
        body: JSON.stringify({
          type: "content.schedule",
          contentId: body.result.id,
          scheduledAtUtc: new Date(Date.now() + 3_600_000).toISOString(),
        }),
      });
    }, title);
    await page.reload();

    const bell = page.getByRole("button", { name: /Notifications, \d+ unread/ });
    await expect(bell).toBeVisible();
    await bell.click();
    const panel = page.getByRole("dialog", { name: "Notifications" });
    await expect(panel).toBeVisible();
    const item = panel.locator("li", { hasText: title });
    await expect(item).toBeVisible();
    const { violations } = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag22aa"])
      .analyze();
    expect(
      violations.map((v) => `${v.id}: ${v.help} [${v.nodes.map((n) => n.target.join(" ")).join("; ")}]`),
    ).toEqual([]);

    await item.getByRole("button", { name: /Mark as read/ }).click();
    await expect(item.getByRole("button", { name: /Mark as read/ })).toBeHidden();
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
  });

  test("shell fits 360px and passes axe in dark mode", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
    await page.goto("/en/app/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    const { violations } = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag22aa"])
      .analyze();
    expect(
      violations.map((v) => `${v.id}: ${v.help} [${v.nodes.map((n) => n.target.join(" ")).join("; ")}]`),
    ).toEqual([]);
  });
});
