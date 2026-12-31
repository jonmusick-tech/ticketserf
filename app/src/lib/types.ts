export type Role = "fan" | "artist" | "venue" | "gate";

export type ResaleMode = "open" | "cap" | "face" | "locked";
export type SaleMode = "open" | "draw";
export type SaleStatus = "draft" | "on-sale";
export type ConcertStatus = "draft" | "on sale" | "sold out" | "canceled";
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

export interface PriceTier {
  id: string;
  name: string;
  priceLamports: number;
  sections: string[];
}

export type StageKind = "end" | "center" | "thrust";

export interface StageShape {
  kind: StageKind;
  shape: "rect" | "circle" | "thrust";
  x: number;
  y: number;
  width: number;
  height: number;
  facing: number;
}

export interface SeatSection {
  id: string;
  name: string;
  tier: string;
  rows: number;
  seatsPerRow: number;
  priceLamports: number;
  kind: TicketKind;
  ring?: string;
  startAngle?: number;
  endAngle?: number;
  innerRadius?: number;
  outerRadius?: number;
  floorBox?: { x: number; y: number; width: number; height: number };
}

export interface VenueMap {
  id: string;
  name: string;
  city: string;
  numbering: string;
  seats: Seat[];
  sections?: SeatSection[];
  capacity?: number;
  inspiredBy?: string;
  layoutNote?: string;
  stage?: StageShape;
  stageKind?: StageKind;
  feetPerUnit?: number;
  template?: boolean;
  layoutVersion?: number;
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
  fullRefundUntil: number;
  partialRefundUntil: number;
  partialRefundBps: number;
  feeBearer: "artist" | "buyer";
  cancelFeeBearer: "artist" | "buyer";
  escrowClaimed: boolean;
  payoutReleased?: boolean;
  cancelPendingUntil?: number;
  transfersFrozen?: boolean;
  saleMode: SaleMode;
  saleStatus?: SaleStatus;
  priceTiers?: PriceTier[];
  cancelled: boolean;
  mapId?: string;
  artistBps?: number;
  venueBps?: number;
  promoterBps?: number;
  venueFlatLamports?: number;
  promoterFlatLamports?: number;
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
  payer: string;
  payerEmail: string;
  refundStatus: "none" | "paid" | "partial" | "closed";
  refundLamports: number;
  compressedLeaf?: number;
  mintMode?: "bubblegum-dry-run" | "bubblegum-devnet";
}

export interface SaleRecord {
  id: string;
  eventId: string;
  ticketId: string;
  buyer: string;
  amountLamports: number;
  method: "sol" | "card" | "dry-run" | "resale";
  at: number;
  artistLamports?: number;
  venueLamports?: number;
  promoterLamports?: number;
}

export interface AuditEntry {
  id: string;
  at: number;
  actor: string;
  action: string;
  eventId?: string;
  venueId?: string;
  summary: string;
  status: "pending" | "done" | "undone";
}

export interface PendingSweep {
  id: string;
  kind: "cancel" | "import" | "delete-venue" | "payout" | "freeze";
  eventId?: string;
  venueId?: string;
  executeAt: number;
  summary: string;
  actor: string;
  payload?: VenueMap;
  status: "pending" | "done" | "undone";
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

export interface RefundRecord {
  id: string;
  ticketId: string;
  eventId: string;
  holder: string;
  payer: string;
  payerEmail: string;
  amountLamports: number;
  bps: number;
  method: TicketRecord["payment"];
  status: "paid" | "failed";
  note: string;
  at: number;
}

export interface WaitlistEntry {
  id: string;
  eventId: string;
  owner: string;
  email: string;
  joinedAt: number;
  status: "waiting" | "offered" | "fulfilled" | "expired";
  offeredSeatId: string | null;
  offerExpiresAt: number;
}

export interface FanNotice {
  id: string;
  eventId: string;
  email: string;
  subject: string;
  at: number;
}

export interface LedgerState {
  events: EventRecord[];
  venues: VenueMap[];
  tickets: TicketRecord[];
  sales: SaleRecord[];
  punches: PunchRecord[];
  claims: ClaimRecord[];
  refunds: RefundRecord[];
  waitlist: WaitlistEntry[];
  audit: AuditEntry[];
  pendingSweeps: PendingSweep[];
  notices: FanNotice[];
  protocolFeeLamports: number;
}

export interface Session {
  role: Role;
  address: string;
  label: string;
  email?: string;
  kind: "soft" | "external";
}
