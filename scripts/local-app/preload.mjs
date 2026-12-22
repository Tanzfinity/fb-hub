// Loaded into the app's own Node server by start.sh (node --import). LOCAL TEST ONLY.
// 1. Blocks every fetch that is not to this machine, so a local run can never reach Supabase,
//    the AI service or any other site, whatever the environment says.
// 2. Labels each Supabase call with the page request that made it, and reports each page's
//    timing, so calls can be counted per page (calls.mjs).
import { AsyncLocalStorage } from "node:async_hooks";
import http from "node:http";
import net from "node:net";
import { randomUUID } from "node:crypto";

const API = `http://127.0.0.1:${process.env.LOCAL_API_PORT}`;
const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);
const pages = new AsyncLocalStorage();
const realFetch = globalThis.fetch;

globalThis.fetch = function localFetch(input, init) {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (!LOCAL_HOSTS.has(url.hostname)) {
    console.error(`local-app: blocked a request to ${url.hostname}`);
    return Promise.reject(new TypeError(`local-app: requests to ${url.hostname} are blocked`));
  }
  const page = pages.getStore();
  if (!page || url.origin !== API) return realFetch(input, init);
  const headers = new Headers(
    init?.headers ?? (input instanceof Request ? input.headers : undefined),
  );
  headers.set("x-local-page", page.id);
  return realFetch(input, { ...init, headers });
};

// Anything that opens its own socket (http, https, a library) meets the same rule.
const realConnect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function localConnect(...args) {
  const options = Array.isArray(args[0]) ? args[0][0] : args[0];
  const host =
    typeof options === "object" ? options?.host : typeof args[1] === "string" ? args[1] : null;
  if (host && !LOCAL_HOSTS.has(host)) {
    console.error(`local-app: blocked a connection to ${host}`);
    process.nextTick(() =>
      this.destroy(new Error(`local-app: connections to ${host} are blocked`)),
    );
    return this;
  }
  return realConnect.apply(this, args);
};

const typeOf = (request) => {
  const h = request.headers;
  if (h["next-action"]) return "action";
  if (h["next-router-prefetch"] || h["next-router-segment-prefetch"] || h.purpose === "prefetch")
    return "prefetch";
  if (h.rsc) return "navigation";
  if (h["sec-fetch-dest"] === "document") return "document";
  return "other";
};

const realEmit = http.Server.prototype.emit;
http.Server.prototype.emit = function localEmit(event, request, response) {
  if (event !== "request" || request.url.startsWith("/_next/"))
    return realEmit.apply(this, arguments);
  const page = {
    id: randomUUID(),
    at: Date.now(),
    method: request.method,
    path: request.url.replace(/([?&])_rsc=[^&]*/, "$1").replace(/[?&]$/, ""),
    type: typeOf(request),
  };
  const started = performance.now();
  const elapsed = () => Math.round((performance.now() - started) * 10) / 10;
  const realWrite = response.write;
  response.write = function (...args) {
    page.firstByteMs ??= elapsed();
    return realWrite.apply(this, args);
  };
  response.once("close", () => {
    const body = JSON.stringify({
      ...page,
      status: response.statusCode,
      ms: elapsed(),
      aborted: !response.writableFinished,
    });
    realFetch(`${API}/__local/page`, { method: "POST", body }).catch(() => {});
  });
  return pages.run(page, () => realEmit.call(this, event, request, response));
};
