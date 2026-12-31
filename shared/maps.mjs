/** Demo seat maps. Capacities are approximate. These are not official seat charts. */

import { attachDemoLayout, layoutDisclaimer } from "./venue-map.mjs";

export const LAYOUT_NOTE = "demo layout inspired by, not an official seat chart";
export { layoutDisclaimer };

function rowLabel(index) {
  let n = index;
  let label = "";
  do {
    label = String.fromCharCode(65 + (n % 26)) + label;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return label;
}

function section(id, name, tier, rows, seatsPerRow, priceLamports, kind = "seat") {
  return { id, name, tier, rows, seatsPerRow, priceLamports, kind };
}

function fillTo(sections, target, priceLamports) {
  const current = sections.reduce((n, item) => n + item.rows * item.seatsPerRow, 0);
  const gap = target - current;
  if (gap === 0) return sections;
  if (gap < 0) throw new Error(`Demo map overshot ${target} by ${-gap}`);
  sections.push(section("PAD", "Standing rim", "rim", 1, gap, priceLamports, "ga"));
  return sections;
}

function bowl(prefix, count, rows, seatsPerRow, tier, priceLamports) {
  return Array.from({ length: count }, (_, i) => {
    const num = String(i + 1).padStart(2, "0");
    return section(`${prefix}${num}`, `${tier} ${num}`, tier, rows, seatsPerRow, priceLamports);
  });
}

function venue(id, name, city, inspiredBy, numbering, sections, target) {
  const filled = fillTo(sections, target, sections[0].priceLamports);
  const capacity = filled.reduce((n, item) => n + item.rows * item.seatsPerRow, 0);
  return attachDemoLayout({
    id,
    name,
    city,
    numbering,
    inspiredBy,
    layoutNote: LAYOUT_NOTE,
    capacity,
    sections: filled,
    seats: [],
  }, "end");
}

export function bigVenues() {
  return [
    venue(
      "big-house-demo",
      "Big House demo bowl",
      "Sample college town",
      "Michigan Stadium style, about 107,601",
      "Lower and upper bowl, demo numbering",
      [
        ...bowl("L", 48, 42, 28, "Lower", 45_000_000),
        ...bowl("U", 48, 36, 29, "Upper", 28_000_000),
      ],
      107_601,
    ),
    venue(
      "meadow-demo",
      "Meadow demo stadium",
      "Sample meadow",
      "MetLife Stadium style, about 82,500",
      "Lower, mezzanine, and upper, demo numbering",
      [
        ...bowl("L", 40, 32, 28, "Lower", 55_000_000),
        ...bowl("M", 36, 18, 24, "Mezzanine", 42_000_000),
        ...bowl("U", 40, 28, 26, "Upper", 30_000_000),
      ],
      82_500,
    ),
    venue(
      "wembley-demo",
      "Wembley-style demo stadium",
      "Sample London",
      "Wembley Stadium style, about 90,000",
      "Lower, club, and upper, demo numbering",
      [
        ...bowl("L", 42, 36, 28, "Lower", 60_000_000),
        ...bowl("C", 36, 14, 24, "Club", 85_000_000),
        ...bowl("U", 42, 32, 26, "Upper", 32_000_000),
      ],
      90_000,
    ),
    venue(
      "garden-demo",
      "Garden demo arena",
      "Sample Manhattan",
      "Madison Square Garden style, about 20,789 for a concert",
      "Floor, lower bowl, and upper bowl, demo numbering",
      [
        section("FLR", "Floor", "Floor", 32, 40, 95_000_000, "ga"),
        ...bowl("L", 24, 24, 18, "Lower", 70_000_000),
        ...bowl("U", 24, 22, 16, "Upper", 38_000_000),
      ],
      20_789,
    ),
  ];
}

export function capacityOf(venue) {
  if (venue.sections?.length) return venue.sections.reduce((n, item) => n + item.rows * item.seatsPerRow, 0);
  return venue.seats?.length || 0;
}

export function sectionCapacity(section) {
  return section.rows * section.seatsPerRow;
}

export function seatId(sectionId, row, number) {
  return `${sectionId}-${row}-${number}`;
}

export function seatFromSection(section, rowIndex, number) {
  const row = rowLabel(rowIndex);
  const id = seatId(section.id, row, number);
  return {
    id,
    section: section.id,
    row,
    number: String(number),
    label: section.kind === "ga" ? `${section.id}-${number + rowIndex * section.seatsPerRow}` : id,
    kind: section.kind,
    priceLamports: section.priceLamports,
  };
}

export function seatsInSection(venue, sectionId) {
  const section = venue.sections?.find((item) => item.id === sectionId);
  if (!section) return [];
  const seats = [];
  for (let row = 0; row < section.rows; row += 1) {
    for (let number = 1; number <= section.seatsPerRow; number += 1) {
      seats.push(seatFromSection(section, row, number));
    }
  }
  return seats;
}

export function findSeat(venue, seatIdValue) {
  const explicit = venue.seats?.find((seat) => seat.id === seatIdValue);
  if (explicit) return explicit;
  if (!venue.sections?.length) return null;
  const section = venue.sections.find((item) => seatIdValue.startsWith(`${item.id}-`));
  if (!section) return null;
  for (let row = 0; row < section.rows; row += 1) {
    for (let number = 1; number <= section.seatsPerRow; number += 1) {
      const seat = seatFromSection(section, row, number);
      if (seat.id === seatIdValue || seat.label === seatIdValue) return seat;
    }
  }
  return null;
}

export function soldInSection(soldSeatIds, sectionId) {
  const prefix = `${sectionId}-`;
  return soldSeatIds.filter((id) => id.startsWith(prefix)).length;
}
