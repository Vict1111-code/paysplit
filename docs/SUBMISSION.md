# PaySplit assessment submission

**Release snapshot:** 16 December 2026. This is a deployed assessment MVP, not a live-money launch or a claim of full provider acceptance.

## Deliverables and access

| Deliverable | Link / status |
| --- | --- |
| Public repository and setup guide | [GitHub](https://github.com/Vict1111-code/paysplit) · [README](../README.md) |
| Hosted customer application | [PaySplit](https://paysplit-weld.vercel.app) |
| Hosted admin console | [Admin](https://paysplit-weld.vercel.app/admin) — authorized operators only |
| Required tool-choice write-up | [Tool choices](TOOL_CHOICES.md) |
| Architecture and provider trade-offs | [Architecture decisions](ARCHITECTURE_DECISIONS.md) |
| Known limitations and next steps | [Project status](PROJECT_STATUS.md) · [Production readiness](PRODUCTION_READINESS.md) |
| Demo video (3–5 min) | [Watch uploaded MP4 (4:27)](https://drive.google.com/file/d/1C68X8Py_ab7CyUBx3RMMf5by9K522Hie/view?usp=drivesdk) — anyone-with-link viewer permission verified; signed-out playback not independently tested |

The repository is public according to GitHub metadata. Vercel-connected checks returned HTTP 200; deployment protection settings exist, so confirm the assessment URL in a signed-out/private window before submitting. Share the administrator demonstration through the redacted recording or a separately authorized test account; do not publish passwords, provider credentials or customer data.

## Verified application snapshot

- Application commit: [82b68a651516ba9a4962f396db91345bacbcc4dd](https://github.com/Vict1111-code/paysplit/commit/82b68a651516ba9a4962f396db91345bacbcc4dd). Subsequent submission documentation may update the repository without changing application code.
- [Master CI run 49670575250](https://github.com/Vict1111-code/paysplit/actions/runs/49670575250): checks/build, PostgreSQL database, wallet release candidate and browser acceptance succeeded; optional configuration job skipped.
- Production Vercel alias verified READY at the application snapshot; customer and admin public routes returned HTTP 200.
- Existing isolated assessment database retained. Aggregate records show three completed manual simulated split runs and no provider journal, funding or payout-reservation entries at the finalization check.
- User previously reported successful hosted authentication acceptance. CI uses synthetic browser fixtures; a final authenticated walkthrough and independent hosted scheduler observation remain distinct.
- PRs [#129](https://github.com/Vict1111-code/paysplit/pull/129), [#131](https://github.com/Vict1111-code/paysplit/pull/131), [#132](https://github.com/Vict1111-code/paysplit/pull/132) cover simulation, unified interface and final admin reporting.

## Demonstration flow

![Salary split demonstration example](visuals/salary-example.svg)

The [uploaded 4:27 recording](https://drive.google.com/file/d/1C68X8Py_ab7CyUBx3RMMf5by9K522Hie/view?usp=drivesdk) shows the actual customer and administrator interfaces, rule configuration, simulated salary funding of ₦1,000,000, manual split, updated balances, transaction history and PDF statement. It is captioned and has no narration. The [original storyboard](DEMO_SCRIPT.md) is retained as a planning reference; the recording uses a different example. It does not establish real-provider settlement or hosted scheduler execution. Google Drive metadata confirms anyone-with-the-link viewer permission. Confirm playback in a signed-out browser before submitting.

## Requirements and honest limitations

The role brief requires real authentication, KYC and payment sandbox integrations, a working deployment, README, tool-choice write-up and 3–5 minute demo. Supabase Auth, Dojah sandbox and HePaid wallet provisioning are integrated. Provider-console restrictions, unknown fees, signed callbacks and incomplete end-to-end inbound/outbound settlement prevent safe hosted provider payment execution. Our isolated simulation demonstrates allocation logic and UI; it does **not** fully satisfy the real-sandbox payment execution requirement. Actual financial submissions remain disabled.

The simulation stores separate immutable deposits, runs and allocations. Pending/failed/reversed simulated beneficiary lifecycles and full notification delivery remain outstanding. The scheduler is daily rather than exact midnight; it is not yet independently observed in hosted operation. See [project status](PROJECT_STATUS.md) and [regulatory/operational gates](PRODUCTION_READINESS.md).

## Final checklist

- [x] Application source merged into master; stable CI-passing snapshot verified.
- [x] Production URL verified through the Vercel connector; repository visibility is public.
- [ ] Verify the application URL in a signed-out browser; do not disable protection without review.
- [x] Tool-choice write-up, visual README, architecture and provider limitations documented in this finalization package.
- [x] Verify the documentation release CI and production alias after merge ([CI run 49687424374](https://github.com/Vict1111-code/paysplit/actions/runs/49687424374)).
- [ ] Complete the latest authenticated customer and admin walkthrough, including expected salary visibility, balances and transaction exports.
- [x] Record and upload the 3–5 minute demo (4:27 MP4).
- [x] Verify Google Drive anyone-with-the-link viewer permission.
- [ ] Confirm signed-out video playback and submit required links through the assessment channel.
- [ ] Record submission confirmation; continue feature development on a separate branch afterward.

## Reviewer notes (copy into submission portal)

See [REVIEWER_NOTES.md](REVIEWER_NOTES.md) for the submission-ready text with the live application, source, tool choices, demo and disclosed integration limitations.

## Operator release boundary

The hosted production assessment points to the isolated Supabase project, not the original shared database. The explicit assessment-only server credential and environment fence must match that project; never print or copy secret values. Actual financial execution remains held independently of the simulation flag. Do not change provider flags, credentials or ledger data during submission finalization. See [sandbox setup](SANDBOX.md).

No submission has been sent by this document.
