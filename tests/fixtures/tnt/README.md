Recorded TNT responses shaped exactly like the Jamgym integration contract
(`/api/integrations/jamgym/v1`). All data is fictional (example.com, "Demo" sedes).
Used by `src/server/tnt/httpGateway.test.ts` (contract tests against a mocked fetch)
and `tests/integration/tnt.test.ts`.

Summary variants: `members-summary.200.json` (current), `-frozen` (frozen counts as
current), `-expired`, `-pending-payment` and `-minimal` (no membership). Every summary
carries TNT's access verdict `membership.isCurrent` / `membership.blockReason`, and
`access.qrPayload` is exactly the member code. Contract 404 bodies are exactly
`{"error":"not_found"}`.
