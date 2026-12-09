# PBT billing and storage deployment notes

## Stripe recurring renewals

Stripe handles recurring collection according to the recurring Price interval (`month` or `year`). PBT must receive and process webhook events to keep the member record and billing history synchronized. Configure the webhook endpoint `/api/v1/billing/webhook` to subscribe to:

- `checkout.session.completed`
- `customer.subscription.updated`
- `customer.subscription.deleted`
- `invoice.paid`
- `invoice.payment_failed`

The invoice events persist invoice number, paid/failed status, amount, dates, hosted invoice URL, and PDF URL. `invoice.payment_failed` marks the local subscription pending; a later `invoice.paid` event restores it unless the subscription was replaced by a later plan selection. Existing subscribers' stored Stripe amounts are retained; catalogue price changes apply to new checkout sessions, not existing agreements.

## Minimum commitment

New monthly commitments: Pathway 4 months, Plus 6 months, Mentorship/Masterplan 12 months. All annual plans: 12 months. The backend persists the minimum number of months and commitment end date and rejects member cancellation before the unlock date. The client has only confirmed the Pathway four-month clarification for this change; existing Plus/Masterplan rules are retained until further client clarification. When a member completes a replacement checkout, the previous Stripe subscription is ended immediately with prorations so two recurring subscriptions are not left billing in parallel. Stripe applies the unused-time credit according to its proration rules.

## Storage provider selection

Set `STORAGE_PROVIDER=local`, `cloudinary`, or `bunny`:

- `local`: store on the backend host disk. Suitable for local development only; ephemeral PaaS disks may lose uploads during restarts/redeploys unless a persistent disk is mounted.
- `cloudinary`: use Cloudinary with local fallback. Configure `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET`.
- `bunny`: use Bunny Storage for files and Bunny Stream for video. Configure `BUNNY_STORAGE_ZONE`, `BUNNY_STORAGE_API_KEY`, and `BUNNY_STORAGE_HOST`; configure `BUNNY_STREAM_LIBRARY_ID`, `BUNNY_STREAM_API_KEY`, and `BUNNY_STREAM_TOKEN_AUTH_KEY` for Stream uploads/secure playback.

Bunny Storage and Bunny Stream are separate products and credentials. Bunny Stream token authentication must be enabled in the Stream library settings.

## VAT

Prices are marked VAT-exclusive, but Stripe Automatic Tax must be enabled and configured separately if VAT should be calculated/collected by Stripe. A `+ VAT` display label alone does not add VAT to a Stripe Checkout total.
