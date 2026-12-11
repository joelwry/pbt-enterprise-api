# Local Stripe CLI and pricing behavior

## Local webhook signature verification

Run the CLI against the local API:

```bash
stripe listen --forward-to localhost:5000/api/v1/billing/webhook
```

Copy the `whsec_...` secret printed by this exact active CLI listener into the
local backend `.env` as `STRIPE_WEBHOOK_SECRET`. The signing secret for the
Render Dashboard webhook destination is different and must remain configured on
Render. Restart the backend after changing `.env`. Do not disable signature
verification; the route intentionally receives an Express raw Buffer before
`express.json()`.

## Pricing reads and Stripe synchronization

Public pricing, `/join`, `/my-subscription`, and admin analytics read active
`TierPricing` records from MongoDB. If a tier/cycle has no row yet, the API
returns the configured default amount without requiring Stripe connectivity.
Checkout uses a separate Stripe-backed method that creates/migrates the Stripe
Price ID and persists it. Admin price changes create a new immutable Stripe
Price, save the active MongoDB price record, then archive the superseded Stripe
Price. Existing subscriptions are not repriced automatically.
