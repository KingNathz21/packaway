# PackAway Wix upgrade

Frontend: https://headless-vooyhklegyk-nmorris210509-140d.wix-site-host.com
API: https://packaway.nmorris210509.workers.dev/api

The Wix site serves the static frontend; Firebase email/password authentication and the existing Cloudflare D1 database are unchanged. Existing API routes remain available. Only exact approved origins receive CORS headers. No database migration or account changes are required.

New endpoints: GET /trips/:id/checklist, POST /trips/:id/template, GET /admin/summary (admin only).

Deploy the worker using the existing DB binding before publishing frontend updates. If a custom domain is connected, add its exact HTTPS origin to the worker allowlist. Do not use a wildcard. For Firebase flows that require authorized domains, add the Wix hostname in Firebase Authentication settings if needed.

Smoke tests: sign in as admin and member; verify two existing holidays; create and edit a test item, pack/unpack, mark bought and undo, apply a template twice, export a checklist, switch trips; verify member cannot access /admin/summary or edit holidays. Remove the test item afterward. Browser login tests require approved account credentials.
