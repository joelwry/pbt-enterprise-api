import { Resource, IResource, ResourceType, ResourceTier } from '@/modules/resources/schemas/Resource.schema';
import { storageProvider, UploadedFile } from '@/core/storage';
import { NotFoundError, AppError } from '@/core/errors/AppError';
import logger from '@/core/logger/logger';
import crypto from 'crypto';

export type AdminResourceStatus = 'Published' | 'Draft';

function statusOf(resource: IResource): AdminResourceStatus {
  return resource.isDraft ? 'Draft' : 'Published';
}

function engagementLabelOf(resource: IResource): string {
  if (resource.downloads === 0) return 'New';
  if (resource.downloads >= 1000) return `${(resource.downloads / 1000).toFixed(1)}k downloads`;
  return `${resource.downloads} downloads`;
}

function adminStreamEmbed(resource: IResource): string {
  const library = process.env.BUNNY_STREAM_LIBRARY_ID || '';
  const key = process.env.BUNNY_STREAM_TOKEN_AUTH_KEY || '';
  if (!library || !key || !resource.storageKey) return resource.fileUrl;
  const expires = Math.floor(Date.now() / 1000) + 4 * 60 * 60;
  const token = crypto.createHash('sha256').update(`${key}${resource.storageKey}${expires}`).digest('hex');
  return `https://iframe.mediadelivery.net/embed/${library}/${resource.storageKey}?token=${token}&expires=${expires}`;
}

function toAdminResource(resource: IResource) {
  return {
    id: resource._id,
    title: resource.title,
    category: resource.type,
    fileType: resource.fileType,
    engagementLabel: engagementLabelOf(resource),
    status: statusOf(resource),
    description: resource.description,
    visibility: resource.requiredTier,
    metaLabel: resource.metaLabel,
    fileUrl: resource.storageProvider === 'bunny-stream' ? adminStreamEmbed(resource) : resource.fileUrl,
    fileSource: resource.fileSource,
    storageProvider: resource.storageProvider,
    fileSize: resource.fileSize,
<<<<<<< HEAD
    thumbnailUrl: resource.thumbnailUrl || '',
=======
    thumbnailUrl: resource.thumbnailUrl || '/resources/default-resource.jpg',
>>>>>>> main
  };
}

export interface AdminResourceInput {
  title: string;
  category: ResourceType;
  fileType: string;
  description: string;
  requiredTier: ResourceTier;
  isDraft: boolean;
  metaLabel?: string;
  thumbnailUrl?: string;
  fileUrl?: string;
  fileSource?: 'upload' | 'external';
  fileSize?: number;
}

export class AdminResourcesService {
  async listResources(query: { category?: ResourceType | 'All'; search?: string; page: number; limit: number }) {
    const { category, search, page, limit } = query;

    const filter: Record<string, unknown> = {};
    if (category && category !== 'All') filter.type = category;
    if (search?.trim()) filter.title = { $regex: search.trim(), $options: 'i' };

    const [resources, totalItems] = await Promise.all([
      Resource.find(filter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit),
      Resource.countDocuments(filter),
    ]);

    return { items: resources.map(toAdminResource), totalItems };
  }

  async getStats() {
    const [publishedTotal, draftsCount, downloadAgg, topCategoryAgg] = await Promise.all([
      Resource.countDocuments({ isDraft: false }),
      Resource.countDocuments({ isDraft: true }),
      Resource.aggregate([{ $group: { _id: null, total: { $sum: '$downloads' } } }]),
      Resource.aggregate([
        { $match: { isDraft: false } },
        { $group: { _id: '$type', count: { $sum: 1 } } },
        { $sort: { count: -1 } },
        { $limit: 1 },
      ]),
    ]);

    const totalDownloads = downloadAgg[0]?.total ?? 0;

    return {
      publishedTotal,
      totalDownloadsLabel: totalDownloads >= 1000 ? `${(totalDownloads / 1000).toFixed(1)}k` : String(totalDownloads),
      draftsCount,
      topCategoryLabel: topCategoryAgg[0]?._id ?? 'None yet',
    };
  }

  async getResourceById(resourceId: string) {
    const resource = await Resource.findById(resourceId);
    if (!resource) throw new NotFoundError('Resource not found');
    return toAdminResource(resource);
  }

  async createResource(userId: string, input: AdminResourceInput) {
    let fileFields: { fileUrl?: string; fileSource?: 'upload' | 'external'; storageProvider?: string; storageKey?: string } = {};
<<<<<<< HEAD
=======
    const thumbnailInput = input.thumbnailUrl?.trim();
    if (thumbnailInput && !(/^https?:\/\//i.test(thumbnailInput) || /^\/resources\/[a-z0-9._-]+$/i.test(thumbnailInput))) {
      throw new AppError(400, 'Thumbnail must be an HTTPS image URL or a known PBT resource artwork path');
    }
>>>>>>> main
    const pastedUrl = input.fileUrl?.trim();
    if (pastedUrl) {
      if (!/^https?:\/\//i.test(pastedUrl)) throw new AppError(400, 'Resource URL must start with http:// or https://');
      const parsed = new URL(pastedUrl);
      const streamMatch = parsed.hostname.endsWith('mediadelivery.net') ? parsed.pathname.match(/\/embed\/(\d+)\/([a-f0-9-]+)/i) : null;
      const bunnyCdnHost = (process.env.BUNNY_CDN_HOSTNAME || '').replace(/^https?:\/\//, '').replace(/\/$/, '').toLowerCase();
      if (streamMatch && streamMatch[1] === (process.env.BUNNY_STREAM_LIBRARY_ID || '')) {
        fileFields = { fileUrl: `https://iframe.mediadelivery.net/embed/${streamMatch[1]}/${streamMatch[2]}`, fileSource: 'upload', storageProvider: 'bunny-stream', storageKey: streamMatch[2] };
      } else if (bunnyCdnHost && parsed.hostname.toLowerCase() === bunnyCdnHost) {
        const storageKey = decodeURIComponent(parsed.pathname.replace(/^\//, ''));
        fileFields = { fileUrl: `bunny-storage://${storageKey}`, fileSource: 'upload', storageProvider: 'bunny', storageKey };
      } else {
        fileFields = { fileUrl: pastedUrl, fileSource: 'external', storageProvider: 'external', storageKey: '' };
      }
    }
    const resource = await Resource.create({
      title: input.title,
      description: input.description,
      type: input.category,
      requiredTier: input.requiredTier,
      fileType: input.fileType,
      metaLabel: input.metaLabel ?? '',
<<<<<<< HEAD
      thumbnailUrl: input.thumbnailUrl?.trim() || '',
=======
      thumbnailUrl: thumbnailInput || '/resources/default-resource.jpg',
>>>>>>> main
      ...fileFields,
      isDraft: input.isDraft,
      createdBy: userId,
    });
    logger.info('Resource created', { resourceId: resource._id });
    return toAdminResource(resource);
  }

  async updateResource(resourceId: string, input: Partial<AdminResourceInput> & { fileUrl?: string; fileSize?: number; fileSource?: 'upload' | 'external' }) {
<<<<<<< HEAD
=======
    const existingResource = await Resource.findById(resourceId);
    if (!existingResource) throw new NotFoundError('Resource not found');
    const previousThumbnailKey = input.thumbnailUrl !== undefined ? existingResource.thumbnailStorageKey : '';
>>>>>>> main
    const update: Record<string, unknown> = {};
    if (input.title !== undefined) update.title = input.title;
    if (input.description !== undefined) update.description = input.description;
    if (input.category !== undefined) update.type = input.category;
    if (input.requiredTier !== undefined) update.requiredTier = input.requiredTier;
    if (input.fileType !== undefined) update.fileType = input.fileType;
    if (input.metaLabel !== undefined) update.metaLabel = input.metaLabel;
    if (input.thumbnailUrl !== undefined) {
      const value = input.thumbnailUrl.trim();
<<<<<<< HEAD
      if (value && !/^https?:\/\//i.test(value)) throw new AppError(400, 'Thumbnail URL must start with http:// or https://');
      update.thumbnailUrl = value;
=======
      if (value && !(/^https?:\/\//i.test(value) || /^\/resources\/[a-z0-9._-]+$/i.test(value))) throw new AppError(400, 'Thumbnail must be an HTTPS image URL or a known PBT resource artwork path');
      if (value !== (existingResource.thumbnailUrl || '')) {
        update.thumbnailUrl = value || '/resources/default-resource.jpg';
        update.thumbnailStorageKey = '';
        update.thumbnailStorageProvider = '';
      }
>>>>>>> main
    }
    if (input.isDraft !== undefined) update.isDraft = input.isDraft;
    if (input.fileUrl !== undefined) {
      const url = input.fileUrl.trim();
      if (url && !/^https?:\/\//i.test(url)) throw new AppError(400, 'Resource URL must start with http:// or https://');
      const parsed = url ? new URL(url) : null;
      const streamMatch = parsed?.hostname.endsWith('mediadelivery.net') ? parsed.pathname.match(/\/embed\/(\d+)\/([a-f0-9-]+)/i) : null;
      const bunnyCdnHost = (process.env.BUNNY_CDN_HOSTNAME || '').replace(/^https?:\/\//, '').replace(/\/$/, '').toLowerCase();
      if (streamMatch && streamMatch[1] === (process.env.BUNNY_STREAM_LIBRARY_ID || '')) {
        update.fileUrl = `https://iframe.mediadelivery.net/embed/${streamMatch[1]}/${streamMatch[2]}`;
        update.fileSource = 'upload'; update.storageProvider = 'bunny-stream'; update.storageKey = streamMatch[2];
      } else if (parsed && bunnyCdnHost && parsed.hostname.toLowerCase() === bunnyCdnHost) {
        const storageKey = decodeURIComponent(parsed.pathname.replace(/^\//, ''));
        update.fileUrl = `bunny-storage://${storageKey}`; update.fileSource = 'upload'; update.storageProvider = 'bunny'; update.storageKey = storageKey;
      } else {
        update.fileUrl = url; update.fileSource = input.fileSource ?? 'external'; update.storageProvider = 'external'; update.storageKey = '';
      }
    }
    if (input.fileSource !== undefined) update.fileSource = input.fileSource;
    if (input.fileSize !== undefined) update.fileSize = input.fileSize;

    const resource = await Resource.findByIdAndUpdate(resourceId, update, { new: true });
    if (!resource) throw new NotFoundError('Resource not found');
    if (previousThumbnailKey) {
      await storageProvider.delete(previousThumbnailKey).catch((error) => logger.warn('Resource thumbnail cleanup failed', { resourceId, error }));
    }
    return toAdminResource(resource);
  }

  private async uploadBunnyStream(file: UploadedFile, title: string) {
    const library = process.env.BUNNY_STREAM_LIBRARY_ID || ''; const apiKey = process.env.BUNNY_STREAM_API_KEY || '';
    if (!library || !apiKey) throw new Error('Bunny Stream requires BUNNY_STREAM_LIBRARY_ID and BUNNY_STREAM_API_KEY');
    const created = await fetch(`https://video.bunnycdn.com/library/${library}/videos`, { method: 'POST', headers: { AccessKey: apiKey, 'Content-Type': 'application/json' }, body: JSON.stringify({ title }) });
    if (!created.ok) throw new Error(`Bunny Stream create failed (${created.status})`);
    const video = await created.json() as { guid: string };
    const upload = await fetch(`https://video.bunnycdn.com/library/${library}/videos/${video.guid}`, { method: 'PUT', headers: { AccessKey: apiKey, 'Content-Type': 'application/octet-stream' }, body: file.buffer as any });
    if (!upload.ok) throw new Error(`Bunny Stream upload failed (${upload.status})`);
    return { url: `https://iframe.mediadelivery.net/embed/${library}/${video.guid}`, storageKey: video.guid };
  }

  async deleteResource(resourceId: string) {
    const resource = await Resource.findByIdAndUpdate(resourceId, { deletedAt: new Date() }, { new: true });
    if (!resource) throw new NotFoundError('Resource not found');
    logger.info('Resource soft-deleted', { resourceId });
  }

  async uploadFile(resourceId: string, file: UploadedFile) {
    const resource = await Resource.findById(resourceId);
    if (!resource) throw new NotFoundError('Resource not found');

    const uploaded = file.mimeType.startsWith('video/') && process.env.STORAGE_PROVIDER === 'bunny' ? await this.uploadBunnyStream(file, resource.title) : await storageProvider.upload(file, `resources/${resourceId}`);
    resource.fileUrl = uploaded.url;
    resource.storageKey = uploaded.storageKey;
    resource.fileSource = 'upload';
    resource.storageProvider = file.mimeType.startsWith('video/') && process.env.STORAGE_PROVIDER === 'bunny' ? 'bunny-stream' : (process.env.STORAGE_PROVIDER || 'local');
    resource.fileSize = file.buffer.length;
    await resource.save();

    logger.info('Resource file uploaded', { resourceId, url: resource.fileUrl });
<<<<<<< HEAD
=======
    return toAdminResource(resource);
  }

  async uploadThumbnail(resourceId: string, file: UploadedFile) {
    const resource = await Resource.findById(resourceId);
    if (!resource) throw new NotFoundError('Resource not found');
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.mimeType)) {
      throw new AppError(400, 'Thumbnail must be a JPG, PNG or WebP image');
    }

    const previousKey = resource.thumbnailStorageKey;
    const uploaded = await storageProvider.upload(file, `resource-thumbnails/${resourceId}`);
    const selectedProvider = (process.env.STORAGE_PROVIDER || 'local').toLowerCase();
    let publicUrl = uploaded.url;
    if (selectedProvider === 'bunny') {
      const cdnHost = (process.env.BUNNY_CDN_HOSTNAME || '').replace(/^https?:\/\//, '').replace(/\/$/, '');
      if (!cdnHost) {
        await storageProvider.delete(uploaded.storageKey).catch(() => undefined);
        throw new AppError(500, 'Set BUNNY_CDN_HOSTNAME to publish resource thumbnail images');
      }
      publicUrl = `https://${cdnHost}/${uploaded.storageKey.split('/').map(encodeURIComponent).join('/')}`;
    }

    resource.thumbnailUrl = publicUrl;
    resource.thumbnailStorageKey = uploaded.storageKey;
    resource.thumbnailStorageProvider = selectedProvider;
    await resource.save();

    if (previousKey && previousKey !== uploaded.storageKey) {
      await storageProvider.delete(previousKey).catch((error) => logger.warn('Previous resource thumbnail cleanup failed', { resourceId, error }));
    }
    logger.info('Resource thumbnail uploaded', { resourceId, provider: selectedProvider });
>>>>>>> main
    return toAdminResource(resource);
  }
}

export const adminResourcesService = new AdminResourcesService();
