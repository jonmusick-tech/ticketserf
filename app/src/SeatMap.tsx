import { useMemo, useState } from "react";
import { capacityOf, seatsInSection, soldInSection } from "../../shared/maps.mjs";
import type { EventRecord, Seat, VenueMap } from "./lib/types";

export function SeatMap(props: {
  event: EventRecord;
  venue: VenueMap | undefined;
  seatIds: string[];
  remaining: number;
  onToggle: (id: string) => void;
}) {
  const venue = props.venue;
  const sectioned = Boolean(venue?.sections?.length);
  const [sectionId, setSectionId] = useState<string | null>(null);
  const sectionSeats = useMemo(() => {
    if (!venue || !sectionId) return [];
    return seatsInSection(venue, sectionId);
  }, [venue, sectionId]);

  if (!sectioned) {
    return (
      <div className="seatmap">
        {props.event.seats.map((seat) => (
          <SeatButton key={seat.id} seat={seat} event={props.event} seatIds={props.seatIds} remaining={props.remaining} onToggle={props.onToggle} />
        ))}
      </div>
    );
  }

  const capacity = venue ? capacityOf(venue) : 0;
  return (
    <div className="stack">
      <p className="banner warn">{venue?.layoutNote}. Inspired by {venue?.inspiredBy}. About {capacity.toLocaleString()} seats. Not an official chart, and no venue logo.</p>
      {!sectionId ? (
        <div className="section-map" data-testid="section-map">
          {venue!.sections!.map((section) => {
            const sold = soldInSection(props.event.soldSeatIds, section.id);
            const total = section.rows * section.seatsPerRow;
            return (
              <button key={section.id} className="section-tile" type="button" onClick={() => setSectionId(section.id)}>
                <strong>{section.name}</strong>
                <span>{total - sold} open</span>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="stack">
          <button className="btn" type="button" onClick={() => setSectionId(null)}>Back to sections</button>
          <p className="muted">Section {sectionId}. Only this section is drawn, so a 100,000-seat room stays usable.</p>
          <div className="seatmap">
            {sectionSeats.map((seat) => (
              <SeatButton key={seat.id} seat={seat} event={props.event} seatIds={props.seatIds} remaining={props.remaining} onToggle={props.onToggle} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function visibleSeats(event: EventRecord, venue: VenueMap | undefined, sectionId: string | null): Seat[] {
  if (event.seats.length) return event.seats;
  if (venue && sectionId) return seatsInSection(venue, sectionId);
  return [];
}

function SeatButton(props: {
  seat: Seat;
  event: EventRecord;
  seatIds: string[];
  remaining: number;
  onToggle: (id: string) => void;
}) {
  const sold = props.event.soldSeatIds.includes(props.seat.id);
  const picked = props.seatIds.includes(props.seat.id);
  return (
    <button
      className={`seat ${sold ? "sold" : ""} ${picked ? "picked" : ""}`}
      disabled={sold || (!picked && props.seatIds.length >= props.remaining)}
      onClick={() => props.onToggle(props.seat.id)}
    >
      {props.seat.label}
    </button>
  );
}
