import { Keypair, PublicKey } from "@solana/web3.js";
import nacl from "tweetnacl";

const STORE = "ticketserf.softwallet.v1";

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
export function ensureSoftWallet(email: string): SoftWallet {
  const existing = load();
  if (existing && existing.email === email.trim().toLowerCase()) return existing;
  const kp = Keypair.generate();
  const wallet: SoftWallet = {
    address: kp.publicKey.toBase58(),
    secretKey: Array.from(kp.secretKey),
    email: email.trim().toLowerCase(),
    createdAt: Date.now(),
  };
  localStorage.setItem(STORE, JSON.stringify(wallet));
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

export async function unlockWithPasskey(email: string): Promise<boolean> {
  if (!window.PublicKeyCredential) return false;
  try {
    const challenge = crypto.getRandomValues(new Uint8Array(32));
    await navigator.credentials.create({
      publicKey: {
        challenge,
        rp: { name: "TicketSerf" },
        user: {
          id: new TextEncoder().encode(email),
          name: email,
          displayName: email,
        },
        pubKeyCredParams: [{ type: "public-key", alg: -7 }],
        authenticatorSelection: { userVerification: "preferred" },
        timeout: 30_000,
      },
    });
    return true;
  } catch {
    return false;
  }
}
