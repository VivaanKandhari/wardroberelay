# WardrobeRelay

A local comparison board for considering garments you already own before buying something new. Upload one consenting adult's photo and one to three garment images; a server-side Clothsy integration starts asynchronous try-ons, polls for each actual result, and shows a side-by-side board. No sample try-on results or human photos are bundled.

## Run

Requires Node22 or later. No packages to install.

```powershell
$env:CLOTHSY_API_KEY = 'your-authorized-key'
node server.mjs
```

Open `http://127.0.0.1:8786`. Without a key the app explicitly disables provider actions and says it is unconfigured. Tests: `node --test test.mjs`. Do not put a real key in source, browser code, screenshots, logs or version control. `.env` is excluded; the server reads the process environment rather than automatically loading files.

## Provider contract

The server calls the official API directly at `https://api.clothsyai.fabricvton.com/api/v1`: upload JPEG/PNG bytes through multipart `POST /images`, then `POST /tryons` with `personImageId`, `garmentImageId`, `title`, `consent:true` and a stable `Idempotency-Key`. It polls `GET /tryons/{id}` for `pending`, `success` or `failed`. A 200HTTP response with `status:failed` is a failed try-on, not a success. Successful results must have HTTPS result URLs; the interface labels them as generated visualizations and does not claim size, fabric or fit accuracy.

Official documentation checked29December2026:

- https://clothsyai.fabricvton.com/docs/api
- https://clothsyai.fabricvton.com/docs/api/endpoints/create-try-on
- https://clothsyai.fabricvton.com/docs/api/endpoints/get-try-on
- https://clothsyai.fabricvton.com/docs/api/endpoints/upload-image
- https://clothsyai.fabricvton.com/docs/api/errors

The provider requires an authorized account/key. Its current introduction says a new account starts with20 free credits; this app has not created an account, obtained credits or made a real try-on. One completed result uses one credit. Verify current terms and quota before running. Do not enter credentials in chat.

## Boundaries and failure handling

Each image is checked for supported MIME, matching JPEG/PNG signature and maximum4MiB. The user must affirm adult consent and rights to every photo. This is an explicit declaration, not automated age verification. The API key stays on the server. Raw inputs live only in memory until the board completes; this app does not write them to disk. The provider retains uploaded IDs and result links for approximately24hours according to its docs. Anyone with a result URL can view it until expiry. Local board metadata expires after1hour and is removed on a later request; server restart clears all local state.

The transport bounds network timeout and attempts, retries transient errors with backoff and the same idempotency key, honors Retry-After up to30seconds and stops rather than retrying early for longer waits. Polling uses2.5second intervals and a3minute deadline per garment. Provider account rate-limit documentation has differing poll limits, so the implementation starts boards conservatively and respects429responses. Two concurrent boards and five boards per local session are permitted.

The server binds only127.0.0.1, rejects other Host headers and cross-origin POSTs, uses HttpOnly SameSite cookies, separates boards by session, and exposes only fixed static assets. It is intentionally not a public credit-consuming proxy. A public deployment needs proper authentication, HTTPS, quotas, a persistent private store, worker lifecycle, deletion controls and real end-to-end verification. A process crash may leave a provider job running; never assume a timed-out job incurred no credit. The frontend stores only an opaque board ID in sessionStorage to resume after a page reload. It never persists photos or API keys there. The HttpOnly session cookie still owns the board: the ID alone cannot retrieve another session’s data. Missing/expired boards clear the reference and show an honest unavailable message; a failed resume never starts another try-on. Browser storage denial prevents reload recovery but does not invent a result.

## Verification status

Unit and local HTTP tests use explicit injected provider fixtures. They check request shape, same-key retry, non-retryable errors, failure status, timeout, URL validation, key isolation, consent and local unconfigured behavior. They do not establish live provider integration or browser usability. Live authorized API execution, browser desktop/mobile QA, actual generated results, deployment and walkthrough remain pending.

No external source code or runtime libraries are included. All application code was implemented29December2026; HTTP integration follows the official contract above. Images must be supplied by authorized users. No educational, sustainability, conversion or return-rate improvement has been measured.
