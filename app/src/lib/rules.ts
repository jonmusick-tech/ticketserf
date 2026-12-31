import type { EventRecord, GateLabel, LedgerState, TicketRecord } from "./types";
import { sha256Hex } from "./identity";

function uid(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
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
  }
  for (const ticket of state.tickets) {
    if (ticket.status === "punched") ticket.status = "in_venue";
    ticket.reentryCount ??= 0;
    if (ticket.enteredBy === undefined) {
      ticket.enteredBy = ticket.status === "in_venue" || ticket.status === "out_on_pass" ? ticket.owner : null;
    }
  }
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
  if (event.resaleMode === "locked") return "The artist locked transfers.";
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
  const event = state.events.find((e) => e.id === opts.eventId);
  if (!event) throw new Error("No such event.");
  if (event.cancelled) throw new Error("This event was cancelled.");
  if (event.saleMode === "draw" && opts.payment !== "draw" && opts.payment !== "comp") {
    throw new Error("This one is a drawing. Enter the draw; do not race the page.");
  }
  const seat = event.seats.find((s) => s.id === opts.seatId);
  if (!seat) throw new Error("That seat is not on the map.");
  if (event.soldSeatIds.includes(seat.id)) throw new Error("That seat is taken.");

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

  const ticket: TicketRecord = {
    id: uid("tix"),
    eventId: event.id,
    seatId: seat.id,
    seatLabel: seat.label,
    kind: seat.kind,
    owner: opts.owner,
    ownerLabel: opts.ownerLabel,
    status: "active",
    facePaidLamports: event.facePriceLamports,
    listPriceLamports: 0,
    identityHash,
    punchedAt: null,
    punchGate: null,
    enteredBy: null,
    reentryCount: 0,
    mintedAt: Date.now(),
    payment: opts.payment,
  };

  event.soldSeatIds.push(seat.id);
  state.tickets.push(ticket);
  state.sales.push({
    id: uid("sale"),
    eventId: event.id,
    ticketId: ticket.id,
    buyer: opts.owner,
    amountLamports: event.facePriceLamports + event.protocolFeeLamports,
    method: opts.payment === "card" ? "card" : opts.payment === "sol" ? "sol" : "dry-run",
    at: Date.now(),
  });
  return state;
}

export function transferTicket(state: LedgerState, ticketId: string, owner: string, newOwner: string, newLabel: string): LedgerState {
  hydrateLedger(state);
  const ticket = state.tickets.find((t) => t.id === ticketId);
  if (!ticket) throw new Error("No such ticket.");
  const event = state.events.find((e) => e.id === ticket.eventId)!;
  if (ticket.owner !== owner) throw new Error("You do not hold this ticket.");
  const blocked = transferBlock(event, ticket);
  if (blocked) throw new Error(blocked);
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

export function punchTicket(
  state: LedgerState,
  ticketId: string,
  eventId: string,
  gate: string,
): { state: LedgerState; result: "admitted" | "rejected"; reason?: string } {
  const ticket = state.tickets.find((t) => t.id === ticketId);
  return scanTicket(state, ticketId, eventId, gate, "enter", ticket?.owner || "");
}
