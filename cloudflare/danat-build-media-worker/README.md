# Danat Build dedicated advertising Worker

This directory contains a separate Cloudflare Worker for Danat Build's country-targeted campaigns and worldwide Home Ad campaigns.

## Isolation and storage

- Worker name: `danat-build-media-worker`
- Expected URL: `https://danat-build-media-worker.danatstores.workers.dev`
- R2 binding variable: `DANAT_ADVERTISING`
- Existing R2 bucket: `danat advertising`
- Danat Build object prefix: `danat-build/`
- Authorized administrator: verified Firebase account `danatstores@gmail.com`
- Firebase project ID: `danat-build`

**Do not edit, replace, or redeploy the existing `danat-media-worker`.** This Worker is a separate service that attaches to the same R2 bucket. It can only access keys under `danat-build/`; it does not read, write, or delete `fitness-pro/` objects.

## Deploy in Cloudflare Dashboard

1. Open Cloudflare **Workers & Pages**.
2. Create a new Worker named exactly `danat-build-media-worker`.
3. Open its code editor and replace the starter code with the complete contents of `worker.js`.
4. Open the Worker **Settings → Bindings**.
5. Add an **R2 bucket** binding:
   - Variable name: `DANAT_ADVERTISING`
   - Bucket: `danat advertising`
6. Save and deploy this new Worker only.
7. Verify the URL by opening `https://danat-build-media-worker.danatstores.workers.dev/health`. It should return JSON with `status: "ok"`, `worker: "danat-build-media-worker"`, and the supported country codes plus `worldwideHomeAds: true`.

Do not create a new R2 bucket. Do not change the binding or deployment of the Fitness Pro Worker.

## Supported countries

`LB`, `AE`, `SA`, `QA`, `KW`, `OM`, `BH`, `EG`, `IQ`.

## API

- `GET /health` — health check.
- `GET /media/danat-build/{objectKey}` — public banner delivery.
- `PUT /v1/danat-build/objects/{objectKey}` — upload or replace a banner.
- `DELETE /v1/danat-build/objects/{objectKey}` — delete a banner.
- `GET /v1/danat-build/campaigns?country=LB` — public active campaigns for one country.
- `GET /v1/danat-build/admin/campaigns` — authenticated administrator campaign list.
- `PUT /v1/danat-build/admin/campaigns` — authenticated campaign manifest update.

Object keys must be in the form `ads/{COUNTRY}/filename` for country campaigns or `ads/WORLD/filename` for worldwide Home Ads; the Worker stores them in R2 under the matching `danat-build/ads/` prefix.

All write operations verify the Firebase ID token signature and claims against the `danat-build` Firebase project. The token must be unexpired, have a verified email, and belong to `danatstores@gmail.com`. Hiding the admin screen in the app is not treated as authorization; the Worker enforces the restriction independently.

Images are limited to 8 MB and JPEG, PNG, WebP or GIF. Campaign manifests are limited to 256 KB and 100 campaigns. Public campaign reads return active campaigns whose schedule includes the current time: country campaigns match the visitor's Cloudflare country, while `WORLD` Home Ads are returned to visitors in every country.

## Campaign fields

Each campaign contains:

- `id`
- `countryCode` — one of the supported country codes, or `WORLD` for a worldwide Home Ad
- `placement` — `country` or `home` (the Worker infers `home` from `countryCode: "WORLD"` for older clients)
- `advertiserName`
- `mediaType: "image"`
- `mediaUrl` — must point to this Worker and the matching country's or `WORLD` Danat Build R2 folder
- `destinationUrl` — HTTPS
- `startsAt` and `endsAt` — ISO date/time strings
- `status` — `active` or `paused`
- `displayDurationSeconds` — integer from 1 to 300

The campaign manifest is stored at `danat-build/_config/campaigns.json` in the shared R2 bucket.
