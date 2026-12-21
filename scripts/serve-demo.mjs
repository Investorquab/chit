// Serve the three demo sites on this machine, as Vercel serves them: each on its own
// host name (demo/sites.js LOCAL), the public agent files with CORS, the runtime's
// sandbox worker with its policy, and /api/<name> from each site's api/<name>.js.
//
//   node scripts/serve-demo.mjs            # all three, until stopped
//   import { startDemo } from "./serve-demo.mjs"   # in tests: await startDemo(), then .close()

import http from "node:http";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { LOCAL } from "../demo/sites.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const APPS = { creator: "apps/creator", brand: "apps/brand", agency: "apps/agency" };
const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml",
  ".png": "image/png", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8", ".ico": "image/x-icon",
};
const PUBLIC = /^\/(agent-manifest\.json|[a-z0-9_]+\.network\.json|links\.json|agent-mcp\.json|\.well-known\/[a-z0-9_-]+\.json)$/;
const WORKER_CSP = "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'";
const HIDDEN = /(^|\/)(test|server|node_modules)(\/|$)|\.hocon$|(^|\/)\./;

async function serveApi(folder, name, req, res) {
  const file = path.join(folder, "api", `${name}.js`);
  try {
    await stat(file);
  } catch {
    res.writeHead(404).end("no such function");
    return;
  }
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  req.body = Buffer.concat(chunks);
  const { default: handler } = await import(pathToFileURL(file).href);
  await handler(req, res);
}

function headersFor(pathname, type) {
  const headers = { "content-type": type, "cache-control": "no-store" };
  if (PUBLIC.test(pathname)) headers["access-control-allow-origin"] = "*";
  if (pathname === "/runtime/sandbox-worker.js") headers["content-security-policy"] = WORKER_CSP;
  // As in each vercel.json: no framing, except the action bridge the runtime frames.
  if (!/^\/(bridge|runtime)\//.test(pathname)) {
    headers["content-security-policy"] ??= "frame-ancestors 'none'";
    headers["x-content-type-options"] = "nosniff";
    headers["referrer-policy"] = "strict-origin-when-cross-origin";
  }
  return headers;
}

/** The exact-path rewrites in a site's vercel.json, such as the key set to /api/keys. */
async function rewritesOf(folder) {
  try {
    const config = JSON.parse(await readFile(path.join(folder, "vercel.json"), "utf8"));
    return new Map((config.rewrites ?? []).map((rule) => [rule.source, rule.destination]));
  } catch {
    return new Map();
  }
}

function handlerFor(folder, extra = {}, rewrites = new Map()) {
  return async (req, res) => {
    try {
      const url = new URL(req.url, "http://local");
      const asked = decodeURIComponent(url.pathname);
      const pathname = Object.hasOwn(extra, asked) ? asked : (rewrites.get(asked) ?? asked);
      // Test-only files, such as a caller page or a key set made by the test.
      if (Object.hasOwn(extra, pathname)) {
        const { type, body } = extra[pathname];
        res.writeHead(200, headersFor(pathname, type)).end(body);
        return;
      }
      const api = pathname.match(/^\/api\/([a-z0-9-]+)$/);
      if (api) return await serveApi(folder, api[1], req, res);
      let relative = pathname.endsWith("/") ? `${pathname}index.html` : pathname;
      relative = relative.replace(/^\/+/, "");
      const file = path.resolve(folder, relative);
      if (!file.startsWith(folder + path.sep) || (HIDDEN.test(relative) && !relative.startsWith(".well-known/"))) {
        res.writeHead(404).end("not found");
        return;
      }
      const body = await readFile(file);
      res.writeHead(200, headersFor(pathname, TYPES[path.extname(file)] || "application/octet-stream")).end(body);
    } catch (error) {
      if (error.code === "ENOENT" || error.code === "EISDIR") res.writeHead(404).end("not found");
      else {
        console.error(error);
        if (!res.headersSent) res.writeHead(500).end("server error");
      }
    }
  };
}

/**
 * Start the sites. Returns {sites, close}.
 *
 * :param extra: For tests: {site: {pathname: {type, body}}}, served before the site's files.
 */
export async function startDemo({ only = Object.keys(APPS), extra = {} } = {}) {
  const servers = [];
  for (const name of only) {
    const origin = new URL(LOCAL[name]);
    // brand.localhost and agency.localhost are this machine too, on their own ports.
    const host = origin.hostname.endsWith(".localhost") ? "127.0.0.1" : origin.hostname;
    const folder = path.join(ROOT, APPS[name]);
    const server = http.createServer(handlerFor(folder, extra[name], await rewritesOf(folder)));
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(Number(origin.port), host, resolve);
    });
    servers.push(server);
  }
  return {
    sites: LOCAL,
    close: () => Promise.all(servers.map((server) => new Promise((resolve) => server.close(resolve)))),
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  await startDemo();
  for (const [name, origin] of Object.entries(LOCAL)) console.log(`${name.padEnd(8)} ${origin}/`);
}
