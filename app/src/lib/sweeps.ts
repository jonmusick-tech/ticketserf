import type { AuditEntry, EventRecord, LedgerState, PendingSweep, VenueMap } from "./types";
import { cancelEventAndRefund, claimEscrow, hydrateLedger, refundQuote } from "./rules";
import { formatSol, formatUsdFromLamports } from "./seed";
import { capacityOf } from "../../../shared/maps.mjs";

export const CANCEL_GRACE_MS = 15 * 60_000;
export const SWEEP_GRACE_MS = 60_000;

function uid(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

function graceMs(kind: PendingSweep["kind"]): number {
  const cancel = Number(globalThis.process?.env?.CANCEL_GRACE_MS);
  const sweep = Number(globalThis.process?.env?.SWEEP_GRACE_MS);
  if (kind === "cancel") return Number.isFinite(cancel) ? cancel : CANCEL_GRACE_MS;
  return Number.isFinite(sweep) ? sweep : SWEEP_GRACE_MS;
}

export function logAudit(state: LedgerState, entry: Omit<AuditEntry, "id" | "at">): AuditEntry {
  hydrateLedger(state);
  const record: AuditEntry = { id: uid("aud"), at: Date.now(), ...entry };
  state.audit.push(record);
  return record;
}

export function cancelSummary(state: LedgerState, event: EventRecord) {
  const live = state.tickets.filter((ticket) => ticket.eventId === event.id && ticket.status !== "void");
  let refundLamports = 0;
  let artistFeeLamports = 0;
  for (const ticket of live) {
    const quote = refundQuote({ ...event, cancelled: true }, ticket);
    refundLamports += quote.amountLamports;
    if (event.cancelFeeBearer === "artist") artistFeeLamports += quote.processingFeeLamports;
  }
  const emails = new Set(live.map((ticket) => ticket.payerEmail || ticket.ownerLabel));
  return {
    ticketCount: live.length,
    seatCount: event.soldSeatIds.length,
    refundLamports,
    artistFeeLamports,
    fanCount: emails.size,
    feeBearer: event.cancelFeeBearer,
    text: [
      `${live.length} tickets will be refunded.`,
      `${formatUsdFromLamports(refundLamports)} and ${formatSol(refundLamports)} go back to the original payers.`,
      event.cancelFeeBearer === "artist"
        ? `The artist pays the card processing fees, about ${formatUsdFromLamports(artistFeeLamports)}.`
        : "The fans cover the card processing fees. Some states require a full refund when a show is cancelled.",
      emails.size === 1 ? "All 1 fan gets emailed." : `All ${emails.size} fans get emailed.`,
      "Once the grace window ends and refunds go out, this cannot be undone.",
    ].join(" "),
  };
}

export function scheduleSweep(
  state: LedgerState,
  input: {
    kind: PendingSweep["kind"];
    actor: string;
    confirmName: string;
    eventId?: string;
    venueId?: string;
    payload?: VenueMap;
    summary: string;
    now?: number;
  },
): PendingSweep {
  hydrateLedger(state);
  const expected = input.eventId
    ? state.events.find((event) => event.id === input.eventId)?.title
    : input.payload?.name || state.venues.find((venue) => venue.id === input.venueId)?.name;
  if (!expected || input.confirmName.trim() !== expected) {
    throw new Error(`Type ${expected || "the name"} to confirm.`);
  }
  const now = input.now ?? Date.now();
  const pending: PendingSweep = {
    id: uid("swp"),
    kind: input.kind,
    eventId: input.eventId,
    venueId: input.venueId,
    executeAt: now + graceMs(input.kind),
    summary: input.summary,
    actor: input.actor,
    payload: input.payload,
    status: "pending",
  };
  state.pendingSweeps.push(pending);
  if (input.kind === "cancel" && input.eventId) {
    const event = state.events.find((item) => item.id === input.eventId);
    if (!event) throw new Error("No such event.");
    if (event.escrowClaimed) throw new Error("The artist already claimed the escrow. A cancellation refund needs that vault.");
    event.cancelPendingUntil = pending.executeAt;
  }
  logAudit(state, {
    actor: input.actor,
    action: input.kind,
    eventId: input.eventId,
    venueId: input.venueId,
    summary: input.summary,
    status: "pending",
  });
  if (pending.executeAt <= now) executeSweep(state, pending.id, now);
  return pending;
}

export function undoSweep(state: LedgerState, sweepId: string, actor: string, now = Date.now()): LedgerState {
  hydrateLedger(state);
  const pending = state.pendingSweeps.find((item) => item.id === sweepId);
  if (!pending || pending.status !== "pending") throw new Error("There is nothing left to undo.");
  if (now >= pending.executeAt) throw new Error("The grace window has closed.");
  pending.status = "undone";
  if (pending.kind === "cancel" && pending.eventId) {
    const event = state.events.find((item) => item.id === pending.eventId);
    if (event) event.cancelPendingUntil = undefined;
  }
  logAudit(state, {
    actor,
    action: `undo-${pending.kind}`,
    eventId: pending.eventId,
    venueId: pending.venueId,
    summary: `Undid: ${pending.summary}`,
    status: "undone",
  });
  return state;
}

export function executeDueSweeps(state: LedgerState, now = Date.now()): LedgerState {
  hydrateLedger(state);
  for (const pending of state.pendingSweeps) {
    if (pending.status === "pending" && pending.executeAt <= now) executeSweep(state, pending.id, now);
  }
  return state;
}

function executeSweep(state: LedgerState, sweepId: string, now: number) {
  const pending = state.pendingSweeps.find((item) => item.id === sweepId);
  if (!pending || pending.status !== "pending") return;
  if (pending.kind === "cancel" && pending.eventId) {
    const event = state.events.find((item) => item.id === pending.eventId);
    const emails = new Set(
      state.tickets
        .filter((ticket) => ticket.eventId === pending.eventId && ticket.status !== "void")
        .map((ticket) => ticket.payerEmail || ticket.ownerLabel),
    );
    cancelEventAndRefund(state, pending.eventId);
    if (event) event.cancelPendingUntil = undefined;
    state.notices ??= [];
    for (const email of emails) {
      state.notices.push({
        id: uid("mail"),
        eventId: pending.eventId,
        email,
        subject: `${event?.title || "Show"} was cancelled. Your refund is on the way.`,
        at: now,
      });
    }
  } else if (pending.kind === "import" && pending.payload) {
    state.venues = state.venues.filter((venue) => venue.id !== pending.payload!.id).concat(pending.payload);
  } else if (pending.kind === "delete-venue" && pending.venueId) {
    const used = state.events.some((event) => event.venueId === pending.venueId && event.soldSeatIds.length > 0);
    if (used) throw new Error("That room already has sold seats. The map stays.");
    state.venues = state.venues.filter((venue) => venue.id !== pending.venueId);
  } else if (pending.kind === "payout" && pending.eventId) {
    const event = state.events.find((item) => item.id === pending.eventId);
    if (!event) throw new Error("No such event.");
    if (now < Math.max(event.endsAt, event.partialRefundUntil)) {
      throw new Error("Payouts stay held until after the show or the refund deadline.");
    }
    if (now > event.partialRefundUntil && !event.escrowClaimed && !event.cancelled) {
      try {
        claimEscrow(state, pending.eventId, now);
      } catch {
        event.payoutReleased = true;
      }
    } else {
      event.payoutReleased = true;
    }
  } else if (pending.kind === "freeze" && pending.eventId) {
    const event = state.events.find((item) => item.id === pending.eventId);
    if (event) {
      event.transfersFrozen = true;
      event.resaleMode = "locked";
    }
  }
  pending.status = "done";
  logAudit(state, {
    actor: pending.actor,
    action: pending.kind,
    eventId: pending.eventId,
    venueId: pending.venueId,
    summary: pending.summary,
    status: "done",
  });
}

export function venueSeatCount(venue: VenueMap): number {
  return capacityOf(venue);
}
