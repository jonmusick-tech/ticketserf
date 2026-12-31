import type { LedgerState, TicketRecord } from "./types";
import { hydrateLedger } from "./rules";
import { seedState } from "./seed";

const LOCAL = "ticketserf.ledger.v1";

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
}

export async function fetchState(): Promise<{ state: LedgerState; health: ApiHealth | null }> {
  if (DEMO_ONLY) {
    return { state: loadRehearsal(), health: demoHealth() };
  }
  const health = await probeHealth();
  if (health?.ok) {
    const state = hydrateLedger(await api<LedgerState>("/api/state"));
    return { state, health };
  }
  return {
    state: loadRehearsal(),
    health: demoHealth(),
  };
}

export async function postAction<T>(path: string, body: unknown, rehearsal: () => T): Promise<T> {
  if (DEMO_ONLY) return rehearsal();
  const health = await probeHealth();
  if (health?.ok) return api<T>(path, { method: "POST", body: JSON.stringify(body) });
  return rehearsal();
}

export type BuyResult = { ticket: TicketRecord; state: LedgerState };
