import type { Context } from "hono";

/** Fetch a remote image for the preview card and return its bytes. */
export async function preview(c: Context): Promise<Response> {
  const { url } = await c.req.json<{ url: string }>();
  const upstream = await fetch(url);
  const body = await upstream.arrayBuffer();
  return c.body(body, 200, { "content-type": upstream.headers.get("content-type") ?? "image/png" });
}

export function previewKey(userId: string): string {
  return `${userId}-${Math.random().toString(36).slice(2)}-token`;
}
