import crypto from 'crypto';
import path from 'path';
import { StorageProvider, UploadedFile, StorageUploadResult } from './StorageProvider';

/** Bunny Storage provider. Requires a Storage Zone and Storage API key. */
export class BunnyStorageProvider implements StorageProvider {
  private zone = process.env.BUNNY_STORAGE_ZONE || '';
  private key = process.env.BUNNY_STORAGE_API_KEY || '';
  private host = (process.env.BUNNY_STORAGE_HOST || 'storage.bunnycdn.com').replace(/^https?:\/\//, '').replace(/\/$/, '');
  async upload(file: UploadedFile, folder: string): Promise<StorageUploadResult> {
    if (!this.zone || !this.key) throw new Error('Bunny Storage is not configured (BUNNY_STORAGE_ZONE and BUNNY_STORAGE_API_KEY required)');
    const safeName = `${crypto.randomUUID()}${path.extname(file.originalName)}`;
    const key = `${folder.replace(/^\/+|\/+$/g, '')}/${safeName}`;
    const response = await fetch(`https://${this.host}/${encodeURIComponent(this.zone)}/${key.split('/').map(encodeURIComponent).join('/')}`, { method: 'PUT', headers: { AccessKey: this.key, 'Content-Type': file.mimeType, 'Cache-Control': 'public, max-age=31536000' }, body: file.buffer as any });
    if (!response.ok) throw new Error(`Bunny Storage upload failed (${response.status}): ${await response.text()}`);
    return { url: `bunny-storage://${key}`, storageKey: key };
  }
  async delete(storageKey: string): Promise<void> {
    if (!this.zone || !this.key) return;
    const response = await fetch(`https://${this.host}/${encodeURIComponent(this.zone)}/${storageKey.split('/').map(encodeURIComponent).join('/')}`, { method: 'DELETE', headers: { AccessKey: this.key } });
    if (!response.ok && response.status !== 404) throw new Error(`Bunny Storage delete failed (${response.status})`);
  }
}
