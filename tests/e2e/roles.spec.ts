import { test, expect } from "@playwright/test";

const API = process.env.E2E_API || "http://127.0.0.1:8787";

async function revealSeat(page: import("@playwright/test").Page, name: string) {
  const seat = page.getByRole("button", { name, exact: true });
  if (!(await seat.count())) {
    const section = name.split("-")[0];
    await page.getByRole("button", { name: section, exact: true }).click();
  }
  await seat.waitFor();
  return seat;
}

async function pickSeat(page: import("@playwright/test").Page, name: string) {
  const seat = await revealSeat(page, name);
  await seat.click();
}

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
  await pickSeat(page, "ORCH-A3");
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
  await pickSeat(page, "ORCH-A1");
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
  await page.getByRole("button", { name: "+ Set up concert" }).click();
  await page.getByLabel("Concert title").fill("Northline Assembly — Late Set");
  await page.getByLabel("Venue", { exact: true }).selectOption("harborlight");
  await page.getByRole("button", { name: "Put on sale" }).click();
  await expect(page.getByTestId("concert-switcher").getByText("Northline Assembly — Late Set")).toBeVisible();
  await page.getByLabel("Resale rules for Northline Assembly — Late Set").selectOption("cap");
  await expect(page.getByLabel("Resale rules for Northline Assembly — Late Set")).toHaveValue("cap");
});

test("artist desk sets up, duplicates, and switches concerts", async ({ page, request }) => {
  await page.goto("/#/artist");
  await page.getByRole("button", { name: "Open artist desk" }).click();
  const switcher = page.getByTestId("concert-switcher");
  await expect(switcher.getByRole("button", { name: /Lantern Hours — Night Windows/ })).toContainText("on sale");
  await expect(switcher.getByRole("button", { name: /Lantern Hours — Night Windows/ })).toContainText("0 sold");

  await page.getByRole("button", { name: "+ Set up concert" }).click();
  const form = page.getByTestId("concert-form");
  await form.getByLabel("Concert title").fill("Northline Assembly — Draft Night");
  await form.getByLabel("Venue", { exact: true }).selectOption("new");
  await form.getByLabel("New venue name").fill("Side Room");
  await form.getByLabel("CSV or seat map").fill("section,row,number,kind\nORCH,A,1,seat");
  await form.getByRole("button", { name: "Import venue" }).click();
  await expect(form.getByLabel("Venue", { exact: true })).not.toHaveValue("new");
  await form.getByLabel("Price for ORCH").fill("0.0500");
  await form.getByLabel("Voluntary return processing fee").selectOption("artist");
  await form.getByLabel("Cancelled show refund").selectOption("artist");
  await form.getByRole("button", { name: "Save draft" }).click();
  await expect(switcher.getByRole("button", { name: /Northline Assembly — Draft Night/ })).toContainText("draft");
  await expect(switcher.getByRole("button", { name: /Northline Assembly — Draft Night/ })).toContainText("0 sold");

  await page.goto("/#/home");
  await expect(page.getByRole("heading", { name: "Northline Assembly — Draft Night" })).toHaveCount(0);

  await page.goto("/#/artist");
  const openDesk = page.getByRole("button", { name: "Open artist desk" });
  if (await openDesk.count()) await openDesk.click();
  await switcher.getByRole("button", { name: /Northline Assembly — Draft Night/ }).click();
  await page.getByRole("button", { name: "Put on sale" }).click();
  await expect(switcher.getByRole("button", { name: /Northline Assembly — Draft Night/ })).toContainText("on sale");

  const state = await (await request.get(`${API}/api/state`)).json();
  const draft = state.events.find((event: { title: string }) => event.title === "Northline Assembly — Draft Night");
  expect(draft.saleStatus).toBe("on-sale");
  expect(draft.feeBearer).toBe("artist");
  expect(draft.priceTiers[0].priceLamports).toBe(50_000_000);
  const bought = await request.post(`${API}/api/buy`, {
    data: {
      eventId: draft.id,
      seatId: "ORCH-A1",
      owner: "tour-fan",
      ownerLabel: "tour-fan",
      email: "tour-fan@example.test",
      payment: "card",
    },
  });
  expect(bought.ok()).toBeTruthy();
  const ticket = (await bought.json()).ticket;
  expect(ticket.facePaidLamports).toBe(50_000_000);

  await page.reload();
  if (await page.getByRole("button", { name: "Open artist desk" }).count()) {
    await page.getByRole("button", { name: "Open artist desk" }).click();
  }
  await expect(switcher.getByRole("button", { name: /Northline Assembly — Draft Night/ })).toContainText("sold out");
  await expect(switcher.getByRole("button", { name: /Northline Assembly — Draft Night/ })).toContainText("1 sold");

  await switcher.getByRole("button", { name: /Northline Assembly — Draft Night/ }).click();
  await page.getByRole("button", { name: "Duplicate concert" }).click();
  const copy = page.getByTestId("concert-form");
  await copy.getByLabel("Concert title").fill("Northline Assembly — Tour Stop");
  await copy.getByLabel("Venue", { exact: true }).selectOption("meadow-demo");
  await expect(copy.getByText("Demo layout inspired by MetLife Stadium. About 82,500 seats. Not an official seat chart.")).toBeVisible();
  await copy.getByLabel("Concert date").fill("2027-06-12");
  await copy.getByLabel("Concert time").fill("19:30");
  await copy.getByRole("button", { name: "Save draft" }).click();
  await expect(switcher.getByRole("button", { name: /Northline Assembly — Tour Stop/ })).toContainText("draft");
  await expect(switcher.getByRole("button", { name: /Northline Assembly — Tour Stop/ })).toContainText("0 sold");

  const after = await (await request.get(`${API}/api/state`)).json();
  const tour = after.events.find((event: { title: string }) => event.title === "Northline Assembly — Tour Stop");
  expect(tour.venueId).toBe("meadow-demo");
  expect(tour.feeBearer).toBe("artist");
  expect(tour.cancelFeeBearer).toBe("artist");
  expect(tour.soldSeatIds).toEqual([]);
  expect(tour.seats).toEqual([]);
  expect(new Date(tour.startsAt).getHours()).toBe(19);

  await request.post(`${API}/api/events/cancel`, { data: { eventId: "copper-foundry" } });
  await page.reload();
  if (await page.getByRole("button", { name: "Open artist desk" }).count()) {
    await page.getByRole("button", { name: "Open artist desk" }).click();
  }
  await expect(switcher.getByRole("button", { name: /Copper Kite — Small Room, Loud Night/ })).toContainText("canceled");
});

test("venue desk can import a CSV seat map and assign gate staff", async ({ page }) => {
  await page.goto("/#/venue");
  await page.getByRole("button", { name: "Open venue desk" }).click();
  await page.getByRole("button", { name: "Import CSV" }).click();
  await page.getByLabel("Type the name to confirm").fill("Imported Room");
  await page.getByRole("button", { name: "Review import" }).click();
  await page.getByRole("button", { name: "Yes, do this" }).click();
  await expect(page.getByRole("heading", { name: "Imported Room" })).toBeVisible();
  await page.getByRole("button", { name: "Add to door list" }).click();
  await expect(page.getByText("Harborlight Hall")).toBeVisible();
});

test("group checkout suggests a neighbor and buys two seats for one all-in total", async ({ page }) => {
  await page.goto("/#/event/lantern-harbor");
  await page.getByRole("button", { name: "Continue with email" }).click();
  await pickSeat(page, "ORCH-A1");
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
  await pickSeat(page, "ORCH-B1");
  await pickSeat(page, "ORCH-B2");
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
  await pickSeat(page, "ORCH-A5");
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
  await pickSeat(page, "ORCH-A6");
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

test("refund policy is shown before purchase and a return puts the seat back", async ({ page }) => {
  await page.goto("/#/event/lantern-harbor");
  await expect(page.getByTestId("refund-policy")).toContainText("Full refund until");
  await page.getByRole("button", { name: "Continue with email" }).click();
  await pickSeat(page, "ORCH-A7");
  await page.getByRole("button", { name: "Pay by card (test / dry-run)" }).click();
  await expect(page.getByRole("button", { name: "ORCH-A7", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "fan" }).click();
  await expect(page.getByText("Full refund until").first()).toBeVisible();
  await page.getByRole("button", { name: "Return ticket" }).click();
  await expect(page.getByText("The original payer will receive")).toBeVisible();
  await expect(page.getByText("subtracts that fee")).toBeVisible();
  await page.getByRole("button", { name: "Confirm return" }).click();
  await expect(page.getByText("refund paid")).toBeVisible();
  await page.goto("/#/event/lantern-harbor");
  await expect(await revealSeat(page, "ORCH-A7")).toBeEnabled();
});

test("a group order can return one ticket and keep the other", async ({ page }) => {
  await page.goto("/#/event/lantern-harbor");
  await page.getByRole("button", { name: "Continue with email" }).click();
  await pickSeat(page, "BALC-A1");
  await pickSeat(page, "BALC-A2");
  await page.getByRole("button", { name: "Pay by card (test / dry-run)" }).click();
  await expect(page.getByRole("button", { name: "BALC-A1", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "fan" }).click();
  await page.getByRole("button", { name: "Return ticket" }).first().click();
  await page.getByRole("button", { name: "Confirm return" }).click();
  await expect(page.getByText("BALC-A2", { exact: true })).toBeVisible();
  await expect(page.getByText("refund paid")).toBeVisible();
});

test("a claimed ticket returns only for the holder and refunds the original payer", async ({ page }) => {
  await page.goto("/#/event/lantern-harbor");
  await page.getByRole("button", { name: "Continue with email" }).click();
  await pickSeat(page, "BALC-A3");
  await page.getByRole("button", { name: "Pay by card (test / dry-run)" }).click();
  await expect(page.getByRole("button", { name: "BALC-A3", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "fan" }).click();
  await page.getByLabel("Friend email for BALC-A3").fill("friend-refund@example.test");
  await page.getByRole("button", { name: "Send to a friend" }).click();
  const link = await page.getByLabel("Claim link for BALC-A3").inputValue();
  await page.goto(link);
  await page.getByRole("button", { name: "Open email wallet and claim" }).click();
  await expect(page.getByText("BALC-A3", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Return ticket" }).click();
  await page.getByRole("button", { name: "Confirm return" }).click();
  await expect(page.getByText("original payer")).toBeVisible();
});

test("returns stop after entry, and a cancelled show refunds the ticket", async ({ page, request }) => {
  await page.goto("/#/event/lantern-harbor");
  await page.getByRole("button", { name: "Continue with email" }).click();
  await pickSeat(page, "BALC-A4");
  await page.getByRole("button", { name: "Pay by card (test / dry-run)" }).click();
  await expect(page.getByRole("button", { name: "BALC-A4", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "fan" }).click();
  const payload = await page.getByLabel("Gate code").inputValue();
  const gate = await page.context().newPage();
  await gate.goto("/#/gate");
  await gate.getByRole("button", { name: "gate" }).click();
  await gate.getByRole("button", { name: "Clock in" }).click();
  await gate.locator("textarea").fill(payload);
  await gate.getByRole("button", { name: "Check code" }).click();
  await expect(gate.getByRole("status").filter({ hasText: "Admitted. Welcome in." })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Return ticket" })).toHaveCount(0);
  await expect(page.getByText("Returns stop once the ticket is inside")).toBeVisible();

  const bought = await request.post(`${API}/api/buy`, {
    data: {
      eventId: "copper-foundry",
      seatId: "GA-1",
      owner: "cancel-buyer",
      ownerLabel: "cancel",
      email: "cancel@example.test",
      payment: "card",
    },
  });
  expect(bought.ok()).toBeTruthy();
  const cancelled = await request.post(`${API}/api/events/cancel`, { data: { eventId: "copper-foundry" } });
  expect(cancelled.ok()).toBeTruthy();
  const state = (await cancelled.json()).state;
  const ticket = state.tickets.find((item: { seatId: string }) => item.seatId === "GA-1");
  expect(ticket.status).toBe("void");
  expect(ticket.refundStatus).toBe("paid");
  const copper = state.events.find((item: { id: string }) => item.id === "copper-foundry");
  expect(ticket.refundLamports).toBe(copper.facePriceLamports + copper.protocolFeeLamports);
});

test("a sold-out show offers the waitlist the next returned seat", async ({ page, request }) => {
  const stateRes = await request.get(`${API}/api/state`);
  const state = await stateRes.json();
  const event = state.events.find((item: { id: string }) => item.id === "lantern-harbor");
  for (const seat of event.seats) {
    if (event.soldSeatIds.includes(seat.id)) continue;
    const bought = await request.post(`${API}/api/buy`, {
      data: {
        eventId: "lantern-harbor",
        seatId: seat.id,
        owner: `fill-${seat.id}`,
        ownerLabel: seat.id,
        email: `${seat.id}@example.test`,
        payment: "card",
      },
    });
    expect(bought.ok()).toBeTruthy();
  }
  await page.goto("/#/event/lantern-harbor");
  await page.getByRole("button", { name: "Continue with email" }).click();
  await page.getByRole("button", { name: "Join the waitlist" }).click();
  await expect(page.getByText("You are on the waitlist")).toBeVisible();

  const sold = await request.get(`${API}/api/state`);
  const soldState = await sold.json();
  const held = soldState.tickets.find((item: { owner: string; status: string }) => item.owner === "fill-ORCH-A1" && item.status !== "void")
    || soldState.tickets.find((item: { eventId: string; status: string }) => item.eventId === "lantern-harbor" && item.status === "active");
  const returned = await request.post(`${API}/api/return`, { data: { ticketId: held.id, holder: held.owner } });
  expect(returned.ok()).toBeTruthy();
  await page.reload();
  await expect(page.getByText("A seat opened for you")).toBeVisible();
});

test("refund paths cover partial, closed, pass-out, after the show, holder-only, waitlist order, and escrow", async ({ request }) => {
  const buy = async (eventId: string, seatId: string, owner: string) => {
    const res = await request.post(`${API}/api/buy`, {
      data: { eventId, seatId, owner, ownerLabel: owner, email: `${owner}@example.test`, payment: "card" },
    });
    const body = await res.json();
    expect(res.ok(), body.error || "buy failed").toBeTruthy();
    return body.ticket;
  };

  const partialRules = await request.post(`${API}/api/events/rules`, {
    data: { id: "lantern-harbor", patch: { fullRefundUntil: Date.now() - 1_000, partialRefundUntil: Date.now() + 3_600_000, partialRefundBps: 5_000 } },
  });
  expect(partialRules.ok()).toBeTruthy();
  const partialTicket = await buy("lantern-harbor", "ORCH-B3", "partial-buyer");
  const partialReturn = await request.post(`${API}/api/return`, { data: { ticketId: partialTicket.id, holder: "partial-buyer" } });
  expect(partialReturn.ok()).toBeTruthy();
  const partialBody = await partialReturn.json();
  expect(partialBody.refund.bps).toBe(5_000);
  const feeUsd = Math.round((((partialTicket.facePaidLamports + 5_000) / 1_000_000_000) * 140 * 0.029 + 0.3) * 100) / 100;
  const feeLamports = Math.round((feeUsd / 140) * 1_000_000_000);
  expect(partialBody.refund.amountLamports).toBe(Math.floor(partialTicket.facePaidLamports / 2) - feeLamports);
  expect(partialBody.state.tickets.find((item: { id: string }) => item.id === partialTicket.id).refundStatus).toBe("partial");

  const closed = await buy("copper-foundry", "GA-2", "closed-buyer");
  const closedReturn = await request.post(`${API}/api/return`, { data: { ticketId: closed.id, holder: "closed-buyer" } });
  expect(closedReturn.ok()).toBeFalsy();
  expect((await closedReturn.json()).error).toMatch(/No refunds now/);

  await request.post(`${API}/api/events/rules`, {
    data: { id: "lantern-harbor", patch: { fullRefundUntil: Date.now() + 3_600_000, partialRefundUntil: Date.now() + 7_200_000 } },
  });
  const passTicket = await buy("lantern-harbor", "ORCH-B4", "pass-buyer");
  const entered = await request.post(`${API}/api/punch`, {
    data: { ticketId: passTicket.id, eventId: "lantern-harbor", gate: "gate-demo", action: "enter", owner: "pass-buyer" },
  });
  expect(entered.ok()).toBeTruthy();
  const exited = await request.post(`${API}/api/punch`, {
    data: { ticketId: passTicket.id, eventId: "lantern-harbor", gate: "gate-demo", action: "exit", owner: "pass-buyer" },
  });
  expect(exited.ok()).toBeTruthy();
  const passReturn = await request.post(`${API}/api/return`, { data: { ticketId: passTicket.id, holder: "pass-buyer" } });
  expect(passReturn.ok()).toBeFalsy();
  expect((await passReturn.json()).error).toMatch(/inside or out on a pass/);

  const late = await buy("lantern-harbor", "ORCH-B5", "late-buyer");
  await request.post(`${API}/api/events/rules`, { data: { id: "lantern-harbor", patch: { endsAt: Date.now() - 1_000 } } });
  const lateReturn = await request.post(`${API}/api/return`, { data: { ticketId: late.id, holder: "late-buyer" } });
  expect(lateReturn.ok()).toBeFalsy();
  expect((await lateReturn.json()).error).toMatch(/show ends/);
  await request.post(`${API}/api/events/rules`, { data: { id: "lantern-harbor", patch: { endsAt: Date.now() + 75 * 3_600_000 } } });

  const held = await buy("lantern-harbor", "ORCH-B6", "payer-buyer");
  const moved = await request.post(`${API}/api/transfer`, {
    data: { ticketId: held.id, owner: "payer-buyer", newOwner: "friend-holder", newLabel: "friend" },
  });
  expect(moved.ok()).toBeTruthy();
  const payerReturn = await request.post(`${API}/api/return`, { data: { ticketId: held.id, holder: "payer-buyer" } });
  expect(payerReturn.ok()).toBeFalsy();
  expect((await payerReturn.json()).error).toMatch(/current holder/);
  const holderReturn = await request.post(`${API}/api/return`, { data: { ticketId: held.id, holder: "friend-holder" } });
  expect(holderReturn.ok()).toBeTruthy();
  expect((await holderReturn.json()).refund.payer).toBe("payer-buyer");

  const claimed = await buy("lantern-harbor", "ORCH-B7", "claim-payer");
  const created = await request.post(`${API}/api/claim/create`, {
    data: { ticketId: claimed.id, owner: "claim-payer", friendEmail: "claim-friend@example.test" },
  });
  const token = (await created.json()).claim.token;
  const claimedOk = await request.post(`${API}/api/claim`, {
    data: { token, friendEmail: "claim-friend@example.test", newOwner: "claim-friend", newLabel: "claim-friend@example.test" },
  });
  expect(claimedOk.ok()).toBeTruthy();
  const oldPayer = await request.post(`${API}/api/return`, { data: { ticketId: claimed.id, holder: "claim-payer" } });
  expect(oldPayer.ok()).toBeFalsy();
  const friendReturn = await request.post(`${API}/api/return`, { data: { ticketId: claimed.id, holder: "claim-friend" } });
  expect(friendReturn.ok()).toBeTruthy();
  expect((await friendReturn.json()).refund.payer).toBe("claim-payer");

  const earlyClaim = await request.post(`${API}/api/escrow/claim`, { data: { eventId: "lantern-harbor" } });
  expect(earlyClaim.ok()).toBeFalsy();
  const lateClaim = await request.post(`${API}/api/escrow/claim`, { data: { eventId: "copper-foundry" } });
  expect(lateClaim.ok()).toBeTruthy();

  const state = await (await request.get(`${API}/api/state`)).json();
  const lantern = state.events.find((item: { id: string }) => item.id === "lantern-harbor");
  for (const seat of lantern.seats) {
    if (lantern.soldSeatIds.includes(seat.id)) continue;
    await buy("lantern-harbor", seat.id, `order-${seat.id}`);
  }
  const first = await request.post(`${API}/api/waitlist`, { data: { eventId: "lantern-harbor", owner: "wait-one", email: "one@example.test" } });
  const second = await request.post(`${API}/api/waitlist`, { data: { eventId: "lantern-harbor", owner: "wait-two", email: "two@example.test" } });
  expect(first.ok() && second.ok()).toBeTruthy();
  const sold = await (await request.get(`${API}/api/state`)).json();
  const victim = sold.tickets.find((item: { owner: string; status: string }) => item.owner === "order-ORCH-A1" && item.status === "active")
    || sold.tickets.find((item: { eventId: string; status: string; owner: string }) => item.eventId === "lantern-harbor" && item.status === "active" && item.owner.startsWith("order-"));
  const freed = await request.post(`${API}/api/return`, { data: { ticketId: victim.id, holder: victim.owner } });
  expect(freed.ok()).toBeTruthy();
  const offered = (await freed.json()).state.waitlist;
  expect(offered.find((item: { owner: string }) => item.owner === "wait-one").status).toBe("offered");
  expect(offered.find((item: { owner: string }) => item.owner === "wait-two").status).toBe("waiting");
});

test("the desk can choose who covers the processing fee", async ({ request }) => {
  const buy = async (seatId: string, owner: string) => {
    const res = await request.post(`${API}/api/buy`, {
      data: { eventId: "lantern-harbor", seatId, owner, ownerLabel: owner, email: `${owner}@example.test`, payment: "card" },
    });
    const body = await res.json();
    expect(res.ok(), body.error || "buy failed").toBeTruthy();
    return body.ticket;
  };
  const feeFor = (ticket: { facePaidLamports: number }) => {
    const feeUsd = Math.round((((ticket.facePaidLamports + 5_000) / 1_000_000_000) * 140 * 0.029 + 0.3) * 100) / 100;
    return Math.round((feeUsd / 140) * 1_000_000_000);
  };

  const artistCovers = await request.post(`${API}/api/events/rules`, {
    data: { id: "lantern-harbor", patch: { feeBearer: "artist", cancelFeeBearer: "artist" } },
  });
  expect(artistCovers.ok()).toBeTruthy();
  const covered = await buy("ORCH-A8", "fee-artist");
  const coveredReturn = await request.post(`${API}/api/return`, { data: { ticketId: covered.id, holder: "fee-artist" } });
  expect(coveredReturn.ok()).toBeTruthy();
  expect((await coveredReturn.json()).refund.amountLamports).toBe(covered.facePaidLamports + 5_000);

  const fanCovers = await request.post(`${API}/api/events/rules`, {
    data: { id: "lantern-harbor", patch: { feeBearer: "buyer" } },
  });
  expect(fanCovers.ok()).toBeTruthy();
  const voluntary = await buy("BALC-A5", "fee-fan");
  const voluntaryReturn = await request.post(`${API}/api/return`, { data: { ticketId: voluntary.id, holder: "fee-fan" } });
  expect(voluntaryReturn.ok()).toBeTruthy();
  expect((await voluntaryReturn.json()).refund.amountLamports).toBe(voluntary.facePaidLamports + 5_000 - feeFor(voluntary));

  const cancelKeepsFee = await request.post(`${API}/api/events/rules`, {
    data: { id: "marisol-redcedar", patch: { cancelFeeBearer: "buyer" } },
  });
  expect(cancelKeepsFee.ok()).toBeTruthy();
  const drawn = await request.post(`${API}/api/buy`, {
    data: { eventId: "marisol-redcedar", seatId: "GA-1", owner: "fee-cancel", ownerLabel: "fee-cancel", email: "fee-cancel@example.test", payment: "draw" },
  });
  expect(drawn.ok()).toBeTruthy();
  const drawnTicket = (await drawn.json()).ticket;
  const cancelled = await request.post(`${API}/api/events/cancel`, { data: { eventId: "marisol-redcedar" } });
  expect(cancelled.ok()).toBeTruthy();
  const refunded = (await cancelled.json()).state.tickets.find((item: { id: string }) => item.id === drawnTicket.id);
  expect(refunded.refundLamports).toBe(drawnTicket.facePaidLamports + 5_000 - feeFor(drawnTicket));
});

test("gate rejects a stale or missing code and admits a live signed code", async ({ page, context }) => {
  await page.goto("/#/event/lantern-harbor");
  await page.getByRole("button", { name: "Continue with email" }).click();
  await pickSeat(page, "ORCH-A2");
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

test("a big demo map opens by section and zooms to seats", async ({ page }) => {
  await page.goto("/#/event/big-house-show");
  await expect(page.getByTestId("map-disclaimer")).toHaveText("Demo layout inspired by Michigan Stadium. About 107,601 seats. Not an official seat chart.");
  await expect(page.getByTestId("section-map")).toBeVisible();
  await expect(page.getByLabel("Stage, end stage")).toBeVisible();
  await expect(page.getByRole("button", { name: "L01-A-1", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Lower 01" }).click();
  await page.getByRole("button", { name: "Continue with email" }).click();
  await page.getByRole("button", { name: "L01-A-1", exact: true }).hover();
  await expect(page.getByTestId("seat-view")).toContainText("from stage");
  await page.getByRole("button", { name: "L01-A-1", exact: true }).click();
  await page.getByRole("button", { name: "Pay by card (test / dry-run)" }).click();
  await expect(page.getByRole("button", { name: "L01-A-1", exact: true })).toBeDisabled();
});

test("garden map shows one disclaimer, curved seats, and best available", async ({ page }) => {
  await page.goto("/#/event/garden-show");
  await expect(page.getByTestId("map-disclaimer")).toHaveText("Demo layout inspired by Madison Square Garden. About 20,789 seats. Not an official seat chart.");
  await expect(page.getByText("demo layout inspired by, not an official seat chart")).toHaveCount(0);
  await page.getByRole("button", { name: "Continue with email" }).click();
  await page.getByRole("button", { name: "Best available near stage" }).click();
  await expect(page.getByTestId("seat-view")).toContainText("from stage");
  await expect(page.getByRole("button", { name: "Back to the map" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^FLR-/ }).first()).toBeVisible();
  await expect(page.getByText("A", { exact: true }).first()).toBeVisible();
});

test("venue desk can build a reusable map and still import CSV", async ({ page }) => {
  await page.goto("/#/venue");
  await page.getByRole("button", { name: "Open venue desk" }).click();
  await page.getByRole("button", { name: "Center, in the round" }).click();
  await page.getByLabel("Builder venue name").fill("Round Room");
  await page.getByRole("button", { name: "Add section from these rows" }).click();
  await page.getByRole("button", { name: "Save venue template" }).click();
  await expect(page.getByRole("heading", { name: "Round Room" })).toBeVisible();
  await page.getByRole("button", { name: "Import CSV" }).click();
  await page.getByLabel("Type the name to confirm").fill("Imported Room");
  await page.getByRole("button", { name: "Review import" }).click();
  await page.getByRole("button", { name: "Yes, do this" }).click();
  await expect(page.getByRole("heading", { name: "Imported Room" })).toBeVisible();
});

test("artist desk shows mint cost, settlement, and a dire cancel warning", async ({ page, request }) => {
  const bought = await request.post(`${API}/api/buy`, {
    data: {
      eventId: "lantern-harbor",
      seatId: "ORCH-A1",
      owner: "cancel-fan",
      ownerLabel: "cancel-fan",
      email: "cancel-fan@example.test",
      payment: "card",
    },
  });
  expect(bought.ok()).toBeTruthy();
  await page.goto("/#/artist");
  await page.getByRole("button", { name: "Open artist desk" }).click();
  await expect(page.getByTestId("mint-cost-lantern-harbor")).toContainText("SOL");
  await expect(page.getByTestId("settlement-lantern-harbor")).toContainText("Settlement:");
  await page.getByRole("button", { name: "Cancel concert" }).first().click();
  const warning = page.getByRole("dialog");
  await expect(warning).toBeVisible();
  await expect(warning).toHaveCSS("background-color", "rgb(110, 18, 18)");
  await expect(page.getByText("This cannot be undone once refunds go out.")).toBeVisible();
  await expect(page.getByText("1 ticket will be refunded.")).toBeVisible();
  await expect(page.getByText("$10.50 and 0.0750 SOL will be returned.")).toBeVisible();
  await expect(page.getByText("The artist pays $0.60 in processing fees.")).toBeVisible();
  await expect(page.getByText("All 1 fan gets emailed.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Start the cancel" })).toBeDisabled();
  await page.getByLabel("Type the name to confirm").fill("Lantern Hours — Night Windows");
  await expect(page.getByRole("button", { name: "Start the cancel" })).toBeDisabled();
  await expect(page.getByText("The wait is over.")).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Start the cancel" }).click();
  await page.getByRole("button", { name: "Yes, do this" }).click();
  await expect(page.getByRole("button", { name: "Undo cancel" })).toBeVisible();
  const waiting = await request.get(`${API}/api/state`);
  const pending = (await waiting.json()).tickets.find((item: { seatId: string }) => item.seatId === "ORCH-A1");
  expect(pending.status).not.toBe("void");
  await page.getByRole("button", { name: "Undo cancel" }).click();
  await expect(page.getByRole("button", { name: "Undo cancel" })).toHaveCount(0);
  const restored = await request.get(`${API}/api/state`);
  const ticket = (await restored.json()).tickets.find((item: { seatId: string }) => item.seatId === "ORCH-A1");
  expect(ticket.status).toBe("active");
});
