import { useEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import { capacityOf, seatFromSection } from "../../shared/maps.mjs";
import {
  bestAvailableNearStage,
  bowlScale,
  describeSeat,
  layoutDisclaimer,
  layoutFor,
  localSeatPoint,
  localSeatRadius,
  mapCenter,
  tierColor,
  wedgeLabelPoint,
  wedgePath,
} from "../../shared/venue-map.mjs";
import type { EventRecord, Seat, SeatSection, StageShape, VenueMap } from "./lib/types";

const CANVAS_AFTER = 1600;

export function SeatMap(props: {
  event: EventRecord;
  venue: VenueMap | undefined;
  seatIds: string[];
  remaining: number;
  onToggle: (id: string) => void;
}) {
  const venue = props.venue;
  const layout = useMemo(() => (venue ? layoutFor(venue) : null), [venue]);
  const [sectionId, setSectionId] = useState<string | null>(null);
  const [focus, setFocus] = useState<string>("");
  const section = layout?.sections.find((item) => item.id === sectionId) || null;
  const seats = useMemo(() => (venue && section ? seatsForSection(venue, section) : []), [venue, section]);

  if (!venue || !layout) {
    return <p className="muted">This room has no map yet.</p>;
  }

  const capacity = capacityOf(venue);
  const disclaimer = layoutDisclaimer(venue, capacity);

  function seatAt(item: SeatSection, row: number, number: number): Seat | null {
    return seatIn(venue!, item, row, number);
  }

  function chooseBest() {
    const best = bestAvailableNearStage(venue!, props.event.soldSeatIds, seatAt);
    if (!best) return;
    const open = layout!.sections.find((item) => item.id === best.sectionId)!;
    setSectionId(best.sectionId);
    setFocus(describeSeat(venue!, open, best.seat));
    if (!props.seatIds.includes(best.seat.id)) props.onToggle(best.seat.id);
  }

  return (
    <div className="stack">
      {disclaimer ? <p className="muted" data-testid="map-disclaimer">{disclaimer}</p> : null}
      <div className="row">
        <button className="btn" type="button" onClick={chooseBest}>Best available near stage</button>
        {sectionId ? <button className="btn" type="button" onClick={() => { setSectionId(null); setFocus(""); }}>Back to the map</button> : null}
      </div>
      {focus ? <p className="banner" data-testid="seat-view">{focus}</p> : null}
      {!section ? (
        <VenueOverview
          venue={venue}
          event={props.event}
          sections={layout.sections}
          stage={layout.stage}
          onOpen={(id) => setSectionId(id)}
        />
      ) : (
        <SectionSeats
          venue={venue}
          event={props.event}
          section={section}
          seats={seats}
          seatIds={props.seatIds}
          remaining={props.remaining}
          onToggle={props.onToggle}
          onFocus={(seat) => setFocus(describeSeat(venue, section, seat))}
        />
      )}
    </div>
  );
}

function seatsForSection(venue: VenueMap, section: SeatSection): Seat[] {
  if (venue.sections?.length) {
    const seats: Seat[] = [];
    for (let row = 0; row < section.rows; row += 1) {
      for (let number = 1; number <= section.seatsPerRow; number += 1) seats.push(seatFromSection(section, row, number));
    }
    return seats;
  }
  return venue.seats.filter((seat) => seat.section === section.id);
}

function seatIn(venue: VenueMap, section: SeatSection, row: number, number: number): Seat | null {
  if (venue.sections?.length) return seatFromSection(section, row, number);
  const rows = [...new Set(venue.seats.filter((seat) => seat.section === section.id).map((seat) => seat.row))];
  const rowName = rows[row];
  return venue.seats.find((seat) => seat.section === section.id && seat.row === rowName && Number(seat.number) === number) || null;
}

function rowIndex(sectionSeats: Seat[], seat: Seat): number {
  const rows = [...new Set(sectionSeats.map((item) => item.row))];
  return Math.max(0, rows.indexOf(seat.row));
}

function VenueOverview(props: {
  venue: VenueMap;
  event: EventRecord;
  sections: SeatSection[];
  stage: StageShape;
  onOpen: (id: string) => void;
}) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [view, setView] = useState({ x: 0, y: 0, size: 1000 });
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ distance: number; size: number } | null>(null);
  const drag = useRef<{ x: number; y: number; viewX: number; viewY: number } | null>(null);
  const moved = useRef(false);
  const center = mapCenter(props.stage);
  const scale = bowlScale(props.stage.kind);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      setView((current) => {
        const size = Math.min(1000, Math.max(220, current.size * (event.deltaY > 0 ? 1.08 : 0.92)));
        const x = Math.min(1000 - size, Math.max(0, current.x + (current.size - size) / 2));
        const y = Math.min(1000 - size, Math.max(0, current.y + (current.size - size) / 2));
        return { x, y, size };
      });
    };
    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => svg.removeEventListener("wheel", onWheel);
  }, []);

  function openIfTap(id: string) {
    if (moved.current || pointers.current.size > 1) return;
    props.onOpen(id);
  }

  return (
    <div className="venue-map" data-testid="section-map">
      <svg
        ref={svgRef}
        viewBox={`${view.x} ${view.y} ${view.size} ${view.size}`}
        role="img"
        aria-label={`${props.venue.name} seat map`}
        onPointerDown={(event) => {
          pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
          if (pointers.current.size === 2) {
            const [a, b] = [...pointers.current.values()];
            pinch.current = { distance: Math.hypot(a.x - b.x, a.y - b.y), size: view.size };
            drag.current = null;
            moved.current = true;
          } else {
            moved.current = false;
            drag.current = { x: event.clientX, y: event.clientY, viewX: view.x, viewY: view.y };
          }
        }}
        onPointerMove={(event) => {
          if (!pointers.current.has(event.pointerId)) return;
          pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
          if (pointers.current.size === 2 && pinch.current) {
            const [a, b] = [...pointers.current.values()];
            const distance = Math.hypot(a.x - b.x, a.y - b.y) || 1;
            const size = Math.min(1000, Math.max(220, pinch.current.size * (pinch.current.distance / distance)));
            setView((current) => ({
              ...current,
              size,
              x: Math.min(1000 - size, Math.max(0, current.x + (current.size - size) / 2)),
              y: Math.min(1000 - size, Math.max(0, current.y + (current.size - size) / 2)),
            }));
            return;
          }
          if (!drag.current) return;
          const dx = event.clientX - drag.current.x;
          const dy = event.clientY - drag.current.y;
          if (Math.hypot(dx, dy) > 8) moved.current = true;
          const scalePx = view.size / (event.currentTarget.clientWidth || 1);
          setView((current) => ({
            ...current,
            x: Math.min(1000 - current.size, Math.max(0, drag.current!.viewX - dx * scalePx)),
            y: Math.min(1000 - current.size, Math.max(0, drag.current!.viewY - dy * scalePx)),
          }));
        }}
        onPointerUp={(event) => {
          pointers.current.delete(event.pointerId);
          if (pointers.current.size < 2) pinch.current = null;
          drag.current = null;
        }}
        onPointerCancel={(event) => {
          pointers.current.delete(event.pointerId);
          drag.current = null;
          pinch.current = null;
        }}
      >
        <rect x="0" y="0" width="1000" height="1000" fill="#f7f1e6" />
        <ellipse cx={center.x} cy={center.y} rx={492 * scale.x} ry={492 * scale.y} fill="#efe4d2" />
        {props.sections.some((section) => section.floorBox) ? null : (
          <g className="section-label">
            <ellipse cx={center.x} cy={center.y + 18} rx="168" ry="128" fill="#d7e0c8" stroke="#fffaf2" strokeWidth="4" />
            <text x={center.x} y={center.y + 24} textAnchor="middle" fontSize="22" fill="#3d5c4a">Field</text>
          </g>
        )}
        {props.sections.map((section) => {
          const sold = soldCount(props.event.soldSeatIds, section.id);
          const total = Math.max(1, section.rows * section.seatsPerRow);
          const open = Math.max(0, total - sold);
          const fill = open === 0 ? "#cfc6b8" : tierColor(section.tier);
          const label = wedgeLabelPoint(section, center.x, center.y, scale);
          const showLabel = section.floorBox || (section.endAngle! - section.startAngle!) > 0.08;
          return (
            <g key={section.id}>
              <path
                d={wedgePath(section, center.x, center.y, scale)}
                fill={fill}
                fillOpacity={open === 0 ? 0.45 : 0.55 + 0.4 * (open / total)}
                stroke="#fffaf2"
                strokeWidth="3"
                onPointerUp={() => openIfTap(section.id)}
              >
                <title>{`${section.name}: ${open.toLocaleString()} open`}</title>
              </path>
              <circle
                cx={label.x}
                cy={label.y}
                r={section.floorBox ? 36 : 16}
                fill="transparent"
                role="button"
                tabIndex={0}
                aria-label={section.name}
                onPointerUp={() => openIfTap(section.id)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") props.onOpen(section.id);
                }}
              />
              {showLabel ? (
                <text className="section-label" x={label.x} y={label.y + 4} textAnchor="middle" fontSize={section.floorBox ? 22 : 12} fill="#1c1915">
                  {section.floorBox ? section.name : section.id}
                </text>
              ) : null}
            </g>
          );
        })}
        <StageMark stage={props.stage} />
      </svg>
      <p className="muted">Pinch or scroll to zoom. Drag to pan. Tap a section to see its seats.</p>
      <ul className="tier-legend">
        {[...new Set(props.sections.map((section) => section.tier))].map((tier) => (
          <li key={tier}><span style={{ background: tierColor(tier) }} />{tier}</li>
        ))}
        <li><span style={{ background: "#cfc6b8" }} />Sold out</li>
      </ul>
    </div>
  );
}

export function StageMark(props: { stage: StageShape }) {
  const { stage } = props;
  if (stage.shape === "circle") {
    return (
      <g aria-label="Stage, in the round">
        <circle cx={stage.x + stage.width / 2} cy={stage.y + stage.height / 2} r={stage.width / 2} fill="#1c1915" />
        <text x={stage.x + stage.width / 2} y={stage.y + stage.height / 2 + 6} textAnchor="middle" fill="#f4efe6" fontSize="22">Stage</text>
      </g>
    );
  }
  return (
    <g aria-label={stage.kind === "thrust" ? "Stage, thrust" : "Stage, end stage"}>
      <rect x={stage.x} y={stage.y} width={stage.width} height={stage.height} rx="10" fill="#1c1915" />
      {stage.shape === "thrust" ? <rect x={stage.x + 28} y={stage.y + stage.height - 6} width={stage.width - 56} height="78" rx="8" fill="#1c1915" /> : null}
      <text x={stage.x + stage.width / 2} y={stage.y + 40} textAnchor="middle" fill="#f4efe6" fontSize="22">Stage</text>
    </g>
  );
}

function SectionSeats(props: {
  venue: VenueMap;
  event: EventRecord;
  section: SeatSection;
  seats: Seat[];
  seatIds: string[];
  remaining: number;
  onToggle: (id: string) => void;
  onFocus: (seat: Seat) => void;
}) {
  const canvas = props.seats.length > CANVAS_AFTER;
  return (
    <div className="stack">
      <p className="muted">{props.section.name}. Only this section is drawn, in rows facing the stage.</p>
      {canvas ? (
        <CanvasSeats {...props} />
      ) : (
        <svg className="seat-dots" viewBox="0 0 1000 1000" role="group" aria-label={`${props.section.name} seats`}>
          <rect width="1000" height="1000" fill="#f7f1e6" />
          <rect x="360" y="28" width="280" height="72" rx="12" fill="#1c1915" />
          <text x="500" y="72" textAnchor="middle" fill="#f4efe6" fontSize="28">Stage</text>
          {props.seats.map((seat) => {
            const point = localSeatPoint(props.section, rowIndex(props.seats, seat), Math.max(0, Number(seat.number) - 1));
            const sold = props.event.soldSeatIds.includes(seat.id);
            const picked = props.seatIds.includes(seat.id);
            const radius = localSeatRadius(props.section);
            const blocked = sold || (!picked && props.seatIds.length >= props.remaining);
            return (
              <circle
                key={seat.id}
                cx={point.x}
                cy={point.y}
                r={radius}
                className={`seat-dot ${sold ? "sold" : ""} ${picked ? "picked" : ""}`}
                role="button"
                tabIndex={sold ? -1 : 0}
                aria-label={seat.label}
                aria-disabled={blocked}
                onMouseEnter={() => props.onFocus(seat)}
                onClick={() => {
                  props.onFocus(seat);
                  if (!sold && (picked || props.seatIds.length < props.remaining)) props.onToggle(seat.id);
                }}
                onKeyDown={(event) => {
                  if (event.key !== "Enter" && event.key !== " ") return;
                  props.onFocus(seat);
                  if (!sold && (picked || props.seatIds.length < props.remaining)) props.onToggle(seat.id);
                }}
              />
            );
          })}
          {[...new Set(props.seats.map((seat) => seat.row))].map((row) => {
            const rowSeats = props.seats.filter((seat) => seat.row === row);
            const first = rowSeats[0];
            const last = rowSeats[rowSeats.length - 1];
            if (!first || !last) return null;
            const start = localSeatPoint(props.section, rowIndex(props.seats, first), Math.max(0, Number(first.number) - 1));
            const end = localSeatPoint(props.section, rowIndex(props.seats, last), Math.max(0, Number(last.number) - 1));
            const front = row === props.seats[0]?.row;
            const showAll = front && props.section.seatsPerRow <= 28;
            return (
              <g key={row} className="section-label">
                <text x={Math.max(18, start.x - 16)} y={start.y + 4} textAnchor="end" fontSize="16" fill="#6d6458">{row}</text>
                {showAll ? rowSeats.map((seat) => {
                  const point = localSeatPoint(props.section, rowIndex(props.seats, seat), Math.max(0, Number(seat.number) - 1));
                  return <text key={seat.id} x={point.x} y={point.y - localSeatRadius(props.section) - 6} textAnchor="middle" fontSize="12" fill="#6d6458">{seat.number}</text>;
                }) : (
                  <>
                    <text x={start.x} y={start.y - localSeatRadius(props.section) - 4} textAnchor="middle" fontSize="11" fill="#6d6458">{first.number}</text>
                    <text x={end.x} y={end.y - localSeatRadius(props.section) - 4} textAnchor="middle" fontSize="11" fill="#6d6458">{last.number}</text>
                  </>
                )}
              </g>
            );
          })}
        </svg>
      )}
    </div>
  );
}

function CanvasSeats(props: {
  venue: VenueMap;
  event: EventRecord;
  section: SeatSection;
  seats: Seat[];
  seatIds: string[];
  remaining: number;
  onToggle: (id: string) => void;
  onFocus: (seat: Seat) => void;
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const radius = localSeatRadius(props.section);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#f7f1e6";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#1c1915";
    ctx.fillRect(360, 28, 280, 72);
    ctx.fillStyle = "#f4efe6";
    ctx.font = "28px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("Stage", 500, 74);
    for (const seat of props.seats) {
      const point = localSeatPoint(props.section, rowIndex(props.seats, seat), Math.max(0, Number(seat.number) - 1));
      const sold = props.event.soldSeatIds.includes(seat.id);
      const picked = props.seatIds.includes(seat.id);
      ctx.beginPath();
      ctx.fillStyle = sold ? "#cfc6b8" : picked ? "#1c1915" : "#fffaf2";
      ctx.strokeStyle = "#1c1915";
      ctx.arc(point.x, point.y, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.fillStyle = "#6d6458";
    ctx.font = "16px sans-serif";
    ctx.textAlign = "right";
    for (const row of new Set(props.seats.map((seat) => seat.row))) {
      const first = props.seats.find((seat) => seat.row === row);
      if (!first) continue;
      const point = localSeatPoint(props.section, rowIndex(props.seats, first), Math.max(0, Number(first.number) - 1));
      ctx.fillText(row, point.x - 16, point.y + 5);
    }
  }, [props.seats, props.event.soldSeatIds, props.seatIds, props.section, radius]);

  function nearest(event: MouseEvent<HTMLCanvasElement> | ReactPointerEvent<HTMLCanvasElement>) {
    const canvas = ref.current;
    if (!canvas) return;
    const box = canvas.getBoundingClientRect();
    const x = ((event.clientX - box.left) / box.width) * 1000;
    const y = ((event.clientY - box.top) / box.height) * 1000;
    let best: Seat | null = null;
    let bestDist = Math.max(14, radius + 4);
    for (const seat of props.seats) {
      const point = localSeatPoint(props.section, rowIndex(props.seats, seat), Math.max(0, Number(seat.number) - 1));
      const dist = Math.hypot(point.x - x, point.y - y);
      if (dist < bestDist) {
        best = seat;
        bestDist = dist;
      }
    }
    if (!best) return;
    props.onFocus(best);
    const sold = props.event.soldSeatIds.includes(best.id);
    const picked = props.seatIds.includes(best.id);
    if (event.type === "click" && !sold && (picked || props.seatIds.length < props.remaining)) props.onToggle(best.id);
  }

  return (
    <canvas
      ref={ref}
      className="seat-canvas"
      width={1000}
      height={1000}
      aria-label={`${props.section.name} seats`}
      onMouseMove={nearest}
      onClick={nearest}
    />
  );
}

function soldCount(soldSeatIds: string[], sectionId: string) {
  const prefix = `${sectionId}-`;
  return soldSeatIds.filter((id) => id.startsWith(prefix)).length;
}

export function visibleSeats(event: EventRecord, venue: VenueMap | undefined, sectionId: string | null): Seat[] {
  if (event.seats.length) return event.seats;
  if (!venue || !sectionId) return [];
  const section = layoutFor(venue).sections.find((item) => item.id === sectionId);
  return section ? seatsForSection(venue, section) : [];
}
