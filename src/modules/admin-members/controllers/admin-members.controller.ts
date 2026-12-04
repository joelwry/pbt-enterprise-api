import { Request, Response } from 'express';
import { adminMembersService, type AdminActor } from '@/modules/admin-members/services/admin-members.service';
import { reactivateMember } from '@/modules/admin-members/services/reactivate-member.service';
import { ResponseHandler } from '@/core/response/ResponseHandler';
import { PaginationHelper } from '@/core/pagination/PaginationHelper';

type FrontendTier = 'Pathway' | 'Plus' | 'Mentorship';
function actorOf(req: Request): AdminActor { return { adminId: req.user!.userId, ipAddress: req.ip ?? 'unknown', userAgent: req.get('user-agent') ?? 'unknown' }; }

export class AdminMembersController {
  async getStats(_req: Request, res: Response) { ResponseHandler.ok(res, 'Member stats retrieved successfully', await adminMembersService.getStats()); }
  async listMembers(req: Request, res: Response) { const { page, limit } = PaginationHelper.parse({ page: req.query.page as string, limit: req.query.limit as string }); const tier = (req.query.tier as FrontendTier | 'All') || 'All'; const search = typeof req.query.search === 'string' ? req.query.search : undefined; const { items, totalItems } = await adminMembersService.listMembers({ tier, search, page, limit }); ResponseHandler.paginated(res, 200, 'Members retrieved successfully', items, PaginationHelper.createMeta(page, limit, totalItems)); }
  async getMemberById(req: Request, res: Response) { ResponseHandler.ok(res, 'Member retrieved successfully', await adminMembersService.getMemberById(req.params.memberId)); }
  async getMemberBilling(req: Request, res: Response) { const { page, limit } = PaginationHelper.parse({ page: req.query.page as string, limit: req.query.limit as string }); const { items, totalItems } = await adminMembersService.getMemberBilling(req.params.memberId, page, limit); ResponseHandler.paginated(res, 200, 'Billing history retrieved successfully', items, PaginationHelper.createMeta(page, limit, totalItems)); }
  async getMemberLearningProgress(req: Request, res: Response) { ResponseHandler.ok(res, 'Learning progress retrieved successfully', await adminMembersService.getMemberLearningProgress(req.params.memberId)); }
  async createMember(req: Request, res: Response) { const { fullName, email, tier } = req.body as { fullName: string; email: string; tier: FrontendTier }; ResponseHandler.created(res, 'Member created successfully', await adminMembersService.createMember({ fullName, email, tier })); }
  async updateMember(req: Request, res: Response) { const { fullName, phone, location, assignedLeaderId } = req.body as { fullName?: string; phone?: string; location?: string; assignedLeaderId?: string | null }; ResponseHandler.ok(res, 'Member updated successfully', await adminMembersService.updateMember(req.params.memberId, { fullName, phone, location, assignedLeaderId })); }
  async changeTier(req: Request, res: Response) { const { tier } = req.body as { tier: FrontendTier }; ResponseHandler.ok(res, 'Membership tier updated successfully', await adminMembersService.changeTier(req.params.memberId, tier)); }
  async setPaused(req: Request, res: Response) { const { paused } = req.body as { paused: boolean }; const member = await adminMembersService.setPaused(req.params.memberId, paused); ResponseHandler.ok(res, paused ? 'Membership paused' : 'Membership resumed', member); }
  async deactivateAccount(req: Request, res: Response) { await adminMembersService.setPaused(req.params.memberId, true); ResponseHandler.ok(res, 'Account deactivated', { deactivated: true }); }
  async reactivateAccount(req: Request, res: Response) { const member = await reactivateMember(req.params.memberId); ResponseHandler.ok(res, 'Member account reactivated', member); }
  async resendWelcomeEmail(req: Request, res: Response) { const result = await adminMembersService.resendWelcomeEmail(req.params.memberId, actorOf(req)); ResponseHandler.ok(res, result.sent ? 'Invitation email sent' : 'Invitation email could not be sent', result); }
  async createSetupLink(req: Request, res: Response) { const result = await adminMembersService.createSetupLink(req.params.memberId, actorOf(req)); ResponseHandler.ok(res, 'Setup link created', result); }
  async deleteMember(req: Request, res: Response) { ResponseHandler.ok(res, 'Member deleted', await adminMembersService.deleteMember(req.params.memberId)); }
}
export const adminMembersController = new AdminMembersController();
