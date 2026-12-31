import type { LedgerState, TicketRecord } from "./types";
import { hydrateLedger } from "./rules";
import { seedState } from "./seed";

const LOCAL = "ticketserf.ledger.v1";
const GATE_CACHE = "ticketserf.gate.cache.v1";

/** GitHub Pages and other static hosts ship with the in-browser demo ledger. */
export const DEMO_ONLY = import.meta.env.VITE_DEMO === "1";

export interface ApiHealth {
  ok: boolean;
  mode: "chain" | "mirror" | "rehearsal";
  rpc?: "up" | "down";
  cluster: string;
  programId: string | null;
  stripe: "test" | "dry-run";
}

export function demoHealth(): ApiHealth {
  return {
    ok: true,
    mode: "rehearsal",
    cluster: "browser",
    programId: null,
    stripe: "dry-run",
  };
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers || {}) },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(body.error || `Request failed (${res.status})`);
  }
  return body as T;
}

export async function probeHealth(): Promise<ApiHealth | null> {
  if (DEMO_ONLY) return demoHealth();
  try {
    return await api<ApiHealth>("/api/health");
  } catch {
    return null;
  }
}

export function loadRehearsal(): LedgerState {
  const raw = localStorage.getItem(LOCAL);
  if (raw) {
    try {
      return hydrateLedger(JSON.parse(raw) as LedgerState);
    } catch {
      /* reseed */
    }
  }
  const seeded = seedState();
  localStorage.setItem(LOCAL, JSON.stringify(seeded));
  return seeded;
}

export function saveRehearsal(state: LedgerState) {
  localStorage.setItem(LOCAL, JSON.stringify(state));
  saveGateCache(state);
}

export function saveGateCache(state: LedgerState) {
  localStorage.setItem(GATE_CACHE, JSON.stringify({ savedAt: Date.now(), state }));
}

export function loadGateCache(): LedgerState | null {
  const raw = localStorage.getItem(GATE_CACHE);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { state: LedgerState };
    return hydrateLedger(parsed.state);
  } catch {
    return null;
  }
}

export async function fetchState(): Promise<{ state: LedgerState; health: ApiHealth | null }> {
  if (DEMO_ONLY) {
    const state = loadRehearsal();
    saveGateCache(state);
    return { state, health: demoHealth() };
  }
  if (!navigator.onLine) {
    const cached = loadGateCache();
    if (cached) return { state: cached, health: demoHealth() };
  }
  const health = await probeHealth();
  if (health?.ok) {
    const state = hydrateLedger(await api<LedgerState>("/api/state"));
    saveGateCache(state);
    return { state, health };
  }
  const cached = loadGateCache();
  return {
    state: cached || loadRehearsal(),
    health: demoHealth(),
  };
}

export async function postAction<T>(path: string, body: unknown, rehearsal: () => T | Promise<T>): Promise<T> {
  if (DEMO_ONLY) return rehearsal();
  if (!navigator.onLine) return rehearsal();
  const health = await probeHealth();
  if (health?.ok) return api<T>(path, { method: "POST", body: JSON.stringify(body) });
  return rehearsal();
}

export type BuyResult = { ticket: TicketRecord; state: LedgerState };
