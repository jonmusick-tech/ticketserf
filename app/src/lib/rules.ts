import type { ClaimRecord, EventRecord, GateLabel, LedgerState, RefundRecord, Seat, TicketRecord, VenueMap, WaitlistEntry } from "./types";
import { sha256Hex } from "./identity";
import { formatUsdFromLamports, seedState } from "./seed";
import { capacityOf, findSeat } from "../../../shared/maps.mjs";
import { faceForSeat } from "../../../shared/concerts.mjs";
import { splitFace } from "../../../shared/settlement.mjs";

function uid(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
}

function claimToken(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return `claim_${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

function revokePending(state: LedgerState, ticketId: string) {
  hydrateLedger(state);
  for (const claim of state.claims) {
    if (claim.ticketId === ticketId && claim.status === "pending") claim.status = "revoked";
  }
}

export function hydrateLedger(state: LedgerState): LedgerState {
  for (const event of state.events) {
    event.endsAt ??= event.startsAt + 3 * 3600_000;
    event.graceMs ??= 3600_000;
    event.doorLockMs ??= 30 * 60_000;
    event.reentryMode ??= "unlimited";
    event.reentryMax ??= 1;
    event.reentryCutoff ??= 0;
    event.transfersUnlocked ??= false;
    event.fullRefundUntil ??= event.startsAt - 2 * 24 * 3600_000;
    event.partialRefundUntil ??= event.startsAt - 12 * 3600_000;
    event.partialRefundBps ??= 5_000;
    // Ledgers saved before the fee decision have no cancelFeeBearer. Those events
    // pick up the new defaults once: the fan covers a voluntary return, and a
    // cancelled show refunds in full.
    if (event.cancelFeeBearer == null) {
      event.feeBearer = "buyer";
      event.cancelFeeBearer = "artist";
    }
    event.feeBearer ??= "buyer";
    event.cancelFeeBearer ??= "artist";
    event.escrowClaimed ??= false;
    event.artistBps ??= 8_000;
    event.venueBps ??= 1_500;
    event.promoterBps ??= 500;
    event.venueFlatLamports ??= 0;
    event.promoterFlatLamports ??= 0;
    event.saleStatus ??= "on-sale";
    if (event.mapId) {
      const venue = state.venues.find((item) => item.id === event.venueId);
      if (venue?.sections?.length) event.seats = [];
    }
  }
  const seeded = seedState();
  for (const venue of seeded.venues) {
    const index = state.venues.findIndex((item) => item.id === venue.id);
    if (index < 0) state.venues.push(venue);
    else if (venue.layoutVersion && state.venues[index].layoutVersion !== venue.layoutVersion) state.venues[index] = venue;
  }
  for (const event of seeded.events) {
    if (event.mapId && !state.events.some((item) => item.id === event.id)) state.events.push(event);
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
    if (ticket.enteredBy === undefined) {
      ticket.enteredBy = ticket.status === "in_venue" || ticket.status === "out_on_pass" ? ticket.owner : null;
    }
    ticket.payer ??= ticket.owner;
    ticket.payerEmail ??= ticket.ownerLabel;
    ticket.refundStatus ??= "none";
    ticket.refundLamports ??= 0;
  }
  expireWaitlistOffers(state);
  return state;
}

export interface RefundQuote {
  eligible: boolean;
  bps: number;
  amountLamports: number;
  policyLamports: number;
  processingFeeLamports: number;
  feeBearer: "artist" | "buyer";
  reason: string;
}

/** Demo card fee: 2.9% of the charge plus $0.30, in the same pretend dollars as the seat map. */
export function cardProcessingFeeLamports(chargeLamports: number): number {
  if (chargeLamports <= 0) return 0;
  const usd = (chargeLamports / 1_000_000_000) * 140;
  const feeUsd = Math.round((usd * 0.029 + 0.3) * 100) / 100;
  return Math.round((feeUsd / 140) * 1_000_000_000);
}

export function payoutHoldUntil(event: EventRecord): number {
  return Math.max(event.endsAt, event.partialRefundUntil);
}

function applyCardFee(
  event: EventRecord,
  ticket: TicketRecord,
  policyLamports: number,
  bearer: "artist" | "buyer",
): { amountLamports: number; processingFeeLamports: number } {
  const card = ticket.payment === "card" || ticket.payment === "draw";
  const processingFeeLamports = card ? cardProcessingFeeLamports(ticket.facePaidLamports + event.protocolFeeLamports) : 0;
  if (!card || bearer === "artist" || processingFeeLamports <= 0) {
    return { amountLamports: policyLamports, processingFeeLamports };
  }
  return { amountLamports: Math.max(0, policyLamports - processingFeeLamports), processingFeeLamports };
}

export function refundPolicyText(event: EventRecord): string {
  const full = new Date(event.fullRefundUntil).toLocaleString();
  const partial = new Date(event.partialRefundUntil).toLocaleString();
  const pct = Math.round(event.partialRefundBps / 100);
  const voluntary = event.feeBearer === "buyer"
    ? "On a voluntary return the fan covers the card processing fee."
    : "On a voluntary return the artist covers the card processing fee.";
  const cancelled = event.cancelFeeBearer === "buyer"
    ? "If the show is cancelled, the fan covers the processing fee."
    : "If the show is cancelled, the fan gets a full refund and the artist covers the processing fee.";
  return `Full refund until ${full}. ${pct}% back until ${partial}. After that, no refunds: resale or transfer instead. ${voluntary} ${cancelled}`;
}

export function refundQuote(event: EventRecord, ticket: TicketRecord, now = Date.now()): RefundQuote {
  const closed = (reason: string): RefundQuote => ({
    eligible: false,
    bps: 0,
    amountLamports: 0,
    policyLamports: 0,
    processingFeeLamports: 0,
    feeBearer: event.feeBearer,
    reason,
  });
  if (ticket.status === "void" || ticket.refundStatus === "paid" || ticket.refundStatus === "partial") {
    return closed("This ticket was already returned.");
  }
  if (event.cancelled) {
    const policyLamports = ticket.facePaidLamports + event.protocolFeeLamports;
    const applied = applyCardFee(event, ticket, policyLamports, event.cancelFeeBearer);
    const reason = event.cancelFeeBearer === "buyer"
      ? "The show was cancelled. The refund is the ticket price minus the processing fee."
      : "The show was cancelled. Full refund.";
    return { eligible: true, bps: 10_000, policyLamports, feeBearer: event.cancelFeeBearer, reason, ...applied };
  }
  if (ticket.status === "in_venue" || ticket.status === "out_on_pass" || ticket.status === "punched") {
    return closed("Returns stop once the ticket is inside or out on a pass.");
  }
  if (now >= event.endsAt) {
    return closed("Returns close when the show ends.");
  }
  if (now <= event.fullRefundUntil) {
    const policyLamports = ticket.facePaidLamports + event.protocolFeeLamports;
    const applied = applyCardFee(event, ticket, policyLamports, event.feeBearer);
    return { eligible: true, bps: 10_000, policyLamports, feeBearer: event.feeBearer, reason: "Full refund.", ...applied };
  }
  if (now <= event.partialRefundUntil) {
    const policyLamports = Math.floor((ticket.facePaidLamports * event.partialRefundBps) / 10_000);
    const applied = applyCardFee(event, ticket, policyLamports, event.feeBearer);
    return {
      eligible: true,
      bps: event.partialRefundBps,
      policyLamports,
      feeBearer: event.feeBearer,
      reason: `Partial refund, ${Math.round(event.partialRefundBps / 100)}%.`,
      ...applied,
    };
  }
  return closed("No refunds now. Resale or transfer instead, if the artist allows it.");
}

function expireWaitlistOffers(state: LedgerState, now = Date.now()) {
  state.waitlist ??= [];
  for (const entry of state.waitlist) {
    if (entry.status === "offered" && entry.offerExpiresAt && entry.offerExpiresAt < now) {
      entry.status = "expired";
      const seatId = entry.offeredSeatId;
      entry.offeredSeatId = null;
      if (seatId) offerSeat(state, entry.eventId, seatId);
    }
  }
}

function offerSeat(state: LedgerState, eventId: string, seatId: string) {
  const next = state.waitlist.find((entry) => entry.eventId === eventId && entry.status === "waiting");
  if (!next) return;
  next.status = "offered";
  next.offeredSeatId = seatId;
  next.offerExpiresAt = Date.now() + 15 * 60_000;
}

export function joinWaitlist(state: LedgerState, eventId: string, owner: string, email: string): WaitlistEntry {
  hydrateLedger(state);
  const event = state.events.find((item) => item.id === eventId);
  if (!event) throw new Error("No such event.");
  const open = eventCapacity(state, event) > event.soldSeatIds.length;
  if (open) throw new Error("Seats are still open. The waitlist is for a sold-out show.");
  const existing = state.waitlist.find((entry) => entry.eventId === eventId && entry.owner === owner && (entry.status === "waiting" || entry.status === "offered"));
  if (existing) return existing;
  const entry: WaitlistEntry = {
    id: uid("wait"),
    eventId,
    owner,
    email: email.trim().toLowerCase(),
    joinedAt: Date.now(),
    status: "waiting",
    offeredSeatId: null,
    offerExpiresAt: 0,
  };
  state.waitlist.push(entry);
  return entry;
}

export function returnTicket(state: LedgerState, ticketId: string, holder: string): RefundRecord {
  hydrateLedger(state);
  const ticket = state.tickets.find((item) => item.id === ticketId);
  if (!ticket) throw new Error("No such ticket.");
  if (ticket.owner !== holder) throw new Error("Only the current holder can return this ticket.");
  const event = state.events.find((item) => item.id === ticket.eventId)!;
  const quote = refundQuote(event, ticket);
  if (!quote.eligible) throw new Error(quote.reason);

  ticket.status = "void";
  ticket.listPriceLamports = 0;
  ticket.refundStatus = quote.bps === 10_000 ? "paid" : "partial";
  ticket.refundLamports = quote.amountLamports;
  event.soldSeatIds = event.soldSeatIds.filter((id) => id !== ticket.seatId);
  for (const claim of state.claims) {
    if (claim.ticketId === ticket.id && claim.status === "pending") claim.status = "revoked";
  }
  if (!event.cancelled) offerSeat(state, event.id, ticket.seatId);

  const feeNote = ticket.payment === "card" || ticket.payment === "draw"
    ? quote.feeBearer === "buyer"
      ? `The fan covered the ${formatUsdFromLamports(quote.processingFeeLamports)} processing fee. The refund is ${formatUsdFromLamports(quote.amountLamports)}.`
      : "The artist covered the card processing fee."
    : "SOL returns from the event escrow to the original payer.";
  const record: RefundRecord = {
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
    note: `Refund goes to the original payer, ${ticket.payerEmail || ticket.payer}. ${feeNote}`,
    at: Date.now(),
  };
  state.refunds.push(record);
  return record;
}

export function cancelEventAndRefund(state: LedgerState, eventId: string): LedgerState {
  hydrateLedger(state);
  const event = state.events.find((item) => item.id === eventId);
  if (!event) throw new Error("No such event.");
  if (event.escrowClaimed) throw new Error("The artist already claimed the escrow. A cancellation refund needs that vault.");
  event.cancelled = true;
  for (const ticket of state.tickets.filter((item) => item.eventId === eventId && item.status !== "void")) {
    returnTicket(state, ticket.id, ticket.owner);
  }
  return state;
}

export function claimEscrow(state: LedgerState, eventId: string, now = Date.now()): LedgerState {
  hydrateLedger(state);
  const event = state.events.find((item) => item.id === eventId);
  if (!event) throw new Error("No such event.");
  if (event.cancelled) throw new Error("A cancelled show keeps the escrow for refunds.");
  if (now <= event.partialRefundUntil) throw new Error("The escrow stays locked until the refund deadline.");
  event.escrowClaimed = true;
  return state;
}

export function gateLabel(ticket: TicketRecord, event: EventRecord, now = Date.now()): GateLabel {
  if (ticket.status === "void") return "Done";
  if (now >= event.endsAt + event.graceMs && (ticket.status === "in_venue" || ticket.status === "out_on_pass")) return "Done";
  if (ticket.status === "in_venue") return "Inside";
  if (ticket.status === "out_on_pass") return "Out on pass";
  return "Never entered";
}

export function resaleCap(event: EventRecord, face: number): number {
  if (event.resaleMode === "open") return Number.MAX_SAFE_INTEGER;
  if (event.resaleMode === "face") return face;
  if (event.resaleMode === "locked") return 0;
  return Math.floor((face * event.resaleCapBps) / 10_000);
}

function released(event: EventRecord, now: number): boolean {
  return event.transfersUnlocked || now >= event.endsAt + event.graceMs;
}

export function transferBlock(event: EventRecord, ticket: TicketRecord, now = Date.now()): string | null {
  if (ticket.kind === "backstage") return "Backstage passes stay put.";
  if (event.transfersFrozen || event.resaleMode === "locked") return "The artist locked transfers.";
  if (ticket.status === "void") return "This ticket cannot move.";
  const free = released(event, now);
  if (!free) {
    if (ticket.status === "in_venue" || ticket.status === "out_on_pass") {
      return "This ticket is inside or out on a pass. It cannot move yet.";
    }
    if (ticket.status !== "active" && ticket.status !== "listed") return "This ticket cannot move.";
    if (event.doorLockMs > 0 && now >= event.doorsAt - event.doorLockMs) {
      return "Transfers are closed for the door window.";
    }
    if (now < event.transferOpensAt || now > event.transferClosesAt) return "Transfers are outside the window.";
  } else if (ticket.status !== "active" && ticket.status !== "listed" && ticket.status !== "in_venue" && ticket.status !== "out_on_pass") {
    return "This ticket cannot move.";
  }
  return null;
}

export async function buySeat(
  state: LedgerState,
  opts: {
    eventId: string;
    seatId: string;
    owner: string;
    ownerLabel: string;
    email: string;
    payment: TicketRecord["payment"];
  },
): Promise<LedgerState> {
  hydrateLedger(state);
  const event = state.events.find((e) => e.id === opts.eventId);
  if (!event) throw new Error("No such event.");
  if (event.cancelled) throw new Error("This event was cancelled.");
  if (event.saleStatus === "draft") throw new Error("This show is still a draft.");
  if (event.saleMode === "draw" && opts.payment !== "draw" && opts.payment !== "comp") {
    throw new Error("This one is a drawing. Enter the draw; do not race the page.");
  }
  const seat = seatOnEvent(state, event, opts.seatId);
  if (!seat) throw new Error("That seat is not on the map.");
  if (event.soldSeatIds.includes(seat.id)) throw new Error("That seat is taken.");
  hydrateLedger(state);
  const offer = state.waitlist.find((entry) => entry.eventId === event.id && entry.status === "offered" && entry.offeredSeatId === seat.id);
  if (offer && offer.owner !== opts.owner) throw new Error("That seat is held for the waitlist.");

  const identityHash = await sha256Hex(opts.email || opts.owner);
  const walletCount = state.tickets.filter(
    (t) => t.eventId === event.id && t.owner === opts.owner && t.status !== "void" && (t.kind === "seat" || t.kind === "ga"),
  ).length;
  const identityCount = state.tickets.filter(
    (t) => t.eventId === event.id && t.identityHash === identityHash && t.status !== "void" && (t.kind === "seat" || t.kind === "ga"),
  ).length;
  const countsTowardLimit = seat.kind === "seat" || seat.kind === "ga";
  if (countsTowardLimit && walletCount >= event.maxPerWallet) throw new Error("This wallet already has its share.");
  if (countsTowardLimit && identityCount >= event.maxPerIdentity) throw new Error("This identity already has its share.");

  const face = faceForSeat(event, seat);
  const ticket: TicketRecord = {
    id: uid("tix"),
    eventId: event.id,
    seatId: seat.id,
    seatLabel: seat.label,
    kind: seat.kind,
    owner: opts.owner,
    ownerLabel: opts.ownerLabel,
    status: "active",
    facePaidLamports: face,
    listPriceLamports: 0,
    identityHash,
    punchedAt: null,
    punchGate: null,
    enteredBy: null,
    reentryCount: 0,
    mintedAt: Date.now(),
    compressedLeaf: state.tickets.filter((item) => item.eventId === event.id).length,
    mintMode: "bubblegum-dry-run",
    payment: opts.payment,
    payer: opts.owner,
    payerEmail: opts.email,
    refundStatus: "none",
    refundLamports: 0,
  };
  const waiting = state.waitlist.find((entry) => entry.eventId === event.id && entry.owner === opts.owner && entry.status === "offered" && entry.offeredSeatId === seat.id);
  if (waiting) waiting.status = "fulfilled";

  event.soldSeatIds.push(seat.id);
  state.tickets.push(ticket);
  state.sales.push({
    id: uid("sale"),
    eventId: event.id,
    ticketId: ticket.id,
    buyer: opts.owner,
    amountLamports: face + event.protocolFeeLamports,
    method: opts.payment === "card" ? "card" : opts.payment === "sol" ? "sol" : "dry-run",
    at: Date.now(),
    ...splitFields(event, face),
  });
  return state;
}

export function seatOnEvent(state: LedgerState, event: EventRecord, seatId: string): Seat | null {
  const explicit = event.seats.find((seat) => seat.id === seatId);
  const venue = state.venues.find((item) => item.id === event.venueId);
  const seat = explicit || (venue ? findSeat(venue, seatId) : null);
  if (!seat) return null;
  if (!event.priceTiers?.length) return seat;
  return { ...seat, priceLamports: faceForSeat(event, seat) };
}

export function eventCapacity(state: LedgerState, event: EventRecord): number {
  if (event.seats.length) return event.seats.length;
  const venue = state.venues.find((item) => item.id === event.venueId);
  return venue ? capacityOf(venue) : 0;
}

function splitFields(event: EventRecord, face = event.facePriceLamports) {
  const shares = splitFace(face, event);
  return {
    artistLamports: shares.artistShare,
    venueLamports: shares.venueShare,
    promoterLamports: shares.promoterShare,
  };
}

export function transferTicket(state: LedgerState, ticketId: string, owner: string, newOwner: string, newLabel: string): LedgerState {
  hydrateLedger(state);
  const ticket = state.tickets.find((t) => t.id === ticketId);
  if (!ticket) throw new Error("No such ticket.");
  const event = state.events.find((e) => e.id === ticket.eventId)!;
  if (ticket.owner !== owner) throw new Error("You do not hold this ticket.");
  const blocked = transferBlock(event, ticket);
  if (blocked) throw new Error(blocked);
  revokePending(state, ticketId);
  ticket.owner = newOwner;
  ticket.ownerLabel = newLabel;
  ticket.status = "active";
  ticket.listPriceLamports = 0;
  ticket.enteredBy = null;
  ticket.reentryCount = 0;
  return state;
}

export function listTicket(state: LedgerState, ticketId: string, owner: string, price: number): LedgerState {
  hydrateLedger(state);
  const ticket = state.tickets.find((t) => t.id === ticketId);
  if (!ticket) throw new Error("No such ticket.");
  const event = state.events.find((e) => e.id === ticket.eventId)!;
  if (ticket.owner !== owner) throw new Error("You do not hold this ticket.");
  if (ticket.status !== "active") throw new Error("Only an active ticket can be listed.");
  const blocked = transferBlock(event, ticket);
  if (blocked) throw new Error(blocked);
  if (price > resaleCap(event, ticket.facePaidLamports)) throw new Error("That price is above the artist's cap.");
  revokePending(state, ticketId);
  ticket.status = "listed";
  ticket.listPriceLamports = price;
  return state;
}

export type ScanAction = "enter" | "exit";

export function scanTicket(
  state: LedgerState,
  ticketId: string,
  eventId: string,
  gate: string,
  action: ScanAction,
  presentedOwner: string,
): { state: LedgerState; result: "admitted" | "rejected"; reason?: string; label?: GateLabel } {
  hydrateLedger(state);
  const ticket = state.tickets.find((t) => t.id === ticketId);
  const event = state.events.find((e) => e.id === eventId);
  if (!ticket || !event) return { state, result: "rejected", reason: "Unknown ticket." };
  if (!event.gateStaff.includes(gate) && gate !== "gate-demo") {
    return { state, result: "rejected", reason: "This gate is not on the door list." };
  }
  if (ticket.eventId !== eventId) return { state, result: "rejected", reason: "Wrong room." };
  if (ticket.owner !== presentedOwner) {
    return { state, result: "rejected", reason: "Holder does not match the ledger.", label: gateLabel(ticket, event) };
  }
  if (ticket.status === "void") return { state, result: "rejected", reason: "This ticket was refunded.", label: "Done" };

  const now = Date.now();
  if (action === "exit") {
    if (ticket.status !== "in_venue") {
      return { state, result: "rejected", reason: "Only a ticket that is inside can take a pass-out.", label: gateLabel(ticket, event) };
    }
    ticket.status = "out_on_pass";
    ticket.punchGate = gate;
    state.punches.push({ ticketId, eventId, gate, at: now, synced: true, result: "admitted", reason: "Out on pass" });
    return { state, result: "admitted", reason: "Out on pass.", label: "Out on pass" };
  }

  if (ticket.status === "in_venue") {
    state.punches.push({ ticketId, eventId, gate, at: now, synced: true, result: "rejected", reason: "Already inside." });
    return { state, result: "rejected", reason: "Already inside. No pass-back.", label: "Inside" };
  }

  if (ticket.status === "out_on_pass") {
    if (ticket.enteredBy !== presentedOwner || ticket.owner !== presentedOwner) {
      return { state, result: "rejected", reason: "Re-entry is only for the wallet that walked in.", label: "Out on pass" };
    }
    if (event.reentryMode === "off") {
      return { state, result: "rejected", reason: "Re-entry is closed.", label: "Out on pass" };
    }
    if (event.reentryCutoff && now > event.reentryCutoff) {
      return { state, result: "rejected", reason: "Re-entry closed at the cutoff.", label: "Out on pass" };
    }
    if (event.reentryMode === "capped" && ticket.reentryCount >= event.reentryMax) {
      return { state, result: "rejected", reason: "This ticket has used its re-entries.", label: "Out on pass" };
    }
    ticket.reentryCount += 1;
    ticket.status = "in_venue";
    ticket.punchGate = gate;
    state.punches.push({ ticketId, eventId, gate, at: now, synced: true, result: "admitted", reason: "Re-entered" });
    return { state, result: "admitted", reason: "Re-entered. Welcome back.", label: "Inside" };
  }

  if (ticket.status !== "active" && ticket.status !== "listed") {
    return { state, result: "rejected", reason: "This ticket cannot enter.", label: gateLabel(ticket, event) };
  }
  ticket.status = "in_venue";
  ticket.punchedAt = now;
  ticket.punchGate = gate;
  ticket.enteredBy = ticket.owner;
  ticket.listPriceLamports = 0;
  state.punches.push({ ticketId, eventId, gate, at: now, synced: true, result: "admitted" });
  return { state, result: "admitted", reason: "Admitted. Welcome in.", label: "Inside" };
}

export function adjacentSuggestions(event: EventRecord, selectedIds: string[], limit: number, seats: Seat[] = event.seats): Seat[] {
  if (selectedIds.length === 0 || selectedIds.length >= limit || seats.length === 0) return [];
  const selected = seats.filter((seat) => selectedIds.includes(seat.id));
  const anchor = selected[selected.length - 1];
  if (!anchor) return [];
  const taken = new Set([...event.soldSeatIds, ...selectedIds]);
  const neighbors = seats.filter((seat) => {
    if (taken.has(seat.id)) return false;
    if (seat.section !== anchor.section || seat.row !== anchor.row) return false;
    return Math.abs(Number(seat.number) - Number(anchor.number)) === 1;
  });
  return neighbors.slice(0, Math.max(0, limit - selectedIds.length));
}

export async function buySeats(
  state: LedgerState,
  opts: {
    eventId: string;
    seatIds: string[];
    owner: string;
    ownerLabel: string;
    email: string;
    payment: TicketRecord["payment"];
  },
): Promise<LedgerState> {
  if (opts.seatIds.length === 0) throw new Error("Pick at least one seat.");
  const event = state.events.find((e) => e.id === opts.eventId);
  if (!event) throw new Error("No such event.");
  const unique = [...new Set(opts.seatIds)];
  if (unique.length !== opts.seatIds.length) throw new Error("That seat is already in this checkout.");
  const held = state.tickets.filter(
    (t) => t.eventId === event.id && t.owner === opts.owner && t.status !== "void" && (t.kind === "seat" || t.kind === "ga"),
  ).length;
  const counting = unique.filter((id) => {
    const seat = seatOnEvent(state, event, id);
    return seat && (seat.kind === "seat" || seat.kind === "ga");
  }).length;
  if (held + counting > event.maxPerWallet) {
    throw new Error(`This wallet can hold ${event.maxPerWallet} seats for this show.`);
  }
  for (const seatId of unique) {
    if (event.soldSeatIds.includes(seatId)) throw new Error("That seat is taken.");
  }
  for (const seatId of unique) {
    await buySeat(state, { ...opts, seatId });
  }
  return state;
}

function pendingClaim(state: LedgerState, ticketId: string): ClaimRecord | undefined {
  return state.claims.find((claim) => claim.ticketId === ticketId && claim.status === "pending");
}

export function createClaim(state: LedgerState, ticketId: string, owner: string, friendEmail: string): ClaimRecord {
  hydrateLedger(state);
  const ticket = state.tickets.find((t) => t.id === ticketId);
  if (!ticket) throw new Error("No such ticket.");
  const event = state.events.find((e) => e.id === ticket.eventId)!;
  if (ticket.owner !== owner) throw new Error("You do not hold this ticket.");
  const email = friendEmail.trim().toLowerCase();
  if (!email.includes("@")) throw new Error("A friend claim needs an email.");
  const blocked = transferBlock(event, ticket);
  if (blocked) throw new Error(blocked);
  const existing = pendingClaim(state, ticketId);
  if (existing) {
    existing.friendEmail = email;
    existing.token = claimToken();
    existing.createdAt = Date.now();
    return existing;
  }
  const claim: ClaimRecord = {
    id: uid("clm"),
    token: claimToken(),
    ticketId,
    eventId: ticket.eventId,
    fromOwner: owner,
    friendEmail: email,
    createdAt: Date.now(),
    status: "pending",
    claimedBy: null,
  };
  state.claims.push(claim);
  return claim;
}

export function revokeClaim(state: LedgerState, ticketId: string, owner: string): LedgerState {
  hydrateLedger(state);
  const ticket = state.tickets.find((t) => t.id === ticketId);
  if (!ticket || ticket.owner !== owner) throw new Error("You do not hold this ticket.");
  const claim = pendingClaim(state, ticketId);
  if (!claim) throw new Error("There is no open claim to take back.");
  claim.status = "revoked";
  return state;
}

export async function claimTicket(
  state: LedgerState,
  token: string,
  friendEmail: string,
  newOwner: string,
  newLabel: string,
): Promise<LedgerState> {
  hydrateLedger(state);
  const claim = state.claims.find((item) => item.token === token && item.status === "pending");
  if (!claim) throw new Error("That claim link is closed or already used.");
  const email = friendEmail.trim().toLowerCase();
  if (claim.friendEmail !== email) {
    throw new Error("This claim was sent to a different email.");
  }
  const ticket = state.tickets.find((t) => t.id === claim.ticketId);
  if (!ticket || ticket.owner !== claim.fromOwner) throw new Error("The buyer no longer holds this ticket.");
  if (ticket.owner === newOwner) throw new Error("This ticket is already in that wallet.");
  const event = state.events.find((e) => e.id === ticket.eventId)!;
  const blocked = transferBlock(event, ticket);
  if (blocked) throw new Error(blocked);
  const identityHash = await sha256Hex(email);
  const counts = ticket.kind === "seat" || ticket.kind === "ga";
  const walletCount = state.tickets.filter(
    (t) => t.eventId === event.id && t.owner === newOwner && t.status !== "void" && (t.kind === "seat" || t.kind === "ga"),
  ).length;
  const identityCount = state.tickets.filter(
    (t) => t.eventId === event.id && t.identityHash === identityHash && t.status !== "void" && (t.kind === "seat" || t.kind === "ga"),
  ).length;
  if (counts && walletCount >= event.maxPerWallet) throw new Error("This wallet already has its share.");
  if (counts && identityCount >= event.maxPerIdentity) throw new Error("This identity already has its share.");
  ticket.owner = newOwner;
  ticket.ownerLabel = newLabel;
  ticket.identityHash = identityHash;
  ticket.status = "active";
  ticket.listPriceLamports = 0;
  ticket.enteredBy = null;
  ticket.reentryCount = 0;
  claim.status = "claimed";
  claim.claimedBy = newOwner;
  return state;
}

export function punchTicket(
  state: LedgerState,
  ticketId: string,
  eventId: string,
  gate: string,
): { state: LedgerState; result: "admitted" | "rejected"; reason?: string } {
  const ticket = state.tickets.find((t) => t.id === ticketId);
  return scanTicket(state, ticketId, eventId, gate, "enter", ticket?.owner || "");
}
