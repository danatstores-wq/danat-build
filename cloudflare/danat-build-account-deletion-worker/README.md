# Danat Build account deletion Worker

This is a dedicated Worker, separate from the Danat Build advertising Worker and all Fitness Pro services.

- Worker name: `danat-build-account-deletion-worker`
- URL: `https://danat-build-account-deletion-worker.danatstores.workers.dev`
- Firebase project: `danat-build`
- Required Cloudflare secret: `GOOGLE_SERVICE_ACCOUNT_JSON`

## Cloudflare deployment

1. Create a new Worker named `danat-build-account-deletion-worker`.
2. Paste the complete `worker.js` source and deploy.
3. In **Settings → Variables and Secrets**, add a secret named exactly `GOOGLE_SERVICE_ACCOUNT_JSON`.
4. Paste the complete JSON key for a service account belonging to the `danat-build` Google Cloud project.
5. Grant that service account the Firebase Authentication Admin role (`roles/firebaseauth.admin`) and Cloud Datastore User role (`roles/datastore.user`).
6. Deploy again and test `/health`.

Never put the service-account JSON in the app, GitHub repository, or a public variable. Do not reuse or modify the Fitness Pro deletion Worker.

## Endpoint

- `GET /health`
- `POST /v1/danat-build/account/delete` with `Authorization: Bearer <Firebase ID token>`

The Worker verifies the Firebase ID token signature, project, expiry, and recent authentication (within 10 minutes). It deletes the caller's own `users/{uid}` Firestore profile and Firebase Authentication account. It does not accept a target UID from the client.
