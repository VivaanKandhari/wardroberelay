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

Each image is checked for supported MIME, matching JPEG/PNG signature and maximum4MiB. The user must affirm adult consent and rights to every photo. This is an explicit declaration, not automated age verification. The API key stays on the server. Raw inputs live only in memory until the board completes; this app does not write them to disk. The provider retains uploaded IDs and result links for approximately24hours according to its docs. Anyone with a result URL can view it until expiry. Local board access expires after1hour. The command-line server now journals recovery metadata privately on disk in `.wardroberelay-state` (override with `WARDROBE_STATE_DIR`). It never journals raw photos or the provider key. Journal records do contain uploaded image IDs, result URLs and session-owner references; protect this directory and delete records when no longer needed. Access expiry does not itself securely erase disk records.

The transport bounds network timeout and attempts, retries transient errors with backoff and the same idempotency key, honors Retry-After up to30seconds and stops rather than retrying early for longer waits. Polling uses2.5second intervals and a3minute deadline per garment. Provider account rate-limit documentation has differing poll limits, so the implementation starts boards conservatively and respects429responses. Two concurrent boards and five boards per local session are permitted.

The server binds only127.0.0.1, rejects other Host headers and cross-origin POSTs, uses HttpOnly SameSite cookies, separates boards by session, and exposes only fixed static assets. It is intentionally not a public credit-consuming proxy. A public deployment needs proper authentication, HTTPS, quotas, a persistent private store, worker lifecycle, deletion controls and real end-to-end verification. A process crash may leave a provider job running; never assume a timed-out job incurred no credit. The frontend stores only an opaque board ID in sessionStorage to resume after a page reload. It never persists photos or API keys there. The HttpOnly session cookie still owns the board: the ID alone cannot retrieve another sessionâ€™s data. Missing/expired boards clear the reference and show an honest unavailable message; a failed resume never starts another try-on. Browser storage denial prevents reload recovery but does not invent a result.

## Verification status

Unit and local HTTP tests use explicit injected provider fixtures. They check request shape, same-key retry, non-retryable errors, failure status, timeout, URL validation, key isolation, consent and local unconfigured behavior. They do not establish live provider integration or browser usability. Live authorized API execution, browser desktop/mobile QA, actual generated results, deployment and walkthrough remain pending.

No external source code or runtime libraries are included. All application code was implemented29December2026; HTTP integration follows the official contract above. Images must be supplied by authorized users. No educational, sustainability, conversion or return-rate improvement has been measured.


## Durable create-intent recovery

The command-line server writes a metadata-only intent **before** each potentially billable create call: exact image-ID payload and stable idempotency key. It flushes the temporary file and atomically renames it over the board checkpoint. A provider acceptance followed by an interrupted response therefore leaves enough information to repeat the same create request/key, relying on the provider's documented idempotency contract rather than minting another charged operation. Once a provider ID is saved, restart recovery onlyGETpolls it. No new photo upload is performed during reconciliation.

Restart loads unexpired board metadata and its session ownership, then reconciles unfinished work before accepting more boards. If interruption happened before create intent, original photo bytes are intentionally unavailable: `needs_input` requires operator/user action. An uncertain create older than23hours is held as `ambiguous` because uploaded image IDs expire; no fresh key is invented. Poll failures/deadlines remain explicit unknown outcomes, not failed billing claims. Definitive unchanged400/401/402/403/413/422create errors are not automatically restarted.

Scope: one Node process owns one private local journal directory. No multi-process lock, shared-disk coordination, database transaction, filesystem corruption repair or power-loss proof is claimed. Do not run multiple servers against one directory. File flush+rename durability depends on the filesystem; Windowsmodebits are not a substitute for appropriate OSdirectorypermissions. This is restart-aware local recovery under the provider's idempotency contract, **not distributed exactly-once**. Production needs a transactional private jobstore, leases, retention/deletion, authorization and operational review.

`node --test test.mjs` now includes injected crash boundaries before create and after provider acceptance before recording the ID; a fixture provider ledger proves one simulated billable effect across reconciliation. It also checks known-IDGET-only recovery, expired ambiguous holds and omission of raw photos from journal records. These are synthetic fault-injection tests, not live billing or real process/power-loss validation.
