# Resource artwork and thumbnail handling

## Launch artwork

The launch artwork is stored in `assets/resources/` and served publicly at `/assets/resources/<filename>`. These files are presentation-only covers, not protected member documents. The `/uploads/resources` denial and authenticated resource-file routes remain unchanged.

The resource seed script writes each artwork URL into `resources.thumbnailUrl`, using `RESOURCE_ASSETS_BASE_URL` when configured and `/assets/resources` by default. The default image is `/assets/resources/default-resource.jpg`.

## Admin-managed thumbnails

The admin editor supports a pasted HTTPS image URL or uploading JPG/PNG/WebP. Uploads go through `POST /api/v1/admin/resources/:resourceId/thumbnail` and the configured `STORAGE_PROVIDER`. For Bunny Storage, set `BUNNY_CDN_HOSTNAME` to the public pull-zone hostname so the API can save a browser-readable CDN URL. Local development uploads are served from `/uploads/resource-thumbnails/...`; they are not served from the protected `/uploads/resources` path.

MongoDB stores `thumbnailUrl`, `thumbnailStorageKey`, and `thumbnailStorageProvider`. Clearing the image resets it to the default cover and removes the previous managed upload when possible.

## Frontend proxy

The Next.js app rewrites `/assets/*` to the backend origin (`PBT_API_ORIGIN`), allowing API-relative artwork paths to work when frontend and backend run on separate origins. External/Bunny URLs are rendered without Next Image host allow-list restrictions.
