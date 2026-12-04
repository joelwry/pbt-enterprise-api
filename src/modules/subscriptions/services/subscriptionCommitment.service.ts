import { Subscription, SubscriptionDocument } from '@/modules/subscriptions/schemas/Subscription.schema';
import { AppError } from '@/core/errors/AppError';

export type BackendTier = 'pathway' | 'plus' | 'mentorship';
export type BillingCycle = 'monthly' | 'annual';

export function minimumTermMonths(tier: BackendTier, cycle: BillingCycle): number {
  if (cycle === 'annual') return 12;
  if (tier === 'plus') return 6;
  if (tier === 'mentorship') return 12;
  return 3;
}

export function commitmentDate(start: Date, months: number): Date {
  const result = new Date(start);
  result.setMonth(result.getMonth() + months);
  return result;
}

export async function getOrCreateCommitmentFields(
  tier: BackendTier,
  cycle: BillingCycle,
  start: Date = new Date()
): Promise<{ minimumTermMonths: number; commitmentEndDate: Date }> {
  const months = minimumTermMonths(tier, cycle);
  return { minimumTermMonths: months, commitmentEndDate: commitmentDate(start, months) };
}

export async function cancelAtCommitmentBoundary(userId: string): Promise<SubscriptionDocument> {
  const subscription = await Subscription.findOne({ userId, status: 'active', endDate: { $gt: new Date() } }).sort({ startDate: -1 });
  if (!subscription) throw new AppError(404, 'No active subscription found', ['ERR_4010']);

  if (subscription.commitmentEndDate && subscription.commitmentEndDate > new Date()) {
    const unlockDate = subscription.commitmentEndDate.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
    throw new AppError(409, `Your minimum contract is still active. Cancellation is available from ${unlockDate}.`, ['CONTRACT_MINIMUM_TERM']);
  }

  subscription.autoRenew = false;
  subscription.cancelledAt = new Date();
  return subscription.save();
}
