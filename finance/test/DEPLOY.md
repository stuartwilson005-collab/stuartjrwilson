# Shared workbook test deployment

This Worker is for the fictional test workbook. The existing test Worker remains read-only until this deployment is promoted and verified.

## Deployment

1. Configure the test Worker variables `ACCESS_ISSUER`, `ACCESS_AUDIENCE` and `TEST_WORKBOOK_ID` in Cloudflare. Retain the existing encrypted `GOOGLE_SHEETS_SERVICE_ACCOUNT` secret. Never commit their values.
2. Back up the fiction-only workbook. Set Audit headers B5:K5 to requestId, timestamp, actor, table, recordId, revision, operation, field, previousAmountPence, amountPence.
3. Deploy from this directory with an authenticated Wrangler session using the checked-in configuration. The initial deployment creates the SQLite Durable Object and binds FINANCE_WRITER.
4. Verify the custom hostname still requires Cloudflare Access. Verify the signed-in test dashboard and read API before granting the dedicated service account Editor access on the fictional test workbook. Direct workbook mutations bypass revision checks and are reserved for maintenance.
5. Open Shared income and Shared commitments in separate signed-in tabs. Edit a fictional amount, verify it appears in the other tab after reload and confirm the Audit row. Attempt a stale edit and verify it is rejected. Replay the same request and verify only one Audit row exists.
6. Restore the fictional amount using a new revision-checked edit. Keep real records out of this workbook.

## Uncertain writes

A timed-out Sheets request may have committed. The writer keeps a durable pending marker and checks the Audit tab before accepting another edit. If the corresponding audit entry never appears, pause traffic and reconcile the workbook and request ID before clearing the marker. Do not retry with a new request ID while the outcome is uncertain.

For rollback use the previously verified pinned read-only release. Cloudflare may reject a direct version rollback across a Durable Object migration. In that case redeploy the read-only application with the migrated class preserved. Use a workbook backup for data restoration.
