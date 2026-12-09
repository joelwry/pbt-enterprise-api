# PBT resource hosting and access protection

## Environment

For Bunny Storage documents and downloadable files, configure the backend service:

```env
STORAGE_PROVIDER=bunny
BUNNY_STORAGE_ZONE=your-storage-zone-name
BUNNY_STORAGE_API_KEY=your-storage-zone-access-key
BUNNY_STORAGE_HOST=storage.bunnycdn.com
BUNNY_CDN_HOSTNAME=your-pull-zone-hostname.b-cdn.net
```

For videos, create a Bunny Stream library and set:

```env
BUNNY_STREAM_LIBRARY_ID=your-library-id
BUNNY_STREAM_API_KEY=your-library-api-key
BUNNY_STREAM_TOKEN_AUTH_KEY=your-library-embed-token-authentication-key
```

**Enable Embed View Token Authentication in the Bunny Stream library's Security settings.** The Stream API key and the Embed View Token Authentication key are different secrets. Never put either key in frontend environment variables. PBT generates short-lived (five-minute) playback tokens after checking the signed-in member's current subscription and resource tier.

Bunny Storage uploads are stored with a provider key and an internal `bunny-storage://` reference. The member API does not return the CDN-origin URL; the backend streams the file through an authenticated, entitlement-checked endpoint.

## Member resource access

- Member resource list, featured resource, popular resources, detail, preview-access, and download operations check the active membership tier.
- Direct `/uploads/resources/...` access is blocked. Local legacy files are delivered through the protected API.
- Preview/download access URLs are signed and expire after five minutes.
- External URLs can be pasted into the resource editor. PBT gates the redirect by membership, but cannot make a publicly accessible third-party URL private; set access restrictions at that external host or migrate the asset to Bunny.
- Existing local resource files remain usable while their Render disk files remain present. Render ephemeral disks may not persist uploaded files across redeploys; migrate them to Bunny Storage.

## Subscription minimum terms

Monthly: Pathway 3 months, Plus 6 months, Mentorship/Masterplan 12 months. Annual: 12 months for every tier. Checkout metadata carries the term, and the Stripe webhook persists the commitment date calculated from the local subscription start date. Member cancellation is rejected before the date with the unlock date. Cancellation after the lock is scheduled at Stripe's current paid period end. Admins can override the lock from Admin Members > Admin Actions; an override reason is required and logged.
