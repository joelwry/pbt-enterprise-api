import { Request, Response } from 'express';
import { adminResourcesService } from '@/modules/admin-resources/services/admin-resources.service';
import { ResponseHandler } from '@/core/response/ResponseHandler';
import { AppError } from '@/core/errors/AppError';
import fs from 'fs';
import path from 'path';
import { Resource } from '@/modules/resources/schemas/Resource.schema';

function mimeTypeForResource(fileType: string): string {
  const types: Record<string, string> = {
    PDF: 'application/pdf',
    MP4: 'video/mp4',
    DOCX: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    XLSX: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    ZIP: 'application/zip',
  };
  return types[fileType] || 'application/octet-stream';
}

export class AdminResourcesController {
  async listResources(req: Request, res: Response): Promise<void> {
    const page = Math.max(1, parseInt(String(req.query.page ?? '1'), 10) || 1);
    const limit = Math.max(1, parseInt(String(req.query.limit ?? '10'), 10) || 10);
    const category = (req.query.category as string) ?? 'All';
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;

    const { items, totalItems } = await adminResourcesService.listResources({ category: category as any, search, page, limit });
    const totalPages = Math.max(1, Math.ceil(totalItems / limit));

    ResponseHandler.paginated(res, 200, 'Resources retrieved', items, {
      page,
      limit,
      totalItems,
      totalPages,
      hasNextPage: page < totalPages,
      hasPreviousPage: page > 1,
    });
  }

  async getStats(req: Request, res: Response): Promise<void> {
    const stats = await adminResourcesService.getStats();
    ResponseHandler.ok(res, 'Resource stats retrieved', stats);
  }

  async getResourceById(req: Request, res: Response): Promise<void> {
    const resource = await adminResourcesService.getResourceById(req.params.resourceId);
    ResponseHandler.ok(res, 'Resource retrieved', resource);
  }

  async createResource(req: Request, res: Response): Promise<void> {
    if (!req.user) {
      ResponseHandler.unauthorized(res);
      return;
    }
    const resource = await adminResourcesService.createResource(req.user.userId, req.body);
    ResponseHandler.created(res, 'Resource created', resource);
  }

  async updateResource(req: Request, res: Response): Promise<void> {
    const resource = await adminResourcesService.updateResource(req.params.resourceId, req.body);
    ResponseHandler.ok(res, 'Resource updated', resource);
  }

  async deleteResource(req: Request, res: Response): Promise<void> {
    await adminResourcesService.deleteResource(req.params.resourceId);
    ResponseHandler.ok(res, 'Resource deleted', {});
  }

  async previewFile(req: Request, res: Response): Promise<void> {
    const resource = await Resource.findById(req.params.resourceId);
    if (!resource || !resource.fileUrl) { ResponseHandler.notFound(res, 'Resource file not found'); return; }
    // This endpoint is behind the admin auth/section middleware. Permit the
    // trusted frontend origin to embed the returned document for preview.
    res.removeHeader('X-Frame-Options');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    if (resource.fileSource === 'external' || resource.storageProvider === 'bunny-stream') { res.redirect(302, resource.fileUrl); return; }
    if (resource.storageProvider === 'bunny' && resource.storageKey) {
      const zone = process.env.BUNNY_STORAGE_ZONE || ''; const key = process.env.BUNNY_STORAGE_API_KEY || ''; const host = process.env.BUNNY_STORAGE_HOST || 'storage.bunnycdn.com';
      const upstream = await fetch(`https://${host}/${encodeURIComponent(zone)}/${resource.storageKey.split('/').map(encodeURIComponent).join('/')}`, { headers: { AccessKey: key } });
      if (!upstream.ok || !upstream.body) throw new AppError(404, 'Bunny resource unavailable');
      res.setHeader('Content-Type', mimeTypeForResource(resource.fileType));
      const reader = upstream.body.getReader(); while (true) { const {done,value}=await reader.read(); if(done) break; res.write(Buffer.from(value)); } res.end(); return;
    }
    const key = resource.storageKey || resource.fileUrl.replace(/^.*\/uploads\//, '');
    const filePath = path.resolve(process.cwd(), 'uploads', key);
    if (!filePath.startsWith(path.resolve(process.cwd(), 'uploads', 'resources') + path.sep) || !fs.existsSync(filePath)) throw new AppError(404, 'File unavailable');
    res.setHeader('Content-Type', mimeTypeForResource(resource.fileType));
    res.setHeader('Content-Disposition', `inline; filename="${path.basename(filePath)}"`); fs.createReadStream(filePath).pipe(res);
  }

  async uploadFile(req: Request, res: Response): Promise<void> {
    const file = (req as any).file as Express.Multer.File | undefined;
    if (!file) {
      throw new AppError(400, 'No file provided');
    }

    const resource = await adminResourcesService.uploadFile(req.params.resourceId, {
      buffer: file.buffer,
      originalName: file.originalname,
      mimeType: file.mimetype,
    });

    ResponseHandler.ok(res, 'File uploaded', resource);
  }

  async uploadThumbnail(req: Request, res: Response): Promise<void> {
    const file = (req as any).file as Express.Multer.File | undefined;
    if (!file) throw new AppError(400, 'No image provided');
    const resource = await adminResourcesService.uploadThumbnail(req.params.resourceId, {
      buffer: file.buffer,
      originalName: file.originalname,
      mimeType: file.mimetype,
    });
    ResponseHandler.ok(res, 'Resource thumbnail uploaded', resource);
  }
}

export const adminResourcesController = new AdminResourcesController();
