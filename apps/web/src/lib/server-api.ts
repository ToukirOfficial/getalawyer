import { headers } from "next/headers";

const API = (process.env.API_URL ?? "http://127.0.0.1:8131").replace(/\/$/, "");

/**
 * Reads public data on the server, so public pages arrive ready for people and for Google.
 * Null = the API said "not found". Nothing is cached: prices and who is online change.
 */
export async function publicApi<T>(
  path: string,
  query: Record<string, string | number | undefined> = {},
): Promise<T | null> {
  const url = new URL(`${API}/api/public${path}`);
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== "") url.searchParams.set(key, String(value));
  }
  // Pass the visitor's address on, so the API's rate limit counts each visitor, not this server.
  const forwarded = (await headers()).get("x-forwarded-for");
  const response = await fetch(url, {
    cache: "no-store",
    headers: forwarded ? { "x-forwarded-for": forwarded } : {},
  });
  if (response.status === 404 || response.status === 422) return null;
  if (!response.ok) throw new Error(`The API answered ${response.status} for ${path}`);
  return (await response.json()) as T;
}
