# Notes for reviewers

PaySplit is a full-stack salary allocation assessment application built with React, TypeScript, Vite, Supabase/PostgreSQL and Vercel.

- Live application: https://paysplit-weld.vercel.app
- Public source: https://github.com/Vict1111-code/paysplit
- Demo video (4:27, MP4): https://drive.google.com/file/d/1C68X8Py_ab7CyUBx3RMMf5by9K522Hie/view?usp=drivesdk
- Tool-choice write-up: https://github.com/Vict1111-code/paysplit/blob/master/docs/TOOL_CHOICES.md

The demo shows customer salary and rule configuration, admin simulated funding, manual allocation, updated balances, transaction history and a PDF statement. The implementation uses integer-kobo calculations, access-control policies, idempotency safeguards and automated CI checks.

Supabase Auth, Dojah sandbox KYC and HePaid sandbox wallet provisioning are integrated. HePaid console access, authoritative fees, signed callbacks and end-to-end provider settlement remain unresolved. Actual provider financial execution is intentionally disabled; the clearly labelled, isolated simulator demonstrates salary funding and allocations without moving real money.

Setup, architecture, technical decisions, testing evidence and limitations are documented in the repository.
