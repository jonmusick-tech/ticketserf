/** Venue geometry. Sections stay compact; seats are placed only when a section is open. */

export const MAP_SIZE = 1000;
export const MAP_CENTER = 500;

const TIER_COLORS = {
  Floor: "#c46b4a",
  Lower: "#c4a15a",
  Club: "#7d6bb0",
  Mezzanine: "#6a8f71",
  Upper: "#5d7f9a",
  rim: "#8a8175",
  ORCH: "#c46b4a",
  BALC: "#5d7f9a",
  LAWN: "#6a8f71",
  TERR: "#c4a15a",
  FLOOR: "#c46b4a",
};

export function tierColor(tier) {
  return TIER_COLORS[tier] || "#8c6a4f";
}

export function layoutDisclaimer(venue, capacity) {
  if (!venue?.inspiredBy) return "";
  const place = String(venue.inspiredBy).split(" style")[0];
  return `Demo layout inspired by ${place}. About ${Number(capacity).toLocaleString()} seats. Not an official seat chart.`;
}

export function stageFor(kind) {
  if (kind === "center") {
    return { kind, shape: "circle", x: 430, y: 430, width: 140, height: 140, facing: Math.PI / 2 };
  }
  if (kind === "thrust") {
    return { kind, shape: "thrust", x: 445, y: 168, width: 110, height: 188, facing: Math.PI / 2 };
  }
  return { kind: "end", shape: "rect", x: 378, y: 26, width: 244, height: 64, facing: Math.PI / 2 };
}

export function mapCenter(stage) {
  if (stage?.kind === "end") return { x: 500, y: 392 };
  if (stage?.kind === "thrust") return { x: 500, y: 455 };
  return { x: MAP_CENTER, y: MAP_CENTER };
}

export function bowlScale(stageKind) {
  return stageKind === "center" ? { x: 1, y: 1 } : { x: 1.08, y: 0.92 };
}

function ringRadii(ring, stageKind) {
  if (stageKind === "center") {
    if (ring === "floor") return [92, 168];
    if (ring === "lower") return [184, 286];
    if (ring === "club" || ring === "mezzanine") return [298, 356];
    if (ring === "upper") return [368, 448];
    return [458, 492];
  }
  if (ring === "floor") return [0, 0];
  if (ring === "lower") return [292, 368];
  if (ring === "club" || ring === "mezzanine") return [378, 418];
  if (ring === "upper") return [428, 478];
  return [486, 498];
}

function ringName(tier) {
  const key = String(tier || "").toLowerCase();
  if (key.includes("floor") || key.includes("orch") || key === "ga") return "floor";
  if (key.includes("lower")) return "lower";
  if (key.includes("club")) return "club";
  if (key.includes("mezz")) return "mezzanine";
  if (key.includes("upper") || key.includes("balc")) return "upper";
  if (key.includes("rim") || key.includes("lawn")) return "rim";
  return "lower";
}

function floorSlice(index, count) {
  const box = { x: 312, y: 108, width: 376, height: 455 };
  const width = box.width / Math.max(1, count);
  return {
    x: box.x + width * index + 3,
    y: box.y,
    width: Math.max(12, width - 6),
    height: box.height,
  };
}

export function placeSections(sections, stageKind = "end") {
  const groups = new Map();
  for (const section of sections) {
    const ring = section.ring || ringName(section.tier || section.name || section.id);
    if (!groups.has(ring)) groups.set(ring, []);
    groups.get(ring).push(section);
  }
  const placed = [];
  for (const [ring, items] of groups) {
    const [innerRadius, outerRadius] = ringRadii(ring, stageKind);
    const floor = ring === "floor" && stageKind !== "center";
    const start = stageKind === "center" ? -Math.PI : -Math.PI * 0.34;
    const sweep = stageKind === "center" ? Math.PI * 2 : Math.PI * 1.68;
    items.forEach((section, index) => {
      const a0 = start + (sweep * index) / items.length;
      const a1 = start + (sweep * (index + 1)) / items.length;
      placed.push({
        ...section,
        ring,
        startAngle: section.startAngle ?? a0,
        endAngle: section.endAngle ?? a1,
        innerRadius: section.innerRadius ?? innerRadius,
        outerRadius: section.outerRadius ?? outerRadius,
        floorBox: floor ? (section.floorBox || floorSlice(index, items.length)) : section.floorBox,
      });
    });
  }
  return placed;
}

export function sectionsFromSeats(seats) {
  const groups = new Map();
  for (const seat of seats || []) {
    if (!groups.has(seat.section)) groups.set(seat.section, []);
    groups.get(seat.section).push(seat);
  }
  return [...groups.entries()].map(([id, list]) => {
    const rows = new Set(list.map((seat) => seat.row));
    return {
      id,
      name: id,
      tier: id,
      rows: rows.size,
      seatsPerRow: Math.max(...[...rows].map((row) => list.filter((seat) => seat.row === row).length)),
      priceLamports: list[0]?.priceLamports || 0,
      kind: list[0]?.kind || "seat",
    };
  });
}

export function layoutFor(venue) {
  const stage = venue?.stage || stageFor(venue?.stageKind || "end");
  const source = venue?.sections?.length ? venue.sections : sectionsFromSeats(venue?.seats || []);
  const sections = source.every((section) => section.startAngle != null)
    ? source
    : placeSections(source, stage.kind);
  return { stage, sections, feetPerUnit: venue?.feetPerUnit || 0.42, scale: bowlScale(stage.kind) };
}

function polarPoint(cx, cy, radius, angle, scale) {
  return [cx + radius * scale.x * Math.cos(angle), cy + radius * scale.y * Math.sin(angle)];
}

export function wedgePath(section, cx = MAP_CENTER, cy = MAP_CENTER, scale = { x: 1, y: 1 }) {
  if (section.floorBox) {
    const box = section.floorBox;
    return `M ${box.x} ${box.y} H ${box.x + box.width} V ${box.y + box.height} H ${box.x} Z`;
  }
  const a0 = section.startAngle;
  const a1 = section.endAngle;
  const large = a1 - a0 > Math.PI ? 1 : 0;
  const [x0, y0] = polarPoint(cx, cy, section.outerRadius, a0, scale);
  const [x1, y1] = polarPoint(cx, cy, section.outerRadius, a1, scale);
  const [x2, y2] = polarPoint(cx, cy, section.innerRadius, a1, scale);
  const [x3, y3] = polarPoint(cx, cy, section.innerRadius, a0, scale);
  return `M ${x0} ${y0} A ${section.outerRadius * scale.x} ${section.outerRadius * scale.y} 0 ${large} 1 ${x1} ${y1} L ${x2} ${y2} A ${section.innerRadius * scale.x} ${section.innerRadius * scale.y} 0 ${large} 0 ${x3} ${y3} Z`;
}

export function wedgeLabelPoint(section, cx = MAP_CENTER, cy = MAP_CENTER, scale = { x: 1, y: 1 }) {
  if (section.floorBox) {
    const box = section.floorBox;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  }
  const angle = (section.startAngle + section.endAngle) / 2;
  const radius = (section.innerRadius + section.outerRadius) / 2;
  const [x, y] = polarPoint(cx, cy, radius, angle, scale);
  return { x, y };
}

export function seatPoint(section, rowIndex, seatIndex, center = { x: MAP_CENTER, y: MAP_CENTER }, scale = { x: 1, y: 1 }) {
  const rows = Math.max(1, section.rows);
  const seats = Math.max(1, section.seatsPerRow);
  if (section.floorBox) {
    const box = section.floorBox;
    return {
      x: box.x + ((seatIndex + 0.5) / seats) * box.width,
      y: box.y + ((rowIndex + 0.5) / rows) * box.height,
      angle: -Math.PI / 2,
      radius: 0,
    };
  }
  const radius = section.innerRadius + ((rowIndex + 0.5) / rows) * (section.outerRadius - section.innerRadius);
  const angle = section.startAngle + ((seatIndex + 0.5) / seats) * (section.endAngle - section.startAngle);
  const [x, y] = polarPoint(center.x, center.y, radius, angle, scale);
  return { x, y, angle, radius };
}

export function localSeatPoint(section, rowIndex, seatIndex) {
  const rows = Math.max(1, section.rows);
  const seats = Math.max(1, section.seatsPerRow);
  const floor = Boolean(section.floorBox) || section.ring === "floor" || section.kind === "ga";
  if (floor) {
    return {
      x: 108 + ((seatIndex + 0.5) / seats) * 784,
      y: 168 + ((rowIndex + 0.5) / rows) * 740,
    };
  }
  const t = seats === 1 ? 0.5 : seatIndex / (seats - 1);
  const y = 168 + ((rowIndex + 0.5) / rows) * 760;
  const half = 300 + (rowIndex / Math.max(1, rows - 1)) * 70;
  const bow = Math.sin(t * Math.PI) * 42;
  return {
    x: 500 + (t - 0.5) * half * 2,
    y: y - bow,
  };
}

export function localSeatRadius(section) {
  const seats = Math.max(1, section.seatsPerRow);
  const rows = Math.max(1, section.rows);
  return Math.max(3.4, Math.min(12, (760 / seats) * 0.34, (700 / rows) * 0.34));
}

export function stageDistanceFeet(venue, point) {
  const layout = layoutFor(venue);
  const stage = layout.stage;
  const sx = stage.x + stage.width / 2;
  const sy = stage.y + stage.height / 2;
  const feet = Math.round(Math.hypot(point.x - sx, point.y - sy) * layout.feetPerUnit);
  return Math.max(8, feet);
}

export function viewFromStage(venue, point) {
  const stage = layoutFor(venue).stage;
  const sx = stage.x + stage.width / 2;
  const sy = stage.y + stage.height / 2;
  const angle = Math.atan2(point.y - sy, point.x - sx);
  let delta = Math.abs(angle - stage.facing);
  while (delta > Math.PI) delta = Math.abs(delta - Math.PI * 2);
  if (stage.kind === "center") return "view around the stage";
  if (delta < 0.7) return "clear view";
  if (delta < 1.6) return "side view";
  return "behind the stage";
}

export function describeSeat(venue, section, seat) {
  const rowIndex = rowIndexOf(seat.row);
  const seatIndex = Math.max(0, Number(seat.number) - 1);
  const layout = layoutFor(venue);
  const point = seatPoint(section, rowIndex, seatIndex, mapCenter(layout.stage), layout.scale);
  const feet = stageDistanceFeet(venue, point);
  const row = seat.kind === "ga" ? "Floor" : `Row ${seat.row}`;
  return `${row}, ~${feet} ft from stage, ${viewFromStage(venue, point)}`;
}

function rowIndexOf(row) {
  const text = String(row || "A");
  if (/^\d+$/.test(text)) return Number(text);
  let n = 0;
  for (const char of text) n = n * 26 + (char.charCodeAt(0) - 64);
  return Math.max(0, n - 1);
}

export function bestAvailableNearStage(venue, soldSeatIds, seatAt) {
  const layout = layoutFor(venue);
  const sold = new Set(soldSeatIds || []);
  let best = null;
  for (const section of layout.sections) {
    for (let row = 0; row < section.rows; row += 1) {
      for (let number = 1; number <= section.seatsPerRow; number += 1) {
        const seat = seatAt(section, row, number);
        if (!seat || sold.has(seat.id)) continue;
        const point = seatPoint(section, row, number - 1, mapCenter(layout.stage), layout.scale);
        const feet = stageDistanceFeet(venue, point);
        if (!best || feet < best.feet) best = { seat, feet, sectionId: section.id };
      }
    }
  }
  return best;
}

export function attachDemoLayout(venue, stageKind = "end") {
  const stage = stageFor(stageKind);
  return {
    ...venue,
    stage,
    stageKind,
    feetPerUnit: 0.42,
    layoutVersion: 6,
    sections: placeSections(venue.sections || [], stageKind),
  };
}
