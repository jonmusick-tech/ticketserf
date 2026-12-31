import QRCode from "qrcode";
import { signMessage, verifyMessage } from "./wallet";

export const QR_WINDOW_SEC = 30;
const USED_SCANS = "ticketserf.gate.used.v1";

export interface GatePayload {
  v: 2;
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
  return `ticketserf.gate.v2|${p.ticketId}|${p.eventId}|${p.owner}|${p.window}`;
}

export function buildGatePayload(ticketId: string, eventId: string, owner: string): GatePayload | null {
  const window = currentWindow();
  const base = { v: 2 as const, ticketId, eventId, owner, window };
  const signed = signMessage(payloadMessage(base));
  if (!signed || signed.address !== owner) return null;
  return { ...base, signature: signed.signature };
}

export async function payloadToQr(payload: GatePayload): Promise<string> {
  return QRCode.toDataURL(JSON.stringify(payload), {
    margin: 2,
    width: 640,
    errorCorrectionLevel: "M",
    color: { dark: "#000000", light: "#ffffff" },
  });
}

export function parseGatePayload(raw: string): GatePayload | null {
  try {
    const p = JSON.parse(raw) as GatePayload;
    if (p.v !== 2 || !p.ticketId || !p.eventId || !p.owner || !p.signature) return null;
    return p;
  } catch {
    return null;
  }
}

export function verifyGatePayload(p: GatePayload, now = Date.now()): { ok: boolean; reason?: string } {
  const window = currentWindow(now);
  if (p.window !== window && p.window !== window - 1) {
    return { ok: false, reason: "That code expired. A screenshot or a forwarded copy goes stale on purpose." };
  }
  const msg = payloadMessage(p);
  if (!verifyMessage(p.owner, msg, p.signature)) {
    return { ok: false, reason: "Signature does not match the holder wallet." };
  }
  return { ok: true };
}

function scanKey(p: GatePayload): string {
  return `${p.ticketId}|${p.window}|${p.signature}`;
}

/** First successful scan of this action consumes the window's signature. A forwarded copy does not get that same door twice. */
export function consumeScan(p: GatePayload, action: "enter" | "exit" | "reenter"): { ok: boolean; reason?: string } {
  const key = `${scanKey(p)}|${action}`;
  let used: string[] = [];
  try {
    used = JSON.parse(localStorage.getItem(USED_SCANS) || "[]") as string[];
  } catch {
    used = [];
  }
  if (used.includes(key)) {
    return { ok: false, reason: "That code was already scanned. A forwarded copy does not get a second door." };
  }
  used.push(key);
  localStorage.setItem(USED_SCANS, JSON.stringify(used.slice(-300)));
  return { ok: true };
}
