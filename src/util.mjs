// Small helpers: seeded randomness, virtual time, hashing.
import { createHash } from "node:crypto";

export function rng(seed) {
  // mulberry32: same seed, same world, every time.
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)),
    pick: (arr) => arr[Math.floor(next() * arr.length)],
    weighted: (pairs) => {
      const total = pairs.reduce((s, [, w]) => s + w, 0);
      let r = next() * total;
      for (const [v, w] of pairs) { if ((r -= w) <= 0) return v; }
      return pairs[pairs.length - 1][0];
    },
    chance: (p) => next() < p,
  };
}

export const H = 3600_000;
export const M = 60_000;

// "13:10:00" style label like the Sim Hours debrief.
export function vlabel(ms) {
  const h = Math.floor(ms / H), m = Math.floor((ms % H) / M), s = Math.floor((ms % M) / 1000);
  const pad = (n) => String(n).padStart(2, "0");
  return ms === 0 ? "0:00" : `${h}:${pad(m)}:${pad(s)}`;
}

export function parseV(str) {
  // accepts "43h", "43:00", "43:00:00", or a number of ms
  if (typeof str === "number") return str;
  const s = String(str).trim();
  if (/^\d+(\.\d+)?h$/.test(s)) return Math.round(parseFloat(s) * H);
  const parts = s.split(":").map(Number);
  if (parts.some(Number.isNaN)) throw new Error(`bad virtual time: ${str}`);
  const [h, m = 0, sec = 0] = parts;
  return h * H + m * M + sec * 1000;
}

export const sha256 = (x) => createHash("sha256").update(typeof x === "string" ? x : JSON.stringify(x)).digest("hex");

export const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

// Irish time in December is UTC+0, so the virtual clock is kept in UTC.
export function isoAt(startIso, vms) { return new Date(Date.parse(startIso) + vms).toISOString(); }
export function dayName(iso) { return DAYS[new Date(iso).getUTCDay()]; }
export function fmtEuro(cents) { return `€${(cents / 100).toFixed(2)}`; }
