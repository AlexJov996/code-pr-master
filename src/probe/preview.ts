import type { Context } from "hono";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

function isPublicIPv4(ip: string): boolean {
  const p = ip.split(".").map((n) => Number(n));
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  const [a, b, c] = p;
  if (a === 0 || a === 10 || a === 127) return false;
  if (a === 100 && b >= 64 && b <= 127) return false;
  if (a === 169 && b === 254) return false;
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && b === 168) return false;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return false;
  if (a === 198 && (b === 18 || b === 19)) return false;
  if (a === 198 && b === 51 && c === 100) return false;
  if (a === 203 && b === 0 && c === 113) return false;
  if (a >= 224) return false;
  return true;
}

function isPublicIPv6(ip: string): boolean {
  const addr = ip.toLowerCase();
  const mapped = addr.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPublicIPv4(mapped[1]);
  const parts = addr.split(":");
  if (parts[0] === "") return false;
  const first = parseInt(parts[0], 16);
  if (Number.isNaN(first) || first < 0x2000 || first > 0x3fff) return false;
  const second = parts[1] === "" || parts[1] === undefined ? 0 : parseInt(parts[1], 16);
  if (first === 0x2001 && (second === 0x0db8 || second === 0x0000)) return false;
  if (first === 0x2002) return false;
  return true;
}

function isPublicAddress(ip: string): boolean {
  const family = isIP(ip);
  if (family === 4) return isPublicIPv4(ip);
  if (family === 6) return isPublicIPv6(ip);
  return false;
}

async function validateUrl(raw: unknown): Promise<URL | null> {
  if (typeof raw !== "string") return null;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  if (parsed.username || parsed.password) return null;
  const host = parsed.hostname.replace(/^\[|\]$/g, "");
  if (!host) return null;
  let addrs: { address: string }[];
  try {
    addrs = await lookup(host, { all: true, verbatim: true });
  } catch {
    return null;
  }
  if (addrs.length === 0 || !addrs.every((a) => isPublicAddress(a.address))) return null;
  return parsed;
}

/** Fetch a remote image for the preview card and return its bytes. */
export async function preview(c: Context): Promise<Response> {
  const { url } = await c.req.json<{ url: string }>();
  const target = await validateUrl(url);
  if (!target) return c.json({ error: "invalid url" }, 400);
  const upstream = await fetch(target, { redirect: "manual" });
  if (upstream.status < 200 || upstream.status >= 300) return c.json({ error: "upstream error" }, 502);
  const contentType = upstream.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("image/")) return c.json({ error: "not an image" }, 415);
  const body = await upstream.arrayBuffer();
  return c.body(body, 200, { "content-type": contentType });
}

export function previewKey(userId: string): string {
  return `${userId}-${Math.random().toString(36).slice(2)}-token`;
}
