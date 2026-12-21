// The three demo sites and their addresses. On this machine (127.0.0.1 or *.localhost)
// each site has a local address instead, on a different host name, so that
// settings one site keeps in a cookie are not sent to another.

export const LIVE = Object.freeze({
  creator: "https://sponsordesk-eight.vercel.app",
  brand: "https://fernwick-desk.vercel.app",
  agency: "https://hopwell-agency.vercel.app",
});

export const LOCAL = Object.freeze({
  creator: "http://127.0.0.1:8091",
  brand: "http://brand.localhost:8092",
  agency: "http://agency.localhost:8093",
});

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** The addresses for where this code runs: local when the page itself is local. */
export function sitesFor(hostname = globalThis.location?.hostname) {
  return LOCAL_HOSTS.has(hostname) || String(hostname).endsWith(".localhost") ? LOCAL : LIVE;
}

export const SITES = sitesFor();

/** The addresses for server code: live on Vercel, local anywhere else. */
export function serverSites(env = globalThis.process?.env ?? {}) {
  return env.VERCEL ? LIVE : LOCAL;
}
