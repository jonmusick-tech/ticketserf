import type { EventRecord, LedgerState } from "../app/src/lib/types";

export function normalizeSplit(event: EventRecord): {
  artistBps: number;
  venueBps: number;
  promoterBps: number;
  venueFlatLamports: number;
  promoterFlatLamports: number;
};
export function splitFace(faceLamports: number, event: EventRecord): {
  artistShare: number;
  venueShare: number;
  promoterShare: number;
  faceLamports: number;
};
export function settlementReport(state: LedgerState, eventId: string): {
  eventId: string;
  title: string;
  ticketsSold: number;
  ticketsRefunded: number;
  grossLamports: number;
  refundedLamports: number;
  protocolFeesLamports: number;
  artistLamports: number;
  venueLamports: number;
  promoterLamports: number;
  split: ReturnType<typeof normalizeSplit>;
  payoutReleased: boolean;
  holdUntil: number;
  splitError: string;
};
