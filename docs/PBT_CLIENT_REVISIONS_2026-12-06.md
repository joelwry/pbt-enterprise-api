# PBT client revision package — 6 December 2026

This package is based on the latest frontend and backend archives supplied for the client feedback corrections.

## Subscription and pricing

- Pathway monthly: minimum 6-month commitment.
- Plus monthly: existing 6-month minimum retained pending further client clarification.
- Mentorship/Masterplan monthly: existing 12-month commitment retained pending further client clarification.
- All annual plans: 12-month commitment and an annual recurring Stripe Price (one annual payment per billing period).
- Monthly plans remain monthly Stripe subscriptions; the commitment lock prevents member self-cancellation before the unlock date. It does not collect four monthly instalments upfront.
- `/join` and `/renew-subscription` show the minimum commitment and require checkbox acknowledgement.
- `/my-subscription` allows selection of monthly/annual frequency and another tier through Stripe Checkout.
- A successful replacement checkout immediately cancels the prior Stripe subscription with proration to avoid two active recurring charges. Stripe determines the unused-time credit/proration shown on the customer.
- The My Subscription cards display today's catalogue price. The hero and current-plan note show the actual amount stored against the member's existing Stripe subscription. Therefore legacy test subscriptions at £39 or £49 remain visible as their actual current rates; this code does not silently change existing Stripe agreements to £99/£249. Changing those existing rates needs a deliberate Stripe migration or member-approved new checkout.

## Stripe recurring renewal setup

Stripe handles recurring charges automatically from the recurring Price interval (`month` or `year`). PBT's webhook keeps its own records and entitlement status in sync. Configure the deployed endpoint:

`https://<backend-host>/api/v1/billing/webhook`

Subscribe it to:

- `checkout.session.completed`
- `customer.subscription.updated`
- `customer.subscription.deleted`
- `invoice.paid`
- `invoice.payment_failed`

The latest code persists renewal invoices and exposes billing history and invoice downloads in My Subscription. A failed invoice marks the local subscription `pending`; a later paid retry restores it unless that subscription has been replaced. No separate grace-period policy has been configured. If PBT wants members to retain access for a fixed period after a failed renewal, that period and its access behavior need a business decision.

## Dashboard links and images

Set the supplied YouTube channel and Getting Started Guide links in:

`frontend/src/features/dashboard/dashboard-links.ts`

They are intentionally blank until the client supplies the live URLs. The guide can be a Google Drive sharing URL; ensure the intended member audience can access it.

The Resource Library supports an optional thumbnail/image URL per resource. The only design reference attached to this task was the My Subscription screenshot; no separate Resource Library Hub image example was supplied.

## Resource file sources and security

`STORAGE_PROVIDER` supports:

- `local`: local disk (for development; use persistent storage for deployed local files).
- `cloudinary`: Cloudinary with local fallback.
- `bunny`: Bunny Storage for documents/files, with video uploads routed to Bunny Stream.

For Bunny, configure in the backend environment:

- `BUNNY_STORAGE_ZONE`
- `BUNNY_STORAGE_API_KEY`
- `BUNNY_STORAGE_HOST` (defaults to `storage.bunnycdn.com`)
- `BUNNY_CDN_HOSTNAME` (used to recognize pasted CDN links)
- `BUNNY_STREAM_LIBRARY_ID`
- `BUNNY_STREAM_API_KEY`
- `BUNNY_STREAM_TOKEN_AUTH_KEY`

Enable Embed View Token Authentication in the Bunny Stream library. The Stream API key and Embed View Token Authentication key are different credentials.

PBT protects resource access through login and tier entitlement checks. Local resource files are not served publicly from `/uploads/resources`; members use signed, short-lived API links. Bunny Storage files are proxied through the authenticated resource endpoint. Bunny Stream uses time-limited embed tokens. A pasted public external URL can be gated by PBT before opening, but PBT cannot prevent someone from sharing the original third-party URL after it has been revealed. Use private Bunny hosting for materials that must remain protected.

Admin resource preview is available at `/admin/resources/:resourceId/preview`. If a development server was already running before this route was added, restart Next.js; if the route still appears stale, stop the server, remove `.next`, and start it again. For API resource previews, `NEXT_PUBLIC_API_BASE_URL` must point to the Express API base (for example `http://localhost:5000/api/v1`), not the Next.js origin.

## Learning lesson content

Video lessons now render the supplied `videoUrl`, and use `summary` when `transcript` is not present. PDF lessons display the supplied file link. The seed script data contains summary/overview text and video links; it does not contain a complete long-form transcript or article body for every video. Google Drive assets must be shared with the intended members and available for embedding, or moved into protected Bunny Stream for private playback.

## Local environment

Frontend:

`NEXT_PUBLIC_API_BASE_URL=http://localhost:5000/api/v1`

Backend should have its usual MongoDB, JWT, Stripe, `FRONTEND_URL`, and `CORS_ORIGIN` configuration. Do not commit real `.env` files or provider credentials.

## Verification note

All 232 backend and 443 frontend `.ts`/`.tsx` source files passed TypeScript transpilation/syntax diagnostics in the packaging environment. Full type-check/build could not be completed there because dependencies were not installed: backend `npm run type-check` reported missing type-definition packages in the partial `node_modules`, and frontend `npm run build` could not find the `next` executable. Run `npm ci`, then `npm run type-check` and `npm run build` in the backend; run `npm ci` and `npm run build` in the frontend before deployment. Live Stripe and Bunny integration tests require the project's test credentials and webhook endpoint.
