import { Request, Response } from 'express';
import { Resource } from '@/modules/resources/schemas/Resource.schema';
import { resourcesService } from '@/modules/resources/services/resources.service';
import { ResponseHandler } from '@/core/response/ResponseHandler';
import { PaginationHelper } from '@/core/pagination/PaginationHelper';
import fs from 'fs';
import path from 'path';
import { AppError } from '@/core/errors/AppError';
import crypto from 'crypto';
import { config } from '@/config/environment';

function mimeTypeForResource(fileType: string): string {
  const types: Record<string, string> = {
    PDF: 'application/pdf', MP4: 'video/mp4',
    DOCX: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    XLSX: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ZIP: 'application/zip',
  };
  return types[fileType] || 'application/octet-stream';
}

export class ResourcesController {
  /**
   * Get all resources with pagination
   * GET /api/v1/resources
   */
  async getResources(req: Request, res: Response): Promise<void> {
    if (!req.user) {
      ResponseHandler.unauthorized(res);
      return;
    }

    const { page = 1, limit = 20, type, search } = req.query;
    const query = PaginationHelper.parse({
      page: typeof page === 'string' ? page : '1',
      limit: typeof limit === 'string' ? limit : '20',
      search: typeof search === 'string' ? search : '',
    });

    const allowedTiers = await resourcesService.allowedTiersFor(req.user.userId);
    const filter: any = { isActive: true, isDraft: false, requiredTier: { $in: allowedTiers } };

    if (type && typeof type === 'string' && type !== 'All') filter.type = type;

    if (search) {
      filter.$or = [
        { title: { $regex: search, $options: 'i' } },
        { description: { $regex: search, $options: 'i' } },
        { tags: { $in: [new RegExp(search as string, 'i')] } },
      ];
    }

    const [resources, total] = await Promise.all([
      Resource.find(filter).skip(query.skip).limit(query.limit).sort({ releasedAt: -1 }),
      Resource.countDocuments(filter),
    ]);

    const pagination = PaginationHelper.createMeta(query.page, query.limit, total);
    const safe = resources.map((r: any) => { const obj = r.toObject(); obj.fileUrl = `/api/v1/resources/${r._id}/view`; obj.streamVideo = r.storageProvider === 'bunny-stream'; delete obj.storageKey; delete obj.storageProvider; delete obj.fileSource; return obj; });
    ResponseHandler.paginated(res, 200, 'Resources retrieved', safe, pagination);
  }

  /**
   * The single featured "Toolkit" banner shown above the resource grid.
   * GET /api/v1/resources/featured
   */
  async getFeatured(req: Request, res: Response): Promise<void> {
    if (!req.user) {
      ResponseHandler.unauthorized(res);
      return;
    }

    const allowedTiers = await resourcesService.allowedTiersFor(req.user.userId);
    const resource = await resourcesService.getFeatured(allowedTiers);

    if (!resource) {
      ResponseHandler.notFound(res, 'No featured resource available');
      return;
    }

    const safe: any = resource.toObject(); safe.fileUrl = `/api/v1/resources/${resource._id}/view`; safe.streamVideo = resource.storageProvider === 'bunny-stream'; delete safe.storageKey; delete safe.storageProvider; delete safe.fileSource;
    ResponseHandler.ok(res, 'Featured resource retrieved', safe);
  }

  /**
   * Get resource types (the fixed category taxonomy)
   * GET /api/v1/resources/types/list
   */
  async getTypes(req: Request, res: Response): Promise<void> {
    const types = await Resource.distinct('type', { isActive: true, isDraft: false });
    ResponseHandler.ok(res, 'Types retrieved', types);
  }

  /**
   * Get popular resources
   * GET /api/v1/resources/popular/top
   */
  async getPopularResources(req: Request, res: Response): Promise<void> {
    if (!req.user) {
      ResponseHandler.unauthorized(res);
      return;
    }

    const { limit = 10 } = req.query;
    const allowedTiers = await resourcesService.allowedTiersFor(req.user.userId);

    const resources = await Resource.find({ isActive: true, isDraft: false, requiredTier: { $in: allowedTiers } })
      .sort({ downloads: -1 })
      .limit(Number(limit));

    const safe = resources.map((r: any) => { const obj = r.toObject(); obj.fileUrl = `/api/v1/resources/${r._id}/view`; obj.streamVideo = r.storageProvider === 'bunny-stream'; delete obj.storageKey; delete obj.storageProvider; delete obj.fileSource; return obj; });
    ResponseHandler.ok(res, 'Popular resources retrieved', safe);
  }

  /**
   * Get resource by ID — a pure read, no side effects (see trackDownload for the download counter).
   * GET /api/v1/resources/:resourceId
   */
  async getResourceById(req: Request, res: Response): Promise<void> {
    if (!req.user) {
      ResponseHandler.unauthorized(res);
      return;
    }

    const { resourceId } = req.params;
    const resource = await Resource.findById(resourceId).populate('createdBy', 'fullName email');

    if (!resource || resource.isDraft || !resource.isActive) {
      ResponseHandler.notFound(res, 'Resource not found');
      return;
    }

    await resourcesService.assertCanAccess(req.user.userId, resource);
    const safe: any = resource.toObject(); safe.fileUrl = `/api/v1/resources/${resourceId}/view`; safe.streamVideo = resource.storageProvider === 'bunny-stream'; delete safe.storageKey; delete safe.storageProvider; delete safe.fileSource;
    ResponseHandler.ok(res, 'Resource retrieved', safe);
  }

  /**
   * Records a download and hands back the file URL to redirect to.
   * POST /api/v1/resources/:resourceId/download
   */
  async downloadResource(req: Request, res: Response): Promise<void> {
    if (!req.user) {
      ResponseHandler.unauthorized(res);
      return;
    }

    const { resourceId } = req.params;
    const fileUrl = await resourcesService.trackDownload(req.user.userId, resourceId);
    ResponseHandler.ok(res, 'Download recorded', { fileUrl });
  }

  async createAccessUrl(req: Request, res: Response): Promise<void> {
    if (!req.user) { ResponseHandler.unauthorized(res); return; }
    const resource = await Resource.findById(req.params.resourceId);
    if (!resource || resource.isDraft || !resource.isActive) { ResponseHandler.notFound(res, 'Resource not found'); return; }
    await resourcesService.assertCanAccess(req.user.userId, resource);
    const expires = Math.floor(Date.now() / 1000) + 300;
    const payload = `${resource._id}.${req.user.userId}.${expires}`;
    const signature = crypto.createHmac('sha256', config.JWT_SECRET).update(payload).digest('hex');
    if (resource.storageProvider === 'bunny-stream') {
      const library = process.env.BUNNY_STREAM_LIBRARY_ID || ''; const tokenKey = process.env.BUNNY_STREAM_TOKEN_AUTH_KEY || '';
      if (!library || !tokenKey || !resource.storageKey) throw new AppError(503, 'Secure Bunny Stream playback requires BUNNY_STREAM_LIBRARY_ID and BUNNY_STREAM_TOKEN_AUTH_KEY. Enable Embed View Token Authentication in Bunny Stream Security settings.');
      const videoExpires = Math.floor(Date.now()/1000) + 4 * 60 * 60;
      const videoToken = crypto.createHash('sha256').update(`${tokenKey}${resource.storageKey}${videoExpires}`).digest('hex');
      ResponseHandler.ok(res, 'Temporary secure video access created', { fileUrl: `https://iframe.mediadelivery.net/embed/${library}/${resource.storageKey}?token=${videoToken}&expires=${videoExpires}`, fileType: resource.fileType, source: resource.fileSource });
      return;
    }
    ResponseHandler.ok(res, 'Temporary resource access created', { fileUrl: `/api/v1/resources/${resource._id}/file?access=${expires}.${req.user.userId}.${signature}${req.query.download === '1' ? '&download=1' : ''}`, fileType: resource.fileType, source: resource.fileSource });
  }

  /** Authenticated, entitlement-checked resource delivery. Local resource files are no longer public static assets. */
  async viewResource(req: Request, res: Response): Promise<void> {
    const resource = await Resource.findById(req.params.resourceId);
    if (!resource || resource.isDraft || !resource.isActive) { ResponseHandler.notFound(res, 'Resource not found'); return; }
    const parts = typeof req.query.access === 'string' ? req.query.access.split('.') : [];
    let uid = req.user?.userId;
    if (!uid && parts.length === 3) {
      const [expText, tokenUser, sig] = parts; const exp = Number(expText);
      const payload = `${resource._id}.${tokenUser}.${exp}`;
      const expected = crypto.createHmac('sha256', config.JWT_SECRET).update(payload).digest('hex');
      if (!Number.isFinite(exp) || exp < Math.floor(Date.now()/1000) || sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) { ResponseHandler.unauthorized(res); return; }
      uid = tokenUser;
    }
    if (!uid) { ResponseHandler.unauthorized(res); return; }
    await resourcesService.assertCanAccess(uid, resource);
    // Helmet's default SAMEORIGIN frameguard blocks a protected PDF served by
    // the API origin from being previewed inside the separate Next.js origin.
    // Remove it only after the signed-link/JWT and membership checks have passed.
    res.removeHeader('X-Frame-Options');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    if (!resource.fileUrl) throw new AppError(404, 'No file is attached to this resource');
    if (resource.fileSource === 'external') { res.redirect(302, resource.fileUrl); return; }
    if (resource.storageProvider === 'bunny' && resource.storageKey) {
      const zone = process.env.BUNNY_STORAGE_ZONE || ''; const key = process.env.BUNNY_STORAGE_API_KEY || '';
      const host = process.env.BUNNY_STORAGE_HOST || 'storage.bunnycdn.com';
      if (!zone || !key) throw new AppError(503, 'Private Bunny file delivery is not configured');
      const upstream = await fetch(`https://${host}/${encodeURIComponent(zone)}/${resource.storageKey.split('/').map(encodeURIComponent).join('/')}`, { headers: { AccessKey: key } });
      if (!upstream.ok || !upstream.body) throw new AppError(404, 'Resource file is unavailable');
      res.setHeader('Content-Type', mimeTypeForResource(resource.fileType));
      res.setHeader('Content-Disposition', `${req.query.download === '1' ? 'attachment' : 'inline'}; filename="${resource.title.replace(/["\r\n]/g, '')}"`);
      const reader = upstream.body.getReader();
      while (true) { const { done, value } = await reader.read(); if (done) break; res.write(Buffer.from(value)); }
      res.end(); return;
    }
    if (/^https?:\/\//i.test(resource.fileUrl) && !resource.fileUrl.includes('/uploads/resources/')) { res.redirect(302, resource.fileUrl); return; }
    const storageKey = resource.storageKey || resource.fileUrl.replace(/^.*\/uploads\//, '');
    const safePath = path.resolve(process.cwd(), 'uploads', storageKey);
    if (!safePath.startsWith(path.resolve(process.cwd(), 'uploads', 'resources') + path.sep)) throw new AppError(403, 'Invalid resource storage path');
    if (!fs.existsSync(safePath)) throw new AppError(404, 'Resource file is unavailable');
    res.setHeader('Content-Type', mimeTypeForResource(resource.fileType));
    res.setHeader('Content-Disposition', `${req.query.download === '1' ? 'attachment' : 'inline'}; filename="${path.basename(safePath).replace(/"/g, '')}"`);
    fs.createReadStream(safePath).pipe(res);
  }
}

export const resourcesController = new ResourcesController();
