# Household Finance releases

| Environment | Source | Data |
| --- | --- | --- |
| Public demo | GitHub Pages from main | Fictional fixtures |
| Private test | household-finance-test Worker at finance-test.stuartjrwilson.com, with a separate Access application and a pinned dashboard from finance-testing | Demo fixtures and browser storage until an isolated test workbook is connected |
| Private production | household-finance Worker at finance.stuartjrwilson.com with the dashboard pinned to a full Git commit SHA | Private production workbook once storage and migration are ready |

The production baseline is GitHub commit `939c5e50f5ce614b320e03348fc1976fe7afdce4` and Cloudflare Worker version `92a7ff51`. The browser storage used by this baseline is still demonstration storage.

The test baseline is GitHub commit `974ea2326f26f28c8bbb4a0ab670048351dfcc27` and Cloudflare Worker version `0594994e`. Signed-out Access redirect and signed-in navigation were verified. Direct and preview Worker URLs are disabled.

## Promote a release

1. Review the candidate by full commit SHA. Keep the public repository free of real records, credentials and private deployment configuration.
2. Use a separate Access application and audience for testing. Require the household allowlist and MFA before attaching the test hostname. Validate the hostname and Access JWT in the test Worker and disable public fallback URLs.
3. Deploy the candidate to testing. Confirm signed-out requests encounter Access, authorised requests load the dashboard and test writes use only the test workbook.
4. Record the active production Worker version and the candidate Git commit. Update the production pin to the tested SHA and deploy a new Worker version.
5. Verify the public demo, signed-out Access gate and signed-in production dashboard. When the API is live, verify an authorised read and check the expected environment with a non-mutating request.

## Roll back

In Cloudflare Workers & Pages, open household-finance and select Deployments. Roll back to a known-good pinned version. The version preceding the initial pin followed main, so reverting to it restores that dependency. Verify both public and private URLs after rollback. Workbook contents require separate recovery. Back up the workbook and test restoration before any storage migration.

## Storage decisions

Keep separate private Google Sheets workbooks for testing and production. Route app mutations through a single server-side writer per environment. Validate inputs, check expected record revisions, deduplicate retry and import identifiers, and commit the record and audit entry in one Sheets batch. Restrict direct workbook edits to recovery procedures because they bypass app-level revision checks. Use raw cell values for imported text and keep service credentials in encrypted Worker secrets. Measure import size, API request rate and audit retention before relying on Sheets for larger workloads.
