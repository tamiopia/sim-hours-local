// A small zip reader (stored and deflate entries) so packages open without dependencies.
import { inflateRawSync } from "node:zlib";

const LIMITS = { entries: 500, totalBytes: 30 * 1024 * 1024 };

export function isZip(buf) { return buf.length >= 4 && buf.readUInt32LE(0) === 0x04034b50; }

export function readZip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("not a zip file (no end of central directory)");
  const count = buf.readUInt16LE(eocd + 10), cdOffset = buf.readUInt32LE(eocd + 16);
  if (count > LIMITS.entries) throw new Error(`zip has ${count} entries; the limit is ${LIMITS.entries}`);
  const files = []; let p = cdOffset, total = 0;
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error("broken zip central directory");
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), usize = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28), extraLen = buf.readUInt16LE(p + 30), commentLen = buf.readUInt16LE(p + 32), local = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString("utf8");
    p += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith("/")) continue;
    total += usize; if (total > LIMITS.totalBytes) throw new Error("zip is too large once unpacked");
    const lNameLen = buf.readUInt16LE(local + 26), lExtraLen = buf.readUInt16LE(local + 28);
    const data = buf.subarray(local + 30 + lNameLen + lExtraLen, local + 30 + lNameLen + lExtraLen + csize);
    let out;
    if (method === 0) out = data; else if (method === 8) out = inflateRawSync(data, { maxOutputLength: LIMITS.totalBytes }); else throw new Error(`${name}: compression method ${method} is not supported`);
    files.push({ name, text: out.toString("utf8") });
  }
  return files;
}
