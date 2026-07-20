import { serve } from "bun";
import index from "./index.html";

const FHIR_BASE_URL = process.env.FHIR_BASE_URL;
const BEARER_TOKEN = process.env.BEARER_TOKEN;
const LOGIN_USERNAME = process.env.LOGIN_USERNAME ?? "admin";
const LOGIN_PASSWORD = process.env.LOGIN_PASSWORD ?? "abc123";
const PORT = Number(process.env.PORT || 8080);

async function proxyFHIR(req: Request) {
  if (!FHIR_BASE_URL) {
    return new Response("FHIR_BASE_URL not configured", { status: 500 });
  }

  if (!BEARER_TOKEN) {
    return new Response("BEARER_TOKEN not configured", { status: 500 });
  }

  const requestUrl = new URL(req.url, "http://localhost");
  const baseUrl = new URL(FHIR_BASE_URL);
  const suffix = requestUrl.pathname.replace(/^\/fhir/, "");
  const upstreamPath = `${baseUrl.pathname.replace(/\/$/, "")}${suffix || ""}` || "/";
  const upstreamUrl = new URL(upstreamPath, baseUrl.origin);
  upstreamUrl.search = requestUrl.search;

  const headers = new Headers(req.headers);
  headers.set("authorization", `Bearer ${BEARER_TOKEN}`);
  headers.delete("host");
  headers.delete("content-length");

  const upstreamResponse = await fetch(upstreamUrl.toString(), {
    method: req.method,
    headers,
    body: ["GET", "HEAD"].includes(req.method) ? undefined : req.body,
  });

  const responseHeaders = new Headers(upstreamResponse.headers);
  responseHeaders.delete("content-encoding");
  responseHeaders.delete("transfer-encoding");

  return new Response(upstreamResponse.body, {
    status: upstreamResponse.status,
    statusText: upstreamResponse.statusText,
    headers: responseHeaders,
  });
}

const fhirMethods = [
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "OPTIONS",
  "HEAD",
] as const;

async function handleLogin(req: Request) {
  if (req.method !== "POST") {
    return new Response("Method not allowed", { status: 405, headers: { Allow: "POST" } });
  }

  const contentType = req.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) {
    return new Response("Expected application/json", { status: 400 });
  }

  let body: { username?: string; password?: string };
  try {
    body = await req.json();
  } catch {
    return new Response("Invalid JSON", { status: 400 });
  }

  if (body.username !== LOGIN_USERNAME || body.password !== LOGIN_PASSWORD) {
    return new Response(JSON.stringify({ message: "Invalid credentials" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

const fhirRouteHandlers = Object.fromEntries(
  fhirMethods.map(method => [method, async (req: Request) => proxyFHIR(req)])
) as Record<string, (req: Request) => Promise<Response>>;

const server = serve({
  port: PORT,
  routes: {
    "/login": handleLogin,
    "/fhir": fhirRouteHandlers,

    "/fhir/*": fhirRouteHandlers,

    // Serve index.html for all unmatched routes.
    "/*": index,

  },

  development: process.env.NODE_ENV !== "production" && {
    // Enable browser hot reloading in development
    hmr: true,

    // Echo console logs from the browser to the server
    console: true,
  },
});

console.log(`🚀 Server running at ${server.url}`);
