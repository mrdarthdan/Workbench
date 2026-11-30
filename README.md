# Benchwright

Projects, programs, procurement and inventory for the person doing the work. Built by someone who has spent a decade in technical and supply chain roles: the planning tools (boards, critical path, Gantt) sit next to the parts, the orders and the stock that the plans depend on.

- **Programs and projects:** spaces hold programs, and programs hold projects. Each project opens as a Board, Critical path, Gantt or Checklist, with modules turned on as needed (budget, hours, parts, releases, risks…). A program shows every project on one combined board, with a cross-project priority list.
- **Procurement:** orders come in automatically from store emails in a Zoho folder and a Gmail search (no AI involved), with status from ordered to checked in, return windows, and keyword rules that suggest the project. Templates cover Amazon, Home Depot, Shopify-style web shops, Apple, Barnes & Noble, PayPal receipts (merged with the store's own email), and service/subscription receipts (Stripe, Namecheap, WordPress.com, Google Play…), which are saved as already received. Restaurant and medical receipts are skipped.
- **Inventory:** supplies (counted, with units of measure and package sizes) and property (one record each, with serial, model, photos and location). Scan in, out, count and move from the phone; print QR labels on a JADENS thermal printer.

Data lives in Supabase, behind row-level security. Only invited household members can sign in: an owner adds their email in Settings, then they create an account with it.

## What's in here

| Folder | What it is |
| --- | --- |
| `web/` | The app exactly as published on vPages (https://darthdan.vpages.site/benchwright/). Publish it there as is. |
| `native/` | iPhone-only extras: the share sheet for labels, safe-area spacing, and account-email links that point at the website. |
| `scripts/build-www.mjs` | Builds `www/` for the phone from `web/` + `native/`: bundles supabase-js, adds the Capacitor plugin scripts, and swaps in the iPhone versions of a few lines. `web/` itself never changes. |
| `assets/` | App icon (1024×1024) and launch screens. |
| `supabase/functions/workbench-mail/` | The edge function that pulls order emails from Zoho and Gmail and parses them. |
| `.github/workflows/ios-appstore.yml` | Builds, signs and uploads the iPhone app to TestFlight. |

## iPhone app (TestFlight)

The app is the web app wrapped with [Capacitor](https://capacitorjs.com/). It needs a connection (it reads and writes your Supabase data), and it uses the camera for scanning and the share sheet for labels.

One-time setup, the same as the other Crowder apps:

1. **App ID:** in the Apple Developer portal, Identifiers → + → App IDs → App, bundle ID `com.crowder.benchwright` (explicit). No extra capabilities needed.
2. **App Store Connect app:** Apps → + → New App, iOS, bundle ID `com.crowder.benchwright`, SKU `benchwright`. Name: **Benchwright**. Subtitle: "Plan, source & build the work".
3. **Provisioning profile:** Profiles → + → Distribution → App Store Connect, for `com.crowder.benchwright`, with your Apple Distribution certificate. Download it and base64 it (`base64 -i Benchwright.mobileprovision | pbcopy` on a Mac, or `[Convert]::ToBase64String([IO.File]::ReadAllBytes("Benchwright.mobileprovision"))` in PowerShell).
4. **Repository secrets** (Settings → Secrets and variables → Actions): copy `IOS_DIST_P12_BASE64`, `IOS_DIST_P12_PASSWORD`, `ASC_KEY_ID`, `ASC_ISSUER_ID` and `ASC_KEY_P8` from the other app repos (same values), and add `IOS_PROFILE_APP_BASE64` with the new profile.
5. **Run it:** Actions → "iOS App Store / TestFlight upload" → Run workflow. About 10–30 minutes after it finishes, the build shows up in TestFlight.

Bump `version` in `package.json` for each new release; the build number goes up on its own.

### Who can install it

- **You:** add yourself to an Internal Testing group in TestFlight. Internal builds need no review.
- **Family:** either add them as App Store Connect users and put them in the internal group (no review, up to 100 people), or invite them by email as external testers (the first build goes through Beta App Review; give the reviewer a test login in "Test Information").
- They also need a Benchwright login: add their email in Benchwright → Settings, then they create their account in the app.

## Wider release

Later, the plan is to mirror Plico: an open source, self-hostable version for others to run on their own Supabase, and possibly a hosted version. The iPhone app here stays a personal build for this household.

## Names behind the scenes

Benchwright was called Workbench while it was first built. A few internal names keep the old one, because changing them would break something that works: the database tables (`wb_…`), the edge function (`workbench-mail`, which Zoho's sign-in redirect points at), the browser storage key that keeps you signed in (`workbench-auth`), and the "Workbench" mail folder and filter in Zoho.

## Gmail

Gmail is read with the Gmail API (read-only scope), through the same edge function. One-time setup, also listed on the Sources page:

1. In Google Cloud, make a project and turn on the Gmail API.
2. Google Auth Platform: app name Benchwright, audience External, add your Gmail as a test user, then **Publish app** (In production). In Testing mode Google ends the sign-in every 7 days. The app stays unverified, which is fine for a household; Google shows a warning screen when you connect.
3. Create an OAuth client (Web application) with the redirect URI `https://htkbjbfjipbrzidnafrs.supabase.co/functions/v1/workbench-mail/gmail/callback`.
4. Add `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` to the function's secrets in Supabase.
5. In Gmail, make a filter that adds the label **Benchwright** to store emails. Benchwright reads only mail matching the search on the Sources page (currently `label:Benchwright newer_than:90d`, so old receipts aren't pulled in).
6. Press **Connect Gmail** on the Sources page.
