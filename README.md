# Workbench

Projects, programs, procurement and inventory for the person doing the work. Built by someone who has spent a decade in technical and supply chain roles: the planning tools (boards, critical path, Gantt) sit next to the parts, the orders and the stock that the plans depend on.

- **Programs and projects:** spaces hold programs, and programs hold projects. Each project opens as a Board, Critical path, Gantt or Checklist, with modules turned on as needed (budget, hours, parts, releases, risks…). A program shows every project on one combined board, with a cross-project priority list.
- **Procurement:** orders come in automatically from store emails in a Zoho folder (no AI involved), with status from ordered to checked in, return windows, and keyword rules that suggest the project.
- **Inventory:** supplies (counted, with units of measure and package sizes) and property (one record each, with serial, model, photos and location). Scan in, out, count and move from the phone; print QR labels on a JADENS thermal printer.

Data lives in Supabase, behind row-level security. Only invited household members can sign in: an owner adds their email in Settings, then they create an account with it.

## What's in here

| Folder | What it is |
| --- | --- |
| `web/` | The app exactly as published on vPages (https://darthdan.vpages.site/workbench/). Publish it there as is. |
| `native/` | iPhone-only extras: the share sheet for labels, safe-area spacing, and account-email links that point at the website. |
| `scripts/build-www.mjs` | Builds `www/` for the phone from `web/` + `native/`: bundles supabase-js, adds the Capacitor plugin scripts, and swaps in the iPhone versions of a few lines. `web/` itself never changes. |
| `assets/` | App icon (1024×1024) and launch screens. |
| `supabase/functions/workbench-mail/` | The edge function that pulls order emails from Zoho and parses them. |
| `.github/workflows/ios-appstore.yml` | Builds, signs and uploads the iPhone app to TestFlight. |

## iPhone app (TestFlight)

The app is the web app wrapped with [Capacitor](https://capacitorjs.com/). It needs a connection (it reads and writes your Supabase data), and it uses the camera for scanning and the share sheet for labels.

One-time setup, the same as the other Crowder apps:

1. **App ID:** in the Apple Developer portal, Identifiers → + → App IDs → App, bundle ID `com.crowder.workbench` (explicit). No extra capabilities needed.
2. **App Store Connect app:** Apps → + → New App, iOS, bundle ID `com.crowder.workbench`, SKU `workbench`. Name: **Benchwright** (it must be unique across the whole App Store, and plain "Workbench" is taken). Subtitle: "Plan, source & build the work". The name on the home screen stays "Workbench".
3. **Provisioning profile:** Profiles → + → Distribution → App Store Connect, for `com.crowder.workbench`, with your Apple Distribution certificate. Download it and base64 it (`base64 -i Workbench.mobileprovision | pbcopy` on a Mac, or `[Convert]::ToBase64String([IO.File]::ReadAllBytes("Workbench.mobileprovision"))` in PowerShell).
4. **Repository secrets** (Settings → Secrets and variables → Actions): copy `IOS_DIST_P12_BASE64`, `IOS_DIST_P12_PASSWORD`, `ASC_KEY_ID`, `ASC_ISSUER_ID` and `ASC_KEY_P8` from the other app repos (same values), and add `IOS_PROFILE_APP_BASE64` with the new profile.
5. **Run it:** Actions → "iOS App Store / TestFlight upload" → Run workflow. About 10–30 minutes after it finishes, the build shows up in TestFlight.

Bump `version` in `package.json` for each new release; the build number goes up on its own.

### Who can install it

- **You:** add yourself to an Internal Testing group in TestFlight. Internal builds need no review.
- **Family:** either add them as App Store Connect users and put them in the internal group (no review, up to 100 people), or invite them by email as external testers (the first build goes through Beta App Review; give the reviewer a test login in "Test Information").
- They also need a Workbench login: add their email in Workbench → Settings, then they create their account in the app.

## Wider release

Later, the plan is to mirror Plico: an open source, self-hostable version for others to run on their own Supabase, and possibly a hosted version. The iPhone app here stays a personal build for this household.
