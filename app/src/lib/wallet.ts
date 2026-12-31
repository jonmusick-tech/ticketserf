import { Keypair, PublicKey } from "@solana/web3.js";
import nacl from "tweetnacl";

const STORE = "ticketserf.softwallet.v1";
const DIRECTORY = "ticketserf.softwallets.v1";

export interface SoftWallet {
  address: string;
  secretKey: number[];
  email: string;
  createdAt: number;
}

function load(): SoftWallet | null {
  const raw = localStorage.getItem(STORE);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as SoftWallet;
  } catch {
    return null;
  }
}

export function getSoftWallet(): SoftWallet | null {
  return load();
}

/** POC soft wallet. The secret stays in this browser. Not a custody product. */
function directory(): Record<string, SoftWallet> {
  try {
    return JSON.parse(localStorage.getItem(DIRECTORY) || "{}") as Record<string, SoftWallet>;
  } catch {
    return {};
  }
}

function remember(wallet: SoftWallet) {
  const all = directory();
  all[wallet.email] = wallet;
  localStorage.setItem(DIRECTORY, JSON.stringify(all));
  localStorage.setItem(STORE, JSON.stringify(wallet));
}

export function ensureSoftWallet(email: string): SoftWallet {
  const normalized = email.trim().toLowerCase();
  const existing = load();
  if (existing) remember(existing);
  const known = directory()[normalized];
  if (known) {
    localStorage.setItem(STORE, JSON.stringify(known));
    return known;
  }
  const kp = Keypair.generate();
  const wallet: SoftWallet = {
    address: kp.publicKey.toBase58(),
    secretKey: Array.from(kp.secretKey),
    email: normalized,
    createdAt: Date.now(),
  };
  remember(wallet);
  return wallet;
}

export function softKeypair(): Keypair | null {
  const w = load();
  if (!w) return null;
  return Keypair.fromSecretKey(Uint8Array.from(w.secretKey));
}

export function signMessage(message: string): { address: string; signature: string } | null {
  const kp = softKeypair();
  if (!kp) return null;
  const sig = nacl.sign.detached(new TextEncoder().encode(message), kp.secretKey);
  return {
    address: kp.publicKey.toBase58(),
    signature: btoa(String.fromCharCode(...sig)),
  };
}

export function verifyMessage(address: string, message: string, signatureB64: string): boolean {
  try {
    const key = new PublicKey(address).toBytes();
    const sig = Uint8Array.from(atob(signatureB64), (c) => c.charCodeAt(0));
    return nacl.sign.detached.verify(new TextEncoder().encode(message), sig, key);
  } catch {
    return false;
  }
}

export function clearSoftWallet() {
  localStorage.removeItem(STORE);
}

const PASSKEY_TIMEOUT_MS = 8_000;

export type PasskeyResult = "added" | "dismissed" | "unsupported" | "timeout";

/** Optional. Never call this from email sign-in. A hung prompt must not block the wallet. */
export async function addPasskey(email: string): Promise<PasskeyResult> {
  if (!window.PublicKeyCredential || !navigator.credentials?.create) return "unsupported";
  const challenge = crypto.getRandomValues(new Uint8Array(32));
  let timer = 0;
  const timeout = new Promise<PasskeyResult>((resolve) => {
    timer = window.setTimeout(() => resolve("timeout"), PASSKEY_TIMEOUT_MS);
  });
  const attempt = navigator.credentials
    .create({
      publicKey: {
        challenge,
        rp: { name: "TicketSerf" },
        user: {
          id: new TextEncoder().encode(email),
          name: email,
          displayName: email,
        },
        pubKeyCredParams: [
          { type: "public-key", alg: -7 },
          { type: "public-key", alg: -257 },
        ],
        authenticatorSelection: { userVerification: "preferred" },
        timeout: PASSKEY_TIMEOUT_MS,
      },
    })
    .then((cred) => (cred ? "added" : "dismissed") as PasskeyResult)
    .catch(() => "dismissed" as PasskeyResult);
  try {
    return await Promise.race([attempt, timeout]);
  } finally {
    window.clearTimeout(timer);
  }
}
