import crypto from 'crypto';
import { User, IUser } from '@/modules/users/schemas/User.schema';
import { Subscription, SubscriptionDocument } from '@/modules/subscriptions/schemas/Subscription.schema';
import { UserProgress } from '@/modules/progress/schemas/UserProgress.schema';
import { Activity } from '@/modules/activity/schemas/Activity.schema';
import { Leader } from '@/modules/leaders/schemas/Leader.schema';
import { authRepository, PASSWORD_RESET_TTL_MS } from '@/modules/auth/repositories/auth.repository';
import { auditService } from '@/modules/audit/services/audit.service';
import { subscriptionService, isEntitled, mostRecentSubscriptionsFor } from '@/modules/subscriptions/services/subscription.service';
import { EmailService } from '@/core/email/EmailService';
import { ConflictError, NotFoundError, ValidationError } from '@/core/errors/AppError';
import logger from '@/core/logger/logger';

type FrontendTier = 'Pathway' | 'Plus' | 'Mentorship';
type BackendTier = 'pathway' | 'plus' | 'mentorship';

const CONTRACT_LABEL: Record<FrontendTier, string> = {
<<<<<<< HEAD
  Pathway: 'Minimum 4-month contract',
  Plus: '6-mo contract',
  Mentorship: '12-mo renewable',
=======
  Pathway: 'Minimum 6-month contract',
  Plus: 'Minimum 6-month contract',
  Mentorship: 'Minimum 12-month contract',
>>>>>>> main
};

function toFrontendTier(tier: BackendTier): FrontendTier {
  return (tier.charAt(0).toUpperCase() + tier.slice(1)) as FrontendTier;
}

function toBackendTier(tier: FrontendTier): BackendTier {
  return tier.toLowerCase() as BackendTier;
}

function initialsOf(fullName: string): string {
  return fullName
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join('');
}

function joinedLabelOf(date: Date): string {
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

/**
 * A member with no subscription record at all is a real, permanent Pathway
 * (Pathway never gets one -- see createMember). A member whose most recent
 * subscription has lapsed (expired/cancelled and past its endDate) is NOT
 * "Pathway" just because they're not currently entitled -- that erased their
 * real Plus/Masterplan history and showed them as fully "Active" (both
 * flagged by QA). Their last real tier is shown, with status reflecting the
 * lapse -- "Payment Failed" is the closest existing bucket to "not currently
 * paying," reusing the type instead of inventing a 4th status value.
 *
 * Exported so admin-dashboard's "Recently Joined" widget can apply this
 * exact same real logic instead of re-deriving tier/status a second,
 * inconsistent way. isEntitled and mostRecentSubscriptionsFor now live in
 * subscription.service.ts (re-exported via the import above) -- moved
 * there so subscription.service.ts's own admin stats (failed-payments
 * count) could reuse them too without a circular import back to this file.
 */
export function resolveTierAndStatus(user: IUser, mostRecentSub: SubscriptionDocument | null): { tier: FrontendTier; status: 'Active' | 'Payment Failed' | 'Paused' } {
  const tier: FrontendTier = mostRecentSub ? toFrontendTier(mostRecentSub.tier) : 'Pathway';
  if (!user.isActive) return { tier, status: 'Paused' };
  if (mostRecentSub && !isEntitled(mostRecentSub)) return { tier, status: 'Payment Failed' };
  return { tier, status: 'Active' };
}

/**
 * A member whose account is still waiting on its first password: they never
 * completed the emailed set-up link (emailVerified is flipped by that step --
 * see authRepository.completePasswordSetup) and have never signed in. Only
 * these accounts can be sent / handed an invitation from the admin portal.
 */
export function isSetupPending(user: IUser): boolean {
  return !user.emailVerified && !user.lastLoginAt;
}

/** Who is performing an admin action -- recorded in the audit trail. */
export interface AdminActor {
  adminId: string;
  ipAddress: string;
  userAgent: string;
}

interface ListParams {
  tier: FrontendTier | 'All';
  search?: string;
  page: number;
  limit: number;
}

export class AdminMembersService {
  /**
   * Real tally over the actual User/Subscription collections -- no fabricated
   * numbers. "Failed Payments" counts members whose most recent subscription
   * has lapsed (expired/cancelled, past its endDate) while their account is
   * still active -- the same real signal the member list's "Payment Failed"
   * status now uses, rather than a hardcoded 0 that never moved regardless
   * of real lapsed accounts in the DB.
   */
  async getStats() {
    const now = new Date();
    const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const monthAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

    const [totalMembers, newMembersThisWeek, newMembersLastMonth, pausedAccounts, lapsedUserIds] = await Promise.all([
      User.countDocuments({ role: 'member' }),
      User.countDocuments({ role: 'member', createdAt: { $gte: weekAgo } }),
      User.countDocuments({ role: 'member', createdAt: { $gte: monthAgo } }),
      User.countDocuments({ role: 'member', isActive: false }),
      this.lapsedActiveMemberIds(),
    ]);

    return {
      totalMembers,
      totalMembersDeltaLabel: `${newMembersLastMonth} this month`,
      newMembersThisWeek,
      failedPayments: lapsedUserIds.length,
      pausedAccounts,
    };
  }

  /** Member userIds whose most recent subscription has lapsed but whose account is still active (isActive: true). */
  private async lapsedActiveMemberIds(): Promise<string[]> {
    const activeUsers = await User.find({ role: 'member', isActive: true }).select('_id');
    const recentSubs = await mostRecentSubscriptionsFor(activeUsers.map((u) => u._id));
    return activeUsers.filter((u) => { const sub = recentSubs.get(u._id.toString()); return sub && !isEntitled(sub); }).map((u) => u._id.toString());
  }

  private async currentTierAndContract(userId: string): Promise<{ tier: FrontendTier; subscription: SubscriptionDocument | null }> {
    const recentSubs = await mostRecentSubscriptionsFor([userId]);
    const subscription = recentSubs.get(userId) ?? null;
    const tier = subscription ? toFrontendTier(subscription.tier) : 'Pathway';
    return { tier, subscription };
  }

  async listMembers({ tier, search, page, limit }: ListParams) {
    const filter: Record<string, unknown> = { role: 'member' };
    const q = search?.trim();
    if (q) {
      filter.$or = [
        { fullName: { $regex: q, $options: 'i' } },
        { email: { $regex: q, $options: 'i' } },
      ];
    }

    // Client ID search is a raw ObjectId match on _id (the app uses userId as
    // clientId everywhere) -- only attempt it when the query looks like one,
    // otherwise Mongoose throws a cast error on a partial/invalid id.
    if (q && /^[a-f0-9]{6,24}$/i.test(q)) {
      filter.$or = [...((filter.$or as unknown[]) ?? []), { _id: { $regex: `^${q}`, $options: 'i' } }];
    }

    const [allMatching, totalUsers] = await Promise.all([
      User.find(filter).sort({ createdAt: -1 }),
      User.countDocuments(filter),
    ]);

    const mostRecentSubs = await mostRecentSubscriptionsFor(allMatching.map((u) => u._id));

    const withTier = allMatching.map((user) => {
      const sub = mostRecentSubs.get(user._id.toString()) ?? null;
      const { tier: memberTier, status } = resolveTierAndStatus(user, sub);
      return { user, tier: memberTier, status };
    });

    const filtered = tier === 'All' ? withTier : withTier.filter((m) => m.tier === tier);
    const totalItems = filtered.length;
    const start = (page - 1) * limit;
    const pageItems = filtered.slice(start, start + limit);

    const items = pageItems.map(({ user, tier: memberTier, status }) => ({
      id: user._id.toString(),
      clientId: user._id.toString(),
      fullName: user.fullName,
      initials: initialsOf(user.fullName),
      email: user.email,
      tier: memberTier,
      joinedLabel: joinedLabelOf(user.createdAt),
      status,
      contractLabel: CONTRACT_LABEL[memberTier],
      setupPending: isSetupPending(user),
    }));

    return { items, totalItems, totalUsersScanned: totalUsers };
  }

  async getMemberById(id: string) {
    const user = await User.findOne({ _id: id, role: 'member' });
    if (!user) throw new NotFoundError('Member not found');

    const { tier, subscription } = await this.currentTierAndContract(id);
    const { status } = resolveTierAndStatus(user, subscription);

    const [progress, leader, recentActivity] = await Promise.all([
      UserProgress.findOne({ userId: id }),
      user.assignedLeader ? Leader.findById(user.assignedLeader) : null,
      Activity.find({ memberId: id }).sort({ createdAt: -1 }).limit(20),
    ]);

    return {
      id: user._id.toString(),
      clientId: user._id.toString(),
      fullName: user.fullName,
      initials: initialsOf(user.fullName),
      email: user.email,
      phone: user.phone ?? '',
      location: user.location ?? '',
      assignedLeader: leader?.fullName ?? 'Not assigned',
      assignedLeaderId: user.assignedLeader ?? null,
      tier,
      joinedLabel: joinedLabelOf(user.createdAt),
      memberSinceLabel: joinedLabelOf(user.createdAt),
      status,
      setupPending: isSetupPending(user),
      lastLoginLabel: user.lastLoginAt ? joinedLabelOf(user.lastLoginAt) : null,
      contractLabel: CONTRACT_LABEL[tier],
      contractTypeLabel: CONTRACT_LABEL[tier],
      renewalDateLabel: !subscription
        ? 'No active subscription'
        : isEntitled(subscription)
          ? joinedLabelOf(subscription.endDate)
          : `Lapsed ${joinedLabelOf(subscription.endDate)}`,
      paymentMethodLabel: subscription ? `${subscription.billingCycle === 'monthly' ? 'Monthly' : 'Annual'} card payment` : 'None on file',
      lessonsCompleted: progress?.completedLessonsCount ?? 0,
      studyHours: progress ? Math.round((progress.totalLearningMinutes / 60) * 10) / 10 : 0,
      recentActivity: recentActivity.map((a) => ({
        id: a._id.toString(),
        icon: (a.itemType === 'event' ? 'event' : a.itemType === 'discussion' ? 'community' : 'lesson') as 'lesson' | 'community' | 'event',
        description: a.description,
        timeAgoLabel: a.createdAt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }),
      })),
    };
  }

  async getMemberBilling(id: string, page: number, limit: number) {
    const user = await User.findOne({ _id: id, role: 'member' });
    if (!user) throw new NotFoundError('Member not found');

    const { items, totalItems } = await subscriptionService.getBillingHistory(id, page, limit);
    return {
      items: items.map((sub) => ({
        id: sub._id.toString(),
        label: `PBT ${toFrontendTier(sub.tier)} membership`,
        dateLabel: joinedLabelOf(sub.createdAt),
        amount: sub.amount,
        status: 'Paid' as const,
      })),
      totalItems,
    };
  }

  async getMemberLearningProgress(id: string) {
    const user = await User.findOne({ _id: id, role: 'member' });
    if (!user) throw new NotFoundError('Member not found');

    const progress = await UserProgress.findOne({ userId: id });
    return {
      completedLessonsCount: progress?.completedLessonsCount ?? 0,
      completedModulesCount: progress?.completedModulesCount ?? 0,
      overallProgress: progress?.overallProgress ?? 0,
      totalLearningMinutes: progress?.totalLearningMinutes ?? 0,
      streakDays: progress?.streakDays ?? 0,
    };
  }

  /**
   * Creates a real member account with a random, never-disclosed password,
   * then emails them the same account-setup link used by the "forgot
   * password" flow -- reuses the real token mechanism rather than inventing
   * a parallel one. Email sending is best-effort: EmailService never throws
   * on a missing/failed SMTP config, so member creation always succeeds
   * even when no email credentials are configured.
   */
  async createMember(data: { fullName: string; email: string; tier: FrontendTier }) {
    const existing = await User.findOne({ email: data.email.toLowerCase() });
    if (existing) {
      throw new ValidationError('A member with this email already exists', ['Email is already in use']);
    }

    const temporaryPassword = crypto.randomBytes(16).toString('hex');
    const user = await User.create({
      email: data.email.toLowerCase(),
      password: temporaryPassword,
      fullName: data.fullName,
      role: 'member',
      emailVerified: false,
    });

    const backendTier = toBackendTier(data.tier);
    if (backendTier !== 'pathway') {
      const amount = await subscriptionService.getPriceForTier(backendTier, 'monthly');
      await Subscription.create({
        userId: user._id,
        tier: backendTier,
        status: 'active',
        startDate: new Date(),
        endDate: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
        billingCycle: 'monthly',
        amount,
        currency: 'GBP',
      });
    }

    const setupToken = await authRepository.setPasswordResetToken(user._id.toString());
    // Not awaited -- the admin doesn't need to wait out an SMTP round-trip
    // to get confirmation the member record was created; use "Resend
    // welcome email" if the send needs to be confirmed synchronously.
    EmailService.sendAccountSetupEmail(user.email, user.fullName, setupToken).catch(() => {});

    logger.info(`Admin created member: ${user.email}`);
    return this.getMemberById(user._id.toString());
  }

  async updateMember(id: string, data: { fullName?: string; phone?: string; location?: string; assignedLeaderId?: string | null }) {
    const user = await User.findOne({ _id: id, role: 'member' });
    if (!user) throw new NotFoundError('Member not found');

    if (data.fullName !== undefined) user.fullName = data.fullName;
    if (data.phone !== undefined) user.phone = data.phone;
    if (data.location !== undefined) user.location = data.location;
    if (data.assignedLeaderId !== undefined) {
      user.assignedLeader = data.assignedLeaderId ?? undefined;
    }

    await user.save();
    return this.getMemberById(id);
  }

  async changeTier(id: string, tier: FrontendTier) {
    const user = await User.findOne({ _id: id, role: 'member' });
    if (!user) throw new NotFoundError('Member not found');

    const backendTier = toBackendTier(tier);
    const existing = await Subscription.findOne({ userId: id, status: 'active', endDate: { $gt: new Date() } });

    if (existing) {
      existing.tier = backendTier;
      existing.amount = await subscriptionService.getPriceForTier(backendTier, existing.billingCycle);
      await existing.save();
    } else if (backendTier !== 'pathway') {
      await Subscription.create({
        userId: id,
        tier: backendTier,
        status: 'active',
        startDate: new Date(),
        endDate: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
        billingCycle: 'monthly',
        amount: await subscriptionService.getPriceForTier(backendTier, 'monthly'),
        currency: 'GBP',
      });
    }

    return this.getMemberById(id);
  }

  async setPaused(id: string, paused: boolean) {
    const user = await User.findOne({ _id: id, role: 'member' });
    if (!user) throw new NotFoundError('Member not found');

    user.isActive = !paused;
    // Pause/deactivation and reactivation revoke any previously issued login tokens.
    user.sessionVersion = (user.sessionVersion ?? 0) + 1;
    await user.save();
    return this.getMemberById(id);
  }

  /** Loads a member and refuses unless they are still waiting on first-time account set-up. */
  private async findSetupPendingMember(id: string): Promise<IUser> {
    const user = await User.findOne({ _id: id, role: 'member' });
    if (!user) throw new NotFoundError('Member not found');

    if (!isSetupPending(user)) {
      // Handing an admin a working set-password link for an account that's
      // already live would let them take it over, so it's refused. A member
      // who set up normally and then lost their password uses "Forgot password".
      throw new ConflictError(
        'This member has already set up their account. If they can\'t sign in, ask them to use "Forgot password" on the sign-in page.'
      );
    }
    return user;
  }

  private async recordInvite(user: IUser, actor: AdminActor, channel: 'email' | 'link', outcome: { sent?: boolean }) {
    logger.info(`Admin ${actor.adminId} issued a set-up invitation (${channel}) for member ${user.email}`, outcome);
    // Audit trail: issuing a set-password link is a credential-bearing action.
    await auditService.logAction({
      userId: user._id.toString(),
      action: 'PASSWORD_RESET_REQUESTED',
      resource: 'auth',
      resourceId: user._id.toString(),
      details: { via: 'admin_portal', channel, adminId: actor.adminId, ...outcome },
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
      status: 'success',
    });
  }

  /**
   * Admin "Send invitation email": issues a fresh set-up link (replacing any
   * earlier one) and emails it. Awaited, unlike the fire-and-forget sends
   * elsewhere, so the admin is told the truth -- `sent: false` means the mail
   * server did not accept it and they should use "Copy setup link" instead.
   */
  async resendWelcomeEmail(id: string, actor: AdminActor) {
    const user = await this.findSetupPendingMember(id);

    const setupToken = await authRepository.setPasswordResetToken(user._id.toString());
    const sent = await EmailService.sendAccountSetupEmail(user.email, user.fullName, setupToken);
    await this.recordInvite(user, actor, 'email', { sent });

    return { sent, email: user.email, expiresAt: new Date(Date.now() + PASSWORD_RESET_TTL_MS).toISOString() };
  }

  /**
   * Admin "Copy setup link": issues a fresh set-up link and returns it to be
   * shared directly (e.g. over chat) when email delivery isn't working. The
   * link is shown once and never stored in readable form -- only its hash is
   * kept -- so asking again simply issues a new one and voids the old.
   */
  async createSetupLink(id: string, actor: AdminActor) {
    const user = await this.findSetupPendingMember(id);

    const setupToken = await authRepository.setPasswordResetToken(user._id.toString());
    await this.recordInvite(user, actor, 'link', {});

    return {
      setupUrl: EmailService.buildAccountSetupUrl(setupToken),
      email: user.email,
      expiresAt: new Date(Date.now() + PASSWORD_RESET_TTL_MS).toISOString(),
    };
  }

  async deleteMember(id: string) {
    const user = await User.findOneAndUpdate({ _id: id, role: 'member' }, { deletedAt: new Date(), isActive: false });
    if (!user) throw new NotFoundError('Member not found');
    logger.info(`Member soft-deleted: ${user.email}`);
    return { deleted: true };
  }
}

export const adminMembersService = new AdminMembersService();
