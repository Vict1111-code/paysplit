# KYC recovery and Dojah webhook

Draft implementation for issue #1. No database schema changes.

- Use the raw 24-character widget ID and sandbox API credentials.
- Run `vercel dev` locally; Vite alone does not serve API functions.
- Deploy and review the preview first; do not subscribe the production URL before the receiver exists.
- Subscribe the PaySplit sandbox app to KYC Widget at `https://paysplit-weld.vercel.app/api/webhooks/dojah` after release; copy the subscription secret into server-only `DOJAH_WEBHOOK_SECRET` and redeploy. The receiver returns 503 until configured. Do not publish secrets or session codes.
- Webhook signature is HMAC-SHA256 over the raw body. Unknown/replaced attempts are ignored. Compare-and-set state and stable HePaid idempotency prevent duplicate account creation. No raw biometric payload is persisted or logged.
- A missing result (404) remains restricted; after 15 minutes the user can explicitly mark the missing session failed, then start a new one. The old reference is retained until the next attempt replaces it. Full historical attempt/event storage is a separate migration.
- Require successful government data, liveness and face match evidence. The provisional threshold is 65/100 for both scores; verify against the actual configured Dojah workflow. Null/missing scores fail closed and must be clarified with Dojah. A successful unrelated dashboard verification cannot be substituted.
- Dashboard refreshes saved state on focus and periodically while onboarding is incomplete. No automatic redirect from Dojah is assumed.
- Signed webhook is authoritative only for the exact server-created reference and configured widget. Polling remains available. Webhook performs reconciliation synchronously, so delayed provider responses can require retry; a durable event inbox is a future hardening task.

Acceptance: CI build/tests, invalid signature, unknown reference, missing result recovery, genuine signed callback, status polling, verified identity/biometric fields, idempotent HePaid virtual account creation. Do not mark completed until actual sandbox workflow succeeds.
