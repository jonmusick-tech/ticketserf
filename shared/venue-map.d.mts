import type { Seat, SeatSection, StageShape, VenueMap } from "../app/src/lib/types";

export const MAP_SIZE: number;
export const MAP_CENTER: number;
export function tierColor(tier: string): string;
export function layoutDisclaimer(venue: VenueMap, capacity: number): string;
export function stageFor(kind: string): StageShape;
export function placeSections(sections: SeatSection[], stageKind?: string): SeatSection[];
export function sectionsFromSeats(seats: Seat[]): SeatSection[];
export function layoutFor(venue: VenueMap): { stage: StageShape; sections: SeatSection[]; feetPerUnit: number; scale: { x: number; y: number } };
export function wedgePath(section: SeatSection, cx?: number, cy?: number, scale?: { x: number; y: number }): string;
export function wedgeLabelPoint(section: SeatSection, cx?: number, cy?: number, scale?: { x: number; y: number }): { x: number; y: number };
export function mapCenter(stage: StageShape): { x: number; y: number };
export function bowlScale(stageKind: string): { x: number; y: number };
export function seatPoint(section: SeatSection, rowIndex: number, seatIndex: number, center?: { x: number; y: number }, scale?: { x: number; y: number }): { x: number; y: number; angle: number; radius: number };
export function localSeatPoint(section: SeatSection, rowIndex: number, seatIndex: number): { x: number; y: number };
export function localSeatRadius(section: SeatSection): number;
export function stageDistanceFeet(venue: VenueMap, point: { x: number; y: number }): number;
export function viewFromStage(venue: VenueMap, point: { x: number; y: number }): string;
export function describeSeat(venue: VenueMap, section: SeatSection, seat: Seat): string;
export function bestAvailableNearStage(
  venue: VenueMap,
  soldSeatIds: string[],
  seatAt: (section: SeatSection, row: number, number: number) => Seat | null,
): { seat: Seat; feet: number; sectionId: string } | null;
export function attachDemoLayout(venue: VenueMap, stageKind?: string): VenueMap;
