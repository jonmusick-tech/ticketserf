import type { EventRecord, LedgerState, TicketRecord } from "./types";
import { sha256Hex } from "./identity";

function uid(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
}

export function resaleCap(event: EventRecord, face: number): number {
  if (event.resaleMode === "open") return Number.MAX_SAFE_INTEGER;
  if (event.resaleMode === "face") return face;
  if (event.resaleMode === "locked") return 0;
  return Math.floor((face * event.resaleCapBps) / 10_000);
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
  const ticket = state.tickets.find((t) => t.id === ticketId);
  if (!ticket) throw new Error("No such ticket.");
  const event = state.events.find((e) => e.id === ticket.eventId)!;
  const now = Date.now();
  if (ticket.owner !== owner) throw new Error("You do not hold this ticket.");
  if (ticket.status !== "active" && ticket.status !== "listed") throw new Error("This ticket cannot move.");
  if (ticket.kind === "backstage") throw new Error("Backstage passes stay put.");
  if (event.resaleMode === "locked") throw new Error("The artist locked transfers.");
  if (now < event.transferOpensAt || now > event.transferClosesAt) throw new Error("Transfers are outside the window.");
  ticket.owner = newOwner;
  ticket.ownerLabel = newLabel;
  ticket.status = "active";
  ticket.listPriceLamports = 0;
  return state;
}

export function listTicket(state: LedgerState, ticketId: string, owner: string, price: number): LedgerState {
  const ticket = state.tickets.find((t) => t.id === ticketId);
  if (!ticket) throw new Error("No such ticket.");
  const event = state.events.find((e) => e.id === ticket.eventId)!;
  if (ticket.owner !== owner) throw new Error("You do not hold this ticket.");
  if (ticket.status !== "active") throw new Error("Only an active ticket can be listed.");
  if (price > resaleCap(event, ticket.facePaidLamports)) throw new Error("That price is above the artist's cap.");
  ticket.status = "listed";
  ticket.listPriceLamports = price;
  return state;
}

export function punchTicket(
  state: LedgerState,
  ticketId: string,
  eventId: string,
  gate: string,
): { state: LedgerState; result: "admitted" | "rejected"; reason?: string } {
  const ticket = state.tickets.find((t) => t.id === ticketId);
  const event = state.events.find((e) => e.id === eventId);
  if (!ticket || !event) return { state, result: "rejected", reason: "Unknown ticket." };
  if (!event.gateStaff.includes(gate) && gate !== "gate-demo") {
    return { state, result: "rejected", reason: "This gate is not on the door list." };
  }
  if (ticket.eventId !== eventId) return { state, result: "rejected", reason: "Wrong room." };
  if (ticket.status === "punched") {
    state.punches.push({ ticketId, eventId, gate, at: Date.now(), synced: true, result: "rejected", reason: "Already punched." });
    return { state, result: "rejected", reason: "Already punched. The bounce-back ticket only works once." };
  }
  if (ticket.status === "void") return { state, result: "rejected", reason: "This ticket was refunded." };
  ticket.status = "punched";
  ticket.punchedAt = Date.now();
  ticket.punchGate = gate;
  ticket.listPriceLamports = 0;
  state.punches.push({ ticketId, eventId, gate, at: Date.now(), synced: true, result: "admitted" });
  return { state, result: "admitted" };
}
