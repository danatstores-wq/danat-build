/**
 * Danat Build account deletion Worker.
 *
 * Deploy as a separate Worker: danat-build-account-deletion-worker
 * Required secret: GOOGLE_SERVICE_ACCOUNT_JSON
 * Firebase project: danat-build
 */
const PROJECT_ID = "danat-build";
const ALLOWED_ORIGINS = new Set([
  "https://danatstores-wq.github.io",
  "https://danatstore.com",
  "https://www.danatstore.com",
]);
const JWKS_URL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
let jwksCache = { keys: [], expiresAt: 0 };
let accessTokenCache = { token: "", expiresAt: 0 };

function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...extra },
  });
}
function cors(request) {
  const origin = request.headers.get("Origin");
  const headers = new Headers({
    "Vary": "Origin",
    "Access-Control-Allow-Methods": "POST, OPTIONS, GET",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Max-Age": "86400",
  });
  if (origin && ALLOWED_ORIGINS.has(origin)) headers.set("Access-Control-Allow-Origin", origin);
  return headers;
}
function withCors(response, headers) {
  const merged = new Headers(response.headers);
  for (const [key, value] of headers.entries()) merged.set(key, value);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers: merged });
}
function b64url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}
function decodeB64Url(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, c => c.charCodeAt(0));
}
function decodePart(value) {
  return JSON.parse(new TextDecoder().decode(decodeB64Url(value)));
}
async function getJwks(force = false) {
  const now = Date.now();
  if (!force && jwksCache.keys.length && jwksCache.expiresAt > now) return jwksCache.keys;
  const response = await fetch(JWKS_URL);
  if (!response.ok) throw new Error("Could not retrieve Firebase signing keys");
  const body = await response.json();
  if (!Array.isArray(body.keys)) throw new Error("Invalid Firebase signing-key response");
  const cacheControl = response.headers.get("Cache-Control") || "";
  const match = cacheControl.match(/max-age=(\d+)/i);
  const maxAge = match ? Math.max(60, Math.min(Number(match[1]), 86400)) : 3600;
  jwksCache = { keys: body.keys, expiresAt: now + maxAge * 1000 };
  return jwksCache.keys;
}
async function verifyFirebaseUser(request) {
  const match = (request.headers.get("Authorization") || "").match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  const parts = match[1].trim().split(".");
  if (parts.length !== 3) return null;
  try {
    const header = decodePart(parts[0]);
    const claims = decodePart(parts[1]);
    if (header.alg !== "RS256" || !header.kid) return null;
    let keys = await getJwks();
    let jwk = keys.find(key => key.kid === header.kid);
    if (!jwk) {
      keys = await getJwks(true);
      jwk = keys.find(key => key.kid === header.kid);
    }
    if (!jwk) return null;
    const publicKey = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    const valid = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5", publicKey, decodeB64Url(parts[2]), new TextEncoder().encode(parts[0] + "." + parts[1])
    );
    const now = Math.floor(Date.now() / 1000);
    if (!valid ||
      claims.aud !== PROJECT_ID ||
      claims.iss !== "https://securetoken.google.com/" + PROJECT_ID ||
      typeof claims.sub !== "string" || !claims.sub ||
      typeof claims.exp !== "number" || claims.exp <= now ||
      typeof claims.iat !== "number" || claims.iat > now + 60 ||
      typeof claims.auth_time !== "number" || claims.auth_time > now + 60 ||
      now - claims.auth_time > 10 * 60) return null;
    return claims;
  } catch (error) {
    console.error("Firebase token verification failed", error);
    return null;
  }
}
function pemToBytes(pem) {
  const base64 = pem.replace(/-----BEGIN PRIVATE KEY-----/g, "").replace(/-----END PRIVATE KEY-----/g, "").replace(/\s/g, "");
  return Uint8Array.from(atob(base64), c => c.charCodeAt(0));
}
async function getGoogleAccessToken(env) {
  const now = Date.now();
  if (accessTokenCache.token && accessTokenCache.expiresAt > now + 60000) return accessTokenCache.token;
  if (!env.GOOGLE_SERVICE_ACCOUNT_JSON) throw new Error("Worker secret GOOGLE_SERVICE_ACCOUNT_JSON is not configured");
  const service = JSON.parse(env.GOOGLE_SERVICE_ACCOUNT_JSON);
  if (!service.client_email || !service.private_key || !service.token_uri) throw new Error("Service account JSON is incomplete");
  const issued = Math.floor(now / 1000);
  const header = b64url(new TextEncoder().encode(JSON.stringify({ alg: "RS256", typ: "JWT" })));
  const claims = b64url(new TextEncoder().encode(JSON.stringify({
    iss: service.client_email,
    scope: "https://www.googleapis.com/auth/identitytoolkit https://www.googleapis.com/auth/datastore",
    aud: service.token_uri,
    iat: issued,
    exp: issued + 3600,
  })));
  const unsigned = header + "." + claims;
  const privateKey = await crypto.subtle.importKey("pkcs8", pemToBytes(service.private_key), { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", privateKey, new TextEncoder().encode(unsigned));
  const assertion = unsigned + "." + b64url(new Uint8Array(signature));
  const response = await fetch(service.token_uri, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
  });
  const result = await response.json();
  if (!response.ok || !result.access_token) throw new Error("Google service-account authentication failed");
  accessTokenCache = { token: result.access_token, expiresAt: now + Number(result.expires_in || 3600) * 1000 };
  return result.access_token;
}
async function deleteAccount(request, env) {
  const user = await verifyFirebaseUser(request);
  if (!user) return json({ error: "Please sign in again before deleting your account." }, 401);
  let accessToken;
  try {
    accessToken = await getGoogleAccessToken(env);
  } catch (error) {
    console.error("Could not obtain Firebase Admin access token", error);
    return json({ error: "Account deletion service is not configured correctly." }, 503);
  }

  // Remove the only server-side profile document used by Danat Build.
  // A missing profile is already in the desired deleted state.
  const profileUrl = "https://firestore.googleapis.com/v1/projects/" + PROJECT_ID + "/databases/(default)/documents/users/" + encodeURIComponent(user.sub);
  const profileResponse = await fetch(profileUrl, { method: "DELETE", headers: { Authorization: "Bearer " + accessToken } });
  if (!profileResponse.ok && profileResponse.status !== 404) {
    console.error("Firestore profile deletion failed", profileResponse.status, await profileResponse.text());
    return json({ error: "Your account profile could not be deleted. Please try again." }, 502);
  }

  const authResponse = await fetch("https://identitytoolkit.googleapis.com/v1/projects/" + PROJECT_ID + "/accounts:delete", {
    method: "POST",
    headers: { Authorization: "Bearer " + accessToken, "Content-Type": "application/json" },
    body: JSON.stringify({ localId: user.sub }),
  });
  if (!authResponse.ok) {
    console.error("Firebase Authentication deletion failed", authResponse.status, await authResponse.text());
    return json({ error: "Your profile was removed, but the sign-in account could not be deleted. Contact support." }, 502);
  }
  return json({ success: true, deleted: true });
}
export default {
  async fetch(request, env) {
    const headers = cors(request);
    const origin = request.headers.get("Origin");
    if (origin && !ALLOWED_ORIGINS.has(origin)) return withCors(json({ error: "Origin not allowed" }, 403), headers);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    const url = new URL(request.url);
    let response;
    if (url.pathname === "/health" && request.method === "GET") {
      response = json({ status: "ok", worker: "danat-build-account-deletion-worker", app: PROJECT_ID });
    } else if (url.pathname === "/v1/danat-build/account/delete" && request.method === "POST") {
      response = await deleteAccount(request, env);
    } else {
      response = json({ error: "Not found" }, 404);
    }
    return withCors(response, headers);
  },
};
