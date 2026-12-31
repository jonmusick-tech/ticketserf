import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash, randomBytes } from "node:crypto";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../..");
const DATA_DIR = path.join(ROOT, ".data");
const LEDGER_PATH = path.join(DATA_DIR, "ledger.json");
const PORT = Number(process.env.PORT || 8787);

const MAINNET_MARKERS = ["mainnet", "api.mainnet-beta.solana.com"];

function assertNotMainnet() {
  const cluster = (process.env.SOLANA_CLUSTER || "localnet").toLowerCase();
  const rpc = (process.env.SOLANA_RPC_URL || "").toLowerCase();
  if (cluster.includes("mainnet") || MAINNET_MARKERS.some((m) => rpc.includes(m))) {
    console.error("TicketSerf refuses mainnet. Use localnet or devnet.");
    process.exit(1);
  }
}

function stripeMode() {
  const key = process.env.STRIPE_SECRET_KEY || "";
  if (!key) return "dry-run";
  if (!key.startsWith("sk_test_")) {
    console.error("Stripe key is not a test key. Refusing to start card payments.");
    return "dry-run";
  }
  return "test";
}

function seedState() {
  const fee = 5000;
  const now = Date.now();
  const hours = (h) => now + h * 3600_000;
  const row = (section, rowName, count, price, kind = "seat") =>
    Array.from({ length: count }, (_, i) => {
      const number = String(i + 1);
      const label = kind === "ga" ? `GA-${number}` : `${section}-${rowName}${number}`;
      return { id: label, section, row: rowName, number, label, kind, priceLamports: price };
    });

  const harbor = [
    ...row("ORCH", "A", 8, 85_000_000),
    ...row("ORCH", "B", 8, 75_000_000),
    ...row("BALC", "A", 10, 45_000_000),
  ];
  const lawn = [
    ...Array.from({ length: 24 }, (_, i) => ({
      id: `GA-${i + 1}`,
      section: "LAWN",
      row: "GA",
      number: String(i + 1),
      label: `GA-${i + 1}`,
      kind: "ga",
      priceLamports: 35_000_000,
    })),
    ...row("TERR", "A", 8, 60_000_000),
  ];
  const floor = Array.from({ length: 40 }, (_, i) => ({
    id: `GA-${i + 1}`,
    section: "FLOOR",
    row: "GA",
    number: String(i + 1),
    label: `GA-${i + 1}`,
    kind: "ga",
    priceLamports: 28_000_000,
  }));

  return {
    protocolFeeLamports: fee,
    venues: [
      { id: "harborlight", name: "Harborlight Hall", city: "Port Meridian", numbering: "Section-RowSeat", seats: harbor },
      { id: "redcedar", name: "Redcedar Amphitheater", city: "Lowell Bend", numbering: "Lawn GA plus terrace", seats: lawn },
      { id: "foundry", name: "The Foundry Room", city: "East Quay", numbering: "General admission", seats: floor },
    ],
    events: [
      event("lantern-harbor", "lantern-hours", "The Lantern Hours", "harborlight", "Harborlight Hall", "Lantern Hours — Night Windows", hours(72), hours(70), 75_000_000, fee, 4, "face", 10000, 500, "open", harbor, "lantern-hours-night-windows", now),
      event("marisol-redcedar", "marisol-venn", "Marisol Venn", "redcedar", "Redcedar Amphitheater", "Marisol Venn — Low Light Tour", hours(120), hours(118), 35_000_000, fee, 2, "cap", 11000, 800, "draw", lawn, "marisol-venn-low-light", now),
      event("copper-foundry", "copper-kite", "Copper Kite", "foundry", "The Foundry Room", "Copper Kite — Small Room, Loud Night", hours(8), hours(7), 28_000_000, fee, 4, "locked", 10000, 0, "open", floor, "copper-kite-foundry", now),
    ],
    tickets: [],
    sales: [],
    punches: [],
    claims: [],
  };
}

function event(id, artistId, artistName, venueId, venueName, title, startsAt, doorsAt, face, fee, max, resaleMode, cap, royalty, saleMode, seats, artSeed, now) {
  return {
    id, artistId, artistName, venueId, venueName, title, startsAt, doorsAt,
    facePriceLamports: face,
    protocolFeeLamports: fee,
    maxPerWallet: max,
    maxPerIdentity: max,
    resaleMode,
    resaleCapBps: cap,
    royaltyBps: royalty,
    transferOpensAt: resaleMode === "locked" ? now + 48 * 3600_000 : now - 3600_000,
    transferClosesAt: doorsAt,
    endsAt: startsAt + 3 * 3600_000,
    graceMs: 3600_000,
    doorLockMs: 30 * 60_000,
    reentryMode: "unlimited",
    reentryMax: 2,
    reentryCutoff: 0,
    transfersUnlocked: false,
    saleMode,
    cancelled: false,
    seats,
    soldSeatIds: [],
    gateStaff: ["gate-demo"],
    drawEntries: [],
    artSeed,
  };
}

function hydrate(state) {
  for (const event of state.events) {
    event.endsAt ??= event.startsAt + 3 * 3600_000;
    event.graceMs ??= 3600_000;
    event.doorLockMs ??= 30 * 60_000;
    event.reentryMode ??= "unlimited";
    event.reentryMax ??= 2;
    event.reentryCutoff ??= 0;
    event.transfersUnlocked ??= false;
  }
  state.claims ??= [];
  for (const ticket of state.tickets) {
    if (ticket.status === "punched") ticket.status = "in_venue";
    ticket.reentryCount ??= 0;
    ticket.enteredBy ??= ticket.status === "in_venue" || ticket.status === "out_on_pass" ? ticket.owner : null;
  }
  return state;
}

function revokePending(state, ticketId) {
  state.claims ??= [];
  for (const claim of state.claims) {
    if (claim.ticketId === ticketId && claim.status === "pending") claim.status = "revoked";
  }
}

function buyMany(state, body) {
  const seatIds = Array.isArray(body.seatIds) && body.seatIds.length ? body.seatIds : body.seatId ? [body.seatId] : [];
  if (!seatIds.length) throw new Error("Pick at least one seat.");
  const unique = [...new Set(seatIds)];
  if (unique.length !== seatIds.length) throw new Error("That seat is already in this checkout.");
  const event = state.events.find((e) => e.id === body.eventId);
  if (!event) throw new Error("No such event.");
  const held = state.tickets.filter((t) => t.eventId === event.id && t.owner === body.owner && t.status !== "void" && (t.kind === "seat" || t.kind === "ga")).length;
  const counting = unique.filter((id) => {
    const seat = event.seats.find((s) => s.id === id);
    return seat && (seat.kind === "seat" || seat.kind === "ga");
  }).length;
  if (held + counting > event.maxPerWallet) throw new Error(`This wallet can hold ${event.maxPerWallet} seats for this show.`);
  for (const seatId of unique) {
    if (event.soldSeatIds.includes(seatId)) throw new Error("That seat is taken.");
  }
  return unique.map((seatId) => buySeat(state, { ...body, seatId }));
}

function createClaim(state, body) {
  state.claims ??= [];
  const ticket = state.tickets.find((t) => t.id === body.ticketId);
  if (!ticket) throw new Error("No such ticket.");
  const event = state.events.find((e) => e.id === ticket.eventId);
  if (ticket.owner !== body.owner) throw new Error("You do not hold this ticket.");
  const email = String(body.friendEmail || "").trim().toLowerCase();
  if (!email.includes("@")) throw new Error("A friend claim needs an email.");
  const blocked = transferBlock(event, ticket);
  if (blocked) throw new Error(blocked);
  const existing = state.claims.find((claim) => claim.ticketId === ticket.id && claim.status === "pending");
  if (existing) {
    existing.friendEmail = email;
    existing.token = uid("claim") + randomBytes(8).toString("hex");
    existing.createdAt = Date.now();
    return existing;
  }
  const claim = {
    id: uid("clm"),
    token: uid("claim") + randomBytes(8).toString("hex"),
    ticketId: ticket.id,
    eventId: ticket.eventId,
    fromOwner: body.owner,
    friendEmail: email,
    createdAt: Date.now(),
    status: "pending",
    claimedBy: null,
  };
  state.claims.push(claim);
  return claim;
}

function claimTicket(state, body) {
  state.claims ??= [];
  const claim = state.claims.find((item) => item.token === body.token && item.status === "pending");
  if (!claim) throw new Error("That claim link is closed or already used.");
  const email = String(body.friendEmail || "").trim().toLowerCase();
  if (claim.friendEmail !== email) throw new Error("This claim was sent to a different email.");
  const ticket = state.tickets.find((t) => t.id === claim.ticketId);
  if (!ticket || ticket.owner !== claim.fromOwner) throw new Error("The buyer no longer holds this ticket.");
  if (ticket.owner === body.newOwner) throw new Error("This ticket is already in that wallet.");
  const event = state.events.find((e) => e.id === ticket.eventId);
  const blocked = transferBlock(event, ticket);
  if (blocked) throw new Error(blocked);
  const hash = identityHash(email);
  const counts = ticket.kind === "seat" || ticket.kind === "ga";
  const walletCount = state.tickets.filter((t) => t.eventId === event.id && t.owner === body.newOwner && t.status !== "void" && (t.kind === "seat" || t.kind === "ga")).length;
  const idCount = state.tickets.filter((t) => t.eventId === event.id && t.identityHash === hash && t.status !== "void" && (t.kind === "seat" || t.kind === "ga")).length;
  if (counts && walletCount >= event.maxPerWallet) throw new Error("This wallet already has its share.");
  if (counts && idCount >= event.maxPerIdentity) throw new Error("This identity already has its share.");
  ticket.owner = body.newOwner;
  ticket.ownerLabel = body.newLabel || email;
  ticket.identityHash = hash;
  ticket.status = "active";
  ticket.listPriceLamports = 0;
  ticket.enteredBy = null;
  ticket.reentryCount = 0;
  claim.status = "claimed";
  claim.claimedBy = body.newOwner;
  return ticket;
}

function loadLedger() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(LEDGER_PATH)) {
    const seeded = seedState();
    fs.writeFileSync(LEDGER_PATH, JSON.stringify(seeded, null, 2));
    return seeded;
  }
  return hydrate(JSON.parse(fs.readFileSync(LEDGER_PATH, "utf8")));
}

function transferBlock(event, ticket, now = Date.now()) {
  if (ticket.kind === "backstage") return "Backstage passes stay put.";
  if (event.resaleMode === "locked") return "The artist locked transfers.";
  if (ticket.status === "void") return "This ticket cannot move.";
  const released = event.transfersUnlocked || now >= event.endsAt + event.graceMs;
  if (!released) {
    if (ticket.status === "in_venue" || ticket.status === "out_on_pass") return "This ticket is inside or out on a pass. It cannot move yet.";
    if (ticket.status !== "active" && ticket.status !== "listed") return "This ticket cannot move.";
    if (event.doorLockMs > 0 && now >= event.doorsAt - event.doorLockMs) return "Transfers are closed for the door window.";
    if (now < event.transferOpensAt || now > event.transferClosesAt) return "Transfers are outside the window.";
  } else if (!["active", "listed", "in_venue", "out_on_pass"].includes(ticket.status)) {
    return "This ticket cannot move.";
  }
  return null;
}

function saveLedger(state) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(LEDGER_PATH, JSON.stringify(state, null, 2));
}

function uid(prefix) {
  return `${prefix}_${randomBytes(4).toString("hex")}`;
}

function identityHash(emailOrOwner) {
  return createHash("sha256").update(String(emailOrOwner || "").trim().toLowerCase()).digest("hex");
}

function resaleCap(event, face) {
  if (event.resaleMode === "open") return Number.MAX_SAFE_INTEGER;
  if (event.resaleMode === "face") return face;
  if (event.resaleMode === "locked") return 0;
  return Math.floor((face * event.resaleCapBps) / 10000);
}

const hits = new Map();
function rateLimit(ip) {
  const now = Date.now();
  const windowMs = 60_000;
  const rec = hits.get(ip) || { n: 0, t: now };
  if (now - rec.t > windowMs) {
    rec.n = 0;
    rec.t = now;
  }
  rec.n += 1;
  hits.set(ip, rec);
  return rec.n <= 240;
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function send(res, status, body) {
  const json = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json",
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "content-type",
    "access-control-allow-methods": "GET,POST,OPTIONS",
  });
  res.end(json);
}

function programId() {
  try {
    const toml = fs.readFileSync(path.join(ROOT, "Anchor.toml"), "utf8");
    const match = toml.match(/ticketserf\s*=\s*"([^"]+)"/);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

async function chainAlive() {
  const rpc = process.env.SOLANA_RPC_URL || "http://127.0.0.1:8899";
  try {
    const res = await fetch(rpc, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getHealth" }),
    });
    const body = await res.json();
    return body.result === "ok";
  } catch {
    return false;
  }
}

function buySeat(state, body) {
  const event = state.events.find((e) => e.id === body.eventId);
  if (!event) throw new Error("No such event.");
  if (event.cancelled) throw new Error("This event was cancelled.");
  if (event.saleMode === "draw" && body.payment !== "draw" && body.payment !== "comp") {
    throw new Error("This one is a drawing. Enter the draw; do not race the page.");
  }
  const seat = event.seats.find((s) => s.id === body.seatId);
  if (!seat) throw new Error("That seat is not on the map.");
  if (event.soldSeatIds.includes(seat.id)) throw new Error("That seat is taken.");
  const hash = identityHash(body.email || body.owner);
  const countsTowardLimit = seat.kind === "seat" || seat.kind === "ga";
  const walletCount = state.tickets.filter((t) => t.eventId === event.id && t.owner === body.owner && t.status !== "void" && (t.kind === "seat" || t.kind === "ga")).length;
  const idCount = state.tickets.filter((t) => t.eventId === event.id && t.identityHash === hash && t.status !== "void" && (t.kind === "seat" || t.kind === "ga")).length;
  if (countsTowardLimit && walletCount >= event.maxPerWallet) throw new Error("This wallet already has its share.");
  if (countsTowardLimit && idCount >= event.maxPerIdentity) throw new Error("This identity already has its share.");

  const ticket = {
    id: uid("tix"),
    eventId: event.id,
    seatId: seat.id,
    seatLabel: seat.label,
    kind: seat.kind,
    owner: body.owner,
    ownerLabel: body.ownerLabel || body.owner,
    status: "active",
    facePaidLamports: event.facePriceLamports,
    listPriceLamports: 0,
    identityHash: hash,
    punchedAt: null,
    punchGate: null,
    enteredBy: null,
    reentryCount: 0,
    mintedAt: Date.now(),
    payment: body.payment || "card",
  };
  event.soldSeatIds.push(seat.id);
  state.tickets.push(ticket);
  const method = body.payment === "sol" ? "sol" : stripeMode() === "test" ? "card" : "dry-run";
  if (method === "dry-run") {
    console.log(`[dry-run] card checkout for ${ticket.id} amount_lamports=${event.facePriceLamports + event.protocolFeeLamports}`);
  }
  state.sales.push({
    id: uid("sale"),
    eventId: event.id,
    ticketId: ticket.id,
    buyer: body.owner,
    amountLamports: event.facePriceLamports + event.protocolFeeLamports,
    method,
    at: Date.now(),
  });
  return ticket;
}

assertNotMainnet();
let ledger = loadLedger();

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === "OPTIONS") return send(res, 204, {});
    const ip = req.socket.remoteAddress || "unknown";
    if (!rateLimit(ip)) return send(res, 429, { error: "Slow down. The serf has one pair of hands." });

    const url = new URL(req.url || "/", `http://${req.headers.host}`);

    if (req.method === "GET" && url.pathname === "/api/health") {
      const alive = await chainAlive();
      return send(res, 200, {
        ok: true,
        mode: "mirror",
        rpc: alive ? "up" : "down",
        cluster: process.env.SOLANA_CLUSTER || "localnet",
        programId: programId(),
        stripe: stripeMode(),
      });
    }

    if (req.method === "GET" && url.pathname === "/api/state") {
      ledger = loadLedger();
      return send(res, 200, ledger);
    }

    if (req.method === "POST" && url.pathname === "/api/reset") {
      ledger = seedState();
      saveLedger(ledger);
      return send(res, 200, { state: ledger });
    }

    if (req.method === "POST" && url.pathname === "/api/buy") {
      const body = await readBody(req);
      ledger = loadLedger();
      if (body.payment === "card" && stripeMode() === "test") {
        // Test-mode Checkout would be created here. Without a public success URL in this
        // local demo, a test key still records the sale as card after the dry path.
        console.log("[stripe-test] checkout requested; local demo fulfills after test-mode intent");
      }
      const tickets = buyMany(ledger, body);
      saveLedger(ledger);
      return send(res, 200, { ticket: tickets[0], tickets, state: ledger });
    }

    if (req.method === "POST" && url.pathname === "/api/claim/create") {
      const body = await readBody(req);
      ledger = loadLedger();
      const claim = createClaim(ledger, body);
      saveLedger(ledger);
      return send(res, 200, { claim, state: ledger });
    }

    if (req.method === "POST" && url.pathname === "/api/claim/revoke") {
      const body = await readBody(req);
      ledger = loadLedger();
      const ticket = ledger.tickets.find((t) => t.id === body.ticketId);
      if (!ticket || ticket.owner !== body.owner) throw new Error("You do not hold this ticket.");
      const claim = (ledger.claims || []).find((item) => item.ticketId === body.ticketId && item.status === "pending");
      if (!claim) throw new Error("There is no open claim to take back.");
      claim.status = "revoked";
      saveLedger(ledger);
      return send(res, 200, { state: ledger });
    }

    if (req.method === "POST" && url.pathname === "/api/claim") {
      const body = await readBody(req);
      ledger = loadLedger();
      const ticket = claimTicket(ledger, body);
      saveLedger(ledger);
      return send(res, 200, { ticket, state: ledger });
    }

    if (req.method === "POST" && url.pathname === "/api/draw/enter") {
      const body = await readBody(req);
      ledger = loadLedger();
      const event = ledger.events.find((e) => e.id === body.eventId);
      if (!event) throw new Error("No such event.");
      if (event.saleMode !== "draw") throw new Error("This event is not a drawing.");
      if (!event.drawEntries.includes(body.owner)) event.drawEntries.push(body.owner);
      saveLedger(ledger);
      return send(res, 200, { state: ledger });
    }

    if (req.method === "POST" && url.pathname === "/api/transfer") {
      const body = await readBody(req);
      ledger = loadLedger();
      const ticket = ledger.tickets.find((t) => t.id === body.ticketId);
      if (!ticket) throw new Error("No such ticket.");
      const event = ledger.events.find((e) => e.id === ticket.eventId);
      const now = Date.now();
      if (ticket.owner !== body.owner) throw new Error("You do not hold this ticket.");
      const blocked = transferBlock(event, ticket, now);
      if (blocked) throw new Error(blocked);
      revokePending(ledger, ticket.id);
      ticket.owner = body.newOwner;
      ticket.ownerLabel = body.newLabel || body.newOwner;
      ticket.status = "active";
      ticket.listPriceLamports = 0;
      ticket.enteredBy = null;
      ticket.reentryCount = 0;
      saveLedger(ledger);
      return send(res, 200, { state: ledger });
    }

    if (req.method === "POST" && url.pathname === "/api/list") {
      const body = await readBody(req);
      ledger = loadLedger();
      const ticket = ledger.tickets.find((t) => t.id === body.ticketId);
      if (!ticket) throw new Error("No such ticket.");
      const event = ledger.events.find((e) => e.id === ticket.eventId);
      if (ticket.owner !== body.owner) throw new Error("You do not hold this ticket.");
      if (ticket.status !== "active") throw new Error("Only an active ticket can be listed.");
      const blocked = transferBlock(event, ticket);
      if (blocked) throw new Error(blocked);
      if (Number(body.price) > resaleCap(event, ticket.facePaidLamports)) throw new Error("That price is above the artist's cap.");
      revokePending(ledger, ticket.id);
      ticket.status = "listed";
      ticket.listPriceLamports = Number(body.price);
      saveLedger(ledger);
      return send(res, 200, { state: ledger });
    }

    if (req.method === "POST" && url.pathname === "/api/punch") {
      const body = await readBody(req);
      ledger = loadLedger();
      const ticket = ledger.tickets.find((t) => t.id === body.ticketId);
      const event = ledger.events.find((e) => e.id === body.eventId);
      if (!ticket || !event) return send(res, 400, { error: "Unknown ticket." });
      if (!event.gateStaff.includes(body.gate) && body.gate !== "gate-demo") {
        return send(res, 403, { error: "This gate is not on the door list." });
      }
      if (body.owner && ticket.owner !== body.owner) {
        return send(res, 409, { error: "Holder does not match the ledger.", state: ledger });
      }
      if (ticket.status === "void") return send(res, 400, { error: "This ticket was refunded.", state: ledger });
      const action = body.action === "exit" ? "exit" : "enter";
      if (action === "exit") {
        if (ticket.status !== "in_venue") return send(res, 409, { error: "Only a ticket that is inside can take a pass-out.", state: ledger });
        ticket.status = "out_on_pass";
        ticket.punchGate = body.gate;
        ledger.punches.push({ ticketId: ticket.id, eventId: event.id, gate: body.gate, at: Date.now(), synced: true, result: "admitted", reason: "Out on pass" });
        saveLedger(ledger);
        return send(res, 200, { state: ledger, result: "admitted", reason: "Out on pass." });
      }
      if (ticket.status === "in_venue") {
        ledger.punches.push({ ticketId: ticket.id, eventId: event.id, gate: body.gate, at: Date.now(), synced: true, result: "rejected", reason: "Already inside." });
        saveLedger(ledger);
        return send(res, 409, { error: "Already inside. No pass-back.", state: ledger });
      }
      if (ticket.status === "out_on_pass") {
        if (ticket.enteredBy !== ticket.owner) return send(res, 409, { error: "Re-entry is only for the wallet that walked in.", state: ledger });
        if (event.reentryMode === "off") return send(res, 409, { error: "Re-entry is closed.", state: ledger });
        if (event.reentryCutoff && Date.now() > event.reentryCutoff) return send(res, 409, { error: "Re-entry closed at the cutoff.", state: ledger });
        if (event.reentryMode === "capped" && ticket.reentryCount >= event.reentryMax) {
          return send(res, 409, { error: "This ticket has used its re-entries.", state: ledger });
        }
        ticket.reentryCount += 1;
        ticket.status = "in_venue";
        ticket.punchGate = body.gate;
        ledger.punches.push({ ticketId: ticket.id, eventId: event.id, gate: body.gate, at: Date.now(), synced: true, result: "admitted", reason: "Re-entered" });
        saveLedger(ledger);
        return send(res, 200, { state: ledger, result: "admitted", reason: "Re-entered. Welcome back." });
      }
      if (ticket.status !== "active" && ticket.status !== "listed") {
        return send(res, 409, { error: "This ticket cannot enter.", state: ledger });
      }
      ticket.status = "in_venue";
      ticket.punchedAt = Date.now();
      ticket.punchGate = body.gate;
      ticket.enteredBy = ticket.owner;
      ticket.listPriceLamports = 0;
      ledger.punches.push({ ticketId: ticket.id, eventId: event.id, gate: body.gate, at: Date.now(), synced: true, result: "admitted" });
      saveLedger(ledger);
      return send(res, 200, { state: ledger, result: "admitted", reason: "Admitted. Welcome in." });
    }

    if (req.method === "POST" && url.pathname === "/api/events") {
      const body = await readBody(req);
      ledger = loadLedger();
      ledger.events.push(body);
      saveLedger(ledger);
      return send(res, 200, { state: ledger });
    }

    if (req.method === "POST" && url.pathname === "/api/events/rules") {
      const body = await readBody(req);
      ledger = loadLedger();
      const event = ledger.events.find((e) => e.id === body.id);
      if (!event) throw new Error("No such event.");
      Object.assign(event, body.patch || {});
      saveLedger(ledger);
      return send(res, 200, { state: ledger });
    }

    if (req.method === "POST" && url.pathname === "/api/pass") {
      const body = await readBody(req);
      ledger = loadLedger();
      const event = ledger.events.find((e) => e.id === body.eventId);
      if (!event) throw new Error("No such event.");
      const seatId = `PASS-${ledger.tickets.length + 1}`;
      event.seats.push({ id: seatId, section: "PASS", row: "X", number: "1", label: seatId, kind: "backstage", priceLamports: 0 });
      const ticket = buySeat(ledger, { ...body, seatId, ownerLabel: body.owner, email: body.owner, payment: "comp" });
      saveLedger(ledger);
      return send(res, 200, { ticket, state: ledger });
    }

    if (req.method === "POST" && url.pathname === "/api/airdrop") {
      const body = await readBody(req);
      ledger = loadLedger();
      const held = ledger.tickets.filter((t) => {
        const event = ledger.events.find((e) => e.id === t.eventId);
        return event?.artistId === body.artistId && t.owner === body.owner && t.status !== "void";
      });
      if (held.length < 2) throw new Error("Loyalty airdrops wait until this wallet holds two tickets from the same artist.");
      const event = ledger.events.find((e) => e.artistId === body.artistId);
      const seatId = `UP-${ledger.tickets.length + 1}`;
      event.seats.push({ id: seatId, section: "UP", row: "X", number: "1", label: seatId, kind: "upgrade", priceLamports: 0 });
      const ticket = buySeat(ledger, { eventId: event.id, seatId, owner: body.owner, ownerLabel: body.owner, email: body.owner, payment: "comp" });
      saveLedger(ledger);
      return send(res, 200, { ticket, state: ledger });
    }

    if (req.method === "POST" && url.pathname === "/api/venues") {
      const body = await readBody(req);
      ledger = loadLedger();
      ledger.venues = ledger.venues.filter((v) => v.id !== body.id).concat(body);
      saveLedger(ledger);
      return send(res, 200, { state: ledger });
    }

    if (req.method === "POST" && url.pathname === "/api/gate/assign") {
      const body = await readBody(req);
      ledger = loadLedger();
      const event = ledger.events.find((e) => e.id === body.eventId);
      if (!event) throw new Error("No such event.");
      if (!event.gateStaff.includes(body.staff)) event.gateStaff.push(body.staff);
      saveLedger(ledger);
      return send(res, 200, { state: ledger });
    }

    if (req.method === "POST" && url.pathname === "/api/stripe/webhook") {
      // Signature verification belongs here when STRIPE_WEBHOOK_SECRET is set.
      // The body is acknowledged and never logged with secrets.
      return send(res, 200, { received: true, mode: stripeMode() });
    }

    send(res, 404, { error: "The serf does not know that door." });
  } catch (err) {
    send(res, 400, { error: err instanceof Error ? err.message : "Request failed" });
  }
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`TicketSerf server on http://127.0.0.1:${PORT} stripe=${stripeMode()} cluster=${process.env.SOLANA_CLUSTER || "localnet"}`);
});
