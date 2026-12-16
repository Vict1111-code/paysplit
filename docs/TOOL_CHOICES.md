# PaySplit tool choices

## Application

| Decision | Why it fits | Trade-off |
| --- | --- | --- |
| React and TypeScript | Shared types describe forms, split rules and statement records. Components keep the public calculator, customer dashboard and admin console separate. | Types do not validate incoming data. Server handlers and database constraints still validate untrusted inputs. |
| Vite and CSS | The project needs a responsive web client with an interactive dashboard. The build generates static assets and the design can be adjusted directly against the supplied exports. | Vite alone cannot execute the hosted API handlers. |
| Node 24 and Vercel Functions | One repository serves the client and same-origin TypeScript handlers. Secrets for privileged requests stay on the server. | Functions can end before external work finishes. Persisted reservations and reconciliation are essential. |
| Supabase Auth and PostgreSQL | Auth handles customer sessions and email codes. PostgreSQL provides transactional postings, unique constraints and row policies. The admin console additionally checks active sessions and membership. | Provider settings and email templates must be configured outside Git. |
| SQL migrations | Transactions, row policies, restricted grants and posting functions are explicit and testable. | PostgreSQL-specific features increase migration effort if the database platform changes. |
| Integer kobo and basis points | Fixed amounts and percentages follow one rounding policy. Large aggregate values are converted to BigInt from decimal strings. | Sub-kobo amounts round down, leaving the difference in salary. |

## Integrations

![Architecture and technology boundaries](visuals/system-architecture.svg)

- **MediaPipe Tasks Vision** runs face-position guidance on the device. Its model assets are prepared for the browser build. This is usability guidance, not biometric identity proof; Dojah supplies the identity/liveness decision.

- **Dojah** is the selected identity provider. The current native PaySplit camera and BVN/NIN workflow calls Dojah sandbox validation with strict evidence checks; historical hosted-widget paths remain held in assessment hosting. See [architecture decisions](ARCHITECTURE_DECISIONS.md).
- **HePaid** provides the intended test account, name lookup, inbound credit and payout APIs. A verified provider credit is the intended funding signal. Actual hosted execution is held; the separate simulation ledger provides test-only credits and allocations. An outgoing admin transfer has a separate reference and cannot prove a deposit arrived. The sandbox gateway's ability to route transfers back to dedicated accounts remains unverified.
- **Nodemailer** uses an SMTP sender over TLS. Notification rows keep delivery independent from payment status. Interrupted or failed email deliveries need review.
- **pdfmake** builds receipts and paginated account statements in the browser, avoiding a separate document service. Fonts and rendering code load on the first PDF request. CSV uses quoted cells and protects spreadsheet formula prefixes.

## Delivery

Node’s test runner exercises pure calculation and provider validation logic. Supabase rollback scripts test permissions and database invariants. Playwright with Chromium runs local fixture-based journeys; separate Vercel HTTP checks verify deployed public routes. GitHub Actions runs the clean install, tests and build. Its environment check reports missing settings without transferring values to Vercel. Vercel hosts the isolated assessment and requests daily simulation processing while the financial hold remains active. Free-plan limits and service eligibility must be revisited before expanding beyond this assessment.
