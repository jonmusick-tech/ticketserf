import QRCode from "qrcode";
import { signMessage, verifyMessage } from "./wallet";

export const QR_WINDOW_SEC = 30;

export interface GatePayload {
  v: 1;
  ticketId: string;
  eventId: string;
  owner: string;
  window: number;
  signature: string;
}

export function currentWindow(now = Date.now()): number {
  return Math.floor(now / 1000 / QR_WINDOW_SEC);
}

export function payloadMessage(p: Omit<GatePayload, "signature">): string {
  return `ticketserf.gate.v1|${p.ticketId}|${p.eventId}|${p.owner}|${p.window}`;
}

export function buildGatePayload(ticketId: string, eventId: string, owner: string): GatePayload | null {
  const window = currentWindow();
  const base = { v: 1 as const, ticketId, eventId, owner, window };
  const signed = signMessage(payloadMessage(base));
  if (!signed || signed.address !== owner) return null;
  return { ...base, signature: signed.signature };
}

export async function payloadToQr(payload: GatePayload): Promise<string> {
  return QRCode.toDataURL(JSON.stringify(payload), {
    margin: 1,
    width: 280,
    color: { dark: "#1c1915", light: "#f4efe4" },
  });
}

export function parseGatePayload(raw: string): GatePayload | null {
  try {
    const p = JSON.parse(raw) as GatePayload;
    if (p.v !== 1 || !p.ticketId || !p.signature) return null;
    return p;
  } catch {
    return null;
  }
}

export function verifyGatePayload(p: GatePayload, now = Date.now()): { ok: boolean; reason?: string } {
  const window = currentWindow(now);
  if (p.window !== window && p.window !== window - 1) {
    return { ok: false, reason: "That code expired. Screenshots go stale on purpose." };
  }
  const msg = payloadMessage(p);
  if (!verifyMessage(p.owner, msg, p.signature)) {
    return { ok: false, reason: "Signature does not match the holder." };
  }
  return { ok: true };
}
