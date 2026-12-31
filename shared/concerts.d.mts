import type { EventRecord, LedgerState, PriceTier, VenueMap } from "../app/src/lib/types";

export function salesCount(state: LedgerState, event: EventRecord): number;
export function concertStatus(state: LedgerState, event: EventRecord): "draft" | "on sale" | "sold out" | "canceled";
export function tiersFromVenue(venue: VenueMap): PriceTier[];
export function faceForSeat(event: EventRecord, seat: { section: string } | null | undefined): number;
export function seatsForVenue(venue: VenueMap, tiers: PriceTier[]): VenueMap["seats"];
export function buildConcert(opts: Record<string, unknown> & { venue: VenueMap; startsAt: number; title: string; id: string }): EventRecord;
export function duplicateConcert(source: EventRecord, opts: { id: string; venue: VenueMap; startsAt: number; title?: string; priceTiers?: PriceTier[]; now?: number }): EventRecord;
export function parseVenueImport(text: string, fallbackName?: string): VenueMap;
export function isBigVenue(venue: VenueMap): boolean;
