import type { EventRecord, LedgerState, Seat, VenueMap } from "./types";
import { bigVenues } from "../../../shared/maps.mjs";

const FEE = 5_000; // lamports. Dust, on purpose.

function seat(
  section: string,
  row: string,
  number: number,
  price: number,
  kind: Seat["kind"] = "seat",
): Seat {
  const label = kind === "ga" ? `GA-${number}` : `${section}-${row}${number}`;
  return {
    id: label,
    section,
    row,
    number: String(number),
    label,
    kind,
    priceLamports: price,
  };
}

function rowSeats(section: string, row: string, count: number, price: number): Seat[] {
  return Array.from({ length: count }, (_, i) => seat(section, row, i + 1, price));
}

export function harborlight(): VenueMap {
  return {
    id: "harborlight",
    name: "Harborlight Hall",
    city: "Port Meridian",
    numbering: "Section-RowSeat, odd seats house left",
    seats: [
      ...rowSeats("ORCH", "A", 8, 85_000_000),
      ...rowSeats("ORCH", "B", 8, 75_000_000),
      ...rowSeats("BALC", "A", 10, 45_000_000),
    ],
  };
}

export function redcedar(): VenueMap {
  return {
    id: "redcedar",
    name: "Redcedar Amphitheater",
    city: "Lowell Bend",
    numbering: "Lawn GA plus reserved terrace",
    seats: [
      ...Array.from({ length: 24 }, (_, i) => seat("LAWN", "GA", i + 1, 35_000_000, "ga")),
      ...rowSeats("TERR", "A", 8, 60_000_000),
    ],
  };
}

export function foundry(): VenueMap {
  return {
    id: "foundry",
    name: "The Foundry Room",
    city: "East Quay",
    numbering: "General admission, numbered wrist order",
    seats: Array.from({ length: 40 }, (_, i) => seat("FLOOR", "GA", i + 1, 28_000_000, "ga")),
  };
}

function hoursFromNow(hours: number): number {
  return Date.now() + hours * 3600_000;
}

export function seedState(): LedgerState {
  const venues = [harborlight(), redcedar(), foundry(), ...bigVenues()];
  const now = Date.now();
  const events: EventRecord[] = [
    {
      id: "lantern-harbor",
      artistId: "lantern-hours",
      artistName: "The Lantern Hours",
      venueId: "harborlight",
      venueName: "Harborlight Hall",
      title: "Lantern Hours — Night Windows",
      startsAt: hoursFromNow(72),
      doorsAt: hoursFromNow(70),
      facePriceLamports: 75_000_000,
      protocolFeeLamports: FEE,
      maxPerWallet: 4,
      maxPerIdentity: 4,
      resaleMode: "face",
      resaleCapBps: 10_000,
      royaltyBps: 500,
      transferOpensAt: now - 3600_000,
      transferClosesAt: hoursFromNow(70),
      endsAt: hoursFromNow(75),
      graceMs: 3600_000,
      doorLockMs: 30 * 60_000,
      reentryMode: "unlimited",
      reentryMax: 2,
      reentryCutoff: 0,
      transfersUnlocked: false,
      fullRefundUntil: hoursFromNow(24),
      partialRefundUntil: hoursFromNow(60),
      partialRefundBps: 5_000,
      feeBearer: "buyer",
      cancelFeeBearer: "artist",
      escrowClaimed: false,
      saleMode: "open",
      cancelled: false,
      seats: venues[0].seats,
      soldSeatIds: [],
      gateStaff: ["gate-demo"],
      drawEntries: [],
      artSeed: "lantern-hours-night-windows",
    },
    {
      id: "marisol-redcedar",
      artistId: "marisol-venn",
      artistName: "Marisol Venn",
      venueId: "redcedar",
      venueName: "Redcedar Amphitheater",
      title: "Marisol Venn — Low Light Tour",
      startsAt: hoursFromNow(120),
      doorsAt: hoursFromNow(118),
      facePriceLamports: 35_000_000,
      protocolFeeLamports: FEE,
      maxPerWallet: 2,
      maxPerIdentity: 2,
      resaleMode: "cap",
      resaleCapBps: 11_000,
      royaltyBps: 800,
      transferOpensAt: now - 3600_000,
      transferClosesAt: hoursFromNow(118),
      endsAt: hoursFromNow(124),
      graceMs: 3600_000,
      doorLockMs: 30 * 60_000,
      reentryMode: "capped",
      reentryMax: 1,
      reentryCutoff: 0,
      transfersUnlocked: false,
      fullRefundUntil: hoursFromNow(72),
      partialRefundUntil: hoursFromNow(108),
      partialRefundBps: 5_000,
      feeBearer: "buyer",
      cancelFeeBearer: "artist",
      escrowClaimed: false,
      saleMode: "draw",
      cancelled: false,
      seats: venues[1].seats,
      soldSeatIds: [],
      gateStaff: ["gate-demo"],
      drawEntries: [],
      artSeed: "marisol-venn-low-light",
    },
    {
      id: "copper-foundry",
      artistId: "copper-kite",
      artistName: "Copper Kite",
      venueId: "foundry",
      venueName: "The Foundry Room",
      title: "Copper Kite — Small Room, Loud Night",
      startsAt: hoursFromNow(8),
      doorsAt: hoursFromNow(7),
      facePriceLamports: 28_000_000,
      protocolFeeLamports: FEE,
      maxPerWallet: 4,
      maxPerIdentity: 4,
      resaleMode: "locked",
      resaleCapBps: 10_000,
      royaltyBps: 0,
      transferOpensAt: hoursFromNow(48),
      transferClosesAt: hoursFromNow(7),
      endsAt: hoursFromNow(11),
      graceMs: 3600_000,
      doorLockMs: 45 * 60_000,
      reentryMode: "off",
      reentryMax: 0,
      reentryCutoff: 0,
      transfersUnlocked: false,
      fullRefundUntil: hoursFromNow(-40),
      partialRefundUntil: hoursFromNow(-4),
      partialRefundBps: 5_000,
      feeBearer: "buyer",
      cancelFeeBearer: "artist",
      escrowClaimed: false,
      saleMode: "open",
      cancelled: false,
      seats: venues[2].seats,
      soldSeatIds: [],
      gateStaff: ["gate-demo"],
      drawEntries: [],
      artSeed: "copper-kite-foundry",
    },
    bigEvent("big-house-show", "Northline Assembly", "northline", venues[3], "Late Light at the Big House demo bowl", hoursFromNow(200), 45_000_000, "big-house-demo"),
    bigEvent("meadow-show", "The Lantern Hours", "lantern-hours", venues[4], "Night Windows at the Meadow demo stadium", hoursFromNow(240), 55_000_000, "meadow-demo"),
    bigEvent("wembley-show", "Marisol Venn", "marisol-venn", venues[5], "Low Light at the Wembley-style demo stadium", hoursFromNow(280), 60_000_000, "wembley-demo"),
    bigEvent("garden-show", "Copper Kite", "copper-kite", venues[6], "Small songs in the Garden demo arena", hoursFromNow(160), 70_000_000, "garden-demo"),
  ];

  return {
    events,
    venues,
    tickets: [],
    sales: [],
    punches: [],
    claims: [],
    refunds: [],
    waitlist: [],
    audit: [],
    pendingSweeps: [],
    notices: [],
    protocolFeeLamports: FEE,
  };
}

function bigEvent(
  id: string,
  artistName: string,
  artistId: string,
  venue: VenueMap,
  title: string,
  startsAt: number,
  face: number,
  artSeed: string,
): EventRecord {
  const now = Date.now();
  return {
    id,
    artistId,
    artistName,
    venueId: venue.id,
    venueName: venue.name,
    title,
    startsAt,
    doorsAt: startsAt - 2 * 3600_000,
    facePriceLamports: face,
    protocolFeeLamports: FEE,
    maxPerWallet: 4,
    maxPerIdentity: 4,
    resaleMode: "face",
    resaleCapBps: 10_000,
    royaltyBps: 0,
    transferOpensAt: now - 3600_000,
    transferClosesAt: startsAt - 2 * 3600_000,
    endsAt: startsAt + 3 * 3600_000,
    graceMs: 3600_000,
    doorLockMs: 30 * 60_000,
    reentryMode: "unlimited",
    reentryMax: 2,
    reentryCutoff: 0,
    transfersUnlocked: false,
    fullRefundUntil: startsAt - 2 * 24 * 3600_000,
    partialRefundUntil: startsAt - 12 * 3600_000,
    partialRefundBps: 5_000,
    feeBearer: "buyer",
    cancelFeeBearer: "artist",
    escrowClaimed: false,
    saleMode: "open",
    cancelled: false,
    mapId: venue.id,
    artistBps: 8_000,
    venueBps: 1_500,
    promoterBps: 500,
    venueFlatLamports: 0,
    promoterFlatLamports: 0,
    seats: [],
    soldSeatIds: [],
    gateStaff: ["gate-demo"],
    drawEntries: [],
    artSeed,
  };
}

export function allIn(face: number, fee: number): number {
  return face + fee;
}

export function formatSol(lamports: number): string {
  return `${(lamports / 1_000_000_000).toFixed(4)} SOL`;
}

export function formatUsdFromLamports(lamports: number): string {
  // Devnet play money. Display a pretend dollar figure so all-in pricing is readable.
  const usd = (lamports / 1_000_000_000) * 140;
  return `$${usd.toFixed(2)}`;
}
