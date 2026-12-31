import { useEffect, useMemo, useState } from "react";
import { ticketDataUri } from "./lib/art";
import { DEMO_ONLY, fetchState, loadRehearsal, postAction, saveRehearsal, type ApiHealth } from "./lib/api";
import { shortAddr } from "./lib/identity";
import { buildGatePayload, currentWindow, parseGatePayload, payloadToQr, QR_WINDOW_SEC, verifyGatePayload } from "./lib/qr";
import { buySeat, listTicket, punchTicket, transferTicket } from "./lib/rules";
import { allIn, formatSol, formatUsdFromLamports, seedState } from "./lib/seed";
import type { EventRecord, LedgerState, Role, Session, TicketRecord, VenueMap } from "./lib/types";
import { addPasskey, clearSoftWallet, ensureSoftWallet, getSoftWallet } from "./lib/wallet";

type View = "home" | "event" | "fan" | "artist" | "venue" | "gate";

const OFFLINE_PUNCHES = "ticketserf.offline.punches";

function useHash(): [View, string | null, (v: View, id?: string) => void] {
  const parse = () => {
    const raw = location.hash.replace(/^#\/?/, "");
    const [view, id] = raw.split("/");
    const allowed: View[] = ["home", "event", "fan", "artist", "venue", "gate"];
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

  async function refresh() {
    const next = await fetchState();
    setState(next.state);
    setHealth(next.health);
  }

  useEffect(() => {
    refresh().catch((err) => setNotice(String(err.message || err)));
    const wallet = getSoftWallet();
    if (wallet) {
      setSession({ role: "fan", address: wallet.address, label: wallet.email, email: wallet.email, kind: "soft" });
    }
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
            <span>No fee lunch. We work here. We do not own the room.</span>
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
          session={session}
          email={email}
          setEmail={setEmail}
          onLogin={() => login("fan")}
          onBuy={async (seatId, payment) => {
            if (!session) return setNotice("Sign in first. The seat will wait. Probably.");
            await mutate("/api/buy", {
              eventId: event.id,
              seatId,
              owner: session.address,
              ownerLabel: session.label,
              email: session.email || email,
              payment,
            }, (s) => buySeat(s, {
              eventId: event.id,
              seatId,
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
          onImport={async (venue) => {
            await mutate("/api/venues", venue, (s) => {
              s.venues = s.venues.filter((v) => v.id !== venue.id).concat(venue);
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
        />
      )}
      {view === "gate" && (
        <GatePage
          state={state}
          session={session}
          onLogin={() => login("gate")}
          onPunch={async (ticketId, eventId) => {
            const gate = session?.address || "gate-demo";
            if (!navigator.onLine) {
              const queued = JSON.parse(localStorage.getItem(OFFLINE_PUNCHES) || "[]");
              queued.push({ ticketId, eventId, gate, at: Date.now() });
              localStorage.setItem(OFFLINE_PUNCHES, JSON.stringify(queued));
              const local = punchTicket(structuredClone(state), ticketId, eventId, gate);
              saveRehearsal(local.state);
              setState(local.state);
              setNotice(local.result === "admitted" ? "Admitted offline. The serf will sync when the radio returns." : local.reason || "Rejected");
              return local;
            }
            let outcome: { result: "admitted" | "rejected"; reason: string } = { result: "rejected", reason: "" };
            try {
              if (health && health.mode !== "rehearsal") {
                const res = await fetch("/api/punch", {
                  method: "POST",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify({ ticketId, eventId, gate }),
                });
                const body = await res.json();
                if (body.state) setState(body.state);
                outcome = res.ok
                  ? { result: "admitted", reason: "" }
                  : { result: "rejected", reason: body.error || "Rejected" };
              } else {
                const current = structuredClone(state);
                const r = punchTicket(current, ticketId, eventId, gate);
                saveRehearsal(r.state);
                setState(r.state);
                outcome = { result: r.result, reason: r.reason || "" };
              }
            } catch (err) {
              outcome = { result: "rejected", reason: err instanceof Error ? err.message : "Rejected" };
            }
            if (outcome.result === "rejected") setNotice(outcome.reason);
            return outcome;
          }}
          onSync={async () => {
            const queued = JSON.parse(localStorage.getItem(OFFLINE_PUNCHES) || "[]") as { ticketId: string; eventId: string; gate: string }[];
            for (const item of queued) {
              await mutate("/api/punch", item, (s) => punchTicket(s, item.ticketId, item.eventId, item.gate).state);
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
        <h1>Come for the show. Leave with the ticket.</h1>
        <p>
          TicketSerf sells seats, not surprises. The price on the card is the price at the door of checkout.
          Resale rules belong to the artist. The punch belongs to the room. We just carry things.
        </p>
      </section>
      <div className="grid">
        {state.events.map((event) => (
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
            <p className="price">{formatUsdFromLamports(allIn(event.facePriceLamports, event.protocolFeeLamports))} all-in</p>
            <p className="muted">{formatSol(event.facePriceLamports)} face + {formatSol(event.protocolFeeLamports)} dust fee</p>
            <button className="btn primary" onClick={() => onOpen(event.id)}>See seats</button>
          </article>
        ))}
      </div>
    </>
  );
}

function EventPage(props: {
  event: EventRecord;
  session: Session | null;
  email: string;
  setEmail: (v: string) => void;
  onLogin: () => void;
  onBuy: (seatId: string, payment: "sol" | "card") => void;
  onDraw: () => void;
}) {
  const { event } = props;
  const [seatId, setSeatId] = useState<string>("");
  const open = event.seats.filter((s) => !event.soldSeatIds.includes(s.id));
  return (
    <section className="stack" style={{ marginTop: 24 }}>
      <h1>{event.title}</h1>
      <p className="muted">{event.artistName} at {event.venueName}. Limit {event.maxPerWallet} per wallet, {event.maxPerIdentity} per identity.</p>
      <p className="price">{formatUsdFromLamports(allIn(event.facePriceLamports, event.protocolFeeLamports))} all-in, before anyone invents a convenience.</p>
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
          <button className="btn primary" onClick={props.onDraw}>Enter the drawing</button>
        </div>
      ) : (
        <>
          <div className="seatmap">
            {event.seats.map((seat) => {
              const sold = event.soldSeatIds.includes(seat.id);
              return (
                <button
                  key={seat.id}
                  className={`seat ${sold ? "sold" : ""} ${seatId === seat.id ? "picked" : ""}`}
                  disabled={sold}
                  onClick={() => setSeatId(seat.id)}
                >
                  {seat.label}
                </button>
              );
            })}
          </div>
          <p className="muted">{open.length} seats still unsold. A serf can count.</p>
          <div className="row">
            <button className="btn primary" disabled={!seatId} onClick={() => props.onBuy(seatId, "card")}>Pay by card (test / dry-run)</button>
            <button className="btn" disabled={!seatId} onClick={() => props.onBuy(seatId, "sol")}>Pay with devnet SOL</button>
          </div>
        </>
      )}
    </section>
  );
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
}) {
  const mine = props.state.tickets.filter((t) => t.owner === props.session?.address);
  const [to, setTo] = useState("");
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
        {mine.map((ticket) => (
          <TicketCard key={ticket.id} ticket={ticket} event={props.state.events.find((e) => e.id === ticket.eventId)!} />
        ))}
      </div>
      {mine.length === 0 && <p className="muted">No tickets yet. The serf checked under the rug.</p>}
      {mine[0] && (
        <div className="card stack">
          <h3>Transfer or list the first ticket</h3>
          <label>Recipient wallet or label
            <input value={to} onChange={(e) => setTo(e.target.value)} />
          </label>
          <div className="row">
            <button className="btn" onClick={() => props.onTransfer(mine[0].id, to)}>Transfer</button>
            <button className="btn" onClick={() => props.onList(mine[0].id, mine[0].facePaidLamports)}>List at face</button>
          </div>
        </div>
      )}
    </section>
  );
}

function TicketCard({ ticket, event }: { ticket: TicketRecord; event: EventRecord }) {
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
          punched: ticket.status === "punched",
        })}
      />
      <strong>{ticket.seatLabel}</strong>
      <span className="muted">{ticket.status} · {ticket.kind}</span>
      {ticket.status !== "punched" && ticket.status !== "void" && qr ? (
        <>
          <img className="qr" alt="Rotating gate code" src={qr} />
          <span className="muted">Code rotates in {left}s. A screenshot is already getting old. Window {currentWindow()}.</span>
          <label>Gate code for the door serf
            <textarea readOnly rows={3} value={code} aria-label="Gate code" />
          </label>
        </>
      ) : null}
      {ticket.status === "punched" ? <p>Punched. Keep the stub. It is a souvenir now, not a key.</p> : null}
    </article>
  );
}

function ArtistPage(props: {
  state: LedgerState;
  session: Session | null;
  email: string;
  setEmail: (v: string) => void;
  onLogin: () => void;
  onCreate: (event: EventRecord) => void;
  onRules: (id: string, patch: Partial<EventRecord>) => void;
  onPass: (eventId: string, owner: string) => void;
  onAirdrop: (artistId: string, owner: string) => void;
}) {
  const [title, setTitle] = useState("Northline Assembly — Late Set");
  const [passTo, setPassTo] = useState("");
  const sales = props.state.sales;
  const payout = sales.reduce((n, s) => n + s.amountLamports, 0);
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
      <div className="stats">
        <div className="stat"><b>{sales.length}</b><span className="muted">sales</span></div>
        <div className="stat"><b>{formatSol(payout)}</b><span className="muted">gross all-in</span></div>
        <div className="stat"><b>{props.state.tickets.filter((t) => t.status === "punched").length}</b><span className="muted">punched</span></div>
      </div>
      <div className="card stack">
        <h2>New event</h2>
        <label>Title<input value={title} onChange={(e) => setTitle(e.target.value)} /></label>
        <button className="btn primary" onClick={() => {
          const base = seedState().events[0];
          props.onCreate({
            ...base,
            id: `evt-${Date.now()}`,
            title,
            artistName: "Northline Assembly",
            artistId: "northline",
            soldSeatIds: [],
            drawEntries: [],
            artSeed: title.toLowerCase(),
          });
        }}>Create event and seat map</button>
        <p className="muted">Admin authority can be a Squads vault. This demo uses the desk wallet and documents the multisig handoff.</p>
      </div>
      <div className="card stack">
        <h2>Resale rules</h2>
        {props.state.events.map((event) => (
          <div className="row" key={event.id}>
            <span>{event.title}</span>
            <select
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
      <div className="card stack">
        <h2>Backstage pass and loyalty upgrade</h2>
        <label>Fan wallet<input value={passTo} onChange={(e) => setPassTo(e.target.value)} placeholder={props.session?.address || ""} /></label>
        <div className="row">
          <button className="btn" onClick={() => props.onPass(props.state.events[0].id, passTo || props.session?.address || "")}>Issue backstage pass</button>
          <button className="btn" onClick={() => props.onAirdrop("lantern-hours", passTo || props.session?.address || "")}>Airdrop upgrade if loyal</button>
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
  onImport: (venue: VenueMap) => void;
  onStaff: (eventId: string, staff: string) => void;
}) {
  const [csv, setCsv] = useState("section,row,number,kind\nORCH,C,1,seat\nORCH,C,2,seat\nLAWN,GA,1,ga");
  const [staff, setStaff] = useState("gate-demo");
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
            <p>{venue.seats.length} seats</p>
          </article>
        ))}
      </div>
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
          props.onImport({
            id: `venue-${Date.now()}`,
            name: "Imported Room",
            city: "Somewhere with a loading dock",
            numbering: "Imported CSV",
            seats,
          });
        }}>Import CSV</button>
      </div>
      <div className="card stack">
        <h2>Assign gate staff</h2>
        <label>Staff id<input value={staff} onChange={(e) => setStaff(e.target.value)} /></label>
        <button className="btn" onClick={() => props.onStaff(props.state.events[0].id, staff)}>Add to door list</button>
      </div>
    </section>
  );
}

function GatePage(props: {
  state: LedgerState;
  session: Session | null;
  onLogin: () => void;
  onPunch: (ticketId: string, eventId: string) => Promise<{ result: string; reason?: string } | void>;
  onSync: () => void;
}) {
  const [raw, setRaw] = useState("");
  const [result, setResult] = useState("");
  const event = props.state.events[0];
  const admitted = props.state.punches.filter((p) => p.result === "admitted").length;

  async function scan(text: string) {
    const payload = parseGatePayload(text);
    if (!payload) {
      setResult("That is not a TicketSerf gate code.");
      return;
    }
    const check = verifyGatePayload(payload);
    if (!check.ok) {
      setResult(check.reason || "Rejected");
      return;
    }
    const ticket = props.state.tickets.find((t) => t.id === payload.ticketId);
    if (!ticket || ticket.owner !== payload.owner) {
      setResult("Holder does not match the ledger.");
      return;
    }
    const punched = await props.onPunch(payload.ticketId, payload.eventId);
    if (punched && punched.result === "rejected") setResult(punched.reason || "Rejected");
    else setResult("Admitted. Welcome in.");
  }

  const sample = useMemo(() => props.state.tickets.find((t) => t.status === "active"), [props.state.tickets]);

  return (
    <section className="stack" style={{ marginTop: 24 }}>
      <h1>Gate</h1>
      <p className="muted">Phone browser is enough. Offline punches queue and sync later. The first punch wins; the second gets a polite no.</p>
      {props.session?.role !== "gate" && <button className="btn primary" onClick={props.onLogin}>Clock in</button>}
      <div className="stats">
        <div className="stat"><b>{admitted}</b><span className="muted">in</span></div>
        <div className="stat"><b>{props.state.tickets.filter((t) => t.eventId === event.id).length}</b><span className="muted">issued for first show</span></div>
        <div className="stat"><b>{navigator.onLine ? "online" : "offline"}</b><span className="muted">radio</span></div>
      </div>
      <div className="card stack">
        <label>Paste a gate code
          <textarea rows={5} value={raw} onChange={(e) => setRaw(e.target.value)} />
        </label>
        <div className="row">
          <button className="btn primary" onClick={() => scan(raw)}>Check code</button>
          <button className="btn" onClick={props.onSync}>Sync offline punches</button>
        </div>
        {sample ? <p className="muted">A fan ticket must be open on the fan page for a live code. The scanner will not invent one.</p> : null}
        {result ? <p role="status">{result}</p> : null}
      </div>
    </section>
  );
}
