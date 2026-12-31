export const DEFAULT_SPLIT = {
  artistBps: 8_000,
  venueBps: 1_500,
  promoterBps: 500,
  venueFlatLamports: 0,
  promoterFlatLamports: 0,
};

export function normalizeSplit(event) {
  return {
    artistBps: event.artistBps ?? DEFAULT_SPLIT.artistBps,
    venueBps: event.venueBps ?? DEFAULT_SPLIT.venueBps,
    promoterBps: event.promoterBps ?? DEFAULT_SPLIT.promoterBps,
    venueFlatLamports: event.venueFlatLamports ?? 0,
    promoterFlatLamports: event.promoterFlatLamports ?? 0,
  };
}

export function splitFace(faceLamports, event) {
  const split = normalizeSplit(event);
  const venueFlat = Math.min(faceLamports, Math.max(0, split.venueFlatLamports));
  const afterVenue = faceLamports - venueFlat;
  const promoterFlat = Math.min(afterVenue, Math.max(0, split.promoterFlatLamports));
  const rest = afterVenue - promoterFlat;
  const bps = split.artistBps + split.venueBps + split.promoterBps;
  if (bps !== 10_000) throw new Error("Split percents must add up to 100%.");
  const venueShare = Math.floor((rest * split.venueBps) / 10_000) + venueFlat;
  const promoterShare = Math.floor((rest * split.promoterBps) / 10_000) + promoterFlat;
  const artistShare = faceLamports - venueShare - promoterShare;
  return { artistShare, venueShare, promoterShare, faceLamports };
}

export function settlementReport(state, eventId) {
  const event = state.events.find((item) => item.id === eventId);
  if (!event) throw new Error("No such event.");
  const sales = state.sales.filter((sale) => sale.eventId === eventId);
  const tickets = state.tickets.filter((ticket) => ticket.eventId === eventId);
  const refunds = state.refunds.filter((refund) => refund.eventId === eventId);
  const gross = sales.reduce((n, sale) => n + sale.amountLamports, 0);
  const refunded = refunds.reduce((n, refund) => n + refund.amountLamports, 0);
  const live = tickets.filter((ticket) => ticket.status !== "void");
  const faceHeld = live.reduce((n, ticket) => n + ticket.facePaidLamports, 0);
  let shares = { artistShare: 0, venueShare: 0, promoterShare: 0 };
  let splitError = "";
  try {
    shares = splitFace(faceHeld, event);
  } catch (err) {
    splitError = err instanceof Error ? err.message : String(err);
  }
  return {
    eventId,
    title: event.title,
    ticketsSold: live.length,
    ticketsRefunded: tickets.filter((ticket) => ticket.status === "void").length,
    grossLamports: gross,
    refundedLamports: refunded,
    protocolFeesLamports: live.length * event.protocolFeeLamports,
    artistLamports: shares.artistShare,
    venueLamports: shares.venueShare,
    promoterLamports: shares.promoterShare,
    split: normalizeSplit(event),
    payoutReleased: Boolean(event.escrowClaimed || event.payoutReleased),
    holdUntil: Math.max(event.endsAt, event.partialRefundUntil),
    splitError,
  };
}
