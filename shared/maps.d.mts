import type { Seat, VenueMap } from "../app/src/lib/types";

export const LAYOUT_NOTE: string;
export function layoutDisclaimer(venue: VenueMap, capacity: number): string;
export function bigVenues(): VenueMap[];
export function capacityOf(venue: VenueMap): number;
export function sectionCapacity(section: NonNullable<VenueMap["sections"]>[number]): number;
export function seatFromSection(section: NonNullable<VenueMap["sections"]>[number], rowIndex: number, number: number): Seat;
export function seatsInSection(venue: VenueMap, sectionId: string): Seat[];
export function findSeat(venue: VenueMap, seatId: string): Seat | null;
export function soldInSection(soldSeatIds: string[], sectionId: string): number;
