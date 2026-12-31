import { useRef, useState, type PointerEvent } from "react";
import { attachDemoLayout, bowlScale, layoutFor, mapCenter, placeSections, stageFor, tierColor, wedgePath } from "../../shared/venue-map.mjs";
import { StageMark } from "./SeatMap";
import type { SeatSection, StageKind, VenueMap } from "./lib/types";

export function VenueBuilder(props: { onSave: (venue: VenueMap) => void }) {
  const [name, setName] = useState("Built room");
  const [stageKind, setStageKind] = useState<StageKind>("end");
  const [sections, setSections] = useState<SeatSection[]>([]);
  const [rows, setRows] = useState("8");
  const [seatsPerRow, setSeatsPerRow] = useState("12");
  const [tier, setTier] = useState("Lower");
  const [price, setPrice] = useState("0.0500");
  const drag = useRef<{ angle: number; radius: number } | null>(null);
  const stage = stageFor(stageKind);
  const center = mapCenter(stage);
  const scale = bowlScale(stageKind);
  const preview = layoutFor({
    id: "preview",
    name,
    city: "",
    numbering: "",
    seats: [],
    stage,
    sections: placeSections(sections, stageKind),
  });

  function polar(event: PointerEvent<SVGSVGElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const x = ((event.clientX - box.left) / box.width) * 1000;
    const y = ((event.clientY - box.top) / box.height) * 1000;
    const dx = (x - center.x) / scale.x;
    const dy = (y - center.y) / scale.y;
    return { angle: Math.atan2(dy, dx), radius: Math.hypot(dx, dy) };
  }

  function addSection(startAngle: number, endAngle: number, innerRadius: number, outerRadius: number) {
    const index = sections.length + 1;
    const id = `S${String(index).padStart(2, "0")}`;
    setSections((current) => [...current, {
      id,
      name: `${tier} ${index}`,
      tier,
      rows: Math.max(1, Number(rows) || 1),
      seatsPerRow: Math.max(1, Number(seatsPerRow) || 1),
      priceLamports: Math.round((Number(price) || 0) * 1_000_000_000),
      kind: tier.toLowerCase().includes("floor") ? "ga" : "seat",
      ring: tier.toLowerCase().includes("floor") ? "floor" : undefined,
      startAngle: Math.min(startAngle, endAngle),
      endAngle: Math.max(startAngle, endAngle),
      innerRadius: Math.min(innerRadius, outerRadius),
      outerRadius: Math.max(innerRadius, outerRadius),
    }]);
  }

  return (
    <div className="card stack" data-testid="venue-builder">
      <h2>Build a venue map</h2>
      <p className="muted">Pick the stage, drag an arc for a section, then set the rows, seats, and tier. The saved map can be reused.</p>
      <label>Venue name<input aria-label="Builder venue name" value={name} onChange={(e) => setName(e.target.value)} /></label>
      <div className="row">
        {(["end", "center", "thrust"] as StageKind[]).map((kind) => (
          <button key={kind} className={`btn ${stageKind === kind ? "primary" : ""}`} type="button" onClick={() => setStageKind(kind)}>
            {kind === "end" ? "End stage" : kind === "center" ? "Center, in the round" : "Thrust"}
          </button>
        ))}
      </div>
      <div className="row">
        <label>Rows<input aria-label="Builder rows" type="number" min={1} value={rows} onChange={(e) => setRows(e.target.value)} /></label>
        <label>Seats per row<input aria-label="Builder seats per row" type="number" min={1} value={seatsPerRow} onChange={(e) => setSeatsPerRow(e.target.value)} /></label>
        <label>Tier<input aria-label="Builder tier" value={tier} onChange={(e) => setTier(e.target.value)} /></label>
        <label>Face, SOL<input aria-label="Builder price" value={price} onChange={(e) => setPrice(e.target.value)} /></label>
      </div>
      <svg
        className="venue-map"
        viewBox="0 0 1000 1000"
        aria-label="Venue builder map"
        onPointerDown={(event) => {
          drag.current = polar(event);
        }}
        onPointerUp={(event) => {
          if (!drag.current) return;
          const end = polar(event);
          const startAngle = drag.current.angle;
          const endAngle = Math.abs(end.angle - startAngle) < 0.15 ? startAngle + 0.45 : end.angle;
          const inner = Math.min(drag.current.radius, end.radius);
          const outer = Math.max(drag.current.radius, end.radius);
          addSection(startAngle, endAngle, inner < 80 ? 220 : inner, outer - inner < 30 ? inner + 80 : outer);
          drag.current = null;
        }}
      >
        <rect width="1000" height="1000" fill="#f7f1e6" />
        <ellipse cx={center.x} cy={center.y} rx={492 * scale.x} ry={492 * scale.y} fill="#efe4d2" />
        {preview.sections.map((section) => (
          <path key={section.id} d={wedgePath(section, center.x, center.y, scale)} fill={tierColor(section.tier)} stroke="#fffaf2" strokeWidth="3" />
        ))}
        <StageMark stage={stage} />
        <text x="500" y="980" textAnchor="middle" fontSize="22">Drag an arc to add a section</text>
      </svg>
      <button className="btn" type="button" onClick={() => addSection(-0.4, 0.4, 250, 330)}>Add section from these rows</button>
      <p className="muted">{sections.length} section{sections.length === 1 ? "" : "s"} · {sections.reduce((n, section) => n + section.rows * section.seatsPerRow, 0).toLocaleString()} seats</p>
      <button className="btn primary" type="button" disabled={!sections.length || !name.trim()} onClick={() => {
        const built = attachDemoLayout({
          id: `venue-${Date.now()}`,
          name: name.trim(),
          city: "Saved from the venue desk",
          numbering: "Built map",
          seats: [],
          sections,
          capacity: sections.reduce((n, section) => n + section.rows * section.seatsPerRow, 0),
          template: true,
          stageKind,
        }, stageKind);
        props.onSave({ ...built, stage: stageFor(stageKind), sections: placeSections(sections, stageKind), template: true });
      }}>Save venue template</button>
    </div>
  );
}
