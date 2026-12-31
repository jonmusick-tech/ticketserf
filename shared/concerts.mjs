import { capacityOf } from "./maps.mjs";

const HOUR = 3600_000;

export function salesCount(state, event) {
  return (state.tickets || []).filter((ticket) => ticket.eventId === event.id && ticket.status !== "void").length;
}

export function concertStatus(state, event) {
  if (event.cancelled) return "canceled";
  if (event.saleStatus === "draft") return "draft";
  const venue = (state.venues || []).find((item) => item.id === event.venueId);
  const capacity = event.seats?.length ? event.seats.length : venue ? capacityOf(venue) : 0;
  if (capacity > 0 && (event.soldSeatIds || []).length >= capacity) return "sold out";
  return "on sale";
}

export function tiersFromVenue(venue) {
  if (venue?.sections?.length) {
    const tiers = [];
    for (const section of venue.sections) {
      let tier = tiers.find((item) => item.name === section.tier);
      if (!tier) {
        tier = {
          id: String(section.tier).toLowerCase().replace(/[^a-z0-9]+/g, "-"),
          name: section.tier,
          priceLamports: section.priceLamports,
          sections: [],
        };
        tiers.push(tier);
      }
      tier.sections.push(section.id);
    }
    return tiers;
  }
  const tiers = [];
  for (const seat of venue?.seats || []) {
    let tier = tiers.find((item) => item.name === seat.section);
    if (!tier) {
      tier = {
        id: String(seat.section).toLowerCase().replace(/[^a-z0-9]+/g, "-"),
        name: seat.section,
        priceLamports: seat.priceLamports,
        sections: [seat.section],
      };
      tiers.push(tier);
    }
  }
  return tiers;
}

export function faceForSeat(event, seat) {
  const tiers = event.priceTiers || [];
  if (!tiers.length || !seat) return event.facePriceLamports;
  const tier = tiers.find((item) => item.sections?.includes(seat.section) || item.name === seat.section);
  return tier ? tier.priceLamports : event.facePriceLamports;
}

export function seatsForVenue(venue, tiers) {
  if (venue?.sections?.length) return [];
  return (venue?.seats || []).map((seat) => ({
    ...seat,
    priceLamports: faceForSeat({ priceTiers: tiers, facePriceLamports: seat.priceLamports }, seat),
  }));
}

function lowestFace(tiers, fallback) {
  if (!tiers?.length) return fallback;
  return Math.min(...tiers.map((tier) => tier.priceLamports));
}

export function buildConcert(opts) {
  const venue = opts.venue;
  const startsAt = opts.startsAt;
  const tiers = opts.priceTiers?.length ? opts.priceTiers : tiersFromVenue(venue);
  const face = lowestFace(tiers, venue.seats?.[0]?.priceLamports || venue.sections?.[0]?.priceLamports || 40_000_000);
  const now = opts.now ?? Date.now();
  return {
    id: opts.id,
    artistId: opts.artistId || "northline",
    artistName: opts.artistName || "Northline Assembly",
    venueId: venue.id,
    venueName: venue.name,
    title: opts.title,
    startsAt,
    doorsAt: startsAt - 2 * HOUR,
    facePriceLamports: face,
    protocolFeeLamports: opts.protocolFeeLamports ?? 5_000,
    maxPerWallet: opts.maxPerWallet ?? 4,
    maxPerIdentity: opts.maxPerIdentity ?? 4,
    resaleMode: opts.resaleMode || "face",
    resaleCapBps: opts.resaleCapBps ?? 10_000,
    royaltyBps: opts.royaltyBps ?? 500,
    transferOpensAt: now - HOUR,
    transferClosesAt: startsAt - 2 * HOUR,
    endsAt: startsAt + 3 * HOUR,
    graceMs: 3600_000,
    doorLockMs: 30 * 60_000,
    reentryMode: opts.reentryMode || "unlimited",
    reentryMax: opts.reentryMax ?? 2,
    reentryCutoff: 0,
    transfersUnlocked: false,
    fullRefundUntil: opts.fullRefundUntil ?? startsAt - 2 * 24 * HOUR,
    partialRefundUntil: opts.partialRefundUntil ?? startsAt - 12 * HOUR,
    partialRefundBps: opts.partialRefundBps ?? 5_000,
    feeBearer: opts.feeBearer || "buyer",
    cancelFeeBearer: opts.cancelFeeBearer || "artist",
    escrowClaimed: false,
    saleMode: opts.saleMode || "open",
    cancelled: false,
    saleStatus: opts.saleStatus || "draft",
    priceTiers: tiers,
    mapId: venue.sections?.length ? venue.id : undefined,
    artistBps: opts.artistBps ?? 8_000,
    venueBps: opts.venueBps ?? 1_500,
    promoterBps: opts.promoterBps ?? 500,
    venueFlatLamports: 0,
    promoterFlatLamports: 0,
    seats: seatsForVenue(venue, tiers),
    soldSeatIds: [],
    gateStaff: ["gate-demo"],
    drawEntries: [],
    artSeed: String(opts.title || "concert").toLowerCase(),
  };
}

export function duplicateConcert(source, opts) {
  const venue = opts.venue;
  const sameVenue = venue.id === source.venueId;
  const tiers = opts.priceTiers?.length
    ? opts.priceTiers
    : sameVenue && source.priceTiers?.length
      ? source.priceTiers.map((tier) => ({ ...tier, sections: [...(tier.sections || [])] }))
      : tiersFromVenue(venue);
  const next = buildConcert({
    ...source,
    id: opts.id,
    title: opts.title || source.title,
    venue,
    startsAt: opts.startsAt,
    priceTiers: tiers,
    saleStatus: "draft",
    artistId: source.artistId,
    artistName: source.artistName,
    protocolFeeLamports: source.protocolFeeLamports,
    now: opts.now,
  });
  return {
    ...next,
    fullRefundUntil: opts.startsAt - (source.startsAt - source.fullRefundUntil),
    partialRefundUntil: opts.startsAt - (source.startsAt - source.partialRefundUntil),
    partialRefundBps: source.partialRefundBps,
    feeBearer: source.feeBearer,
    cancelFeeBearer: source.cancelFeeBearer,
    resaleMode: source.resaleMode,
    resaleCapBps: source.resaleCapBps,
    royaltyBps: source.royaltyBps,
    reentryMode: source.reentryMode,
    reentryMax: source.reentryMax,
    doorLockMs: source.doorLockMs,
    saleMode: source.saleMode,
    maxPerWallet: source.maxPerWallet,
    maxPerIdentity: source.maxPerIdentity,
    artistBps: source.artistBps,
    venueBps: source.venueBps,
    promoterBps: source.promoterBps,
    artSeed: `${source.artSeed || source.id}-tour`,
  };
}

function seatFromParts(section, row, number, kind, priceLamports) {
  const label = kind === "ga" ? `${section}-${number}` : `${section}-${row}${number}`;
  return {
    id: label,
    section,
    row,
    number: String(number),
    label,
    kind: kind === "ga" ? "ga" : "seat",
    priceLamports,
  };
}

export function parseVenueImport(text, fallbackName) {
  const trimmed = String(text || "").trim();
  if (!trimmed) throw new Error("Paste a CSV or a seat map.");
  let name = fallbackName || "Imported room";
  let city = "Somewhere with a loading dock";
  let seats = [];
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    const parsed = JSON.parse(trimmed);
    const rows = Array.isArray(parsed) ? parsed : parsed.seats;
    if (!Array.isArray(rows) || !rows.length) throw new Error("A seat map needs a seats list.");
    if (!Array.isArray(parsed) && parsed.name) name = parsed.name;
    if (!Array.isArray(parsed) && parsed.city) city = parsed.city;
    seats = rows.map((seat, index) => {
      const section = String(seat.section || "SEC");
      const row = String(seat.row || "A");
      const number = String(seat.number || index + 1);
      const kind = seat.kind === "ga" ? "ga" : "seat";
      return seatFromParts(section, row, number, kind, Number(seat.priceLamports) || 40_000_000);
    });
  } else {
    const lines = trimmed.split(/\n/).map((line) => line.trim()).filter(Boolean);
    const start = /section/i.test(lines[0]) ? 1 : 0;
    seats = lines.slice(start).map((line, index) => {
      const [section, row, number, kind] = line.split(",").map((part) => part.trim());
      if (!section || !row || !number) throw new Error(`CSV line ${index + 1} needs section, row, and number.`);
      return seatFromParts(section, row, number, kind === "ga" ? "ga" : "seat", 40_000_000);
    });
  }
  if (!seats.length) throw new Error("That import has no seats.");
  if (seats.length > 5_000) throw new Error("This demo imports a small room. Big demo layouts are already in the venue list.");
  return {
    id: `venue-${Date.now()}`,
    name,
    city,
    numbering: trimmed.startsWith("{") || trimmed.startsWith("[") ? "Imported seat map" : "Imported CSV",
    seats,
  };
}

export function isBigVenue(venue) {
  return Boolean(venue?.sections?.length || venue?.layoutNote);
}
