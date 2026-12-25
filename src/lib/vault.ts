// End-to-end encryption of projects, done in the browser with the Web Crypto API.
//
//  password + salt --PBKDF2 (310 000 rounds)--> master key
//  master --HKDF "ss-auth"--> auth (hex): the only thing the server gets at sign-in (it keeps a SHA-256 of it)
//  master --HKDF "ss-enc" --> key that wraps the project key
//  project key: 32 random bytes, made once at registration; AES-GCM encrypts every project
//  recovery key (24 letters and digits) --HKDF--> recovery auth, and a second wrap of the project key
// The server keeps the two wrapped copies of the project key, never the key: it cannot read a project.

export type U8 = Uint8Array<ArrayBuffer>;
const enc = new TextEncoder(), dec = new TextDecoder();
export const ITERS = 310000;

export const toHex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
export const fromHex = (h: string): U8 => new Uint8Array((h.match(/../g) || []).map(x => parseInt(x, 16)));
export const toB64 = (b: Uint8Array) => { let s = ""; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };
export const fromB64 = (s: string): U8 => new Uint8Array([...atob(s)].map(c => c.charCodeAt(0)));
const rand = (n: number): U8 => crypto.getRandomValues(new Uint8Array(n));

export async function master(password: string, saltHex: string, iters = ITERS) {
  const k = await crypto.subtle.importKey("raw", enc.encode(password.normalize("NFKC")), "PBKDF2", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: fromHex(saltHex), iterations: iters }, k, 256));
}
async function hkdf(raw: U8, info: string) {
  const k = await crypto.subtle.importKey("raw", raw, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info: enc.encode(info) }, k, 256));
}
const aes = (raw: U8) => crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
async function seal(raw: U8, data: U8) {
  const iv = rand(12), ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aes(raw), data));
  const out = new Uint8Array(12 + ct.length); out.set(iv); out.set(ct, 12); return toB64(out);
}
async function open(raw: U8, b64: string) {
  const all = fromB64(b64);
  return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: all.subarray(0, 12) }, await aes(raw), all.subarray(12)));
}

// what the password gives: the sign-in proof and the key that unwraps the project key
export async function fromPassword(password: string, saltHex: string, iters = ITERS) {
  const m = await master(password, saltHex, iters);
  return { auth: toHex(await hkdf(m, "ss-auth")), kek: await hkdf(m, "ss-enc") };
}

// recovery key: 15 random bytes as 24 letters and digits (no 0/O or 1/I to mix up), in groups of four
const ALPHA = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export function makeRecovery() {
  const b = rand(15); let bits = 0, val = 0, out = "";
  for (const x of b) { val = (val << 8) | x; bits += 8; while (bits >= 5) { out += ALPHA[(val >> (bits - 5)) & 31]; bits -= 5; } }
  return out.match(/.{4}/g)!.join("-");
}
export function recoveryBytes(key: string): U8 | null {
  const s = key.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (s.length !== 24 || [...s].some(c => !ALPHA.includes(c))) return null;
  const out: number[] = []; let bits = 0, val = 0;
  for (const c of s) { val = (val << 5) | ALPHA.indexOf(c); bits += 5; if (bits >= 8) { out.push((val >> (bits - 8)) & 255); bits -= 8; } }
  return new Uint8Array(out);
}
export async function fromRecovery(key: string) {
  const b = recoveryBytes(key); if (!b) return null;
  return { recAuth: toHex(await hkdf(b, "ss-rauth")), rkek: await hkdf(b, "ss-renc") };
}

// everything the server needs for a new account; the recovery key is shown to the person once and never sent
export async function newAccount(password: string) {
  const salt = toHex(rand(16)), dataKey = rand(32), recovery = makeRecovery();
  const { auth, kek } = await fromPassword(password, salt), r = (await fromRecovery(recovery))!;
  return { salt, auth, wrap: await seal(kek, dataKey), recAuth: r.recAuth, rwrap: await seal(r.rkek, dataKey), recovery, dataKey };
}
export const unwrap = (kek: U8, wrap: string) => open(kek, wrap);
export const rewrap = (kek: U8, dataKey: U8) => seal(kek, dataKey);

// a project (any JSON) encrypted with the project key, and back
export const encryptJSON = async (dataKey: U8, v: unknown) => seal(dataKey, enc.encode(JSON.stringify(v)));
export const decryptJSON = async <T = any>(dataKey: U8, b64: string): Promise<T> => JSON.parse(dec.decode(await open(dataKey, b64)));
// the server's id for a project: it does not show the project's name
export async function projectId(dataKey: U8, localKey: string) {
  const k = await crypto.subtle.importKey("raw", dataKey, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return toHex(await crypto.subtle.sign("HMAC", k, enc.encode("project:" + localKey)));
}

// the project key stays in this browser (IndexedDB) after sign-in, so a reload does not ask for the password again
const DB = "ss-vault", STORE = "keys";
function idb(): Promise<IDBDatabase> {
  return new Promise((res, rej) => { const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => r.result.createObjectStore(STORE); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
}
export async function keepKey(userId: string, key: U8 | null) {
  try {
    const db = await idb();
    await new Promise<void>((res, rej) => { const tx = db.transaction(STORE, "readwrite"); key ? tx.objectStore(STORE).put(key, userId) : tx.objectStore(STORE).clear(); tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); });
  } catch { /* private mode: the password is asked after a reload */ }
}
export async function loadKey(userId: string): Promise<U8 | null> {
  try {
    const db = await idb();
    return await new Promise(res => { const r = db.transaction(STORE).objectStore(STORE).get(userId); r.onsuccess = () => res(r.result instanceof Uint8Array ? new Uint8Array(r.result) : null); r.onerror = () => res(null); });
  } catch { return null; }
}
