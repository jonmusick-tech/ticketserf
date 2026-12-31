import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash, randomBytes } from "node:crypto";
import { bigVenues, capacityOf, findSeat } from "../../shared/maps.mjs";
import { faceForSeat } from "../../shared/concerts.mjs";
import { splitFace } from "../../shared/settlement.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../..");
const DATA_DIR = path.join(ROOT, ".data");
const LEDGER_PATH = path.join(DATA_DIR, "ledger.json");
const PORT = Number(process.env.PORT || 8787);

const MAINNET_MARKERS = ["mainnet", "api.mainnet-beta.solana.com"];

function assertNotMainnet() {
  const cluster = (process.env.SOLANA_CLUSTER || "localnet").toLowerCase();
  const rpc = (process.env.SOLANA_RPC_URL || "").toLowerCase();
  if (cluster.includes("mainnet") || MAINNET_MARKERS.some((m) => rpc.includes(m))) {
    console.error("TicketSerf refuses mainnet. Use localnet or devnet.");
    process.exit(1);
  }
}

function stripeMode() {
  const key = process.env.STRIPE_SECRET_KEY || "";
  if (!key) return "dry-run";
  if (!key.startsWith("sk_test_")) {
    console.error("Stripe key is not a test key. Refusing to start card payments.");
    return "dry-run";
  }
  return "test";
}

function seedState() {
  const fee = 5000;
  const now = Date.now();
  const hours = (h) => now + h * 3600_000;
  const row = (section, rowName, count, price, kind = "seat") =>
    Array.from({ length: count }, (_, i) => {
      const number = String(i + 1);
      const label = kind === "ga" ? `GA-${number}` : `${section}-${rowName}${number}`;
      return { id: label, section, row: rowName, number, label, kind, priceLamports: price };
    });

  const harbor = [
    ...row("ORCH", "A", 8, 85_000_000),
    ...row("ORCH", "B", 8, 75_000_000),
    ...row("BALC", "A", 10, 45_000_000),
  ];
  const lawn = [
    ...Array.from({ length: 24 }, (_, i) => ({
      id: `GA-${i + 1}`,
      section: "LAWN",
      row: "GA",
      number: String(i + 1),
      label: `GA-${i + 1}`,
      kind: "ga",
      priceLamports: 35_000_000,
    })),
    ...row("TERR", "A", 8, 60_000_000),
  ];
  const floor = Array.from({ length: 40 }, (_, i) => ({
    id: `GA-${i + 1}`,
    section: "FLOOR",
    row: "GA",
    number: String(i + 1),
    label: `GA-${i + 1}`,
    kind: "ga",
    priceLamports: 28_000_000,
  }));

  return {
    protocolFeeLamports: fee,
    venues: [
      { id: "harborlight", name: "Harborlight Hall", city: "Port Meridian", numbering: "Section-RowSeat", seats: harbor },
      { id: "redcedar", name: "Redcedar Amphitheater", city: "Lowell Bend", numbering: "Lawn GA plus terrace", seats: lawn },
      { id: "foundry", name: "The Foundry Room", city: "East Quay", numbering: "General admission", seats: floor },
      ...bigVenues(),
    ],
    events: [
      event("lantern-harbor", "lantern-hours", "The Lantern Hours", "harborlight", "Harborlight Hall", "Lantern Hours — Night Windows", hours(72), hours(70), 75_000_000, fee, 4, "face", 10000, 500, "open", harbor, "lantern-hours-night-windows", now),
      event("marisol-redcedar", "marisol-venn", "Marisol Venn", "redcedar", "Redcedar Amphitheater", "Marisol Venn — Low Light Tour", hours(120), hours(118), 35_000_000, fee, 2, "cap", 11000, 800, "draw", lawn, "marisol-venn-low-light", now),
      event("copper-foundry", "copper-kite", "Copper Kite", "foundry", "The Foundry Room", "Copper Kite — Small Room, Loud Night", hours(8), hours(7), 28_000_000, fee, 4, "locked", 10000, 0, "open", floor, "copper-kite-foundry", now),
      event("big-house-show", "northline", "Northline Assembly", "big-house-demo", "Big House demo bowl", "Late Light at the Big House demo bowl", hours(200), hours(198), 45_000_000, fee, 4, "face", 10000, 0, "open", [], "big-house-demo", now),
      event("meadow-show", "lantern-hours", "The Lantern Hours", "meadow-demo", "Meadow demo stadium", "Night Windows at the Meadow demo stadium", hours(240), hours(238), 55_000_000, fee, 4, "face", 10000, 0, "open", [], "meadow-demo", now),
      event("wembley-show", "marisol-venn", "Marisol Venn", "wembley-demo", "Wembley-style demo stadium", "Low Light at the Wembley-style demo stadium", hours(280), hours(278), 60_000_000, fee, 4, "face", 10000, 0, "open", [], "wembley-demo", now),
      event("garden-show", "copper-kite", "Copper Kite", "garden-demo", "Garden demo arena", "Small songs in the Garden demo arena", hours(160), hours(158), 70_000_000, fee, 4, "face", 10000, 0, "open", [], "garden-demo", now),
    ],
    tickets: [],
    sales: [],
    punches: [],
    claims: [],
    refunds: [],
    waitlist: [],
    audit: [],
    pendingSweeps: [],
    notices: [],
  };
}

function event(id, artistId, artistName, venueId, venueName, title, startsAt, doorsAt, face, fee, max, resaleMode, cap, royalty, saleMode, seats, artSeed, now) {
  return {
    id, artistId, artistName, venueId, venueName, title, startsAt, doorsAt,
    facePriceLamports: face,
    protocolFeeLamports: fee,
    maxPerWallet: max,
    maxPerIdentity: max,
    resaleMode,
    resaleCapBps: cap,
    royaltyBps: royalty,
    transferOpensAt: resaleMode === "locked" ? now + 48 * 3600_000 : now - 3600_000,
    transferClosesAt: doorsAt,
    endsAt: startsAt + 3 * 3600_000,
    graceMs: 3600_000,
    doorLockMs: 30 * 60_000,
    reentryMode: "unlimited",
    reentryMax: 2,
    reentryCutoff: 0,
    transfersUnlocked: false,
    fullRefundUntil: startsAt - 2 * 24 * 3600_000,
    partialRefundUntil: startsAt - 12 * 3600_000,
    partialRefundBps: 5000,
    feeBearer: "buyer",
    cancelFeeBearer: "artist",
    escrowClaimed: false,
    saleMode,
    cancelled: false,
    seats,
    soldSeatIds: [],
    gateStaff: ["gate-demo"],
    drawEntries: [],
    artSeed,
  };
}

function hydrate(state) {
  for (const event of state.events) {
    event.endsAt ??= event.startsAt + 3 * 3600_000;
    event.graceMs ??= 3600_000;
    event.doorLockMs ??= 30 * 60_000;
    event.reentryMode ??= "unlimited";
    event.reentryMax ??= 2;
    event.reentryCutoff ??= 0;
    event.transfersUnlocked ??= false;
    event.fullRefundUntil ??= event.startsAt - 2 * 24 * 3600_000;
    event.partialRefundUntil ??= event.startsAt - 12 * 3600_000;
    event.partialRefundBps ??= 5000;
    if (event.cancelFeeBearer == null) {
      event.feeBearer = "buyer";
      event.cancelFeeBearer = "artist";
    }
    event.feeBearer ??= "buyer";
    event.cancelFeeBearer ??= "artist";
    event.escrowClaimed ??= false;
    event.artistBps ??= 8000;
    event.venueBps ??= 1500;
    event.promoterBps ??= 500;
    event.venueFlatLamports ??= 0;
    event.promoterFlatLamports ??= 0;
    event.saleStatus ??= "on-sale";
    if (!event.seats.length) event.mapId ??= event.venueId;
  }
  const seeded = seedState();
  for (const venue of seeded.venues) {
    const index = state.venues.findIndex((item) => item.id === venue.id);
    if (index < 0) state.venues.push(venue);
    else if (venue.layoutVersion && state.venues[index].layoutVersion !== venue.layoutVersion) state.venues[index] = venue;
  }
  for (const event of seeded.events) {
    if (event.mapId || !event.seats.length) {
      if (!state.events.some((item) => item.id === event.id)) state.events.push(event);
    }
  }
  state.claims ??= [];
  state.refunds ??= [];
  state.waitlist ??= [];
  state.audit ??= [];
  state.pendingSweeps ??= [];
  state.notices ??= [];
  for (const ticket of state.tickets) {
    if (ticket.status === "punched") ticket.status = "in_venue";
    ticket.reentryCount ??= 0;
    ticket.enteredBy ??= ticket.status === "in_venue" || ticket.status === "out_on_pass" ? ticket.owner : null;
    ticket.payer ??= ticket.owner;
    ticket.payerEmail ??= ticket.ownerLabel;
    ticket.refundStatus ??= "none";
    ticket.refundLamports ??= 0;
  }
  return state;
}

function lamportsToUsd(lamports) {
  return (lamports / 1_000_000_000) * 140;
}

function cardProcessingFeeLamports(chargeLamports) {
  if (chargeLamports <= 0) return 0;
  const feeUsd = Math.round((lamportsToUsd(chargeLamports) * 0.029 + 0.3) * 100) / 100;
  return Math.round((feeUsd / 140) * 1_000_000_000);
}

function lamportsToCents(lamports) {
  return Math.max(0, Math.round(lamportsToUsd(lamports) * 100));
}

function applyCardFee(event, ticket, policyLamports, bearer) {
  const card = ticket.payment === "card" || ticket.payment === "draw";
  const processingFeeLamports = card ? cardProcessingFeeLamports(ticket.facePaidLamports + event.protocolFeeLamports) : 0;
  if (!card || bearer === "artist" || processingFeeLamports <= 0) return { amountLamports: policyLamports, processingFeeLamports };
  return { amountLamports: Math.max(0, policyLamports - processingFeeLamports), processingFeeLamports };
}

function refundQuote(event, ticket, now = Date.now()) {
  if (ticket.status === "void" || ticket.refundStatus === "paid" || ticket.refundStatus === "partial") {
    return { eligible: false, bps: 0, amountLamports: 0, reason: "This ticket was already returned." };
  }
  if (event.cancelled) {
    const policyLamports = ticket.facePaidLamports + event.protocolFeeLamports;
    const bearer = event.cancelFeeBearer || "artist";
    const applied = applyCardFee(event, ticket, policyLamports, bearer);
    return { eligible: true, bps: 10000, policyLamports, feeBearer: bearer, ...applied, reason: "The show was cancelled." };
  }
  if (ticket.status === "in_venue" || ticket.status === "out_on_pass" || ticket.status === "punched") {
    return { eligible: false, bps: 0, amountLamports: 0, reason: "Returns stop once the ticket is inside or out on a pass." };
  }
  if (now >= event.endsAt) return { eligible: false, bps: 0, amountLamports: 0, reason: "Returns close when the show ends." };
  if (now <= event.fullRefundUntil) {
    const policyLamports = ticket.facePaidLamports + event.protocolFeeLamports;
    const bearer = event.feeBearer || "buyer";
    const applied = applyCardFee(event, ticket, policyLamports, bearer);
    return { eligible: true, bps: 10000, policyLamports, feeBearer: bearer, ...applied, reason: "Full refund." };
  }
  if (now <= event.partialRefundUntil) {
    const policyLamports = Math.floor((ticket.facePaidLamports * event.partialRefundBps) / 10000);
    const bearer = event.feeBearer || "buyer";
    const applied = applyCardFee(event, ticket, policyLamports, bearer);
    return { eligible: true, bps: event.partialRefundBps, policyLamports, feeBearer: bearer, ...applied, reason: "Partial refund." };
  }
  return { eligible: false, bps: 0, amountLamports: 0, reason: "No refunds now. Resale or transfer instead, if the artist allows it." };
}

function connectedAccount() {
  const id = process.env.STRIPE_CONNECTED_ACCOUNT || "";
  return id.startsWith("acct_") ? id : "";
}

function payoutHoldUntil(event) {
  return Math.max(event.endsAt, event.partialRefundUntil);
}

async function stripeForm(path, params) {
  const key = process.env.STRIPE_SECRET_KEY;
  const res = await fetch(`https://api.stripe.com/v1/${path}`, {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error?.message || "Stripe request failed.");
  return json;
}

function offerSeat(state, eventId, seatId) {
  const next = state.waitlist.find((entry) => entry.eventId === eventId && entry.status === "waiting");
  if (!next) return;
  next.status = "offered";
  next.offeredSeatId = seatId;
  next.offerExpiresAt = Date.now() + 15 * 60_000;
}

async function stripeDestinationCharge(event, chargeLamports) {
  const cents = Math.max(1, lamportsToCents(chargeLamports));
  const holdUntil = payoutHoldUntil(event);
  const account = connectedAccount();
  if (stripeMode() !== "test" || !account) {
    console.log(`[dry-run] connect destination charge cents=${cents} destination=${account || "unset"} payout_hold_until=${new Date(holdUntil).toISOString()} reverse_transfer=true`);
    return { mode: "dry-run", paymentIntent: null, cents, holdUntil, connectedAccount: account || null };
  }
  await stripeForm(`accounts/${account}`, {
    "settings[payouts][schedule][interval]": "manual",
  });
  const intent = await stripeForm("payment_intents", {
    amount: String(cents),
    currency: "usd",
    "payment_method_types[]": "card",
    payment_method: "pm_card_visa",
    confirm: "true",
    "transfer_data[destination]": account,
    on_behalf_of: account,
    "metadata[event]": event.id,
    "metadata[payout_hold_until]": String(holdUntil),
  });
  return { mode: "stripe-test", paymentIntent: intent.id, cents, holdUntil, connectedAccount: account };
}

async function stripeSplitTransfers(event, faceLamports) {
  const shares = splitFace(faceLamports, event);
  const venueAccount = process.env.STRIPE_VENUE_ACCOUNT || "";
  const promoterAccount = process.env.STRIPE_PROMOTER_ACCOUNT || "";
  const venueReady = venueAccount.startsWith("acct_");
  const promoterReady = promoterAccount.startsWith("acct_");
  if (stripeMode() !== "test" || !venueReady || !promoterReady) {
    console.log(`[dry-run] connect split event=${event.id} artist=${shares.artistShare} venue=${shares.venueShare} promoter=${shares.promoterShare} venue_account=${venueReady ? venueAccount : "unset"} promoter_account=${promoterReady ? promoterAccount : "unset"}`);
    return { mode: "dry-run", ...shares };
  }
  const venueCents = lamportsToCents(shares.venueShare);
  const promoterCents = lamportsToCents(shares.promoterShare);
  if (venueCents > 0) {
    await stripeForm("transfers", {
      amount: String(venueCents),
      currency: "usd",
      destination: venueAccount,
      "metadata[event]": event.id,
      "metadata[share]": "venue",
    });
  }
  if (promoterCents > 0) {
    await stripeForm("transfers", {
      amount: String(promoterCents),
      currency: "usd",
      destination: promoterAccount,
      "metadata[event]": event.id,
      "metadata[share]": "promoter",
    });
  }
  return { mode: "stripe-test", ...shares };
}

async function stripeRefund(ticket, amountLamports) {
  const card = ticket.payment === "card" || ticket.payment === "draw";
  if (!card || stripeMode() !== "test" || !ticket.stripePaymentIntent || !ticket.stripeAmountCents) {
    console.log(`[dry-run] refund ticket=${ticket.id} amount_lamports=${amountLamports} reverse_transfer=true payer=${ticket.payerEmail || ticket.payer}`);
    return { mode: "dry-run" };
  }
  if (amountLamports <= 0) return { mode: "stripe-test", id: null };
  const chargeLamports = ticket.chargeLamports || ticket.facePaidLamports + (ticket.protocolFeeLamports || 0);
  const cents = Math.max(1, Math.round((ticket.stripeAmountCents * amountLamports) / chargeLamports));
  const json = await stripeForm("refunds", {
    payment_intent: ticket.stripePaymentIntent,
    amount: String(Math.min(cents, ticket.stripeAmountCents)),
    reverse_transfer: "true",
  });
  return { mode: "stripe-test", id: json.id };
}

function feeNote(ticket, quote) {
  if (ticket.payment !== "card" && ticket.payment !== "draw") return "SOL returns from the event escrow to the original payer.";
  const feeUsd = lamportsToUsd(quote.processingFeeLamports || 0).toFixed(2);
  const amountUsd = lamportsToUsd(quote.amountLamports).toFixed(2);
  if (quote.feeBearer === "buyer") return `The fan covered the $${feeUsd} processing fee. The refund is $${amountUsd}.`;
  return "The artist covered the card processing fee.";
}

async function returnTicket(state, ticketId, holder) {
  hydrate(state);
  const ticket = state.tickets.find((item) => item.id === ticketId);
  if (!ticket) throw new Error("No such ticket.");
  if (ticket.owner !== holder) throw new Error("Only the current holder can return this ticket.");
  const event = state.events.find((item) => item.id === ticket.eventId);
  const quote = refundQuote(event, ticket);
  if (!quote.eligible) throw new Error(quote.reason);
  if (ticket.payment === "card" || ticket.payment === "draw") await stripeRefund(ticket, quote.amountLamports);
  ticket.status = "void";
  ticket.listPriceLamports = 0;
  ticket.refundStatus = quote.bps === 10000 ? "paid" : "partial";
  ticket.refundLamports = quote.amountLamports;
  event.soldSeatIds = event.soldSeatIds.filter((id) => id !== ticket.seatId);
  revokePending(state, ticket.id);
  if (!event.cancelled) offerSeat(state, event.id, ticket.seatId);
  const record = {
    id: uid("rfnd"),
    ticketId: ticket.id,
    eventId: event.id,
    holder,
    payer: ticket.payer,
    payerEmail: ticket.payerEmail,
    amountLamports: quote.amountLamports,
    bps: quote.bps,
    method: ticket.payment,
    status: "paid",
    note: `Refund goes to the original payer, ${ticket.payerEmail || ticket.payer}. ${feeNote(ticket, quote)}`,
    at: Date.now(),
  };
  state.refunds.push(record);
  return record;
}

function revokePending(state, ticketId) {
  state.claims ??= [];
  for (const claim of state.claims) {
    if (claim.ticketId === ticketId && claim.status === "pending") claim.status = "revoked";
  }
}

function buyMany(state, body) {
  const seatIds = Array.isArray(body.seatIds) && body.seatIds.length ? body.seatIds : body.seatId ? [body.seatId] : [];
  if (!seatIds.length) throw new Error("Pick at least one seat.");
  const unique = [...new Set(seatIds)];
  if (unique.length !== seatIds.length) throw new Error("That seat is already in this checkout.");
  const event = state.events.find((e) => e.id === body.eventId);
  if (!event) throw new Error("No such event.");
  const held = state.tickets.filter((t) => t.eventId === event.id && t.owner === body.owner && t.status !== "void" && (t.kind === "seat" || t.kind === "ga")).length;
  const counting = unique.filter((id) => {
    const venue = state.venues.find((item) => item.id === event.venueId);
    const seat = event.seats.find((s) => s.id === id) || (venue ? findSeat(venue, id) : null);
    return seat && (seat.kind === "seat" || seat.kind === "ga");
  }).length;
  if (held + counting > event.maxPerWallet) throw new Error(`This wallet can hold ${event.maxPerWallet} seats for this show.`);
  for (const seatId of unique) {
    if (event.soldSeatIds.includes(seatId)) throw new Error("That seat is taken.");
  }
  return unique.map((seatId) => buySeat(state, { ...body, seatId }));
}

function createClaim(state, body) {
  state.claims ??= [];
  const ticket = state.tickets.find((t) => t.id === body.ticketId);
  if (!ticket) throw new Error("No such ticket.");
  const event = state.events.find((e) => e.id === ticket.eventId);
  if (ticket.owner !== body.owner) throw new Error("You do not hold this ticket.");
  const email = String(body.friendEmail || "").trim().toLowerCase();
  if (!email.includes("@")) throw new Error("A friend claim needs an email.");
  const blocked = transferBlock(event, ticket);
  if (blocked) throw new Error(blocked);
  const existing = state.claims.find((claim) => claim.ticketId === ticket.id && claim.status === "pending");
  if (existing) {
    existing.friendEmail = email;
    existing.token = uid("claim") + randomBytes(8).toString("hex");
    existing.createdAt = Date.now();
    return existing;
  }
  const claim = {
    id: uid("clm"),
    token: uid("claim") + randomBytes(8).toString("hex"),
    ticketId: ticket.id,
    eventId: ticket.eventId,
    fromOwner: body.owner,
    friendEmail: email,
    createdAt: Date.now(),
    status: "pending",
    claimedBy: null,
  };
  state.claims.push(claim);
  return claim;
}

function claimTicket(state, body) {
  state.claims ??= [];
  const claim = state.claims.find((item) => item.token === body.token && item.status === "pending");
  if (!claim) throw new Error("That claim link is closed or already used.");
  const email = String(body.friendEmail || "").trim().toLowerCase();
  if (claim.friendEmail !== email) throw new Error("This claim was sent to a different email.");
  const ticket = state.tickets.find((t) => t.id === claim.ticketId);
  if (!ticket || ticket.owner !== claim.fromOwner) throw new Error("The buyer no longer holds this ticket.");
  if (ticket.owner === body.newOwner) throw new Error("This ticket is already in that wallet.");
  const event = state.events.find((e) => e.id === ticket.eventId);
  const blocked = transferBlock(event, ticket);
  if (blocked) throw new Error(blocked);
  const hash = identityHash(email);
  const counts = ticket.kind === "seat" || ticket.kind === "ga";
  const walletCount = state.tickets.filter((t) => t.eventId === event.id && t.owner === body.newOwner && t.status !== "void" && (t.kind === "seat" || t.kind === "ga")).length;
  const idCount = state.tickets.filter((t) => t.eventId === event.id && t.identityHash === hash && t.status !== "void" && (t.kind === "seat" || t.kind === "ga")).length;
  if (counts && walletCount >= event.maxPerWallet) throw new Error("This wallet already has its share.");
  if (counts && idCount >= event.maxPerIdentity) throw new Error("This identity already has its share.");
  ticket.owner = body.newOwner;
  ticket.ownerLabel = body.newLabel || email;
  ticket.identityHash = hash;
  ticket.status = "active";
  ticket.listPriceLamports = 0;
  ticket.enteredBy = null;
  ticket.reentryCount = 0;
  claim.status = "claimed";
  claim.claimedBy = body.newOwner;
  return ticket;
}

function loadLedger() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(LEDGER_PATH)) {
    const seeded = hydrate(seedState());
    fs.writeFileSync(LEDGER_PATH, JSON.stringify(seeded, null, 2));
    return seeded;
  }
  return hydrate(JSON.parse(fs.readFileSync(LEDGER_PATH, "utf8")));
}

function graceMs(kind) {
  if (kind === "cancel") return Number(process.env.CANCEL_GRACE_MS ?? 15 * 60_000);
  return Number(process.env.SWEEP_GRACE_MS ?? 60_000);
}

function logAudit(state, entry) {
  state.audit ??= [];
  state.audit.push({ id: uid("aud"), at: Date.now(), ...entry });
}

async function scheduleSweep(state, body) {
  hydrate(state);
  const event = body.eventId ? state.events.find((item) => item.id === body.eventId) : null;
  const venue = body.venueId ? state.venues.find((item) => item.id === body.venueId) : null;
  const expected = event?.title || body.payload?.name || venue?.name;
  if (!expected || String(body.confirmName || "").trim() !== expected) throw new Error(`Type ${expected || "the name"} to confirm.`);
  const pending = {
    id: uid("swp"),
    kind: body.kind,
    eventId: body.eventId,
    venueId: body.venueId,
    executeAt: Date.now() + graceMs(body.kind),
    summary: body.summary || body.kind,
    actor: body.actor || "desk",
    payload: body.payload,
    status: "pending",
  };
  state.pendingSweeps.push(pending);
  if (body.kind === "cancel" && event) {
    if (event.escrowClaimed) throw new Error("The artist already claimed the escrow. A cancellation refund needs that vault.");
    event.cancelPendingUntil = pending.executeAt;
  }
  logAudit(state, { actor: pending.actor, action: pending.kind, eventId: pending.eventId, venueId: pending.venueId, summary: pending.summary, status: "pending" });
  if (pending.executeAt <= Date.now()) await executeSweep(state, pending);
  return pending;
}

async function executeDueSweeps(state) {
  for (const pending of state.pendingSweeps || []) {
    if (pending.status === "pending" && pending.executeAt <= Date.now()) await executeSweep(state, pending);
  }
}

async function executeSweep(state, pending) {
  if (pending.kind === "cancel") {
    const event = state.events.find((item) => item.id === pending.eventId);
    if (!event) throw new Error("No such event.");
    if (event.escrowClaimed) throw new Error("The artist already claimed the escrow. A cancellation refund needs that vault.");
    const emails = new Set(
      state.tickets
        .filter((item) => item.eventId === event.id && item.status !== "void")
        .map((item) => item.payerEmail || item.ownerLabel),
    );
    event.cancelled = true;
    event.cancelPendingUntil = undefined;
    for (const ticket of state.tickets.filter((item) => item.eventId === event.id && item.status !== "void")) {
      await returnTicket(state, ticket.id, ticket.owner);
    }
    state.notices ??= [];
    for (const email of emails) {
      state.notices.push({
        id: uid("mail"),
        eventId: event.id,
        email,
        subject: `${event.title} was cancelled. Your refund is on the way.`,
        at: Date.now(),
      });
    }
  } else if (pending.kind === "import" && pending.payload) {
    state.venues = state.venues.filter((venue) => venue.id !== pending.payload.id).concat(pending.payload);
  } else if (pending.kind === "delete-venue") {
    const used = state.events.some((event) => event.venueId === pending.venueId && event.soldSeatIds.length > 0);
    if (used) throw new Error("That room already has sold seats. The map stays.");
    state.venues = state.venues.filter((venue) => venue.id !== pending.venueId);
  } else if (pending.kind === "freeze") {
    const event = state.events.find((item) => item.id === pending.eventId);
    if (event) {
      event.transfersFrozen = true;
      event.resaleMode = "locked";
    }
  } else if (pending.kind === "payout") {
    const event = state.events.find((item) => item.id === pending.eventId);
    if (!event) throw new Error("No such event.");
    if (Date.now() < Math.max(event.endsAt, event.partialRefundUntil)) throw new Error("Payouts stay held until after the show or the refund deadline.");
    event.payoutReleased = true;
    event.escrowClaimed = true;
    const liveFace = state.tickets
      .filter((ticket) => ticket.eventId === event.id && ticket.status !== "void")
      .reduce((sum, ticket) => sum + ticket.facePaidLamports, 0);
    await stripeSplitTransfers(event, liveFace);
  }
  pending.status = "done";
  logAudit(state, { actor: pending.actor, action: pending.kind, eventId: pending.eventId, venueId: pending.venueId, summary: pending.summary, status: "done" });
}

function transferBlock(event, ticket, now = Date.now()) {
  if (ticket.kind === "backstage") return "Backstage passes stay put.";
  if (event.transfersFrozen || event.resaleMode === "locked") return "The artist locked transfers.";
  if (ticket.status === "void") return "This ticket cannot move.";
  const released = event.transfersUnlocked || now >= event.endsAt + event.graceMs;
  if (!released) {
    if (ticket.status === "in_venue" || ticket.status === "out_on_pass") return "This ticket is inside or out on a pass. It cannot move yet.";
    if (ticket.status !== "active" && ticket.status !== "listed") return "This ticket cannot move.";
    if (event.doorLockMs > 0 && now >= event.doorsAt - event.doorLockMs) return "Transfers are closed for the door window.";
    if (now < event.transferOpensAt || now > event.transferClosesAt) return "Transfers are outside the window.";
  } else if (!["active", "listed", "in_venue", "out_on_pass"].includes(ticket.status)) {
    return "This ticket cannot move.";
  }
  return null;
}

function saveLedger(state) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(LEDGER_PATH, JSON.stringify(state, null, 2));
}

function uid(prefix) {
  return `${prefix}_${randomBytes(4).toString("hex")}`;
}

function identityHash(emailOrOwner) {
  return createHash("sha256").update(String(emailOrOwner || "").trim().toLowerCase()).digest("hex");
}

function resaleCap(event, face) {
  if (event.resaleMode === "open") return Number.MAX_SAFE_INTEGER;
  if (event.resaleMode === "face") return face;
  if (event.resaleMode === "locked") return 0;
  return Math.floor((face * event.resaleCapBps) / 10000);
}

const hits = new Map();
function rateLimit(ip) {
  const now = Date.now();
  const windowMs = 60_000;
  const rec = hits.get(ip) || { n: 0, t: now };
  if (now - rec.t > windowMs) {
    rec.n = 0;
    rec.t = now;
  }
  rec.n += 1;
  hits.set(ip, rec);
  const limit = Number(process.env.RATE_LIMIT || 240);
  return rec.n <= limit;
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function send(res, status, body) {
  const json = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json",
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "content-type",
    "access-control-allow-methods": "GET,POST,OPTIONS",
  });
  res.end(json);
}

function programId() {
  try {
    const toml = fs.readFileSync(path.join(ROOT, "Anchor.toml"), "utf8");
    const match = toml.match(/ticketserf\s*=\s*"([^"]+)"/);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

async function chainAlive() {
  const rpc = process.env.SOLANA_RPC_URL || "http://127.0.0.1:8899";
  try {
    const res = await fetch(rpc, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getHealth" }),
    });
    const body = await res.json();
    return body.result === "ok";
  } catch {
    return false;
  }
}

function buySeat(state, body) {
  const event = state.events.find((e) => e.id === body.eventId);
  if (!event) throw new Error("No such event.");
  if (event.cancelled) throw new Error("This event was cancelled.");
  if (event.saleStatus === "draft") throw new Error("This show is still a draft.");
  if (event.saleMode === "draw" && body.payment !== "draw" && body.payment !== "comp") {
    throw new Error("This one is a drawing. Enter the draw; do not race the page.");
  }
  const venue = state.venues.find((item) => item.id === event.venueId);
  const seat = event.seats.find((s) => s.id === body.seatId) || (venue ? findSeat(venue, body.seatId) : null);
  if (!seat) throw new Error("That seat is not on the map.");
  if (event.soldSeatIds.includes(seat.id)) throw new Error("That seat is taken.");
  hydrate(state);
  const offer = state.waitlist.find((entry) => entry.eventId === event.id && entry.status === "offered" && entry.offeredSeatId === seat.id);
  if (offer && offer.owner !== body.owner) throw new Error("That seat is held for the waitlist.");
  const hash = identityHash(body.email || body.owner);
  const countsTowardLimit = seat.kind === "seat" || seat.kind === "ga";
  const walletCount = state.tickets.filter((t) => t.eventId === event.id && t.owner === body.owner && t.status !== "void" && (t.kind === "seat" || t.kind === "ga")).length;
  const idCount = state.tickets.filter((t) => t.eventId === event.id && t.identityHash === hash && t.status !== "void" && (t.kind === "seat" || t.kind === "ga")).length;
  if (countsTowardLimit && walletCount >= event.maxPerWallet) throw new Error("This wallet already has its share.");
  if (countsTowardLimit && idCount >= event.maxPerIdentity) throw new Error("This identity already has its share.");

  const face = faceForSeat(event, seat);
  const ticket = {
    id: uid("tix"),
    eventId: event.id,
    seatId: seat.id,
    seatLabel: seat.label,
    kind: seat.kind,
    owner: body.owner,
    ownerLabel: body.ownerLabel || body.owner,
    status: "active",
    facePaidLamports: face,
    listPriceLamports: 0,
    identityHash: hash,
    punchedAt: null,
    punchGate: null,
    enteredBy: null,
    reentryCount: 0,
    mintedAt: Date.now(),
    compressedLeaf: state.tickets.filter((item) => item.eventId === event.id).length,
    mintMode: "bubblegum-dry-run",
    payment: body.payment || "card",
    payer: body.owner,
    payerEmail: body.email || body.owner,
    refundStatus: "none",
    refundLamports: 0,
    stripePaymentIntent: body.charges?.[seat.id]?.paymentIntent || null,
    stripeAmountCents: body.charges?.[seat.id]?.cents || null,
    stripeConnectedAccount: body.charges?.[seat.id]?.connectedAccount || null,
    payoutHoldUntil: body.charges?.[seat.id]?.holdUntil || null,
    protocolFeeLamports: event.protocolFeeLamports,
    chargeLamports: face + event.protocolFeeLamports,
  };
  const waiting = state.waitlist.find((entry) => entry.eventId === event.id && entry.owner === body.owner && entry.status === "offered" && entry.offeredSeatId === seat.id);
  if (waiting) waiting.status = "fulfilled";
  event.soldSeatIds.push(seat.id);
  state.tickets.push(ticket);
  const method = body.payment === "sol" ? "sol" : stripeMode() === "test" ? "card" : "dry-run";
  if (method === "dry-run") {
    console.log(`[dry-run] card checkout for ${ticket.id} amount_lamports=${face + event.protocolFeeLamports}`);
  }
  const shares = splitFace(face, event);
  console.log(`[dry-run] bubblegum mint at purchase ticket=${ticket.id} leaf=${ticket.compressedLeaf} tree=unset`);
  console.log(`[dry-run] split artist=${shares.artistShare} venue=${shares.venueShare} promoter=${shares.promoterShare}`);
  state.sales.push({
    id: uid("sale"),
    eventId: event.id,
    ticketId: ticket.id,
    buyer: body.owner,
    amountLamports: face + event.protocolFeeLamports,
    method,
    artistLamports: shares.artistShare,
    venueLamports: shares.venueShare,
    promoterLamports: shares.promoterShare,
    at: Date.now(),
  });
  return ticket;
}

assertNotMainnet();
let ledger = loadLedger();

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === "OPTIONS") return send(res, 204, {});
    const ip = req.socket.remoteAddress || "unknown";
    if (!rateLimit(ip)) return send(res, 429, { error: "Slow down. The serf has one pair of hands." });

    const url = new URL(req.url || "/", `http://${req.headers.host}`);
    ledger = loadLedger();
    await executeDueSweeps(ledger);

    if (req.method === "GET" && url.pathname === "/api/health") {
      const alive = await chainAlive();
      return send(res, 200, {
        ok: true,
        mode: "mirror",
        rpc: alive ? "up" : "down",
        cluster: process.env.SOLANA_CLUSTER || "localnet",
        programId: programId(),
        stripe: stripeMode(),
        connect: stripeMode() === "test" && connectedAccount() ? "configured" : "dry-run",
      });
    }

    if (req.method === "GET" && url.pathname === "/api/state") {
      saveLedger(ledger);
      return send(res, 200, ledger);
    }

    if (req.method === "POST" && url.pathname === "/api/sweeps/schedule") {
      const body = await readBody(req);
      const pending = await scheduleSweep(ledger, body);
      saveLedger(ledger);
      return send(res, 200, { pending, state: ledger });
    }

    if (req.method === "POST" && url.pathname === "/api/sweeps/undo") {
      const body = await readBody(req);
      const pending = (ledger.pendingSweeps || []).find((item) => item.id === body.sweepId);
      if (!pending || pending.status !== "pending") throw new Error("There is nothing left to undo.");
      if (Date.now() >= pending.executeAt) throw new Error("The grace window has closed.");
      pending.status = "undone";
      if (pending.kind === "cancel") {
        const event = ledger.events.find((item) => item.id === pending.eventId);
        if (event) event.cancelPendingUntil = undefined;
      }
      logAudit(ledger, { actor: body.actor || "desk", action: `undo-${pending.kind}`, eventId: pending.eventId, venueId: pending.venueId, summary: `Undid: ${pending.summary}`, status: "undone" });
      saveLedger(ledger);
      return send(res, 200, { state: ledger });
    }

    if (req.method === "POST" && url.pathname === "/api/reset") {
      ledger = hydrate(seedState());
      saveLedger(ledger);
      return send(res, 200, { state: ledger });
    }

    if (req.method === "POST" && url.pathname === "/api/buy") {
      const body = await readBody(req);
      ledger = loadLedger();
      if (body.payment === "card" || !body.payment) {
        const preview = structuredClone(ledger);
        buyMany(preview, { ...body, charges: {} });
        const event = ledger.events.find((item) => item.id === body.eventId);
        if (!event) throw new Error("No such event.");
        const seatIds = Array.isArray(body.seatIds) && body.seatIds.length ? body.seatIds : body.seatId ? [body.seatId] : [];
        body.charges = {};
        for (const seatId of seatIds) {
          const venue = ledger.venues.find((item) => item.id === event.venueId);
          const seat = event.seats.find((item) => item.id === seatId) || (venue ? findSeat(venue, seatId) : null);
          body.charges[seatId] = await stripeDestinationCharge(event, faceForSeat(event, seat) + event.protocolFeeLamports);
        }
      }
      const tickets = buyMany(ledger, body);
      const event = ledger.events.find((item) => item.id === body.eventId);
      if (event) {
        for (const ticket of tickets) await stripeSplitTransfers(event, ticket.facePaidLamports);
      }
      saveLedger(ledger);
      return send(res, 200, { ticket: tickets[0], tickets, state: ledger });
    }

    if (req.method === "POST" && url.pathname === "/api/claim/create") {
      const body = await readBody(req);
      ledger = loadLedger();
      const claim = createClaim(ledger, body);
      saveLedger(ledger);
      return send(res, 200, { claim, state: ledger });
    }

    if (req.method === "POST" && url.pathname === "/api/claim/revoke") {
      const body = await readBody(req);
      ledger = loadLedger();
      const ticket = ledger.tickets.find((t) => t.id === body.ticketId);
      if (!ticket || ticket.owner !== body.owner) throw new Error("You do not hold this ticket.");
      const claim = (ledger.claims || []).find((item) => item.ticketId === body.ticketId && item.status === "pending");
      if (!claim) throw new Error("There is no open claim to take back.");
      claim.status = "revoked";
      saveLedger(ledger);
      return send(res, 200, { state: ledger });
    }

    if (req.method === "POST" && url.pathname === "/api/return") {
      const body = await readBody(req);
      ledger = loadLedger();
      const refund = await returnTicket(ledger, body.ticketId, body.holder);
      saveLedger(ledger);
      return send(res, 200, { refund, state: ledger });
    }

    if (req.method === "POST" && url.pathname === "/api/waitlist") {
      const body = await readBody(req);
      ledger = loadLedger();
      hydrate(ledger);
      const event = ledger.events.find((item) => item.id === body.eventId);
      if (!event) throw new Error("No such event.");
      const venue = ledger.venues.find((item) => item.id === event.venueId);
      const capacity = event.seats.length || (venue ? capacityOf(venue) : 0);
      const open = capacity > event.soldSeatIds.length;
      if (open) throw new Error("Seats are still open. The waitlist is for a sold-out show.");
      let entry = ledger.waitlist.find((item) => item.eventId === body.eventId && item.owner === body.owner && (item.status === "waiting" || item.status === "offered"));
      if (!entry) {
        entry = {
          id: uid("wait"),
          eventId: body.eventId,
          owner: body.owner,
          email: String(body.email || "").trim().toLowerCase(),
          joinedAt: Date.now(),
          status: "waiting",
          offeredSeatId: null,
          offerExpiresAt: 0,
        };
        ledger.waitlist.push(entry);
      }
      saveLedger(ledger);
      return send(res, 200, { entry, state: ledger });
    }

    if (req.method === "POST" && url.pathname === "/api/events/cancel") {
      const body = await readBody(req);
      ledger = loadLedger();
      const event = ledger.events.find((item) => item.id === body.eventId);
      if (!event) throw new Error("No such event.");
      if (event.escrowClaimed) throw new Error("The artist already claimed the escrow. A cancellation refund needs that vault.");
      event.cancelled = true;
      for (const ticket of ledger.tickets.filter((item) => item.eventId === event.id && item.status !== "void")) {
        await returnTicket(ledger, ticket.id, ticket.owner);
      }
      saveLedger(ledger);
      return send(res, 200, { state: ledger });
    }

    if (req.method === "POST" && url.pathname === "/api/escrow/claim") {
      const body = await readBody(req);
      ledger = loadLedger();
      hydrate(ledger);
      const event = ledger.events.find((item) => item.id === body.eventId);
      if (!event) throw new Error("No such event.");
      if (event.cancelled) throw new Error("A cancelled show keeps the escrow for refunds.");
      if (Date.now() <= event.partialRefundUntil) throw new Error("The escrow stays locked until the refund deadline.");
      event.escrowClaimed = true;
      saveLedger(ledger);
      return send(res, 200, { state: ledger });
    }

    if (req.method === "POST" && url.pathname === "/api/claim") {
      const body = await readBody(req);
      ledger = loadLedger();
      const ticket = claimTicket(ledger, body);
      saveLedger(ledger);
      return send(res, 200, { ticket, state: ledger });
    }

    if (req.method === "POST" && url.pathname === "/api/draw/enter") {
      const body = await readBody(req);
      ledger = loadLedger();
      const event = ledger.events.find((e) => e.id === body.eventId);
      if (!event) throw new Error("No such event.");
      if (event.saleMode !== "draw") throw new Error("This event is not a drawing.");
      if (!event.drawEntries.includes(body.owner)) event.drawEntries.push(body.owner);
      saveLedger(ledger);
      return send(res, 200, { state: ledger });
    }

    if (req.method === "POST" && url.pathname === "/api/transfer") {
      const body = await readBody(req);
      ledger = loadLedger();
      const ticket = ledger.tickets.find((t) => t.id === body.ticketId);
      if (!ticket) throw new Error("No such ticket.");
      const event = ledger.events.find((e) => e.id === ticket.eventId);
      const now = Date.now();
      if (ticket.owner !== body.owner) throw new Error("You do not hold this ticket.");
      const blocked = transferBlock(event, ticket, now);
      if (blocked) throw new Error(blocked);
      revokePending(ledger, ticket.id);
      ticket.owner = body.newOwner;
      ticket.ownerLabel = body.newLabel || body.newOwner;
      ticket.status = "active";
      ticket.listPriceLamports = 0;
      ticket.enteredBy = null;
      ticket.reentryCount = 0;
      saveLedger(ledger);
      return send(res, 200, { state: ledger });
    }

    if (req.method === "POST" && url.pathname === "/api/list") {
      const body = await readBody(req);
      ledger = loadLedger();
      const ticket = ledger.tickets.find((t) => t.id === body.ticketId);
      if (!ticket) throw new Error("No such ticket.");
      const event = ledger.events.find((e) => e.id === ticket.eventId);
      if (ticket.owner !== body.owner) throw new Error("You do not hold this ticket.");
      if (ticket.status !== "active") throw new Error("Only an active ticket can be listed.");
      const blocked = transferBlock(event, ticket);
      if (blocked) throw new Error(blocked);
      if (Number(body.price) > resaleCap(event, ticket.facePaidLamports)) throw new Error("That price is above the artist's cap.");
      revokePending(ledger, ticket.id);
      ticket.status = "listed";
      ticket.listPriceLamports = Number(body.price);
      saveLedger(ledger);
      return send(res, 200, { state: ledger });
    }

    if (req.method === "POST" && url.pathname === "/api/punch") {
      const body = await readBody(req);
      ledger = loadLedger();
      const ticket = ledger.tickets.find((t) => t.id === body.ticketId);
      const event = ledger.events.find((e) => e.id === body.eventId);
      if (!ticket || !event) return send(res, 400, { error: "Unknown ticket." });
      if (!event.gateStaff.includes(body.gate) && body.gate !== "gate-demo") {
        return send(res, 403, { error: "This gate is not on the door list." });
      }
      if (body.owner && ticket.owner !== body.owner) {
        return send(res, 409, { error: "Holder does not match the ledger.", state: ledger });
      }
      if (ticket.status === "void") return send(res, 400, { error: "This ticket was refunded.", state: ledger });
      const action = body.action === "exit" ? "exit" : "enter";
      if (action === "exit") {
        if (ticket.status !== "in_venue") return send(res, 409, { error: "Only a ticket that is inside can take a pass-out.", state: ledger });
        ticket.status = "out_on_pass";
        ticket.punchGate = body.gate;
        ledger.punches.push({ ticketId: ticket.id, eventId: event.id, gate: body.gate, at: Date.now(), synced: true, result: "admitted", reason: "Out on pass" });
        saveLedger(ledger);
        return send(res, 200, { state: ledger, result: "admitted", reason: "Out on pass." });
      }
      if (ticket.status === "in_venue") {
        ledger.punches.push({ ticketId: ticket.id, eventId: event.id, gate: body.gate, at: Date.now(), synced: true, result: "rejected", reason: "Already inside." });
        saveLedger(ledger);
        return send(res, 409, { error: "Already inside. No pass-back.", state: ledger });
      }
      if (ticket.status === "out_on_pass") {
        if (ticket.enteredBy !== ticket.owner) return send(res, 409, { error: "Re-entry is only for the wallet that walked in.", state: ledger });
        if (event.reentryMode === "off") return send(res, 409, { error: "Re-entry is closed.", state: ledger });
        if (event.reentryCutoff && Date.now() > event.reentryCutoff) return send(res, 409, { error: "Re-entry closed at the cutoff.", state: ledger });
        if (event.reentryMode === "capped" && ticket.reentryCount >= event.reentryMax) {
          return send(res, 409, { error: "This ticket has used its re-entries.", state: ledger });
        }
        ticket.reentryCount += 1;
        ticket.status = "in_venue";
        ticket.punchGate = body.gate;
        ledger.punches.push({ ticketId: ticket.id, eventId: event.id, gate: body.gate, at: Date.now(), synced: true, result: "admitted", reason: "Re-entered" });
        saveLedger(ledger);
        return send(res, 200, { state: ledger, result: "admitted", reason: "Re-entered. Welcome back." });
      }
      if (ticket.status !== "active" && ticket.status !== "listed") {
        return send(res, 409, { error: "This ticket cannot enter.", state: ledger });
      }
      ticket.status = "in_venue";
      ticket.punchedAt = Date.now();
      ticket.punchGate = body.gate;
      ticket.enteredBy = ticket.owner;
      ticket.listPriceLamports = 0;
      ledger.punches.push({ ticketId: ticket.id, eventId: event.id, gate: body.gate, at: Date.now(), synced: true, result: "admitted" });
      saveLedger(ledger);
      return send(res, 200, { state: ledger, result: "admitted", reason: "Admitted. Welcome in." });
    }

    if (req.method === "POST" && url.pathname === "/api/events") {
      const body = await readBody(req);
      ledger = loadLedger();
      ledger.events.push(body);
      saveLedger(ledger);
      return send(res, 200, { state: ledger });
    }

    if (req.method === "POST" && url.pathname === "/api/events/rules") {
      const body = await readBody(req);
      ledger = loadLedger();
      const event = ledger.events.find((e) => e.id === body.id);
      if (!event) throw new Error("No such event.");
      Object.assign(event, body.patch || {});
      saveLedger(ledger);
      return send(res, 200, { state: ledger });
    }

    if (req.method === "POST" && url.pathname === "/api/pass") {
      const body = await readBody(req);
      ledger = loadLedger();
      const event = ledger.events.find((e) => e.id === body.eventId);
      if (!event) throw new Error("No such event.");
      const seatId = `PASS-${ledger.tickets.length + 1}`;
      event.seats.push({ id: seatId, section: "PASS", row: "X", number: "1", label: seatId, kind: "backstage", priceLamports: 0 });
      const ticket = buySeat(ledger, { ...body, seatId, ownerLabel: body.owner, email: body.owner, payment: "comp" });
      saveLedger(ledger);
      return send(res, 200, { ticket, state: ledger });
    }

    if (req.method === "POST" && url.pathname === "/api/airdrop") {
      const body = await readBody(req);
      ledger = loadLedger();
      const held = ledger.tickets.filter((t) => {
        const event = ledger.events.find((e) => e.id === t.eventId);
        return event?.artistId === body.artistId && t.owner === body.owner && t.status !== "void";
      });
      if (held.length < 2) throw new Error("Loyalty airdrops wait until this wallet holds two tickets from the same artist.");
      const event = ledger.events.find((e) => e.artistId === body.artistId);
      const seatId = `UP-${ledger.tickets.length + 1}`;
      event.seats.push({ id: seatId, section: "UP", row: "X", number: "1", label: seatId, kind: "upgrade", priceLamports: 0 });
      const ticket = buySeat(ledger, { eventId: event.id, seatId, owner: body.owner, ownerLabel: body.owner, email: body.owner, payment: "comp" });
      saveLedger(ledger);
      return send(res, 200, { ticket, state: ledger });
    }

    if (req.method === "POST" && url.pathname === "/api/venues") {
      const body = await readBody(req);
      ledger = loadLedger();
      ledger.venues = ledger.venues.filter((v) => v.id !== body.id).concat(body);
      saveLedger(ledger);
      return send(res, 200, { state: ledger });
    }

    if (req.method === "POST" && url.pathname === "/api/gate/assign") {
      const body = await readBody(req);
      ledger = loadLedger();
      const event = ledger.events.find((e) => e.id === body.eventId);
      if (!event) throw new Error("No such event.");
      if (!event.gateStaff.includes(body.staff)) event.gateStaff.push(body.staff);
      saveLedger(ledger);
      return send(res, 200, { state: ledger });
    }

    if (req.method === "POST" && url.pathname === "/api/stripe/webhook") {
      // Signature verification belongs here when STRIPE_WEBHOOK_SECRET is set.
      // The body is acknowledged and never logged with secrets.
      return send(res, 200, { received: true, mode: stripeMode() });
    }

    send(res, 404, { error: "The serf does not know that door." });
  } catch (err) {
    send(res, 400, { error: err instanceof Error ? err.message : "Request failed" });
  }
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`TicketSerf server on http://127.0.0.1:${PORT} stripe=${stripeMode()} cluster=${process.env.SOLANA_CLUSTER || "localnet"}`);
});
