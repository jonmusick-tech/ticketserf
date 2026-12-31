import { useEffect, useRef, useState } from "react";
import { ticketDataUri } from "./lib/art";
import { DEMO_ONLY, fetchState, loadGateCache, loadRehearsal, postAction, saveRehearsal, type ApiHealth } from "./lib/api";
import { shortAddr } from "./lib/identity";
import { buildGatePayload, consumeScan, currentWindow, parseGatePayload, payloadToQr, QR_WINDOW_SEC, verifyGatePayload } from "./lib/qr";
import { adjacentSuggestions, buySeat, buySeats, claimTicket, createClaim, eventCapacity, gateLabel, joinWaitlist, listTicket, payoutHoldUntil, refundPolicyText, refundQuote, returnTicket, revokeClaim, scanTicket, transferTicket, type ScanAction } from "./lib/rules";
import { cancelSummary, executeDueSweeps, scheduleSweep, undoSweep, venueSeatCount } from "./lib/sweeps";
import { mintCostEstimate } from "../../shared/costs.mjs";
import { settlementReport } from "../../shared/settlement.mjs";
import { capacityOf, findSeat, seatsInSection } from "../../shared/maps.mjs";
import { faceForSeat } from "../../shared/concerts.mjs";
import { ConcertSetup, ConcertSwitcher } from "./ConcertDesk";
import { SeatMap } from "./SeatMap";
import { VenueBuilder } from "./VenueBuilder";
import { layoutDisclaimer } from "../../shared/venue-map.mjs";
import { SweepConfirm } from "./SweepConfirm";
import { captureFrame, feedback, loadHolderPhotos, readQrFromVideo, saveHolderPhoto } from "./lib/scan";
import { allIn, formatSol, formatUsdFromLamports } from "./lib/seed";
import type { ClaimRecord, EventRecord, LedgerState, Role, Session, TicketRecord, VenueMap } from "./lib/types";
import { addPasskey, clearSoftWallet, ensureSoftWallet, getSoftWallet } from "./lib/wallet";

type View = "home" | "event" | "fan" | "artist" | "venue" | "gate" | "claim";

const OFFLINE_PUNCHES = "ticketserf.offline.punches";

function useHash(): [View, string | null, (v: View, id?: string) => void] {
  const parse = () => {
    const raw = location.hash.replace(/^#\/?/, "");
    const [view, id] = raw.split("/");
    const allowed: View[] = ["home", "event", "fan", "artist", "venue", "gate", "claim"];
    return {
      view: (allowed.includes(view as View) ? view : "home") as View,
      id: id || null,
    };
  };
  const [{ view, id }, set] = useState(parse);
  useEffect(() => {
    const on = () => set(parse());
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return [view, id, (v, nextId) => { location.hash = nextId ? `#/${v}/${nextId}` : `#/${v}`; }];
}

export default function App() {
  const [view, eventId, go] = useHash();
  const [state, setState] = useState<LedgerState | null>(null);
  const [health, setHealth] = useState<ApiHealth | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [notice, setNotice] = useState<string>("");
  const [email, setEmail] = useState("fan@example.test");
  const [online, setOnline] = useState(typeof navigator === "undefined" ? true : navigator.onLine);

  async function refresh() {
    const next = await fetchState();
    if (DEMO_ONLY || next.health?.mode === "rehearsal") {
      executeDueSweeps(next.state);
      saveRehearsal(next.state);
    }
    setState(next.state);
    setHealth(next.health);
  }

  useEffect(() => {
    refresh().catch((err) => setNotice(String(err.message || err)));
    const wallet = getSoftWallet();
    if (wallet) {
      setSession({ role: "fan", address: wallet.address, label: wallet.email, email: wallet.email, kind: "soft" });
    }
    const sync = () => { refresh().catch((err) => setNotice(String(err.message || err))); };
    const goOnline = () => {
      setOnline(true);
      void (async () => {
        const queued = JSON.parse(localStorage.getItem(OFFLINE_PUNCHES) || "[]") as { ticketId: string; eventId: string; gate: string; action?: string; owner?: string }[];
        if (queued.length && !DEMO_ONLY) {
          for (const item of queued) {
            await fetch("/api/punch", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify(item),
            }).catch(() => null);
          }
        }
        if (queued.length) localStorage.removeItem(OFFLINE_PUNCHES);
        await refresh();
      })().catch((err) => setNotice(String(err.message || err)));
    };
    const goOffline = () => setOnline(false);
    window.addEventListener("focus", sync);
    window.addEventListener("hashchange", sync);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      window.removeEventListener("focus", sync);
      window.removeEventListener("hashchange", sync);
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, []);

  const event = state?.events.find((e) => e.id === eventId) || null;

  function login(role: Role) {
    const wallet = ensureSoftWallet(email);
    setSession({
      role,
      address: role === "gate" ? "gate-demo" : wallet.address,
      label: role === "gate" ? "Door serf" : wallet.email,
      email: wallet.email,
      kind: "soft",
    });
    setNotice(role === "gate" ? "Door list accepted. Please be kind to the scanner." : "Soft wallet ready. No seed phrase. Please do not tattoo the browser storage.");
  }

  async function offerPasskey() {
    const result = await addPasskey(session?.email || email);
    if (result === "added") setNotice("Passkey saved on this device. The email wallet was already signed in.");
    else if (result === "unsupported") setNotice("This browser has no passkey prompt. The email wallet still works.");
    else if (result === "timeout") setNotice("The passkey prompt took too long. The email wallet is already signed in.");
    else setNotice("Passkey skipped. The email wallet is already signed in.");
  }

  function logout() {
    clearSoftWallet();
    setSession(null);
  }

  async function connectExternal() {
    const provider = (window as unknown as { solana?: { connect: () => Promise<{ publicKey: { toString: () => string } }> } }).solana;
    if (!provider) {
      setNotice("No browser wallet answered. The email wallet still works, and it does not ask for a seed phrase.");
      return;
    }
    const resp = await provider.connect();
    setSession({
      role: "fan",
      address: resp.publicKey.toString(),
      label: "Browser wallet",
      kind: "external",
    });
    setNotice("Browser wallet connected. Gate codes still need this wallet to sign, or use the email wallet for the door demo.");
  }

  async function mutate(path: string, body: unknown, local: (s: LedgerState) => LedgerState | Promise<LedgerState>) {
    try {
      const healthNow = health;
      if (healthNow && healthNow.mode !== "rehearsal") {
        const result = await postAction<{ state: LedgerState }>(path, body, () => ({ state: state! }));
        setState(result.state);
      } else {
        const current = structuredClone(state || loadRehearsal());
        const next = await local(current);
        saveRehearsal(next);
        setState(next);
      }
      setNotice("");
    } catch (err) {
      setNotice(err instanceof Error ? err.message : String(err));
    }
  }

  if (!state) {
    return <main className="app-shell"><p>The serf is fetching the ledger…</p></main>;
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="#/home" onClick={() => go("home")}>
          <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" />
          <div>
            <strong>TicketSerf</strong>
            <span>Serving fans, not fees. We work here. We do not own the room.</span>
          </div>
        </a>
        <nav className="nav" aria-label="Roles">
          {(["home", "fan", "artist", "venue", "gate"] as View[]).map((v) => (
            <button key={v} className={view === v ? "active" : ""} onClick={() => go(v)}>
              {v === "home" ? "Shows" : v}
            </button>
          ))}
        </nav>
      </header>

      <div className="banner demo">
        Demo, devnet/test only, no real money.
        {DEMO_ONLY || health?.mode === "rehearsal"
          ? " This page keeps a ledger in your browser. Card checkout is a dry-run. No server is required."
          : ` Cluster: ${health?.cluster || "unknown"} · ledger: ${health?.mode || "…"} · RPC: ${health?.rpc || "n/a"} · Stripe: ${health?.stripe || "dry-run"}${health?.programId ? ` · program ${shortAddr(health.programId)}` : ""}.`}
      </div>
      {notice ? <div className="banner warn" role="alert">{notice}</div> : null}
      {!online ? (
        <div className="banner warn" role="status">
          {state.tickets.some((t) => t.owner === session?.address)
            ? "Offline, ticket ready. The gate code is signed on this phone. Buying still needs a connection."
            : "Offline. Buying needs a connection. A ticket already on this phone can still show its gate code."}
        </div>
      ) : null}
      {session?.kind === "soft" ? (
        <div className="row passkey-row">
          <button className="btn" type="button" onClick={() => offerPasskey()}>Add a passkey</button>
          <span className="muted">Optional. The wallet is already open.</span>
        </div>
      ) : null}

      {view === "home" && <Home state={state} onOpen={(id) => go("event", id)} />}
      {view === "event" && event && (
        <EventPage
          event={event}
          venue={state.venues.find((item) => item.id === event.venueId)}
          capacity={eventCapacity(state, event)}
          session={session}
          email={email}
          setEmail={setEmail}
          onLogin={() => login("fan")}
          online={online}
          held={state.tickets.filter((t) => t.eventId === event.id && t.owner === session?.address && t.status !== "void" && (t.kind === "seat" || t.kind === "ga")).length}
          waitlistNote={(() => {
            const entry = state.waitlist.find((item) => item.eventId === event.id && item.owner === session?.address && (item.status === "waiting" || item.status === "offered"));
            if (!entry) return "";
            if (entry.status === "offered") return `A seat opened for you: ${entry.offeredSeatId}. Buy it before the offer moves on.`;
            const ahead = state.waitlist.filter((item) => item.eventId === event.id && item.status === "waiting" && item.joinedAt < entry.joinedAt).length;
            return `You are on the waitlist. ${ahead} ${ahead === 1 ? "person is" : "people are"} ahead of you.`;
          })()}
          onWaitlist={async () => {
            if (!session) return setNotice("Sign in to join the waitlist.");
            await mutate("/api/waitlist", { eventId: event.id, owner: session.address, email: session.email || email }, (s) => {
              joinWaitlist(s, event.id, session.address, session.email || email);
              return s;
            });
          }}
          onBuy={async (seatIds, payment) => {
            if (!session) return setNotice("Sign in first. The seat will wait. Probably.");
            if (!navigator.onLine) return setNotice("Buying needs a connection. The seat map can wait until the radio returns.");
            await mutate("/api/buy", {
              eventId: event.id,
              seatIds,
              seatId: seatIds[0],
              owner: session.address,
              ownerLabel: session.label,
              email: session.email || email,
              payment,
            }, (s) => buySeats(s, {
              eventId: event.id,
              seatIds,
              owner: session.address,
              ownerLabel: session.label,
              email: session.email || email,
              payment,
            }));
          }}
          onDraw={async () => {
            if (!session) return setNotice("Sign in to enter the drawing.");
            await mutate("/api/draw/enter", { eventId: event.id, owner: session.address }, (s) => {
              const ev = s.events.find((e) => e.id === event.id)!;
              if (!ev.drawEntries.includes(session.address)) ev.drawEntries.push(session.address);
              return s;
            });
          }}
        />
      )}
      {view === "fan" && (
        <FanPage
          state={state}
          session={session}
          email={email}
          setEmail={setEmail}
          onLogin={() => login("fan")}
          onExternal={connectExternal}
          onLogout={logout}
          onTransfer={async (ticketId, to) => {
            if (!session) return;
            await mutate("/api/transfer", { ticketId, owner: session.address, newOwner: to, newLabel: to }, (s) =>
              transferTicket(s, ticketId, session.address, to, to),
            );
          }}
          onList={async (ticketId, price) => {
            if (!session) return;
            await mutate("/api/list", { ticketId, owner: session.address, price }, (s) =>
              listTicket(s, ticketId, session.address, price),
            );
          }}
          onClaim={async (ticketId, friendEmail) => {
            if (!session) return null;
            try {
              const result = await postAction<{ claim: ClaimRecord; state: LedgerState }>(
                "/api/claim/create",
                { ticketId, owner: session.address, friendEmail },
                () => {
                  const current = structuredClone(state);
                  const claim = createClaim(current, ticketId, session.address, friendEmail);
                  saveRehearsal(current);
                  return { claim, state: current };
                },
              );
              setState(result.state);
              setNotice("Claim link ready. This demo shows it on screen. It does not send email.");
              return result.claim;
            } catch (err) {
              setNotice(err instanceof Error ? err.message : String(err));
              return null;
            }
          }}
          onRevoke={async (ticketId) => {
            if (!session) return;
            await mutate("/api/claim/revoke", { ticketId, owner: session.address }, (s) =>
              revokeClaim(s, ticketId, session.address),
            );
          }}
          onReturn={async (ticketId) => {
            if (!session) return;
            await mutate("/api/return", { ticketId, holder: session.address }, (s) => {
              returnTicket(s, ticketId, session.address);
              return s;
            });
          }}
        />
      )}
      {view === "claim" && (
        <ClaimPage
          state={state}
          token={eventId || ""}
          onClaimed={(nextSession) => {
            setSession(nextSession);
            go("fan");
          }}
          onNotice={setNotice}
          onState={setState}
          health={health}
        />
      )}
      {view === "artist" && (
        <ArtistPage
          state={state}
          session={session}
          email={email}
          setEmail={setEmail}
          onLogin={() => login("artist")}
          onCreate={async (draft) => {
            await mutate("/api/events", draft, (s) => {
              s.events.push(draft);
              return s;
            });
          }}
          onVenue={async (venue) => {
            await mutate("/api/venues", venue, (s) => {
              s.venues = s.venues.filter((item) => item.id !== venue.id).concat(venue);
              return s;
            });
          }}
          onRules={async (id, patch) => {
            await mutate("/api/events/rules", { id, patch }, (s) => {
              const ev = s.events.find((e) => e.id === id);
              if (ev) Object.assign(ev, patch);
              return s;
            });
          }}
          onPass={async (eventId, owner) => {
            await mutate("/api/pass", { eventId, owner }, async (s) => {
              const ev = s.events.find((e) => e.id === eventId)!;
              const seatId = `PASS-${s.tickets.length + 1}`;
              ev.seats.push({ id: seatId, section: "PASS", row: "X", number: "1", label: seatId, kind: "backstage", priceLamports: 0 });
              return buySeat(s, { eventId, seatId, owner, ownerLabel: owner, email: owner, payment: "comp" });
            });
          }}
          onSweep={async (body) => {
            await mutate("/api/sweeps/schedule", body, (s) => {
              scheduleSweep(s, body);
              return s;
            });
          }}
          onUndo={async (sweepId) => {
            await mutate("/api/sweeps/undo", { sweepId, actor: session?.label || "artist" }, (s) => undoSweep(s, sweepId, session?.label || "artist"));
          }}
          onAirdrop={async (artistId, owner) => {
            await mutate("/api/airdrop", { artistId, owner }, async (s) => {
              const held = s.tickets.filter((t) => {
                const ev = s.events.find((e) => e.id === t.eventId);
                return ev?.artistId === artistId && t.owner === owner && t.status !== "void";
              });
              if (held.length < 2) throw new Error("Loyalty airdrops wait until this wallet holds two tickets from the same artist.");
              const ev = s.events.find((e) => e.artistId === artistId)!;
              const seatId = `UP-${s.tickets.length + 1}`;
              ev.seats.push({ id: seatId, section: "UP", row: "X", number: "1", label: seatId, kind: "upgrade", priceLamports: 0 });
              return buySeat(s, { eventId: ev.id, seatId, owner, ownerLabel: owner, email: owner, payment: "comp" });
            });
          }}
        />
      )}
      {view === "venue" && (
        <VenuePage
          state={state}
          session={session}
          email={email}
          setEmail={setEmail}
          onLogin={() => login("venue")}
          onSweep={async (body) => {
            await mutate("/api/sweeps/schedule", body, (s) => {
              scheduleSweep(s, body);
              return s;
            });
          }}
          onUndo={async (sweepId) => {
            await mutate("/api/sweeps/undo", { sweepId, actor: session?.label || "venue" }, (s) => undoSweep(s, sweepId, session?.label || "venue"));
          }}
          onSaveVenue={async (venue) => {
            await mutate("/api/venues", venue, (s) => {
              s.venues = s.venues.filter((item) => item.id !== venue.id).concat(venue);
              return s;
            });
          }}
          onStaff={async (eventId, staff) => {
            await mutate("/api/gate/assign", { eventId, staff }, (s) => {
              const ev = s.events.find((e) => e.id === eventId);
              if (ev && !ev.gateStaff.includes(staff)) ev.gateStaff.push(staff);
              return s;
            });
          }}
          onRules={async (id, patch) => {
            await mutate("/api/events/rules", { id, patch }, (s) => {
              const ev = s.events.find((e) => e.id === id);
              if (ev) Object.assign(ev, patch);
              return s;
            });
          }}
        />
      )}
      {view === "gate" && (
        <GatePage
          state={state}
          session={session}
          onLogin={() => login("gate")}
          onScan={async (ticketId, eventId, action, owner) => {
            const gate = session?.address || "gate-demo";
            if (!navigator.onLine) {
              const queued = JSON.parse(localStorage.getItem(OFFLINE_PUNCHES) || "[]");
              queued.push({ ticketId, eventId, gate, action, owner, at: Date.now() });
              localStorage.setItem(OFFLINE_PUNCHES, JSON.stringify(queued));
              const cached = loadGateCache() || state;
              const local = scanTicket(structuredClone(cached), ticketId, eventId, gate, action, owner);
              saveRehearsal(local.state);
              setState(local.state);
              setNotice(local.result === "admitted" ? `${local.reason || "Admitted"} Offline. The serf will sync when the radio returns.` : local.reason || "Rejected");
              return local;
            }
            let outcome: { result: "admitted" | "rejected"; reason: string; label?: string } = { result: "rejected", reason: "" };
            try {
              if (health && health.mode !== "rehearsal") {
                const res = await fetch("/api/punch", {
                  method: "POST",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify({ ticketId, eventId, gate, action, owner }),
                });
                const body = await res.json();
                if (body.state) setState(body.state);
                outcome = res.ok
                  ? { result: "admitted", reason: body.reason || "Admitted. Welcome in." }
                  : { result: "rejected", reason: body.error || "Rejected" };
              } else {
                const current = structuredClone(state);
                const r = scanTicket(current, ticketId, eventId, gate, action, owner);
                saveRehearsal(r.state);
                setState(r.state);
                outcome = { result: r.result, reason: r.reason || "", label: r.label };
              }
            } catch (err) {
              outcome = { result: "rejected", reason: err instanceof Error ? err.message : "Rejected" };
            }
            if (outcome.result === "rejected") setNotice(outcome.reason);
            else setNotice("");
            return outcome;
          }}
          cached={!online}
          onSync={async () => {
            const queued = JSON.parse(localStorage.getItem(OFFLINE_PUNCHES) || "[]") as { ticketId: string; eventId: string; gate: string; action?: ScanAction; owner?: string }[];
            if (!navigator.onLine) {
              setNotice("Sync needs a connection. The cached ticket list is still on this phone.");
              return;
            }
            if (DEMO_ONLY || health?.mode === "rehearsal") {
              localStorage.removeItem(OFFLINE_PUNCHES);
              setNotice(queued.length ? `Synced ${queued.length} offline punch${queued.length === 1 ? "" : "es"}.` : "Nothing to sync. The door was quiet.");
              return;
            }
            for (const item of queued) {
              await mutate("/api/punch", item, (s) => scanTicket(s, item.ticketId, item.eventId, item.gate, item.action || "enter", item.owner || s.tickets.find((t) => t.id === item.ticketId)?.owner || "").state);
            }
            localStorage.removeItem(OFFLINE_PUNCHES);
            setNotice(queued.length ? `Synced ${queued.length} offline punch${queued.length === 1 ? "" : "es"}.` : "Nothing to sync. The door was quiet.");
          }}
        />
      )}

      <p className="footer-note">
        TicketSerf is a proof of concept. Sample artists and rooms only. Solana devnet, Stripe test mode, no real funds.
        The software is the serf. Fans and artists are not.
      </p>
    </div>
  );
}

function Home({ state, onOpen }: { state: LedgerState; onOpen: (id: string) => void }) {
  return (
    <>
      <section className="hero">
        <h1>Serving fans, not fees.</h1>
        <p>
          Come for the show. Leave with the ticket. TicketSerf sells seats, not surprises.
          Resale rules belong to the artist. The door belongs to the room. We just carry things.
        </p>
      </section>
      <div className="grid">
        {state.events.filter((event) => event.saleStatus !== "draft").map((event) => (
          <article className="card" key={event.id}>
            <img
              className="ticket-art"
              alt=""
              src={ticketDataUri({
                seed: event.artSeed,
                artist: event.artistName,
                title: event.title,
                venue: event.venueName,
                seat: "ADMIT",
                dateLabel: new Date(event.startsAt).toLocaleString(),
              })}
            />
            <h2>{event.title}</h2>
            <p className="muted">{event.venueName} · {event.saleMode === "draw" ? "drawing" : "open sale"} · {event.resaleMode} resale</p>
            <p className="price">{event.priceTiers?.length ? "from " : ""}{formatUsdFromLamports(allIn(event.facePriceLamports, event.protocolFeeLamports))} all-in</p>
            <p className="muted">The price is the price. {formatSol(event.facePriceLamports)} face + {formatSol(event.protocolFeeLamports)} dust fee</p>
            <button className="btn primary" onClick={() => onOpen(event.id)}>See seats</button>
          </article>
        ))}
      </div>
    </>
  );
}

function EventPage(props: {
  event: EventRecord;
  venue: VenueMap | undefined;
  capacity: number;
  session: Session | null;
  email: string;
  setEmail: (v: string) => void;
  onLogin: () => void;
  online: boolean;
  held: number;
  onBuy: (seatIds: string[], payment: "sol" | "card") => void;
  onDraw: () => void;
  onWaitlist: () => void;
  waitlistNote: string;
}) {
  const { event } = props;
  const [seatIds, setSeatIds] = useState<string[]>([]);
  const [sectionId, setSectionId] = useState<string | null>(null);
  const remaining = Math.max(0, event.maxPerWallet - props.held);
  const openCount = Math.max(0, props.capacity - event.soldSeatIds.length);
  const unit = allIn(event.facePriceLamports, event.protocolFeeLamports);
  const sectionSeats = props.venue && sectionId ? seatsInSection(props.venue, sectionId) : event.seats;
  const suggestions = adjacentSuggestions(event, seatIds, remaining, sectionSeats);
  const checkoutLamports = seatIds.reduce((sum, seatId) => {
    const seat = event.seats.find((item) => item.id === seatId) || (props.venue ? findSeat(props.venue, seatId) : null);
    return sum + allIn(faceForSeat(event, seat), event.protocolFeeLamports);
  }, 0);

  function toggle(id: string) {
    setSeatIds((current) => {
      if (current.includes(id)) return current.filter((seatId) => seatId !== id);
      if (current.length >= remaining) return current;
      return [...current, id];
    });
  }

  return (
    <section className="stack" style={{ marginTop: 24 }}>
      <h1>{event.title}</h1>
      <p className="muted">{event.artistName} at {event.venueName}. Limit {event.maxPerWallet} per wallet, {event.maxPerIdentity} per identity. This wallet can still take {remaining}.</p>
      <p className="price">{event.priceTiers?.length ? "from " : ""}{formatUsdFromLamports(unit)} all-in, before anyone invents a convenience.</p>
      <p className="muted">The price is the price.</p>
      {event.saleStatus === "draft" ? <p className="banner warn">This show is still a draft. It is not on sale.</p> : null}
      {!props.online ? <p className="banner warn">Buying needs a connection. You can look at the map. The checkout waits for the radio.</p> : null}
      <p className="muted" data-testid="refund-policy">{refundPolicyText(event)}</p>
      {event.cancelled ? <p className="banner warn">{event.cancelFeeBearer === "buyer" ? "This show was cancelled. The refund is the ticket price minus the processing fee." : "This show was cancelled. Tickets are refunded in full."}</p> : null}
      {props.waitlistNote ? <p className="banner warn">{props.waitlistNote}</p> : null}
      {openCount === 0 && event.saleMode !== "draw" ? (
        <div className="card stack">
          <h2>Sold out</h2>
          <p className="muted">Join the waitlist. Returned seats go to the list in order, then to general sale.</p>
          <button className="btn primary" onClick={props.onWaitlist}>Join the waitlist</button>
        </div>
      ) : null}
      {!props.session && (
        <div className="card stack">
          <label>Email for the soft wallet
            <input value={props.email} onChange={(e) => props.setEmail(e.target.value)} />
          </label>
          <button className="btn primary" onClick={props.onLogin}>Continue with email</button>
        </div>
      )}
      {event.saleMode === "draw" ? (
        <div className="card stack">
          <h2>Drawing, not a stampede</h2>
          <p className="muted">Hot rooms get a hat, not a footrace. {event.drawEntries.length} entries so far.</p>
          <button className="btn primary" disabled={!props.online} onClick={props.onDraw}>Enter the drawing</button>
        </div>
      ) : event.saleStatus === "draft" ? null : (
        <>
          <SeatMap event={event} venue={props.venue} seatIds={seatIds} remaining={remaining} onToggle={toggle} />
          <p className="muted">{openCount} seats still unsold. A serf can count. Pick up to {remaining} for one checkout.</p>
          {suggestions.length > 0 ? (
            <div className="row">
              <span className="muted">Sit together:</span>
              {suggestions.map((seat) => (
                <button key={seat.id} className="btn" type="button" onClick={() => toggle(seat.id)}>
                  Add {seat.label}
                </button>
              ))}
            </div>
          ) : null}
          <p className="price" data-testid="checkout-total">
            {seatIds.length} seat{seatIds.length === 1 ? "" : "s"} · {formatUsdFromLamports(event.priceTiers?.length ? checkoutLamports : unit * seatIds.length)} all-in
          </p>
          <p className="muted">{seatIds.length ? seatIds.join(", ") : "No seats selected."}</p>
          <div className="row">
            <button className="btn primary" disabled={!seatIds.length || !props.online} onClick={() => props.onBuy(seatIds, "card")}>Pay by card (test / dry-run)</button>
            <button className="btn" disabled={!seatIds.length || !props.online} onClick={() => props.onBuy(seatIds, "sol")}>Pay with devnet SOL</button>
          </div>
        </>
      )}
    </section>
  );
}

function claimLink(token: string): string {
  return `${location.origin}${location.pathname}#/claim/${token}`;
}

function FanPage(props: {
  state: LedgerState;
  session: Session | null;
  email: string;
  setEmail: (v: string) => void;
  onLogin: () => void;
  onExternal: () => void;
  onLogout: () => void;
  onTransfer: (ticketId: string, to: string) => void;
  onList: (ticketId: string, price: number) => void;
  onClaim: (ticketId: string, friendEmail: string) => Promise<ClaimRecord | null>;
  onRevoke: (ticketId: string) => void;
  onReturn: (ticketId: string) => void;
}) {
  const mine = props.state.tickets.filter((t) => t.owner === props.session?.address);
  const [to, setTo] = useState("");
  const [friendEmail, setFriendEmail] = useState("friend@example.test");
  const [links, setLinks] = useState<Record<string, string>>({});
  return (
    <section className="stack" style={{ marginTop: 24 }}>
      <h1>Your tickets</h1>
      {!props.session ? (
        <div className="card stack">
          <label>Email
            <input value={props.email} onChange={(e) => props.setEmail(e.target.value)} />
          </label>
          <button className="btn primary" onClick={props.onLogin}>Open soft wallet</button>
          <button className="btn" onClick={props.onExternal}>Connect a browser wallet</button>
          <p className="muted">Email opens a soft wallet in this browser. A browser wallet is there for people who already carry one. Neither path asks you to tattoo a seed phrase on a napkin.</p>
        </div>
      ) : (
        <div className="row">
          <span className="chip">{props.session.label} · {shortAddr(props.session.address)}</span>
          <button className="btn" onClick={props.onLogout}>Sign out</button>
        </div>
      )}
      <div className="grid">
        {mine.map((ticket) => {
          const pending = props.state.claims.find((claim) => claim.ticketId === ticket.id && claim.status === "pending");
          return (
            <div className="stack" key={ticket.id}>
              <TicketCard
                ticket={ticket}
                event={props.state.events.find((e) => e.id === ticket.eventId)!}
                refundNote={props.state.refunds.find((item) => item.ticketId === ticket.id)?.note || ""}
                onReturn={() => props.onReturn(ticket.id)}
              />
              {ticket.status !== "void" ? <div className="card stack">
                <h3>Send {ticket.seatLabel} to a friend</h3>
                <p className="muted">Until they claim it, you still hold it. You can show it, send the link again, or take it back. A claim is a face-value transfer, not a resale.</p>
                <label>Friend email
                  <input value={friendEmail} onChange={(e) => setFriendEmail(e.target.value)} aria-label={`Friend email for ${ticket.seatLabel}`} />
                </label>
                <div className="row">
                  <button
                    className="btn primary"
                    onClick={async () => {
                      const claim = await props.onClaim(ticket.id, friendEmail);
                      if (claim) setLinks((current) => ({ ...current, [ticket.id]: claimLink(claim.token) }));
                    }}
                  >
                    {pending ? "Send again" : "Send to a friend"}
                  </button>
                  {pending ? (
                    <button
                      className="btn"
                      onClick={() => {
                        props.onRevoke(ticket.id);
                        setLinks((current) => {
                          const next = { ...current };
                          delete next[ticket.id];
                          return next;
                        });
                      }}
                    >
                      Take it back
                    </button>
                  ) : null}
                </div>
                {pending || links[ticket.id] ? (
                  <label>Claim link
                    <textarea readOnly rows={3} value={links[ticket.id] || (pending ? claimLink(pending.token) : "")} aria-label={`Claim link for ${ticket.seatLabel}`} />
                  </label>
                ) : null}
                {pending ? <p className="muted">Waiting for {pending.friendEmail}. You can still show this ticket.</p> : null}
              </div> : null}
            </div>
          );
        })}
      </div>
      {mine.length === 0 && <p className="muted">No tickets yet. The serf checked under the rug.</p>}
      {props.state.tickets.filter((ticket) => ticket.payer === props.session?.address && ticket.status === "void").map((ticket) => (
        <p className="muted" key={`refund-${ticket.id}`}>
          {ticket.seatLabel}: refund {ticket.refundStatus === "partial" ? "partial" : "paid"} · {formatUsdFromLamports(ticket.refundLamports)} back to the original payer.
        </p>
      ))}
      {mine.find((ticket) => ticket.status !== "void") && (
        <div className="card stack">
          <h3>Transfer or list the first ticket</h3>
          <label>Recipient wallet or label
            <input value={to} onChange={(e) => setTo(e.target.value)} />
          </label>
          <div className="row">
            <button className="btn" onClick={() => props.onTransfer(mine.find((ticket) => ticket.status !== "void")!.id, to)}>Transfer</button>
            <button className="btn" onClick={() => {
              const ticket = mine.find((item) => item.status !== "void")!;
              props.onList(ticket.id, ticket.facePaidLamports);
            }}>List at face</button>
          </div>
        </div>
      )}
    </section>
  );
}

function ClaimPage(props: {
  state: LedgerState;
  token: string;
  health: ApiHealth | null;
  onClaimed: (session: Session) => void;
  onNotice: (note: string) => void;
  onState: (state: LedgerState) => void;
}) {
  const claim = props.state.claims.find((item) => item.token === props.token && item.status === "pending");
  const ticket = claim ? props.state.tickets.find((item) => item.id === claim.ticketId) : null;
  const [friendEmail, setFriendEmail] = useState(claim?.friendEmail || "");
  useEffect(() => {
    if (claim?.friendEmail) setFriendEmail(claim.friendEmail);
  }, [claim?.friendEmail]);
  return (
    <section className="stack" style={{ marginTop: 24 }}>
      <h1>Claim a ticket</h1>
      <p className="muted">Open the email wallet for the address this ticket was sent to. No seed phrase. No crypto lecture.</p>
      {!claim || !ticket ? (
        <p>That claim link is closed, already used, or not in this ledger. The static demo keeps the ledger in the buyer&apos;s browser, so open the link on that same device. The local API demo shares one ledger across browsers.</p>
      ) : (
        <div className="card stack">
          <strong>{ticket.seatLabel}</strong>
          <p className="muted">Sent to {claim.friendEmail}. The buyer still holds it until you claim.</p>
          <label>Your email
            <input value={friendEmail} onChange={(e) => setFriendEmail(e.target.value)} />
          </label>
          <button
            className="btn primary"
            onClick={async () => {
              try {
                const wallet = ensureSoftWallet(friendEmail);
                const result = await postAction<{ state: LedgerState }>(
                  "/api/claim",
                  { token: props.token, friendEmail, newOwner: wallet.address, newLabel: wallet.email },
                  async () => {
                    const current = structuredClone(props.state);
                    await claimTicket(current, props.token, friendEmail, wallet.address, wallet.email);
                    saveRehearsal(current);
                    return { state: current };
                  },
                );
                props.onState(result.state);
                props.onClaimed({ role: "fan", address: wallet.address, label: wallet.email, email: wallet.email, kind: "soft" });
                props.onNotice("Ticket claimed. It is in your email wallet now.");
              } catch (err) {
                props.onNotice(err instanceof Error ? err.message : String(err));
              }
            }}
          >
            Open email wallet and claim
          </button>
        </div>
      )}
    </section>
  );
}

function TicketCard({ ticket, event, refundNote, onReturn }: { ticket: TicketRecord; event: EventRecord; refundNote: string; onReturn: () => void }) {
  const quote = refundQuote(event, ticket);
  const [confirmReturn, setConfirmReturn] = useState(false);
  const [qr, setQr] = useState<string>("");
  const [code, setCode] = useState<string>("");
  const [left, setLeft] = useState(QR_WINDOW_SEC);
  useEffect(() => {
    let alive = true;
    async function tick() {
      const payload = buildGatePayload(ticket.id, ticket.eventId, ticket.owner);
      if (payload && alive) {
        setQr(await payloadToQr(payload));
        setCode(JSON.stringify(payload));
      }
      const elapsed = Math.floor(Date.now() / 1000) % QR_WINDOW_SEC;
      if (alive) setLeft(QR_WINDOW_SEC - elapsed);
    }
    tick();
    const id = window.setInterval(tick, 1000);
    return () => { alive = false; window.clearInterval(id); };
  }, [ticket.id, ticket.owner, ticket.eventId, ticket.status]);

  return (
    <article className="card stack">
      <img
        className="ticket-art"
        alt={`Ticket ${ticket.seatLabel}`}
        src={ticketDataUri({
          seed: event.artSeed,
          artist: event.artistName,
          title: event.title,
          venue: event.venueName,
          seat: ticket.seatLabel,
          dateLabel: new Date(event.startsAt).toLocaleDateString(),
          punched: ticket.status === "in_venue" || ticket.status === "out_on_pass" || ticket.status === "punched",
        })}
      />
      <strong>{ticket.seatLabel}</strong>
      <span className="muted">{gateLabel(ticket, event)} · {ticket.kind}</span>
      {ticket.status !== "void" && qr ? (
        <>
          <img className="qr" alt="Rotating gate code" src={qr} />
          <span className="muted">Turn the screen brightness up. This code works offline and rotates in {left}s. A screenshot or a forwarded copy goes stale. Window {currentWindow()}.</span>
          <label>Gate code for the door serf
            <textarea readOnly rows={3} value={code} aria-label="Gate code" />
          </label>
        </>
      ) : null}
      {ticket.status === "in_venue" ? <p>Inside. The ticket stays with this wallet until the show ends or the desk unlocks it.</p> : null}
      {ticket.status === "out_on_pass" ? <p>Out on a pass. Re-entry needs this same wallet. Transfers stay locked.</p> : null}
      <p className="muted">{refundPolicyText(event)}</p>
      <p>Refund status: {ticket.refundStatus === "none" ? quote.reason : `${ticket.refundStatus} · ${formatUsdFromLamports(ticket.refundLamports)}`}</p>
      {refundNote ? <p className="muted">{refundNote}</p> : null}
      {quote.eligible && !confirmReturn ? <button className="btn" onClick={() => setConfirmReturn(true)}>Return ticket</button> : null}
      {quote.eligible && confirmReturn ? (
        <div className="stack">
          <p>The original payer will receive {formatUsdFromLamports(quote.amountLamports)}.</p>
          {quote.processingFeeLamports > 0 ? (
            <p className="muted">
              The card processor keeps {formatUsdFromLamports(quote.processingFeeLamports)}.
              {quote.feeBearer === "buyer"
                ? ` This return subtracts that fee from the ${formatUsdFromLamports(quote.policyLamports)} ticket refund.`
                : " The artist covers that fee, so it is not subtracted."}
            </p>
          ) : null}
          <div className="row">
            <button className="btn primary" onClick={onReturn}>Confirm return</button>
            <button className="btn" onClick={() => setConfirmReturn(false)}>Keep ticket</button>
          </div>
        </div>
      ) : null}
    </article>
  );
}

function ArtistPage(props: {
  state: LedgerState;
  session: Session | null;
  email: string;
  setEmail: (v: string) => void;
  onLogin: () => void;
  onCreate: (event: EventRecord) => void | Promise<void>;
  onVenue: (venue: VenueMap) => void | Promise<void>;
  onRules: (id: string, patch: Partial<EventRecord>) => void;
  onPass: (eventId: string, owner: string) => void;
  onAirdrop: (artistId: string, owner: string) => void;
  onSweep: (body: { kind: "cancel" | "payout" | "freeze"; actor: string; confirmName: string; eventId: string; summary: string }) => void;
  onUndo: (sweepId: string) => void;
}) {
  const [passTo, setPassTo] = useState("");
  const [selectedId, setSelectedId] = useState(props.state.events[0]?.id || "");
  const [setup, setSetup] = useState<"new" | "duplicate" | null>(null);
  const sales = props.state.sales;
  const payout = sales.reduce((n, s) => n + s.amountLamports, 0);
  const selected = props.state.events.find((event) => event.id === selectedId) || props.state.events[0];
  const deskState = selected ? { ...props.state, events: [selected] } : props.state;
  return (
    <section className="stack" style={{ marginTop: 24 }}>
      <h1>Artist desk</h1>
      <p className="muted">You set the rules. The serf writes them down and then tries not to improvise.</p>
      {!props.session && (
        <div className="card stack">
          <label>Email<input value={props.email} onChange={(e) => props.setEmail(e.target.value)} /></label>
          <button className="btn primary" onClick={props.onLogin}>Open artist desk</button>
        </div>
      )}
      <ConcertSwitcher state={props.state} selectedId={selected?.id || ""} onSelect={setSelectedId} />
      <div className="row">
        <button className="btn primary" type="button" onClick={() => setSetup("new")}>+ Set up concert</button>
        <button className="btn" type="button" disabled={!selected} onClick={() => setSetup("duplicate")}>Duplicate concert</button>
        {selected?.saleStatus === "draft" ? (
          <button className="btn" type="button" onClick={() => props.onRules(selected.id, { saleStatus: "on-sale" })}>Put on sale</button>
        ) : null}
      </div>
      {setup ? (
        <ConcertSetup
          state={props.state}
          source={setup === "duplicate" ? selected : null}
          onSaveVenue={props.onVenue}
          onCreate={async (event) => {
            await props.onCreate(event);
            setSelectedId(event.id);
          }}
          onClose={() => setSetup(null)}
        />
      ) : null}
      <div className="stats">
        <div className="stat"><b>{sales.length}</b><span className="muted">sales</span></div>
        <div className="stat"><b>{formatSol(payout)}</b><span className="muted">gross all-in</span></div>
        <div className="stat"><b>{props.state.tickets.filter((t) => t.status === "in_venue").length}</b><span className="muted">inside</span></div>
      </div>
      <div className="card stack">
        <h2>Resale rules</h2>
        {deskState.events.map((event) => (
          <div className="row" key={event.id}>
            <span>{event.title}</span>
            <select
              aria-label={`Resale rules for ${event.title}`}
              value={event.resaleMode}
              onChange={(e) => props.onRules(event.id, { resaleMode: e.target.value as EventRecord["resaleMode"] })}
            >
              <option value="face">Face value</option>
              <option value="cap">Cap</option>
              <option value="open">Open with royalty</option>
              <option value="locked">Locked until the show</option>
            </select>
          </div>
        ))}
      </div>
      <GateRules state={deskState} onRules={props.onRules} />
      <RefundDesk state={deskState} onRules={props.onRules} onSweep={props.onSweep} onUndo={props.onUndo} actor={props.session?.label || "artist"} />
      <DeskExtras state={deskState} onRules={props.onRules} onSweep={props.onSweep} actor={props.session?.label || "artist"} />
      <div className="card stack">
        <h2>Backstage pass and loyalty upgrade</h2>
        <label>Fan wallet<input value={passTo} onChange={(e) => setPassTo(e.target.value)} /></label>
        <div className="row">
          <button className="btn" onClick={() => props.onPass(selected?.id || props.state.events[0].id, passTo || props.session?.address || "")}>Issue backstage pass</button>
          <button className="btn" onClick={() => props.onAirdrop(selected?.artistId || "lantern-hours", passTo || props.session?.address || "")}>Airdrop upgrade if loyal</button>
        </div>
      </div>
    </section>
  );
}

function VenuePage(props: {
  state: LedgerState;
  session: Session | null;
  email: string;
  setEmail: (v: string) => void;
  onLogin: () => void;
  onSweep: (body: { kind: "import" | "delete-venue"; actor: string; confirmName: string; venueId?: string; payload?: VenueMap; summary: string }) => void;
  onUndo: (sweepId: string) => void;
  onStaff: (eventId: string, staff: string) => void;
  onRules: (id: string, patch: Partial<EventRecord>) => void;
  onSaveVenue: (venue: VenueMap) => void;
}) {
  const [csv, setCsv] = useState("section,row,number,kind\nORCH,C,1,seat\nORCH,C,2,seat\nLAWN,GA,1,ga");
  const [staff, setStaff] = useState("gate-demo");
  const [pendingImport, setPendingImport] = useState<VenueMap | null>(null);
  const [pendingDelete, setPendingDelete] = useState<VenueMap | null>(null);
  const admitted = props.state.punches.filter((p) => p.result === "admitted").length;
  return (
    <section className="stack" style={{ marginTop: 24 }}>
      <h1>Venue desk</h1>
      {!props.session && (
        <div className="card stack">
          <label>Email<input value={props.email} onChange={(e) => props.setEmail(e.target.value)} /></label>
          <button className="btn primary" onClick={props.onLogin}>Open venue desk</button>
        </div>
      )}
      <div className="stats">
        <div className="stat"><b>{admitted}</b><span className="muted">admitted</span></div>
        <div className="stat"><b>{props.state.tickets.length}</b><span className="muted">tickets out</span></div>
        <div className="stat"><b>{props.state.venues.length}</b><span className="muted">rooms</span></div>
      </div>
      <div className="grid">
        {props.state.venues.map((venue) => (
          <article className="card" key={venue.id}>
            <h3>{venue.name}</h3>
            <p className="muted">{venue.city} · {venue.numbering}</p>
            <p>{capacityOf(venue).toLocaleString()} seats</p>
            {venue.inspiredBy ? <p className="muted">{layoutDisclaimer(venue, capacityOf(venue))}</p> : null}
            {venue.id.startsWith("venue-") ? <button className="btn" onClick={() => setPendingDelete(venue)}>Delete this map</button> : null}
          </article>
        ))}
      </div>
      <VenueBuilder onSave={props.onSaveVenue} />
      <div className="card stack">
        <h2>Import a seat map</h2>
        <p className="muted">CSV columns: section, row, number, kind. JSON with a seats array also works if you paste it and we are feeling brave. Today: CSV.</p>
        <textarea rows={6} value={csv} onChange={(e) => setCsv(e.target.value)} />
        <button className="btn primary" onClick={() => {
          const lines = csv.trim().split(/\n/).slice(1);
          const seats = lines.map((line, i) => {
            const [section, row, number, kind] = line.split(",").map((s) => s.trim());
            const label = kind === "ga" ? `${section}-${number}` : `${section}-${row}${number}`;
            return { id: label || `S${i}`, section, row, number, label, kind: (kind as "seat" | "ga") || "seat", priceLamports: 40_000_000 };
          });
          setPendingImport({
            id: `venue-${Date.now()}`,
            name: "Imported Room",
            city: "Somewhere with a loading dock",
            numbering: "Imported CSV",
            seats,
          });
        }}>Import CSV</button>
        {pendingImport ? (
          <SweepConfirm
            title="Import this seat map"
            expectedName={pendingImport.name}
            lines={[
              `${pendingImport.seats.length} seats will be added as ${pendingImport.name}.`,
              "Sold seats are not touched. You can undo during the short grace window.",
            ]}
            confirmLabel="Review import"
            onCancel={() => setPendingImport(null)}
            onConfirm={(typed) => {
              props.onSweep({
                kind: "import",
                actor: props.session?.label || "venue",
                confirmName: typed,
                payload: pendingImport,
                summary: `Import ${pendingImport.seats.length} seats into ${pendingImport.name}.`,
              });
              setPendingImport(null);
            }}
          />
        ) : null}
      </div>
      <div className="card stack">
        <h2>Assign gate staff</h2>
        <label>Staff id<input value={staff} onChange={(e) => setStaff(e.target.value)} /></label>
        <button className="btn" onClick={() => props.onStaff(props.state.events[0].id, staff)}>Add to door list</button>
      </div>
      {pendingDelete ? (
        <SweepConfirm
          title="Delete this seat map"
          expectedName={pendingDelete.name}
          lines={[
            `${venueSeatCount(pendingDelete)} seats will be removed from ${pendingDelete.name}.`,
            "A room with sold seats cannot be deleted. You can undo during the short grace window.",
          ]}
          confirmLabel="Review delete"
          onCancel={() => setPendingDelete(null)}
          onConfirm={(typed) => {
            props.onSweep({
              kind: "delete-venue",
              actor: props.session?.label || "venue",
              confirmName: typed,
              venueId: pendingDelete.id,
              summary: `Delete ${venueSeatCount(pendingDelete)} seats from ${pendingDelete.name}.`,
            });
            setPendingDelete(null);
          }}
        />
      ) : null}
      <PendingSweeps state={props.state} onUndo={props.onUndo} />
      <AuditLog state={props.state} />
      <GateRules state={props.state} onRules={props.onRules} />
      <RefundDesk state={props.state} onRules={props.onRules} />
    </section>
  );
}

function RefundDesk(props: {
  state: LedgerState;
  onRules: (id: string, patch: Partial<EventRecord>) => void;
  onSweep?: (body: { kind: "cancel" | "payout" | "freeze"; actor: string; confirmName: string; eventId: string; summary: string }) => void;
  onUndo?: (sweepId: string) => void;
  actor?: string;
}) {
  const [cancelId, setCancelId] = useState<string | null>(null);
  const [payoutId, setPayoutId] = useState<string | null>(null);
  const cancelEvent = props.state.events.find((event) => event.id === cancelId) || null;
  const payoutEvent = props.state.events.find((event) => event.id === payoutId) || null;
  const cancelInfo = cancelEvent ? cancelSummary(props.state, cancelEvent) : null;
  return (
    <div className="card stack">
      <h2>Refund policy</h2>
      <p className="muted">Full refund until a deadline, then a partial percent, then resale or transfer. The desk picks who covers the card processing fee on a voluntary return, and whether a cancellation refund is full.</p>
      {props.state.events.map((event) => (
        <div className="stack" key={event.id}>
          <strong>{event.title}</strong>
          <p className="muted">{refundPolicyText(event)}</p>
          <label>Full refund until
            <input
              type="datetime-local"
              value={new Date(event.fullRefundUntil - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16)}
              onChange={(e) => props.onRules(event.id, { fullRefundUntil: new Date(e.target.value).getTime() })}
            />
          </label>
          <label>Partial refund until
            <input
              type="datetime-local"
              value={new Date(event.partialRefundUntil - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16)}
              onChange={(e) => props.onRules(event.id, { partialRefundUntil: new Date(e.target.value).getTime() })}
            />
          </label>
          <label>Partial refund percent
            <input
              type="number"
              min={0}
              max={100}
              value={Math.round(event.partialRefundBps / 100)}
              onChange={(e) => props.onRules(event.id, { partialRefundBps: Number(e.target.value) * 100 })}
            />
          </label>
          <label>Voluntary return processing fee
            <select
              value={event.feeBearer}
              onChange={(e) => props.onRules(event.id, { feeBearer: e.target.value as EventRecord["feeBearer"] })}
            >
              <option value="buyer">Fan covers the fee</option>
              <option value="artist">Artist covers the fee</option>
            </select>
          </label>
          <label>Cancelled show refund
            <select
              value={event.cancelFeeBearer}
              onChange={(e) => props.onRules(event.id, { cancelFeeBearer: e.target.value as EventRecord["cancelFeeBearer"] })}
            >
              <option value="artist">Full refund, artist covers the fee</option>
              <option value="buyer">Refund minus the processing fee</option>
            </select>
          </label>
          {event.cancelFeeBearer === "buyer" ? <p className="banner warn">Some states require a full refund when a show is cancelled. Check that rule before keeping the fee.</p> : null}
          <p className="muted">Card payouts stay held until {new Date(payoutHoldUntil(event)).toLocaleString()}, after the show or the refund deadline, whichever is later.</p>
          <p className="muted">{event.escrowClaimed ? "Escrow claimed by the artist." : "SOL face value stays in escrow until the refund deadline."}</p>
          {event.cancelPendingUntil ? <p className="banner warn">Cancel is waiting. Refunds go out at {new Date(event.cancelPendingUntil).toLocaleString()} unless you undo.</p> : null}
          {props.onSweep ? <button className="btn" onClick={() => setPayoutId(event.id)}>Release payout</button> : null}
          {props.onSweep ? <button className="btn" onClick={() => setCancelId(event.id)}>Cancel concert</button> : null}
        </div>
      ))}
      {cancelEvent && cancelInfo ? (
        <SweepConfirm
          dire
          title="Cancel this concert"
          expectedName={cancelEvent.title}
          countdownSec={10}
          lines={[
            "This cannot be undone once refunds go out.",
            `${cancelInfo.ticketCount} ticket${cancelInfo.ticketCount === 1 ? "" : "s"} will be refunded.`,
            `${formatUsdFromLamports(cancelInfo.refundLamports)} and ${formatSol(cancelInfo.refundLamports)} will be returned.`,
            cancelInfo.feeBearer === "artist"
              ? `The artist pays ${formatUsdFromLamports(cancelInfo.artistFeeLamports)} in processing fees.`
              : "The fans cover the processing fees.",
            cancelInfo.fanCount === 1 ? "All 1 fan gets emailed." : `All ${cancelInfo.fanCount} fans get emailed.`,
            "After you confirm, refunds wait 15 minutes. Undo cancel stays available until then.",
          ]}
          confirmLabel="Start the cancel"
          onCancel={() => setCancelId(null)}
          onConfirm={(typed) => {
            props.onSweep?.({
              kind: "cancel",
              actor: props.actor || "artist",
              confirmName: typed,
              eventId: cancelEvent.id,
              summary: cancelInfo.text,
            });
            setCancelId(null);
          }}
        />
      ) : null}
      {payoutEvent ? (
        <SweepConfirm
          title="Release this payout"
          expectedName={payoutEvent.title}
          lines={[
            `Card payouts stay held until ${new Date(payoutHoldUntil(payoutEvent)).toLocaleString()}.`,
            "SOL face value stays in escrow until the refund deadline, then the split pays the artist, the venue, and the promoter.",
            "You can undo during the short grace window.",
          ]}
          confirmLabel="Review payout"
          onCancel={() => setPayoutId(null)}
          onConfirm={(typed) => {
            props.onSweep?.({
              kind: "payout",
              actor: props.actor || "artist",
              confirmName: typed,
              eventId: payoutEvent.id,
              summary: `Release payout for ${payoutEvent.title}.`,
            });
            setPayoutId(null);
          }}
        />
      ) : null}
      {props.onUndo ? <PendingSweeps state={props.state} onUndo={props.onUndo} /> : null}
      <FanMail state={props.state} />
      <AuditLog state={props.state} />
    </div>
  );
}

function PendingSweeps(props: { state: LedgerState; onUndo: (sweepId: string) => void }) {
  const pending = props.state.pendingSweeps.filter((item) => item.status === "pending");
  if (!pending.length) return null;
  return (
    <div className="card stack">
      <h2>Grace window</h2>
      {pending.map((item) => (
        <div className="row" key={item.id}>
          <span>{item.summary} Undo until {new Date(item.executeAt).toLocaleString()}.</span>
          <button className="btn" onClick={() => props.onUndo(item.id)}>{item.kind === "cancel" ? "Undo cancel" : "Undo"}</button>
        </div>
      ))}
    </div>
  );
}

function FanMail(props: { state: LedgerState }) {
  const rows = [...(props.state.notices || [])].slice(-6).reverse();
  if (!rows.length) return null;
  return (
    <div className="card stack">
      <h2>Cancellation email</h2>
      {rows.map((row) => (
        <p key={row.id} className="muted">Emailed {row.email}: {row.subject}</p>
      ))}
    </div>
  );
}

function AuditLog(props: { state: LedgerState }) {
  const rows = [...(props.state.audit || [])].slice(-8).reverse();
  return (
    <div className="card stack">
      <h2>Audit log</h2>
      {rows.length === 0 ? <p className="muted">No sweeping actions yet.</p> : rows.map((row) => (
        <p key={row.id} className="muted">{new Date(row.at).toLocaleString()} · {row.action} · {row.status} · {row.summary}</p>
      ))}
    </div>
  );
}

function DeskExtras(props: {
  state: LedgerState;
  onRules: (id: string, patch: Partial<EventRecord>) => void;
  onSweep: (body: { kind: "cancel" | "payout" | "freeze"; actor: string; confirmName: string; eventId: string; summary: string }) => void;
  actor: string;
}) {
  const [freezeId, setFreezeId] = useState<string | null>(null);
  const freezeEvent = props.state.events.find((event) => event.id === freezeId) || null;
  return (
    <div className="card stack">
      <h2>Mint cost, splits, and settlement</h2>
      <p className="muted">Tickets are not minted at setup. A Bubblegum tree is estimated here, and each ticket is minted at purchase. The Pages demo records a dry-run leaf. No mainnet, no real funds.</p>
      {props.state.events.map((event) => {
        const seats = eventCapacity(props.state, event);
        const cost = mintCostEstimate(seats);
        const report = settlementReport(props.state, event.id);
        return (
          <div className="stack" key={event.id}>
            <strong>{event.title}</strong>
            <p className="muted" data-testid={`mint-cost-${event.id}`}>
              {seats.toLocaleString()} seats. Tree depth {cost.tree.depth} holds {cost.tree.capacity.toLocaleString()} and costs {cost.treeRentSol} SOL rent.
              Each ticket is {cost.createFeeSol} SOL Bubblegum create fee plus about {cost.networkFeeSol} SOL network fee.
              A sellout would be about {cost.ifSoldOutSol.toFixed(4)} SOL, paid as tickets sell, not up front.
            </p>
            <label>Artist percent
              <input type="number" value={Math.round((event.artistBps ?? 8000) / 100)} onChange={(e) => props.onRules(event.id, { artistBps: Number(e.target.value) * 100 })} />
            </label>
            <label>Venue percent
              <input type="number" value={Math.round((event.venueBps ?? 1500) / 100)} onChange={(e) => props.onRules(event.id, { venueBps: Number(e.target.value) * 100 })} />
            </label>
            <label>Promoter percent
              <input type="number" value={Math.round((event.promoterBps ?? 500) / 100)} onChange={(e) => props.onRules(event.id, { promoterBps: Number(e.target.value) * 100 })} />
            </label>
            <p data-testid={`settlement-${event.id}`}>
              {report.splitError
                ? report.splitError
                : `Settlement: ${report.ticketsSold} live tickets. Artist ${formatUsdFromLamports(report.artistLamports)}, venue ${formatUsdFromLamports(report.venueLamports)}, promoter ${formatUsdFromLamports(report.promoterLamports)}. Refunded ${formatUsdFromLamports(report.refundedLamports)}. ${report.payoutReleased ? "Payout released." : "Payout still held."}`}
            </p>
            <button className="btn" onClick={() => setFreezeId(event.id)}>Freeze transfers</button>
          </div>
        );
      })}
      {freezeEvent ? (
        <SweepConfirm
          title="Freeze transfers"
          expectedName={freezeEvent.title}
          lines={[
            `${freezeEvent.soldSeatIds.length} sold seats will stop moving.`,
            "Fans can still show a ticket. You can undo during the short grace window.",
          ]}
          confirmLabel="Review freeze"
          onCancel={() => setFreezeId(null)}
          onConfirm={(typed) => {
            props.onSweep({
              kind: "freeze",
              actor: props.actor,
              confirmName: typed,
              eventId: freezeEvent.id,
              summary: `Freeze transfers for ${freezeEvent.title}. ${freezeEvent.soldSeatIds.length} sold seats.`,
            });
            setFreezeId(null);
          }}
        />
      ) : null}
    </div>
  );
}

function GateRules(props: { state: LedgerState; onRules: (id: string, patch: Partial<EventRecord>) => void }) {
  return (
    <div className="card stack">
      <h2>Door rules</h2>
      <p className="muted">Re-entry, the door lock, and the unlock after the show. The serf writes these down. It does not invent a side door.</p>
      {props.state.events.map((event) => (
        <div className="stack" key={event.id}>
          <strong>{event.title}</strong>
          <label>Re-entry
            <select
              value={event.reentryMode}
              onChange={(e) => props.onRules(event.id, { reentryMode: e.target.value as EventRecord["reentryMode"] })}
            >
              <option value="off">Off</option>
              <option value="unlimited">Unlimited</option>
              <option value="capped">Max N</option>
            </select>
          </label>
          <label>Max re-entries
            <input
              type="number"
              min={0}
              value={event.reentryMax}
              onChange={(e) => props.onRules(event.id, { reentryMax: Number(e.target.value) })}
            />
          </label>
          <label>Re-entry cutoff
            <input
              type="datetime-local"
              value={event.reentryCutoff ? new Date(event.reentryCutoff - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : ""}
              onChange={(e) => props.onRules(event.id, { reentryCutoff: e.target.value ? new Date(e.target.value).getTime() : 0 })}
            />
          </label>
          <label>Door lock, minutes before doors
            <input
              type="number"
              min={0}
              value={Math.round(event.doorLockMs / 60000)}
              onChange={(e) => props.onRules(event.id, { doorLockMs: Number(e.target.value) * 60000 })}
            />
          </label>
          <button className="btn" onClick={() => props.onRules(event.id, { transfersUnlocked: true })}>
            {event.transfersUnlocked ? "Transfers unlocked" : "Unlock transfers"}
          </button>
        </div>
      ))}
    </div>
  );
}

function GatePage(props: {
  state: LedgerState;
  session: Session | null;
  onLogin: () => void;
  onScan: (ticketId: string, eventId: string, action: ScanAction, owner: string) => Promise<{ result: string; reason?: string; label?: string } | void>;
  onSync: () => void;
  cached: boolean;
}) {
  const [raw, setRaw] = useState("");
  const [result, setResult] = useState("");
  const [tone, setTone] = useState<"ok" | "bad" | "">("");
  const [action, setAction] = useState<ScanAction>("enter");
  const [cameraNote, setCameraNote] = useState("Camera is off. Paste stays available if the lens sulks.");
  const [photoOptIn, setPhotoOptIn] = useState(false);
  const [label, setLabel] = useState("");
  const [photo, setPhoto] = useState("");
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const busy = useRef(false);
  const scanRef = useRef<(text: string) => Promise<void>>(async () => {});
  const event = props.state.events[0];
  const admitted = props.state.tickets.filter((t) => t.status === "in_venue").length;

  function show(ok: boolean, text: string, nextLabel = "") {
    setTone(ok ? "ok" : "bad");
    setResult(text);
    if (nextLabel) setLabel(nextLabel);
    feedback(ok);
  }

  async function scan(text: string) {
    const payload = parseGatePayload(text);
    if (!payload) {
      show(false, "That is not a TicketSerf gate code.");
      return;
    }
    const check = verifyGatePayload(payload);
    if (!check.ok) {
      show(false, check.reason || "Rejected");
      return;
    }
    const ticket = props.state.tickets.find((t) => t.id === payload.ticketId);
    const ticketEvent = props.state.events.find((e) => e.id === payload.eventId);
    if (!ticket || !ticketEvent || ticket.owner !== payload.owner) {
      show(false, "Holder does not match the ledger.", ticket && ticketEvent ? gateLabel(ticket, ticketEvent) : "");
      return;
    }
    const current = gateLabel(ticket, ticketEvent);
    setLabel(current);
    const photos = loadHolderPhotos();
    if (action === "enter" && ticket.status === "out_on_pass" && photos[ticket.id]) setPhoto(photos[ticket.id]);
    else if (ticket.status !== "out_on_pass") setPhoto("");

    const scanned = await props.onScan(payload.ticketId, payload.eventId, action, payload.owner);
    if (scanned && scanned.result === "rejected") {
      show(false, scanned.reason || "Rejected", scanned.label || current);
      return;
    }
    const consumed = consumeScan(payload, action === "exit" ? "exit" : ticket.status === "out_on_pass" ? "reenter" : "enter");
    if (!consumed.ok) {
      show(false, consumed.reason || "Rejected", current);
      return;
    }
    if (action === "enter" && ticket.status === "active" && photoOptIn && videoRef.current) {
      const shot = await captureFrame(videoRef.current);
      if (shot) {
        saveHolderPhoto(ticket.id, shot);
        setPhoto(shot);
      }
    }
    show(true, scanned?.reason || (action === "exit" ? "Out on pass." : "Admitted. Welcome in."), scanned?.label || "");
  }
  scanRef.current = scan;

  useEffect(() => {
    let stream: MediaStream | null = null;
    let timer = 0;
    let stopped = false;
    async function start() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraNote("This browser has no camera API. Paste the code.");
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
        if (stopped) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        setCameraNote("Point the camera at the fan's code. BarcodeDetector is used when the browser has it; otherwise jsQR reads the frame.");
        timer = window.setInterval(async () => {
          if (busy.current || !videoRef.current || !canvasRef.current) return;
          const text = await readQrFromVideo(videoRef.current, canvasRef.current);
          if (!text) return;
          busy.current = true;
          setRaw(text);
          await scanRef.current(text);
          window.setTimeout(() => { busy.current = false; }, 1500);
        }, 400);
      } catch {
        setCameraNote("Camera permission was declined. Paste the code instead.");
      }
    }
    void start();
    return () => {
      stopped = true;
      window.clearInterval(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  return (
    <section className="stack" style={{ marginTop: 24 }}>
      <h1>Gate</h1>
      <p className="muted">Phone camera is the door. Paste is the fallback. A second entry while the ticket is inside gets a polite no.</p>
      {props.cached ? <p className="banner warn">Offline. Checking the cached ticket list and holder keys on this phone.</p> : <p className="muted">Ticket list cached for the door. {props.state.tickets.length} tickets on this phone.</p>}
      {props.session?.role !== "gate" && <button className="btn primary" onClick={props.onLogin}>Clock in</button>}
      <div className="stats">
        <div className="stat"><b>{admitted}</b><span className="muted">inside</span></div>
        <div className="stat"><b>{props.state.tickets.filter((t) => t.eventId === event.id).length}</b><span className="muted">issued for first show</span></div>
        <div className="stat"><b>{navigator.onLine ? "online" : "offline"}</b><span className="muted">radio</span></div>
      </div>
      <div className="card stack">
        <div className="row">
          <button className={action === "enter" ? "btn primary" : "btn"} onClick={() => setAction("enter")}>Scan in</button>
          <button className={action === "exit" ? "btn primary" : "btn"} onClick={() => setAction("exit")}>Pass-out scan</button>
        </div>
        <video ref={videoRef} className="scan-video" playsInline muted aria-label="Gate camera" />
        <canvas ref={canvasRef} hidden />
        <p className="muted">{cameraNote}</p>
        <label>
          <input type="checkbox" checked={photoOptIn} onChange={(e) => setPhotoOptIn(e.target.checked)} />
          {" "}Capture a holder photo on first entry (stays on this device)
        </label>
        {label ? <p>Ticket state: <strong>{label}</strong></p> : null}
        {photo ? <img className="holder-photo" alt="Holder photo from first entry" src={photo} /> : null}
        {result ? <p className={`scan-flash ${tone}`} role="status">{result}</p> : null}
      </div>
      <div className="card stack">
        <label>Paste a gate code
          <textarea rows={5} value={raw} onChange={(e) => setRaw(e.target.value)} />
        </label>
        <div className="row">
          <button className="btn primary" onClick={() => scan(raw)}>Check code</button>
          <button className="btn" onClick={props.onSync}>Sync offline punches</button>
        </div>
        <p className="muted">A fan ticket must be open for a live code. The scanner will not invent one.</p>
      </div>
    </section>
  );
}
