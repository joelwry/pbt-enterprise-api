# PBT rectification integration — 6 December 2026

Applied to the latest rectified PBT backend and frontend source ZIPs, using the user's issue/rectification TXT and subscription design reference.

## Subscription and Stripe

- Pathway monthly minimum is 4 months. Existing confirmed Plus (6 months) and Masterplan/Mentorship (12 months) monthly minimums remain; all annual plans are 12 months.
- Monthly-labelled Stripe Prices collect the full minimum commitment upfront and recur at the corresponding month interval: Pathway £396 per 4 months, Plus £1,494 per 6 months, Masterplan £5,388 per 12 months (pre-VAT, at defaults). Annual upfront prices remain £990, £2,490 and £4,490 (pre-VAT).
- Stripe Price metadata carries the contract term; Checkout metadata carries `minimumTermMonths` and `commitmentEndDate`; webhook persists the commitment date and normalized monthly catalogue rate.
- Existing active monthly Stripe prices are migrated to the contract-block cadence for future checkouts; existing subscribers' immutable prices are not silently altered.
- Billing webhook supports `invoice.paid`/`invoice.payment_succeeded`, `invoice.payment_failed`, and `invoice.payment_action_required` in addition to Checkout and subscription update/delete events. Invoice records reconcile recurring renewals; failed/action-required payment triggers a best-effort email.
- Admin cancellation override audit action is included in both the TypeScript union and Mongoose enum.
- `STRIPE_AUTOMATIC_TAX` is a toggle. It remains `false` until PBT configures Stripe Tax; price amounts are VAT-exclusive in that state.

## Frontend corrections

- Join, renewal and subscription tier-switch views show the upfront commitment amount as well as the monthly catalogue base rate and require commitment acknowledgement.
- Pathway contract label is updated to 4 months.
- Seed test-member amounts are corrected to £99/£249/£449 monthly base rates; rerunning the script resets only fixed `@pbt.test` QA accounts, their subscription/invoice/referral rows, and recreates them with current term fields.
- `npm run type-check` is now present in the frontend package scripts.
- Fixed duplicate `videoLink`, invalid Button variant, JSX apostrophe lint, dashboard greeting state/effect lint, and renewal tier-state effect lint.
- Dashboard YouTube and Getting Started URLs have one central configuration file (`src/features/dashboard/dashboard-links.ts`); URLs remain blank until supplied by PBT.
- Notification preference UI is removed for now because there is no connected notification delivery/segmentation workflow. The existing data/API is retained.
- The nonfunctional Change Photo control is removed; profile uses member initials as its avatar.
- Members-by-tier labels wrap within the card, and resource card action buttons adapt at narrow widths.
- Subscription success copy no longer promises email delivery before it is confirmed.

## Resources, preview and hosting

- Local and Bunny protected resource access remains behind signed, short-lived access links and backend tier entitlement checks. Public static `/uploads/resources` access is blocked.
- Next.js rewrites `/api/v1/*` to the Express API using `PBT_API_ORIGIN`; relative API configuration now works for signed file URLs opened from the frontend on port 3000.
- Existing admin resource preview route is retained; preview and editor are separate destinations. Resource thumbnails remain optional URL fields.
- Resource and lesson editor already supports uploaded files or pasted hosted URLs; Bunny Storage is used for document/file uploads and Bunny Stream for videos when `STORAGE_PROVIDER=bunny`.
- Supported storage choices: `local`, `cloudinary` (with local fallback), and `bunny`.

## Content-data finding

`seed-learning.ts` stores video URLs and short `summary` strings, not complete transcripts or full lesson manuscripts. The lesson detail renderer correctly displays the stored summary and embeds the provided Drive video preview. A short summary or a Drive file requiring permission is a data/Google Drive sharing limitation, not a missing renderer mapping. Add fuller transcript/article body content through Admin Content or update the seed data when the client supplies it.

## Checks

- ZIP source integrity checked after packaging.
- TypeScript/TSX syntax transpilation: 232 backend + 443 frontend files, 0 syntax diagnostics.
- Full `npm ci`, backend type-check/build, frontend lint/build could not be completed in this execution environment because npm registry/dependency installation timed out; the source-level checks are not a substitute for those dependency-based commands.
