import { test, expect } from "@playwright/test";

const API = process.env.E2E_API || "http://127.0.0.1:8787";

test.beforeEach(async ({ request }) => {
  await request.post(`${API}/api/reset`);
});

test("email sign-in buys a seat without a passkey authenticator", async ({ page }) => {
  // No virtual authenticator. A hung WebAuthn prompt must not block the wallet.
  await page.addInitScript(() => {
    if (!navigator.credentials) return;
    navigator.credentials.create = () => new Promise(() => {});
  });
  await page.goto("/#/event/lantern-harbor");
  await page.getByRole("button", { name: "Continue with email" }).click();
  await expect(page.getByRole("button", { name: "Add a passkey" })).toBeVisible({ timeout: 2_000 });
  await expect(page.getByRole("button", { name: "Continue with email" })).toHaveCount(0);
  await page.getByRole("button", { name: "ORCH-A3" }).click();
  await page.getByRole("button", { name: "Pay by card (test / dry-run)" }).click();
  await page.getByRole("button", { name: "fan" }).click();
  await expect(page.getByText("ORCH-A3")).toBeVisible();
  await expect(page.getByAltText("Rotating gate code")).toBeVisible();
});

test("fan can sign in, buy a seat, and see a rotating gate code", async ({ page }) => {
  await page.goto("/#/home");
  await expect(page.getByRole("link", { name: /TicketSerf/ })).toBeVisible();
  await expect(page.getByText("Serving fans, not fees").first()).toBeVisible();
  await page.getByRole("button", { name: "See seats" }).first().click();
  await page.getByRole("button", { name: "Continue with email" }).click();
  await page.getByRole("button", { name: "ORCH-A1" }).click();
  await page.getByRole("button", { name: "Pay by card (test / dry-run)" }).click();
  await page.getByRole("button", { name: "fan" }).click();
  await expect(page.getByText("ORCH-A1")).toBeVisible();
  await expect(page.getByAltText("Rotating gate code")).toBeVisible();
});

test("artist desk can create an event and set resale rules", async ({ page }) => {
  await page.goto("/#/artist");
  await page.getByRole("button", { name: "Open artist desk" }).click();
  await page.getByRole("button", { name: "Create event and seat map" }).click();
  await expect(page.getByText("Northline Assembly — Late Set").first()).toBeVisible();
  await page.locator("select").first().selectOption("cap");
  await expect(page.locator("select").first()).toHaveValue("cap");
});

test("venue desk can import a CSV seat map and assign gate staff", async ({ page }) => {
  await page.goto("/#/venue");
  await page.getByRole("button", { name: "Open venue desk" }).click();
  await page.getByRole("button", { name: "Import CSV" }).click();
  await expect(page.getByText("Imported Room")).toBeVisible();
  await page.getByRole("button", { name: "Add to door list" }).click();
  await expect(page.getByText("Harborlight Hall")).toBeVisible();
});

test("gate rejects a stale or missing code and admits a live signed code", async ({ page, context }) => {
  await page.goto("/#/event/lantern-harbor");
  await page.getByRole("button", { name: "Continue with email" }).click();
  await page.getByRole("button", { name: "ORCH-A2" }).click();
  await page.getByRole("button", { name: "Pay by card (test / dry-run)" }).click();
  await page.getByRole("button", { name: "fan" }).click();
  await expect(page.getByAltText("Rotating gate code")).toBeVisible();

  const payload = await page.getByLabel("Gate code").inputValue();
  expect(payload.length).toBeGreaterThan(20);

  const gate = await context.newPage();
  await gate.goto("/#/gate");
  await gate.getByRole("button", { name: "gate" }).click();
  await gate.getByRole("button", { name: "Clock in" }).click();
  await gate.getByRole("button", { name: "Check code" }).click();
  await expect(gate.getByText("That is not a TicketSerf gate code.")).toBeVisible();

  await gate.locator("textarea").fill(payload);
  await gate.getByRole("button", { name: "Check code" }).click();
  await expect(gate.getByText("Admitted. Welcome in.")).toBeVisible();

  await gate.locator("textarea").fill(payload);
  await gate.getByRole("button", { name: "Check code" }).click();
  await expect(gate.getByRole("status").filter({ hasText: "Already inside" })).toBeVisible();
  await expect(gate.getByText("Ticket state:")).toContainText("Inside");
});
