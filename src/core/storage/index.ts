import { StorageProvider } from './StorageProvider';
import { LocalStorageProvider } from './LocalStorageProvider';
import { CloudinaryStorageProvider } from './CloudinaryStorageProvider';
import { FallbackStorageProvider } from './FallbackStorageProvider';
import { BunnyStorageProvider } from './BunnyStorageProvider';

/**
 * STORAGE_PROVIDER accepts: local | cloudinary | bunny.
 * - local: stores files on the API host's disk (development/testing only on ephemeral hosts).
 * - cloudinary: Cloudinary primary, local fallback.
 * - bunny: Bunny Storage primary for files; video uploads are routed separately to Bunny Stream.
 */
function createStorageProvider(): StorageProvider {
  const selected = (process.env.STORAGE_PROVIDER || 'local').trim().toLowerCase();
  switch (selected) {
    case 'bunny':
      return new BunnyStorageProvider();
    case 'cloudinary':
      return new FallbackStorageProvider(new CloudinaryStorageProvider(), new LocalStorageProvider(), 'cloudinary', 'local');
    case 'local':
    default:
      return new LocalStorageProvider();
  }
}

export const storageProvider: StorageProvider = createStorageProvider();
export * from './StorageProvider';
