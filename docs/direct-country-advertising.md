# Direct country advertising

Danat Build supports direct-sold, country-targeted sponsored image campaigns alongside AdMob.

## Campaign behavior

- A user selects a construction market/country in the Building Calculator.
- The app requests active campaigns for that country from the shared Danat Cloudflare Worker.
- If a valid campaign is within its start/end dates, a clearly labelled, dismissible Sponsored card appears.
- The user can open the advertiser's HTTPS destination or dismiss the ad and continue.
- If no eligible campaign exists, or the campaign lookup fails, the calculator continues normally. AdMob remains separate.

## Shared media storage

Danat Build uses the same Cloudflare Worker as Fitness Pro:

- Worker: `danat-media-worker`
- R2 bucket: `danat-advertising`
- R2 binding: `DANAT_ADVERTISING`
- Danat Build app ID / object prefix: `danat-build/`
- Fitness Pro remains isolated under `fitness-pro/`.

Danat Build banner objects are stored under keys such as `danat-build/ads/LB/...`; campaign metadata is stored at `danat-build/_config/campaigns.json`. Public image URLs use `/media/danat-build/{objectKey}`. The country campaigns endpoint is `GET /v1/danat-build/campaigns?country=LB`.

## Supported countries

Campaigns can target only these nine country codes:

`LB`, `AE`, `SA`, `QA`, `KW`, `OM`, `BH`, `EG`, `IQ`.

## Campaign fields and limits

Each campaign contains:

- `id`
- `countryCode`: one of the nine supported codes above
- `advertiserName`
- `mediaType`: image
- `mediaUrl`: image hosted in Danat Build's own R2 prefix
- `destinationUrl`: HTTPS advertiser website or landing page
- `startsAt`, `endsAt`: ISO date/time strings
- `status`: active or paused
- `displayDurationSeconds`: whole number from 1 to 300

Images may be JPEG, PNG, WebP or GIF, up to 8 MB. Campaign manifests are stored in R2, not Firestore. Public campaign reads are filtered by country and schedule. Each device rotates through eligible campaigns locally per country.

## Administrator

The Direct Advertisers screen is available to the Firebase account whose email is `danatstores@gmail.com`. The Worker independently verifies the Firebase ID token, requires a verified email, checks the `danat-build` Firebase project, and authorizes only that email for Danat Build writes and campaign management.

The same email is already the administrator for Fitness Pro, but each app has its own Firebase project registration and separate R2 object-key prefix.

## Deployment

The shared Worker source is maintained in the Fitness Pro repository at `cloudflare/danat-media-worker/worker.js`. After the source update is reviewed, deploy that code to the existing `danat-media-worker` Worker. Keep the existing `DANAT_ADVERTISING` binding pointed at the `danat-advertising` bucket. Do not create a second Worker or change the Fitness Pro registration.

This feature does not collect payments, process invoices, or guarantee ad impressions; Danat and each advertiser must agree payment and campaign terms separately.
