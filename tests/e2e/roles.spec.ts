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
  await expect(page.getByRole("button", { name: "ORCH-A3" })).toBeDisabled();
  await page.getByRole("button", { name: "fan" }).click();
  await expect(page.getByRole("heading", { name: "Your tickets" })).toBeVisible();
  await expect(page.getByText("ORCH-A3", { exact: true })).toBeVisible();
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
  await expect(page.getByRole("button", { name: "ORCH-A1" })).toBeDisabled();
  await page.getByRole("button", { name: "fan" }).click();
  await expect(page.getByRole("heading", { name: "Your tickets" })).toBeVisible();
  await expect(page.getByText("ORCH-A1", { exact: true })).toBeVisible();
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

test("group checkout suggests a neighbor and buys two seats for one all-in total", async ({ page }) => {
  await page.goto("/#/event/lantern-harbor");
  await page.getByRole("button", { name: "Continue with email" }).click();
  await page.getByRole("button", { name: "ORCH-A1" }).click();
  await expect(page.getByRole("button", { name: "Add ORCH-A2" })).toBeVisible();
  await page.getByRole("button", { name: "Add ORCH-A2" }).click();
  await expect(page.getByTestId("checkout-total")).toContainText("2 seats");
  await page.getByRole("button", { name: "Pay by card (test / dry-run)" }).click();
  await expect(page.getByRole("button", { name: "ORCH-A1", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "fan" }).click();
  await expect(page.getByRole("heading", { name: "Your tickets" })).toBeVisible();
  await expect(page.getByText("ORCH-A1", { exact: true })).toBeVisible();
  await expect(page.getByText("ORCH-A2", { exact: true })).toBeVisible();
});

test("a friend claim link moves the ticket and a take-back closes the link", async ({ page }) => {
  await page.goto("/#/event/lantern-harbor");
  await page.getByRole("button", { name: "Continue with email" }).click();
  await page.getByRole("button", { name: "ORCH-B1", exact: true }).click();
  await page.getByRole("button", { name: "ORCH-B2", exact: true }).click();
  await page.getByRole("button", { name: "Pay by card (test / dry-run)" }).click();
  await expect(page.getByRole("button", { name: "ORCH-B1", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "fan" }).click();
  await expect(page.getByRole("heading", { name: "Your tickets" })).toBeVisible();

  await page.getByLabel("Friend email for ORCH-B1").fill("friend@example.test");
  await page.getByRole("button", { name: "Send to a friend" }).first().click();
  const link = await page.getByLabel("Claim link for ORCH-B1").inputValue();
  expect(link).toContain("#/claim/");
  await expect(page.getByText("Waiting for friend@example.test")).toBeVisible();
  await expect(page.getByAltText("Rotating gate code").first()).toBeVisible();

  await page.goto(link);
  await page.getByRole("button", { name: "Open email wallet and claim" }).click();
  await expect(page.getByText("ORCH-B1", { exact: true })).toBeVisible();
  await expect(page.getByText("friend@example.test")).toBeVisible();

  await page.getByLabel("Email").fill("fan@example.test");
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByRole("button", { name: "Open soft wallet" }).click();
  await expect(page.getByText("ORCH-B2", { exact: true })).toBeVisible();
  await expect(page.getByText("ORCH-B1", { exact: true })).toHaveCount(0);

  await page.getByLabel("Friend email for ORCH-B2").fill("other@example.test");
  await page.getByRole("button", { name: "Send to a friend" }).click();
  const second = await page.getByLabel("Claim link for ORCH-B2").inputValue();
  await page.getByRole("button", { name: "Take it back" }).click();
  await page.goto(second);
  await expect(page.getByText("That claim link is closed")).toBeVisible();
});

test("a claim is blocked once the door window closes transfers", async ({ request }) => {
  const bought = await request.post(`${API}/api/buy`, {
    data: {
      eventId: "lantern-harbor",
      seatId: "ORCH-A8",
      owner: "buyer-claim-lock",
      ownerLabel: "buyer",
      email: "buyer-lock@example.test",
      payment: "card",
    },
  });
  expect(bought.ok()).toBeTruthy();
  const ticket = (await bought.json()).ticket;
  const created = await request.post(`${API}/api/claim/create`, {
    data: { ticketId: ticket.id, owner: "buyer-claim-lock", friendEmail: "friend-lock@example.test" },
  });
  expect(created.ok()).toBeTruthy();
  const claim = (await created.json()).claim;
  const locked = await request.post(`${API}/api/events/rules`, {
    data: { id: "lantern-harbor", patch: { doorLockMs: 80 * 3600_000 } },
  });
  expect(locked.ok()).toBeTruthy();
  const denied = await request.post(`${API}/api/claim`, {
    data: {
      token: claim.token,
      friendEmail: "friend-lock@example.test",
      newOwner: "friend-claim-lock",
      newLabel: "friend-lock@example.test",
    },
  });
  expect(denied.ok()).toBeFalsy();
  expect((await denied.json()).error).toMatch(/door window/);
});

test("a loaded ticket still shows its gate code with the network disabled", async ({ page, context }) => {
  await page.goto("/#/event/lantern-harbor");
  await page.getByRole("button", { name: "Continue with email" }).click();
  await page.getByRole("button", { name: "ORCH-A5" }).click();
  await page.getByRole("button", { name: "Pay by card (test / dry-run)" }).click();
  await page.getByRole("button", { name: "fan" }).click();
  await expect(page.getByAltText("Rotating gate code")).toBeVisible();
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect(page.getByAltText("Rotating gate code")).toBeVisible();

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText("Offline, ticket ready")).toBeVisible();
  await expect(page.getByAltText("Rotating gate code")).toBeVisible();
  const payload = await page.getByLabel("Gate code").inputValue();
  expect(payload.length).toBeGreaterThan(20);

  await page.goto("/#/event/lantern-harbor");
  await expect(page.getByText("Buying needs a connection")).toBeVisible();
  await page.getByRole("button", { name: "ORCH-A6" }).click();
  await expect(page.getByRole("button", { name: "Pay by card (test / dry-run)" })).toBeDisabled();

  await page.goto("/#/gate");
  await page.getByRole("button", { name: "gate" }).click();
  await page.getByRole("button", { name: "Clock in" }).click();
  await expect(page.getByText("Offline. Checking the cached ticket list")).toBeVisible();
  await page.locator("textarea").fill(payload);
  await page.getByRole("button", { name: "Check code" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Admitted. Welcome in." })).toBeVisible();
  await context.setOffline(false);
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
