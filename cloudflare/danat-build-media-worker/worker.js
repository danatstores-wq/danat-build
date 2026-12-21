/**
 * Danat Build dedicated advertising Worker.
 *
 * Deploy as: danat-build-media-worker
 * R2 binding: DANAT_ADVERTISING -> existing `danat advertising` bucket
 *
 * All Danat Build objects are stored under danat-build/ in the shared bucket.
 * This Worker is separate from danat-media-worker and does not modify it.
 */

const APP_ID = "danat-build";
const FIREBASE_PROJECT_ID = "danat-build";
const ADMIN_EMAIL = "danatstores@gmail.com";
const ALLOWED_ORIGINS = new Set([
  "https://danatstores-wq.github.io",
  "https://danatstore.com",
  "https://www.danatstore.com",
]);
const COUNTRIES = new Set(["LB", "AE", "SA", "QA", "KW", "OM", "BH", "EG", "IQ"]);
const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
const IMAGE_MAX_BYTES = 8 * 1024 * 1024;
const MANIFEST_MAX_BYTES = 256 * 1024;
const MAX_CAMPAIGNS = 100;
const MANIFEST_KEY = APP_ID + "/_config/campaigns.json";
const JWKS_URL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";

let jwksCache = { keys: [], expiresAt: 0 };

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...extraHeaders,
    },
  });
}

function cors(request) {
  const origin = request.headers.get("Origin");
  const headers = new Headers({
    "Vary": "Origin",
    "Access-Control-Allow-Methods": "GET, HEAD, PUT, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Max-Age": "86400",
  });
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
  }
  return headers;
}

function originAllowed(request) {
  const origin = request.headers.get("Origin");
  // Native iOS/Android requests may omit Origin. Mutations still require
  // a cryptographically verified Firebase ID token.
  return !origin || ALLOWED_ORIGINS.has(origin);
}

function decodeBase64Url(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

function decodeJwtPart(value) {
  return JSON.parse(new TextDecoder().decode(decodeBase64Url(value)));
}

async function getJwks(force = false) {
  const now = Date.now();
  if (!force && jwksCache.keys.length && jwksCache.expiresAt > now) {
    return jwksCache.keys;
  }
  const response = await fetch(JWKS_URL, { headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error("Could not retrieve Firebase signing keys");
  const body = await response.json();
  if (!Array.isArray(body.keys)) throw new Error("Invalid Firebase signing-key response");
  const cacheControl = response.headers.get("Cache-Control") || "";
  const match = cacheControl.match(/max-age=(\d+)/i);
  const maxAge = match ? Math.max(60, Math.min(Number(match[1]), 86400)) : 3600;
  jwksCache = { keys: body.keys, expiresAt: now + maxAge * 1000 };
  return jwksCache.keys;
}

async function isAuthorizedAdmin(request) {
  const match = (request.headers.get("Authorization") || "").match(/^Bearer\s+(.+)$/i);
  if (!match) return false;
  const parts = match[1].trim().split(".");
  if (parts.length !== 3) return false;

  try {
    const header = decodeJwtPart(parts[0]);
    const claims = decodeJwtPart(parts[1]);
    if (header.alg !== "RS256" || !header.kid) return false;

    let keys = await getJwks();
    let jwk = keys.find((key) => key.kid === header.kid);
    if (!jwk) {
      keys = await getJwks(true);
      jwk = keys.find((key) => key.kid === header.kid);
    }
    if (!jwk) return false;

    const publicKey = await crypto.subtle.importKey(
      "jwk",
      jwk,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"],
    );
    const validSignature = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      publicKey,
      decodeBase64Url(parts[2]),
      new TextEncoder().encode(parts[0] + "." + parts[1]),
    );
    if (!validSignature) return false;

    const now = Math.floor(Date.now() / 1000);
    return claims.aud === FIREBASE_PROJECT_ID &&
      claims.iss === "https://securetoken.google.com/" + FIREBASE_PROJECT_ID &&
      typeof claims.sub === "string" && claims.sub.length > 0 &&
      typeof claims.exp === "number" && claims.exp > now &&
      typeof claims.iat === "number" && claims.iat <= now + 60 &&
      typeof claims.auth_time === "number" && claims.auth_time <= now + 60 &&
      claims.email_verified === true &&
      typeof claims.email === "string" &&
      claims.email.trim().toLowerCase() === ADMIN_EMAIL;
  } catch (error) {
    console.warn("Danat Build admin token verification failed", {
      message: error instanceof Error ? error.message : "Unknown error",
    });
    return false;
  }
}

function decodeObjectKey(pathname, routePrefix) {
  if (!pathname.startsWith(routePrefix)) return null;
  const encoded = pathname.slice(routePrefix.length);
  if (!encoded || encoded.length > 700) return null;
  let key;
  try { key = decodeURIComponent(encoded); } catch { return null; }
  if (
    key.startsWith("/") || key.includes("\\") || key.includes("//") ||
    key.split("/").some((part) => !part || part === "." || part === "..") ||
    !/^ads\/(LB|AE|SA|QA|KW|OM|BH|EG|IQ|WORLD)\/[A-Za-z0-9._/-]+$/.test(key)
  ) return null;
  return key;
}

function withCors(response, headers) {
  const merged = new Headers(response.headers);
  for (const [key, value] of headers.entries()) merged.set(key, value);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: merged,
  });
}

async function readManifest(env) {
  const object = await env.DANAT_ADVERTISING.get(MANIFEST_KEY);
  if (!object) return { version: 1, campaigns: [] };
  const manifest = await object.json();
  if (!manifest || manifest.version !== 1 || !Array.isArray(manifest.campaigns)) {
    throw new Error("Campaign manifest is invalid");
  }
  return manifest;
}

function validateManifest(input, request) {
  if (!input || input.version !== 1 || !Array.isArray(input.campaigns)) {
    return { error: "Manifest must contain version 1 and a campaigns array" };
  }
  if (input.campaigns.length > MAX_CAMPAIGNS) {
    return { error: "A maximum of 100 campaigns is allowed" };
  }

  const seen = new Set();
  const campaigns = [];
  const workerOrigin = new URL(request.url).origin;

  for (const item of input.campaigns) {
    if (!item || typeof item !== "object") return { error: "Invalid campaign entry" };
    const id = typeof item.id === "string" ? item.id : "";
    const countryCode = typeof item.countryCode === "string" ? item.countryCode : "";
    const placement = item.placement === "home" || countryCode === "WORLD" ? "home" : "country";
    const advertiserName = typeof item.advertiserName === "string" ? item.advertiserName.trim() : "";
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(id) || seen.has(id)) {
      return { error: "Campaign IDs must be unique and contain only letters, numbers, _ or -" };
    }
    seen.add(id);
    if (placement === "home" ? countryCode !== "WORLD" : !COUNTRIES.has(countryCode)) return { error: "Unsupported campaign placement or country code" };
    if (!advertiserName || advertiserName.length > 120) return { error: "Advertiser name is required (max 120 characters)" };
    if (item.mediaType !== "image") return { error: "Only image campaigns are supported" };

    let media;
    try { media = new URL(item.mediaUrl); } catch { return { error: "Campaign banner URL is invalid" }; }
    const mediaPrefix = "/media/" + APP_ID + "/ads/" + countryCode + "/";
    if (media.origin !== workerOrigin || !media.pathname.startsWith(mediaPrefix)) {
      return { error: "Campaign banner must be uploaded to this country's Danat Build R2 folder" };
    }

    let destinationUrl = "";
    if (item.destinationUrl !== undefined && typeof item.destinationUrl !== "string") {
      return { error: "Destination URL must be a string when provided" };
    }
    if (typeof item.destinationUrl === "string" && item.destinationUrl.trim() !== "") {
      try {
        const rawDestination = item.destinationUrl.trim();
        const candidate = /^https?:\/\//i.test(rawDestination)
          ? rawDestination.replace(/^http:\/\//i, "https://")
          : "https://" + rawDestination;
        const destination = new URL(candidate);
        if (destination.protocol !== "https:" || !destination.hostname.includes(".")) {
          return { error: "Destination URL is invalid" };
        }
        destinationUrl = destination.toString();
      } catch { return { error: "Destination URL is invalid" }; }
    }

    const start = Date.parse(item.startsAt);
    const end = Date.parse(item.endsAt);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start > end) {
      return { error: "Campaign start and end dates must be valid, with start before end" };
    }
    if (item.status !== "active" && item.status !== "paused") {
      return { error: "Campaign status must be active or paused" };
    }
    const duration = Number(item.displayDurationSeconds);
    if (!Number.isInteger(duration) || duration < 1 || duration > 300) {
      return { error: "Display duration must be from 1 to 300 seconds" };
    }

    campaigns.push({
      id,
      countryCode,
      placement,
      advertiserName,
      mediaType: "image",
      mediaUrl: media.toString(),
      destinationUrl,
      startsAt: new Date(start).toISOString(),
      endsAt: new Date(end).toISOString(),
      status: item.status,
      displayDurationSeconds: duration,
    });
  }
  return { manifest: { version: 1, updatedAt: new Date().toISOString(), campaigns } };
}

async function handleCampaigns(request, env, adminMode) {
  if (adminMode && !(await isAuthorizedAdmin(request))) {
    return json({ error: "Only the verified danatstores@gmail.com administrator may manage campaigns" }, 403);
  }

  if (request.method === "GET") {
    let manifest;
    try { manifest = await readManifest(env); } catch {
      return json({ error: "Campaign configuration could not be read" }, 500);
    }
    if (adminMode) return json(manifest);

    const requestedCountry = (new URL(request.url).searchParams.get("country") || "").toUpperCase();
    const edgeCountry = String(request.cf?.country || "").toUpperCase();
    const country = requestedCountry || edgeCountry;
    const now = Date.now();
    const activeCampaigns = manifest.campaigns.filter((item) =>
      item && item.status === "active" &&
      Date.parse(item.startsAt) <= now && Date.parse(item.endsAt) >= now
    );
    // Keep worldwide Home Ads separate from country campaigns so clients
    // can never accidentally discard them while filtering by visitor country.
    const homeAds = activeCampaigns.filter((item) =>
      item.placement === "home" && item.countryCode === "WORLD"
    );
    const campaigns = activeCampaigns.filter((item) =>
      item.placement !== "home" && item.countryCode !== "WORLD" &&
      COUNTRIES.has(country) && item.countryCode === country
    );
    return json({
      version: 1,
      countryCode: country || null,
      campaigns,
      homeAds,
    }, 200, { "Cache-Control": "public, max-age=60" });
  }

  if (!adminMode || request.method !== "PUT") return json({ error: "Method not allowed" }, 405);
  let input;
  try {
    const body = await request.text();
    if (!body || new TextEncoder().encode(body).byteLength > MANIFEST_MAX_BYTES) {
      return json({ error: "Campaign manifest is empty or exceeds 256 KB" }, 413);
    }
    input = JSON.parse(body);
  } catch { return json({ error: "Campaign manifest must be valid JSON" }, 400); }

  const checked = validateManifest(input, request);
  if (checked.error) return json({ error: checked.error }, 400);
  await env.DANAT_ADVERTISING.put(MANIFEST_KEY, JSON.stringify(checked.manifest), {
    httpMetadata: { contentType: "application/json; charset=utf-8", cacheControl: "no-store" },
    customMetadata: { appId: APP_ID, purpose: "country-campaign-manifest" },
  });
  return json({ success: true, campaignCount: checked.manifest.campaigns.length, updatedAt: checked.manifest.updatedAt });
}

async function serveMedia(request, env, pathname) {
  const key = decodeObjectKey(pathname, "/media/" + APP_ID + "/");
  if (!key) return json({ error: "Invalid media path" }, 400);
  const object = request.method === "HEAD"
    ? await env.DANAT_ADVERTISING.head(APP_ID + "/" + key)
    : await env.DANAT_ADVERTISING.get(APP_ID + "/" + key);
  if (!object) return json({ error: "Media not found" }, 404);
  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set("ETag", object.httpEtag);
  headers.set("Cache-Control", "public, max-age=3600");
  headers.set("X-Content-Type-Options", "nosniff");
  return request.method === "HEAD"
    ? new Response(null, { status: 200, headers })
    : new Response(object.body, { status: 200, headers });
}

async function handleObject(request, env, pathname) {
  if (!(await isAuthorizedAdmin(request))) {
    return json({ error: "Only the verified danatstores@gmail.com administrator may upload or delete banners" }, 403);
  }
  const key = decodeObjectKey(pathname, "/v1/" + APP_ID + "/objects/");
  if (!key) return json({ error: "Invalid object path; use ads/{country}/filename" }, 400);

  const storageKey = APP_ID + "/" + key;
  if (request.method === "DELETE") {
    await env.DANAT_ADVERTISING.delete(storageKey);
    return json({ success: true, deleted: key });
  }
  if (request.method !== "PUT") return json({ error: "Method not allowed" }, 405);

  const contentType = (request.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
  if (!IMAGE_TYPES.has(contentType)) return json({ error: "Only JPEG, PNG, WebP and GIF images are accepted" }, 415);
  if (!request.body) return json({ error: "Upload body is empty" }, 400);

  const bytes = await request.arrayBuffer();
  if (bytes.byteLength < 1 || bytes.byteLength > IMAGE_MAX_BYTES) {
    return json({ error: "Banner image must be smaller than 8 MB" }, 413);
  }
  await env.DANAT_ADVERTISING.put(storageKey, bytes, {
    httpMetadata: { contentType, cacheControl: "public, max-age=3600" },
    customMetadata: { appId: APP_ID, placement: key.split("/")[1] === "WORLD" ? "home" : "country", countryCode: key.split("/")[1], uploadedBy: ADMIN_EMAIL },
  });

  const mediaUrl = new URL(
    "/media/" + APP_ID + "/" + key.split("/").map(encodeURIComponent).join("/"),
    request.url,
  ).toString();
  return json({ success: true, app: APP_ID, key, url: mediaUrl, contentType, size: bytes.byteLength }, 201);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const headers = cors(request);
    if (!originAllowed(request)) return withCors(json({ error: "Origin not allowed" }, 403), headers);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });

    if (url.pathname === "/health" && request.method === "GET") {
      return withCors(json({ status: "ok", worker: "danat-build-media-worker", app: APP_ID, countries: [...COUNTRIES], worldwideHomeAds: true }), headers);
    }

    const parts = url.pathname.split("/").filter(Boolean);
    let response;
    if (parts[0] === "media" && parts[1] === APP_ID && (request.method === "GET" || request.method === "HEAD")) {
      response = await serveMedia(request, env, url.pathname);
    } else if (parts[0] === "v1" && parts[1] === APP_ID && parts[2] === "campaigns" &&
      parts.length === 3 && request.method === "GET") {
      response = await handleCampaigns(request, env, false);
    } else if (parts[0] === "v1" && parts[1] === APP_ID && parts[2] === "admin" &&
      parts[3] === "campaigns" && parts.length === 4 &&
      (request.method === "GET" || request.method === "PUT")) {
      response = await handleCampaigns(request, env, true);
    } else if (parts[0] === "v1" && parts[1] === APP_ID && parts[2] === "objects" &&
      parts.length >= 4 && (request.method === "PUT" || request.method === "DELETE")) {
      response = await handleObject(request, env, url.pathname);
    } else {
      response = json({ error: "Not found" }, 404);
    }
    return withCors(response, headers);
  },
};
