# PermitToWork
Webapp

# Shiftbook | Permit desk

A password-protected, single-area permit-to-work training website based on the 30 November 2026 COMAH permit research. Use synthetic names, documents and plant records. The included server runs the same permit rules locally and on Cloudflare. The local database is a SQLite file. The hosted database is Cloudflare D1. No connection to plant equipment is provided.

## Try it on Windows, macOS or Linux

1. Install Node.js 24 or later and extract the ZIP.
2. Open a terminal in the folder containing package.json and run:

   ```sh
   npm start
   ```

3. Open **http://127.0.0.1:8787** on that computer. On first start, the terminal prints individual generated passwords for three fictional training accounts. Store them privately. The local server binds only to loopback. No npm install, cloud account or credit card is needed for this walkthrough.
4. Sign in as **issuer** to create a permit. Use a separate browser profile or private window for **receiver**. A third profile can display **supervisor**. Signing into a second account in the same browser profile replaces the first session. Press Ctrl+C to stop. Restarting keeps the records and passwords in `.local/training.sqlite`.

## Walk through a job

1. As issuer, open the isolation register and record an electrical or mechanical training boundary, asset, isolation point, lock/tag, custodian, verification evidence and review date. Select retained isolation to exercise extended lockout.
2. Create a permit for a fictional contractor. Enter its company first and check the missing-RAMS warning. Choose the receiver, exact location, expiry, activities and corresponding controls. Select the applicable isolation records. For a lone worker, enter the radio name, channel 4 and monitoring arrangements.
3. Save the draft. Open **Attach PDF**, download the synthetic sample from that dialog, select Contractor RAMS and attach it. A supporting PDF does not count as RAMS. Open the attached RAMS and record the reviewed scope and revision when accepting it. For this prototype, accepted contractor RAMS is mandatory before issue. This was a proposed decision in the research.
4. The issuer signs to issue. The receiver signs to accept using their own account and password. Only then does the board count the permit as active. Check the supervisor register by area, named person or lone-worker status. Search by contractor, radio name, permit or asset.
5. The receiver signs handback and records plant condition and outstanding work. The issuer signs closure separately. Inspect the permit history and the retained isolation register. Closing the permit never clears a lock. For a suspension exercise, suspend before handback. The prototype requires a new permit to resume work after suspension.

## Deploy to your Cloudflare account

You need Workers with static assets and a D1 database. This package targets Cloudflare. It will not execute on ordinary PHP shared hosting. A local database and a remote D1 database have separate accounts and records.

1. In the extracted project folder run:

   ```sh
   npm install
   npx wrangler login
   npx wrangler d1 create permit-desk-training
   ```

2. Copy the returned database ID into the existing `DB` binding in `wrangler.jsonc`, replacing the placeholder. Keep one binding. If Wrangler offers to edit the configuration automatically, either decline and edit it yourself, or verify that the resulting binding is named DB and points at your database.
3. Apply the schema and generate a fresh set of hosting-specific training accounts. Run the account generator once and keep the printed credentials private. The SQL contains salted hashes and should be kept outside the public directory.

   ```sh
   npx wrangler d1 migrations apply permit-desk-training --remote
   node scripts/accounts.mjs accounts.sql
   npx wrangler d1 execute permit-desk-training --remote --file=accounts.sql
   npx wrangler deploy
   ```

4. Visit the HTTPS URL printed by Wrangler. Sign in with the newly generated remote credentials. Run the walkthrough using synthetic data to check your account configuration and runtime limits. The public sign-in page is reachable by URL. Use an access policy if the whole trial should be invitation-only. The Worker serves files from public/ only. Never add credentials or real permit documents there. Store the generated package-lock.json with your deployment to reproduce dependency versions.

Cloudflare documentation: [D1 setup and deployment](https://developers.cloudflare.com/d1/get-started/), [schema migrations](https://developers.cloudflare.com/d1/reference/migrations/), [Worker static assets](https://developers.cloudflare.com/workers/static-assets/).

## Data, credentials and PDFs

- `migrations/0001_initial.sql` defines users, hashed session tokens, permit records, permit/isolation dependencies, document revisions, PDF clearance, sign-off events and login throttling. Inspect the records with SQLite tools locally or the D1 console remotely.
- Sessions last eight hours, use HttpOnly cookies and require same-origin writes. Hosted cookies also use Secure. Operational decisions require the assigned person's password again. Issuers and receivers see their assigned permits. Supervisors see all permits. The isolation register and user directory are shared across this single training area.
- Each upload is a new version. The server checks size (512 KiB), PDF markers and extension. Only the exact included synthetic PDF is initially cleared. Other files remain quarantined and cannot be downloaded through the application or accepted as RAMS. For a controlled trial using another synthetic PDF, an administrator must independently scan the original, retain the scan evidence, and add its exact SHA-256 and evidence reference to cleared_files. There is no automatic malware scanner. Do not clear a hash merely to make an upload work.
- Review and signing update the permit and append its audit event in the same database operation. Stale revisions are rejected. If a response is lost, refresh and check the history before retrying. Direct database administrators can modify these records.
- Times are stored as UTC instants for permit expiry and signatures. Validity entry uses the device time zone. The register displays UK time. Expiry stops issue/acceptance and the board displays expired-unclosed permits on refresh. Board snapshots become stale after 90 seconds. The app does not dispatch alarms or automatically contact lone workers.

## Scope against the research

| Exercised in the prototype | Still needed before any operational pilot |
|---|---|
| Typed, combined activities, control descriptions and exact location | Site-approved templates, mandatory structured gas tests, rescue roles, asset-specific control checks and worksite verification |
| Named signatories, dual sign-on/sign-off, revision history, suspension and expiry | Formal appointment and induction checks, relief signatories, shift handover, revalidation, MFA, revocation and area-level permissions |
| One contractor per permit, revisioned PDFs and issuer RAMS review | Multi-contractor scope coverage, production scanning and independent approval rules |
| Many-to-many links between permits and isolation boundaries, retained flag, review date and custodian | Independent isolation proving, person-by-person lock custody, retained-boundary integrity checks, continued-need reviews, controlled testing and reinstatement |
| Supervisor board and read-only linked isolation history | SIMOPS conflict assessment, fallback/recovery reconciliation, offline arrangements, alert acknowledgement, independent audit storage and restored-backup drills |

Draft scope and linked boundaries are fixed after creation. Use a fresh training permit to correct the scope. Issuer identification is a simple training role and cannot prove competence or physical isolation. A permit with zero linked isolation records does not establish that the asset is safe. Use your approved permit system as the sole authority for actual work.

## Verification

Run `npm test` on Node 24+. The test invokes the actual Worker request handler with a fresh SQLite database through the included D1-compatible adapter. It covers role enforcement, wrong passwords, unscreened uploads, missing or unreviewed RAMS, channel enforcement, repeated issue requests, handback, closure, logout and independent isolation retention. The package has not been deployed to the recipient's Cloudflare account.

## Project map

| Path | Purpose |
|---|---|
| public/ | Browser UI and a synthetic training PDF |
| src/worker.js | Authenticated HTTP API, state transitions and private PDF downloads |
| src/security.js | Password hashing, token generation and token digest |
| migrations/ | Relational schema and initial synthetic file clearance |
| scripts/ | Loopback server, SQLite adapter and training-account provisioning |
| tests/ | Repeatable workflow checks |
| wrangler.jsonc | Cloudflare deployment configuration |
