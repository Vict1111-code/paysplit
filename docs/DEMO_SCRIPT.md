# PaySplit assessment video walkthrough
Target 4–6 minutes. Record the actual hosted browser after the acceptance checks. Use an authorized test admin and a dedicated test customer; never display passwords, API keys, full BVN/NIN, selfies or personal banking details. No real funds move.

| Segment | What to show and explain |
| --- | --- |
| 0:00–0:30 | Public landing page and salary planner. “PaySplit automates planned salary allocation across savings and beneficiaries while keeping the remainder visible.” |
| 0:30–1:15 | Customer authentication and existing completed sandbox onboarding. Explain native Dojah consent/liveness and HePaid sandbox wallet provisioning. Mask bank and identity information. |
| 1:15–2:05 | Set expected salary and payday. Create test savings and a test beneficiary if supported by provider lookup; activate a 20% savings rule and a fixed ₦50,000 beneficiary rule. |
| 2:05–2:45 | Admin console → Manage users → inspect test customer → Simulated salary funding. Credit ₦250,000 and show the explicit test-funds label. |
| 2:45–3:35 | Customer refreshes simulation balances, reviews and confirms Run Split Now. Expected: ₦50,000 simulated savings, ₦50,000 simulated beneficiary transfer, ₦150,000 remaining. No external bank credit. |
| 3:35–4:15 | Open Transactions and show the simulated deposit, run, allocations, references and CSV/PDF statements. Explain that provider-backed history remains separate. |
| 4:15–4:45 | Explain scheduled execution: Lagos calendar, daily cron at 07:00 WAT, month-end clamping, once per credit. Do not claim to have recorded a live scheduler execution unless there is actual evidence; show the SQL acceptance test instead if needed. |
| 4:45–5:30 | GitHub CI, architecture decisions, provider limitations and next production gates. “This is an assessment simulator, not a live payment service. HePaid console, fees, signed webhooks and settlement acceptance remain outstanding.” |

## Before recording
Confirm the exact deployment is READY; test admin credit, customer refresh and Run Split Now; verify statement exports and zero provider-journal effects. If a step fails, record the limitation rather than staging a fake success. Link [project status](PROJECT_STATUS.md), [architecture decisions](ARCHITECTURE_DECISIONS.md), [simulation contract](SIMULATION.md), and [production readiness](PRODUCTION_READINESS.md).

This file is a recording plan, not a completed video or submission receipt.