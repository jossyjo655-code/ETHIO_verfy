# ETHIO verfy

A cashier workspace for Ethiopian bank and wallet receipts, duplicate detection, shift cashflow, and an admin audit dashboard.

## Start the local demo

Install Node.js 24 and run these commands in PowerShell from the project folder.

```powershell
npm install
Copy-Item .env.example .env
npm run build
npm start
```

Open http://localhost:3001. For the local fixture accounts, use admin / DemoAdmin123! or cashier / DemoCashier123!. Open a shift, select Demo provider, and verify DEMO-1001. Submit the same reference again to see the previous cashier and timestamp. Use an unknown reference for a failed lookup. In Shift & cashflow, record an OUT amount and close the shift. Analytics & audit includes Today and Last 7 days, a status filter, a reference/cashier/provider search, and five-second refresh while signed in.

For hot reload, run `npm run api` and `npm run dev` in separate terminals and open http://localhost:5173. Local demo data is stored in an embedded PostgreSQL database under `.local-db`.

## Staff accounts and profiles

Sign in as an administrator and open **Staff accounts** to list accounts or create a cashier or administrator. Enter a display name, a unique username of 1–40 characters, and a password of 12–128 characters. Usernames start with a letter or number and can also contain dots, underscores, or hyphens. Capitalization does not matter when creating a username or signing in with it.

Both roles can use **My profile** to update their own display name. The username and role are shown for reference. Existing audit records retain the cashier name recorded at the time of verification.

The initial accounts from `STAFF_JSON` (or the built-in demo accounts) are copied into the database when their usernames are first encountered. Later edits to `STAFF_JSON` do not overwrite accounts already stored in the database.

## Configure live mode

1. Set `DEMO_MODE=false`, `DATABASE_URL` for a dedicated PostgreSQL database, and `STAFF_JSON` with unique staff IDs, names, cashier/admin roles, and strong passwords. The server creates its tables on startup. Staff sign in with their ID. Sessions expire after eight hours and are stored as hashed tokens in the database, allowing sign-in to persist across API instances and restarts.
2. Set `GEMINI_API_KEY` to enable image upload and camera OCR. Cashier images are sent to Gemini for transcription. The app keeps the API key on the server and does not persist uploaded images. Serve through HTTPS for mobile camera use and set `SECURE_COOKIES=true` behind the HTTPS proxy. Keep the API bound to loopback unless your deployment requires a different `BIND_HOST`.
3. As an administrator, open Destinations. Select a preset or add a provider. Enter its confirmed HTTPS template with one `{TXN_ID}` in the path or query. The preset origins are accepted by default. For custom domains add the exact HTTPS origins, including non-default ports, to `PORTAL_ORIGINS` and restart the API. For eBirr, use a fixed merchant tenant path such as `https://receipt.ebirr.com/my-tenant/{TXN_ID}`. Configure the receipt format based on the actual response.
4. Enter a 4–20 digit merchant account suffix and explicit success values. Use dot paths for JSON, CSS selectors for server-rendered HTML, or exact line prefixes for text PDFs. Configure a canonical transaction ID when the lookup token can differ between receipts for the same payment. When no canonical mapping is configured, the receipt reference is used. Configure the optional currency field for providers returning multiple currencies. Use one provider key per receipt namespace.
5. In Destinations, paste a reference or matching receipt link for a known incoming payment and click **Test provider lookup**. This tests the current settings without claiming the reference or writing a payment. Confirm the credit in your merchant account, then enable and save the destination. Cashiers can submit a reference, a matching receipt link, or the reference read from an image.

Built-in destinations are disabled pending configuration. The CBE template expects the current mobile Receipt ID or matching CBE Mobile share link. An older FT-only reference may require the complete lookup token from a legacy receipt. Ahadu and Berhan presets have hosts only and need actual receipt paths. Providers that require browser JavaScript, authenticated sessions, scanned PDFs, non-ISO dates, or special transport need a provider adapter. Use an authorized deployment location where providers have geographic access restrictions.

The application claims a provider's canonical transaction and writes its IN entry in the same database statement. Failed checks and portal outages leave the reference available for retry. A successful check uses fields from the provider response. OCR values only help fill the entry form. Account suffix matching is limited to the configured digits, so use the longest stable suffix the portal exposes. The shift net is verified electronic receipts less recorded payouts and does not include an opening cash balance.

Run `npm test` for the receipt rules and fixture tests.



## Vercel deployment

The Vite frontend builds into `dist`. The `api/index.js` function serves the Express API through the rewrites in `vercel.json`.

Set `DATABASE_URL` to the PostgreSQL transaction-pooler connection string in Vercel's encrypted environment variables. Set `DEMO_MODE=false` and `SECURE_COOKIES=true`. Set `GEMINI_API_KEY` and `GEMINI_MODEL` for screenshot reading. Keep these values out of Git.

Apply the statements in `database-schema.js` to the hosted database before deploying. Enable row-level security on the application tables when using Supabase. The hosted API uses the server-side database connection and does not expose database credentials to the frontend.

Configure `STAFF_JSON` as an encrypted environment variable to create the first administrator in a new database. Existing database accounts and changed passwords take precedence over bootstrap values. Use My profile to change the initial password after signing in.

The cloud database is separate from the local fixture database. Database directories, local environment files, ZIP archives, and the older nested source copy are excluded from the release.

Hosted screenshot uploads accept up to 3 MB to fit Vercel's request-body limit after base64 encoding. Local uploads accept up to 5 MB.
# ETHIO_verfy
