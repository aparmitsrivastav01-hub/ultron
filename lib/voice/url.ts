/**
 * Builds a root-absolute URL for an API route. Keeps the Mayson preview
 * path-proxy prefix when the app is served behind it, and never resolves a
 * bare relative path against the current document path.
 */
export function appURL(path: string): string {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  if (typeof window === "undefined") return normalized;

  const proxy = window.location.pathname.match(/^(\/v1\/preview-proxy\/[^/]+\/\d+)/);
  if (proxy) return `${window.location.origin}${proxy[1]}${normalized}`;
  return `${window.location.origin}${normalized}`;
}
