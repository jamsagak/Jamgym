Recorded TNT responses shaped exactly like the Jamgym integration contract
(`/api/integrations/jamgym/v1`). All data is fictional (example.com, "Demo" sedes).
Used by `src/server/tnt/httpGateway.test.ts` (contract tests against a mocked fetch)
and `tests/integration/tnt.test.ts`.

Summary variants: `members-summary.200.json` (current), `-frozen` (frozen counts as
current), `-expired`, `-pending-payment` and `-minimal` (no membership). Every summary
carries TNT's access verdict `membership.isCurrent` / `membership.blockReason`, and
`access.qrPayload` is exactly the member code. Contract 404 bodies are exactly
`{"error":"not_found"}`.

Access events (`members/:id/access-events/latest`): `access-events-latest.granted.200.json`
(a check-in), `.denied.200.json` (a denial with its member-facing reason) and
`.none.200.json` (nothing in the last 12 hours). A TNT deployed before this route answers
Hono's plain `404 Not Found` text for the path, which the adapter reads as "unsupported".
