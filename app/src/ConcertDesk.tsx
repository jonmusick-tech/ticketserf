import { useEffect, useMemo, useState } from "react";
import { concertStatus, duplicateConcert, parseVenueImport, salesCount, tiersFromVenue, buildConcert } from "../../shared/concerts.mjs";
import { capacityOf } from "../../shared/maps.mjs";
import { layoutDisclaimer } from "../../shared/venue-map.mjs";
import { formatSol, formatUsdFromLamports } from "./lib/seed";
import type { EventRecord, LedgerState, PriceTier, VenueMap } from "./lib/types";

function localDate(ms: number): string {
  const date = new Date(ms - new Date(ms).getTimezoneOffset() * 60000);
  return date.toISOString().slice(0, 10);
}

function localTime(ms: number): string {
  const date = new Date(ms - new Date(ms).getTimezoneOffset() * 60000);
  return date.toISOString().slice(11, 16);
}

function localDateTime(ms: number): string {
  return `${localDate(ms)}T${localTime(ms)}`;
}

function combine(date: string, time: string): number {
  const ms = new Date(`${date}T${time}`).getTime();
  if (!Number.isFinite(ms)) throw new Error("A concert needs a date and a time.");
  return ms;
}

function solInput(lamports: number): string {
  return (lamports / 1_000_000_000).toFixed(4);
}

export function ConcertSwitcher(props: {
  state: LedgerState;
  selectedId: string;
  onSelect: (id: string) => void;
}) {
  return (
    <div className="card stack" data-testid="concert-switcher">
      <h2>Concerts</h2>
      <p className="muted">Pick a show. The desk below follows that concert.</p>
      <div className="concert-list">
        {props.state.events.map((event) => {
          const status = concertStatus(props.state, event);
          const sold = salesCount(props.state, event);
          return (
            <button
              key={event.id}
              type="button"
              className={`concert-row ${props.selectedId === event.id ? "active" : ""}`}
              aria-pressed={props.selectedId === event.id}
              onClick={() => props.onSelect(event.id)}
            >
              <strong>{event.title}</strong>
              <span>{status}</span>
              <span>{sold} sold</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function ConcertSetup(props: {
  state: LedgerState;
  source?: EventRecord | null;
  onSaveVenue: (venue: VenueMap) => Promise<void> | void;
  onCreate: (event: EventRecord) => Promise<void> | void;
  onClose: () => void;
}) {
  const saved = props.state.venues.filter((venue) => !venue.id.endsWith("-demo"));
  const big = props.state.venues.filter((venue) => venue.id.endsWith("-demo"));
  const initialVenue = props.source
    ? props.state.venues.find((venue) => venue.id === props.source?.venueId) || saved[0]
    : saved[0];
  const start = props.source ? props.source.startsAt + 7 * 24 * 3600_000 : Date.now() + 14 * 24 * 3600_000;
  const [title, setTitle] = useState(props.source?.title || "Northline Assembly — Late Set");
  const [venueId, setVenueId] = useState(initialVenue?.id || "harborlight");
  const [date, setDate] = useState(localDate(start));
  const [time, setTime] = useState(props.source ? localTime(props.source.startsAt) : "20:00");
  const [tiers, setTiers] = useState<PriceTier[]>(() => {
    if (props.source?.priceTiers?.length && initialVenue?.id === props.source.venueId) return props.source.priceTiers;
    return initialVenue ? tiersFromVenue(initialVenue) : [];
  });
  const [fullRefundUntil, setFullRefundUntil] = useState(localDateTime(props.source?.fullRefundUntil || start - 2 * 24 * 3600_000));
  const [partialRefundUntil, setPartialRefundUntil] = useState(localDateTime(props.source?.partialRefundUntil || start - 12 * 3600_000));
  const [partialPercent, setPartialPercent] = useState(String(Math.round((props.source?.partialRefundBps ?? 5_000) / 100)));
  const [feeBearer, setFeeBearer] = useState<EventRecord["feeBearer"]>(props.source?.feeBearer || "buyer");
  const [cancelFeeBearer, setCancelFeeBearer] = useState<EventRecord["cancelFeeBearer"]>(props.source?.cancelFeeBearer || "artist");
  const [importName, setImportName] = useState("Side Room");
  const [importText, setImportText] = useState("section,row,number,kind\nORCH,A,1,seat\nORCH,A,2,seat");
  const [error, setError] = useState("");

  const venue = props.state.venues.find((item) => item.id === venueId);
  const adding = venueId === "new";

  useEffect(() => {
    if (!venue || adding) return;
    if (props.source?.priceTiers?.length && venue.id === props.source.venueId) {
      setTiers(props.source.priceTiers);
      return;
    }
    setTiers(tiersFromVenue(venue));
  }, [venueId]);

  const venueOptions = useMemo(() => ({ saved, big }), [props.state.venues]);

  async function importVenue() {
    try {
      const parsed = parseVenueImport(importText, importName.trim() || "Imported room");
      await props.onSaveVenue(parsed);
      setVenueId(parsed.id);
      setTiers(tiersFromVenue(parsed));
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function save(saleStatus: "draft" | "on-sale") {
    try {
      if (!venue) throw new Error("Pick a venue, or add one.");
      if (!title.trim()) throw new Error("A concert needs a title.");
      const startsAt = combine(date, time);
      const priceTiers = tiers.map((tier) => ({ ...tier, priceLamports: tier.priceLamports }));
      const event = props.source
        ? duplicateConcert(props.source, {
            id: `evt-${Date.now()}`,
            title: title.trim(),
            venue,
            startsAt,
            priceTiers,
          })
        : buildConcert({
            id: `evt-${Date.now()}`,
            title: title.trim(),
            venue,
            startsAt,
            priceTiers,
            saleStatus,
            fullRefundUntil: new Date(fullRefundUntil).getTime(),
            partialRefundUntil: new Date(partialRefundUntil).getTime(),
            partialRefundBps: Number(partialPercent) * 100,
            feeBearer,
            cancelFeeBearer,
          });
      event.saleStatus = saleStatus;
      event.fullRefundUntil = new Date(fullRefundUntil).getTime();
      event.partialRefundUntil = new Date(partialRefundUntil).getTime();
      event.partialRefundBps = Number(partialPercent) * 100;
      event.feeBearer = feeBearer;
      event.cancelFeeBearer = cancelFeeBearer;
      event.priceTiers = priceTiers;
      event.facePriceLamports = Math.min(...priceTiers.map((tier) => tier.priceLamports));
      if (!venue.sections?.length) {
        event.seats = venue.seats.map((seat) => {
          const tier = priceTiers.find((item) => item.sections.includes(seat.section) || item.name === seat.section);
          return { ...seat, priceLamports: tier?.priceLamports ?? seat.priceLamports };
        });
      }
      await props.onCreate(event);
      props.onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <div className="card stack" data-testid="concert-form">
      <h2>{props.source ? "Duplicate concert" : "Set up concert"}</h2>
      <p className="muted">
        {props.source
          ? "The copy keeps this show’s prices, refund policy, and fee setting. Pick a new date, and a venue if the tour moved."
          : "A short form. The seat map comes from the venue. Nothing is minted until a fan buys."}
      </p>
      <label>Title<input aria-label="Concert title" value={title} onChange={(e) => setTitle(e.target.value)} /></label>
      <label>Venue
        <select aria-label="Venue" value={venueId} onChange={(e) => setVenueId(e.target.value)}>
          <optgroup label="Saved venues">
            {venueOptions.saved.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </optgroup>
          <optgroup label="Demo big-venue layouts">
            {venueOptions.big.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </optgroup>
          <option value="new">Add new venue</option>
        </select>
      </label>
      {venue?.inspiredBy ? <p className="muted">{layoutDisclaimer(venue, capacityOf(venue))}</p> : null}
      {adding ? (
        <div className="stack">
          <label>New venue name<input aria-label="New venue name" value={importName} onChange={(e) => setImportName(e.target.value)} /></label>
          <label>CSV or seat map
            <textarea aria-label="CSV or seat map" rows={5} value={importText} onChange={(e) => setImportText(e.target.value)} />
          </label>
          <button className="btn" type="button" onClick={() => void importVenue()}>Import venue</button>
        </div>
      ) : null}
      <div className="row">
        <label>Date<input aria-label="Concert date" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
        <label>Time<input aria-label="Concert time" type="time" value={time} onChange={(e) => setTime(e.target.value)} /></label>
      </div>
      <div className="stack">
        <strong>Price tiers</strong>
        {tiers.map((tier) => (
          <label key={tier.id}>
            {tier.name} face, SOL
            <input
              aria-label={`Price for ${tier.name}`}
              value={solInput(tier.priceLamports)}
              onChange={(e) => {
                const next = e.target.value;
                setTiers((current) => current.map((item) => item.id === tier.id ? { ...item, priceLamports: Number.isFinite(Number(next)) ? Math.round(Number(next) * 1_000_000_000) : item.priceLamports } : item));
              }}
            />
            <span className="muted">{formatUsdFromLamports(tier.priceLamports)} pretend dollars · {formatSol(tier.priceLamports)}</span>
          </label>
        ))}
      </div>
      <label>Full refund until
        <input aria-label="Full refund until" type="datetime-local" value={fullRefundUntil} onChange={(e) => setFullRefundUntil(e.target.value)} />
      </label>
      <label>Partial refund until
        <input aria-label="Partial refund until" type="datetime-local" value={partialRefundUntil} onChange={(e) => setPartialRefundUntil(e.target.value)} />
      </label>
      <label>Partial refund percent
        <input aria-label="Partial refund percent" type="number" min={0} max={100} value={partialPercent} onChange={(e) => setPartialPercent(e.target.value)} />
      </label>
      <label>Voluntary return processing fee
        <select aria-label="Voluntary return processing fee" value={feeBearer} onChange={(e) => setFeeBearer(e.target.value as EventRecord["feeBearer"])}>
          <option value="buyer">Fan covers the fee</option>
          <option value="artist">Artist covers the fee</option>
        </select>
      </label>
      <label>Cancelled show refund
        <select aria-label="Cancelled show refund" value={cancelFeeBearer} onChange={(e) => setCancelFeeBearer(e.target.value as EventRecord["cancelFeeBearer"])}>
          <option value="artist">Full refund, artist covers the fee</option>
          <option value="buyer">Refund minus the processing fee</option>
        </select>
      </label>
      {error ? <p className="banner warn" role="alert">{error}</p> : null}
      <div className="row">
        <button className="btn" type="button" onClick={() => void save("draft")}>Save draft</button>
        <button className="btn primary" type="button" onClick={() => void save("on-sale")}>Put on sale</button>
        <button className="btn" type="button" onClick={props.onClose}>Close</button>
      </div>
    </div>
  );
}
