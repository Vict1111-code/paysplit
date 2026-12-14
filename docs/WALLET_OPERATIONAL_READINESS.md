# Wallet operational release readiness — Phase 3H.10.8
Default one owner per authenticated cron invocation; explicit PAYSPLIT_WALLET_WORKER_BATCH accepts 1–5. Sequential leases only. A 20-second admission budget prevents starting another owner, but is NOT a hard execution timeout; an in-flight job must finish or recover via the existing lease. Stop on error or lease loss; continue on held owner within bounds. Aggregate counts, stop reason and elapsed time returned only via authenticated scheduler GET. No account IDs, lease tokens, amounts or provider responses. 
The service-only wallet_recovery_health() RPC reports active owners, unqueued, due, leased, expired, last held/error and oldest queued due age. Unqueued owners count as due but have no age until queued. Current snapshot only; no alert delivery or public health endpoint.
## Capacity
Existing Vercel cron remains daily 06:00 UTC. Theoretical maximum admissions per day: 1 by default, 5 at configured cap; actual throughput may be lower. Not production capacity. Verify hosting plan, function timeout, provider rate limits, legacy cron workload and costs before selecting a dedicated scheduler. Alert on sustained overdue queue, expired leases, held/error counts or ambiguous payments. Load, crash and runtime acceptance outstanding.
## Release blockers
- Dedicated authorized Supabase sandbox, schema drift and migration review; candidate not applied remotely.
- HePaid pinned product/wallet GET preflight, actual approved bounded credit, matching statement/ledger, recovery and savings.
- Written provider funding and transfer fee/reversal policy; beneficiary dispatch held.
- Vercel Node 26.x vs tested Node 24.x; runtime environment scope and callback reachability unverified.
- Real Auth, Dojah, SMTP and browser acceptance; deployment approval; alerting and operator response.
- Independent security review and production capacity tests.
No hosted changes, payments, activation or deployments. No actual acceptance claimed.
