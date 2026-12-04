import { Request, Response } from 'express';
import { subscriptionService } from '@/modules/subscriptions/services/subscription.service';
import { cancelAtCommitmentBoundary } from '@/modules/subscriptions/services/subscriptionCommitment.service';
import { generateReceiptPdf } from '@/modules/subscriptions/services/receipt.service';
import { SubscriptionDocument } from '@/modules/subscriptions/schemas/Subscription.schema';
import { enhancedEntitlementsService } from '@/modules/entitlements/services/entitlements.service.enhanced';
import { authRepository } from '@/modules/auth/repositories/auth.repository';
import { ResponseHandler } from '@/core/response/ResponseHandler';
import { asyncHandler } from '@/core/middleware/asyncHandler';
import { auditService } from '@/modules/audit/services/audit.service';
import { PaginationHelper } from '@/core/pagination/PaginationHelper';

function toSubscriptionDto(subscription: SubscriptionDocument) {
  return { ...subscription.toObject(), cancelled: Boolean(subscription.cancelledAt) };
}

export class SubscriptionController {
  getCurrentSubscription = asyncHandler(async (req: Request, res: Response) => {
    const userId = (req as any).user?.userId;
    const subscription = await subscriptionService.getCurrentSubscription(userId);
    if (!subscription) { ResponseHandler.ok(res, 'No active subscription', null); return; }
    ResponseHandler.ok(res, 'Subscription retrieved successfully', toSubscriptionDto(subscription));
  });

  getInvoices = asyncHandler(async (req: Request, res: Response) => {
    const userId = (req as any).user?.userId;
    const { page, limit } = PaginationHelper.parse({ page: req.query.page as string, limit: req.query.limit as string });
    const { items, totalItems } = await subscriptionService.getBillingHistory(userId, page, limit);
    const invoices = items.map((sub) => ({ id: sub._id.toString(), invoiceNumber: `INV-${sub.createdAt.getFullYear()}-${sub._id.toString().slice(-6).toUpperCase()}`, dateLabel: sub.createdAt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }), amountLabel: `£${sub.amount.toFixed(2)}`, status: 'Paid' as const }));
    ResponseHandler.paginated(res, 200, 'Billing history retrieved successfully', invoices, PaginationHelper.createMeta(page, limit, totalItems));
  });

  downloadReceipt = asyncHandler(async (req: Request, res: Response) => {
    const userId = (req as any).user?.userId;
    const [subscription, user] = await Promise.all([subscriptionService.getOwnedBillingRecord(userId, req.params.invoiceId), authRepository.findById(userId)]);
    if (!subscription || !user) { ResponseHandler.notFound(res, 'Receipt not found'); return; }
    const pdf = await generateReceiptPdf(subscription, user);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="PBT-Receipt-${subscription._id.toString().slice(-6).toUpperCase()}.pdf"`);
    res.send(pdf);
  });

  getAvailablePlans = asyncHandler(async (_req: Request, res: Response) => {
    const hierarchy = subscriptionService.getTierHierarchy();
    const plans = await Promise.all(Object.entries(hierarchy).map(async ([tier, data]) => ({ tier, name: data.name, price: { monthly: await subscriptionService.getPriceForTier(tier as any, 'monthly'), annual: await subscriptionService.getPriceForTier(tier as any, 'annual') }, features: data.features })));
    ResponseHandler.ok(res, 'Plans retrieved successfully', plans);
  });

  upgradeSubscription = asyncHandler(async (req: Request, res: Response) => {
    const userId = (req as any).user?.userId;
    const updated = await subscriptionService.upgradeSubscription(userId, req.body.newTier);
    await auditService.logSubscriptionEvent(userId, 'SUBSCRIPTION_UPGRADED', updated._id.toString(), { newTier: req.body.newTier, previousTier: updated.tier }, req.ip || '', req.get('user-agent') || '', (req as any).correlationId);
    ResponseHandler.created(res, 'Subscription upgraded successfully', updated);
  });

  downgradeSubscription = asyncHandler(async (req: Request, res: Response) => {
    const userId = (req as any).user?.userId;
    const updated = await subscriptionService.downgradeSubscription(userId, req.body.newTier);
    await auditService.logSubscriptionEvent(userId, 'SUBSCRIPTION_DOWNGRADED', updated._id.toString(), { newTier: req.body.newTier, previousTier: updated.tier }, req.ip || '', req.get('user-agent') || '', (req as any).correlationId);
    ResponseHandler.ok(res, 'Subscription downgraded successfully', updated);
  });

  cancelSubscription = asyncHandler(async (req: Request, res: Response) => {
    const userId = (req as any).user?.userId;
    const subscription = await cancelAtCommitmentBoundary(userId);
    await auditService.logSubscriptionEvent(userId, 'SUBSCRIPTION_CANCELLED', subscription._id.toString(), { tier: subscription.tier }, req.ip || '', req.get('user-agent') || '', (req as any).correlationId);
    ResponseHandler.ok(res, 'Subscription cancellation scheduled', { cancelled: Boolean(subscription.cancelledAt) });
  });

  compareFeatures = asyncHandler(async (req: Request, res: Response) => {
    const tiers = (typeof req.query.tiers === 'string' ? req.query.tiers.split(',') : req.query.tiers) as ('pathway' | 'plus' | 'mentorship')[];
    ResponseHandler.ok(res, 'Features compared successfully', enhancedEntitlementsService.compareFeatures(tiers));
  });

  getUpgradeSuggestions = asyncHandler(async (req: Request, res: Response) => {
    ResponseHandler.ok(res, 'Upgrade suggestions retrieved successfully', await enhancedEntitlementsService.getUpgradeSuggestions((req as any).user?.userId));
  });
}

export const subscriptionController = new SubscriptionController();
