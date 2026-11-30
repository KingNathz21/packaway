# ✦ PackAway

An Apple-inspired, mobile-friendly holiday packing website. Personal lists are accessible only to their owner, while shared lists are editable by all approved travellers. Login uses Firebase Authentication from the existing `rflofficial` Firebase project. Holiday and packing data live in a **Cloudflare D1 database**, exposed only through a Cloudflare Pages Functions API.

## Features

- Email/password Firebase login, password reset, **no public registration**.
- Separate private packing lists and shared packing lists.
- Administrator-managed trips, departure countdown and suitcase progress.
- Categories, quantities, editing, deletion, search, packed/unpacked filters.
- Shopping checklist and three optional quick-start packing templates.
- Responsive Apple-inspired appearance with dark mode.
- Installable PWA manifest (no offline data editing yet).
- Cloudflare D1 with server-side Firebase JWT verification and explicit approved-account allowlist.
- No private Firebase Admin SDK credentials in browser source.

## Deploying with Cloudflare Pages + D1

1. In [Firebase Console](https://console.firebase.google.com/), select `rflofficial`. Under **Authentication → Sign-in method**, enable **Email/Password**, not anonymous authentication. Create approved user accounts in **Authentication → Users**. PackAway offers **no registration interface**, but Firebase's public client sign-up endpoint may still exist: for stronger prevention of self-signups, use Identity Platform blocking functions or equivalent policy. The **D1 approved-account allowlist** ensures self-created Firebase users cannot access any PackAway data.
2. Create a new Cloudflare **D1** database called `packaway-db` (use a dedicated DB rather than any existing project's database). Get its database ID.
3. Update `wrangler.toml` with the D1 database ID. From the project root, run `npx wrangler d1 execute packaway-db --remote --file=./schema.sql` (after `npx wrangler login`) or paste `schema.sql` into the D1 console.
4. In the Firebase console, open a user account and copy its **Firebase UID** (not an email address). Approve that UID in the D1 console:
   ```sql
   INSERT INTO packaway_users (uid, role) VALUES ('PASTE_FIREBASE_UID_HERE', 'admin');
   ```
   For other travellers, use role `member`. You can revoke access by changing `active=0`.
5. In Cloudflare dashboard, **Workers & Pages → Create → Pages → Connect to Git**. Select `KingNathz21/packaway`, branch `main`; select **no build command** and **output directory `.`** (the static assets live in the repository root). Configure a D1 database binding named **`DB`** pointing to your `packaway-db`. Cloudflare Pages Functions in `functions/api/[[path]].js` handle the API.
6. Deploy and test login, creating a holiday (as admin), private items under two separate users, and a shared item. Add the deployed domain to **Firebase Authentication → Settings → Authorized domains** if needed. Firebase client keys are public configuration, **never** add Firebase service-account secrets to this repository.

### Firebase and Cloudflare roles

Firebase handles **authentication only**. Cloudflare D1 handles **all holiday, member-approval and packing data**. The server verifies the Firebase ID token signature and then queries `packaway_users` in D1 for approval. Access to personal items is always restricted to the authenticated `uid`.

The Firebase web configuration lives in `firebase-config.js` and contains no server credentials.

### Cloudflare notes

Cloudflare Pages Functions are selected via the `functions/` directory. **Do not deploy with GitHub Pages**, which cannot run the D1-backed API. This site needs Cloudflare Pages + a D1 binding.

### Operational notes

- Keep the repository private if you do not intend to share the source. A public repository does **not** expose D1 data, but exposes the frontend code and Firebase web app config.
- Shared items are editable by all approved members, by design.
- This first release uses on-demand refresh after each edit. Changes made by another traveller appear when revisiting/reloading, not via live push.
- Current PWA metadata allows home-screen installation, but full offline editing/sync isn't implemented.
- Holidays are currently visible to **all approved PackAway users**. There is no per-trip invitation/membership system yet.
- Production deployment and real Firebase/D1 integration must be verified in your Cloudflare account.
