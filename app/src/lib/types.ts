export type Role = "fan" | "artist" | "venue" | "gate";

export type ResaleMode = "open" | "cap" | "face" | "locked";
export type SaleMode = "open" | "draw";
export type TicketKind = "seat" | "ga" | "backstage" | "upgrade";
export type TicketStatus = "active" | "listed" | "punched" | "void" | "in_venue" | "out_on_pass";
export type ReentryMode = "off" | "unlimited" | "capped";
export type GateLabel = "Never entered" | "Inside" | "Out on pass" | "Done";

export interface Seat {
  id: string;
  section: string;
  row: string;
  number: string;
  label: string;
  kind: TicketKind;
  priceLamports: number;
}

export interface VenueMap {
  id: string;
  name: string;
  city: string;
  numbering: string;
  seats: Seat[];
}

export interface EventRecord {
  id: string;
  artistId: string;
  artistName: string;
  venueId: string;
  venueName: string;
  title: string;
  startsAt: number;
  doorsAt: number;
  facePriceLamports: number;
  protocolFeeLamports: number;
  maxPerWallet: number;
  maxPerIdentity: number;
  resaleMode: ResaleMode;
  resaleCapBps: number;
  royaltyBps: number;
  transferOpensAt: number;
  transferClosesAt: number;
  endsAt: number;
  graceMs: number;
  doorLockMs: number;
  reentryMode: ReentryMode;
  reentryMax: number;
  reentryCutoff: number;
  transfersUnlocked: boolean;
  saleMode: SaleMode;
  cancelled: boolean;
  seats: Seat[];
  soldSeatIds: string[];
  gateStaff: string[];
  drawEntries: string[];
  artSeed: string;
}

export interface TicketRecord {
  id: string;
  eventId: string;
  seatId: string;
  seatLabel: string;
  kind: TicketKind;
  owner: string;
  ownerLabel: string;
  status: TicketStatus;
  facePaidLamports: number;
  listPriceLamports: number;
  identityHash: string;
  punchedAt: number | null;
  punchGate: string | null;
  enteredBy: string | null;
  reentryCount: number;
  mintedAt: number;
  payment: "sol" | "card" | "comp" | "draw";
}

export interface SaleRecord {
  id: string;
  eventId: string;
  ticketId: string;
  buyer: string;
  amountLamports: number;
  method: "sol" | "card" | "dry-run" | "resale";
  at: number;
}

export interface PunchRecord {
  ticketId: string;
  eventId: string;
  gate: string;
  at: number;
  synced: boolean;
  result: "admitted" | "rejected";
  reason?: string;
}

export interface ClaimRecord {
  id: string;
  token: string;
  ticketId: string;
  eventId: string;
  fromOwner: string;
  friendEmail: string;
  createdAt: number;
  status: "pending" | "claimed" | "revoked";
  claimedBy: string | null;
}

export interface LedgerState {
  events: EventRecord[];
  venues: VenueMap[];
  tickets: TicketRecord[];
  sales: SaleRecord[];
  punches: PunchRecord[];
  claims: ClaimRecord[];
  protocolFeeLamports: number;
}

export interface Session {
  role: Role;
  address: string;
  label: string;
  email?: string;
  kind: "soft" | "external";
}
