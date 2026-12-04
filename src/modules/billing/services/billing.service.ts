import crypto from 'crypto';
import type Stripe from 'stripe';
import { User } from '@/modules/users/schemas/User.schema';
import { Subscription, SubscriptionDocument } from '@/modules/subscriptions/schemas/Subscription.schema';
import { StripeService, BillingTier, BillingCycle } from '@/core/payments/StripeService';
import { pricingService } from '@/modules/pricing/services/pricing.service';
import { authRepository } from '@/modules/auth/repositories/auth.repository';
import { referralService } from '@/modules/referrals/services/referral.service';
import { EmailService } from '@/core/email/EmailService';
import { config } from '@/config/environment';
import { minimumTermMonths, commitmentDate } from '@/modules/subscriptions/services/subscriptionCommitment.service';
import { AppError, ConflictError, NotFoundError, ValidationError } from '@/core/errors/AppError';
import logger from '@/core/logger/logger';

type FrontendTier = 'Pathway' | 'Plus' | 'Mentorship';
type CheckoutMeta = { minimumTermMonths: number; commitmentEndDate: Date; contractAcceptedAt: Date; contractAcceptedVersion: string };
const CONTRACT_VERSION = 'pbt-minimum-term-v1';
function toBackendTier(tier: FrontendTier): BillingTier { return tier.toLowerCase() as BillingTier; }
function terms(tier: FrontendTier, cycle: BillingCycle, accepted: boolean): CheckoutMeta {
  const months = minimumTermMonths(toBackendTier(tier), cycle);
  if (!accepted) throw new ValidationError('You must agree to the minimum contract term before continuing.', ['agreedToMinimumTerm']);
  const start = new Date();
  return { minimumTermMonths: months, commitmentEndDate: commitmentDate(start, months), contractAcceptedAt: start, contractAcceptedVersion: CONTRACT_VERSION };
}
function asMetadata(value: CheckoutMeta): Record<string, string> {
  return { minimumTermMonths: String(value.minimumTermMonths), commitmentEndDate: value.commitmentEndDate.toISOString(), contractAcceptedAt: value.contractAcceptedAt.toISOString(), contractAcceptedVersion: value.contractAcceptedVersion };
}
function checkoutTerms(metadata: Stripe.Metadata, tier: BillingTier, cycle: BillingCycle, start: Date) {
  const minimum = Number(metadata.minimumTermMonths) || minimumTermMonths(tier, cycle);
  const acceptedDate = metadata.contractAcceptedAt ? new Date(metadata.contractAcceptedAt) : start;
  const commitmentEnd = metadata.commitmentEndDate && !Number.isNaN(Date.parse(metadata.commitmentEndDate))
    ? new Date(metadata.commitmentEndDate)
    : commitmentDate(start, minimum);
  return { minimumTermMonths: minimum, commitmentEndDate: commitmentEnd, contractAcceptedAt: acceptedDate, contractAcceptedVersion: metadata.contractAcceptedVersion || CONTRACT_VERSION };
}
function toLocalStatus(status: Stripe.Subscription.Status): SubscriptionDocument['status'] {
  if (status === 'active' || status === 'trialing') return 'active';
  if (status === 'canceled' || status === 'paused') return 'cancelled';
  if (status === 'incomplete_expired') return 'expired';
  return 'pending';
}
function periodEndOf(subscription: Stripe.Subscription): Date {
  return new Date((subscription.items.data[0]?.current_period_end ?? Math.floor(Date.now() / 1000)) * 1000);
}
function periodEndOfCheckout(session: Stripe.Checkout.Session): Date {
  const end = new Date();
  if (session.metadata?.billingCycle === 'annual') end.setFullYear(end.getFullYear() + 1);
  else end.setMonth(end.getMonth() + 1);
  return end;
}
function invoiceSubscriptionId(invoice: Stripe.Invoice): string | undefined {
  const legacy = (invoice as Stripe.Invoice & { subscription?: string | Stripe.Subscription | null }).subscription;
  if (typeof legacy === 'string') return legacy;
  if (legacy && typeof legacy === 'object') return legacy.id;
  const parent = (invoice as Stripe.Invoice & { parent?: { subscription_details?: { subscription?: string | Stripe.Subscription } } }).parent;
  const subscription = parent?.subscription_details?.subscription;
  return typeof subscription === 'string' ? subscription : subscription?.id;
}

export class BillingService {
  async createSignupCheckout(input: { fullName: string; email: string; tier: FrontendTier; billingCycle: BillingCycle; agreedToMinimumTerm: boolean; referralCode?: string }) {
    const email = input.email.toLowerCase();
    if (await User.findOne({ email })) throw new ConflictError('An account with this email already exists -- try signing in instead.');
    const contract = terms(input.tier, input.billingCycle, input.agreedToMinimumTerm);
    const tier = toBackendTier(input.tier);
    const { stripePriceId } = await pricingService.getEffectivePrice(tier, input.billingCycle);
    const metadata = { intent: 'signup', fullName: input.fullName, email, tier, billingCycle: input.billingCycle, referralCode: input.referralCode ?? '', ...asMetadata(contract) };
    const session = await StripeService.createCheckoutSession({ priceId: stripePriceId, customerEmail: email, successUrl: `${config.FRONTEND_URL}/join/success?session_id={CHECKOUT_SESSION_ID}`, cancelUrl: `${config.FRONTEND_URL}/join?cancelled=true`, metadata });
    if (!session.url) throw new AppError(500, 'Stripe did not return a Checkout URL', ['ERR_6001']);
    return { checkoutUrl: session.url };
  }

  async createMemberCheckout(userId: string, input: { tier: FrontendTier; billingCycle: BillingCycle; agreedToMinimumTerm: boolean }) {
    const user = await User.findById(userId);
    if (!user) throw new NotFoundError('Member not found');
    const contract = terms(input.tier, input.billingCycle, input.agreedToMinimumTerm);
    const tier = toBackendTier(input.tier);
    const { stripePriceId } = await pricingService.getEffectivePrice(tier, input.billingCycle);
    if (!user.stripeCustomerId) {
      const customer = await StripeService.createCustomer(userId, user.email, user.fullName);
      user.stripeCustomerId = customer.id;
      await user.save();
    }
    const metadata = { intent: 'renew', userId, tier, billingCycle: input.billingCycle, ...asMetadata(contract) };
    const session = await StripeService.createCheckoutSession({ priceId: stripePriceId, customerId: user.stripeCustomerId, successUrl: `${config.FRONTEND_URL}/my-subscription?checkout=success`, cancelUrl: `${config.FRONTEND_URL}/my-subscription?checkout=cancelled`, metadata });
    if (!session.url) throw new AppError(500, 'Stripe did not return a Checkout URL', ['ERR_6001']);
    return { checkoutUrl: session.url };
  }

  async handleWebhookEvent(event: Stripe.Event): Promise<void> {
    switch (event.type) {
      case 'checkout.session.completed': await this.handleCheckoutCompleted(event.data.object as Stripe.Checkout.Session); break;
      case 'customer.subscription.updated': await this.handleSubscriptionUpdated(event.data.object as Stripe.Subscription); break;
      case 'customer.subscription.deleted': await this.handleSubscriptionDeleted(event.data.object as Stripe.Subscription); break;
      case 'invoice.payment_succeeded': await this.handleInvoicePaymentSucceeded(event.data.object as Stripe.Invoice); break;
      case 'invoice.payment_failed': await this.handleInvoicePaymentFailed(event.data.object as Stripe.Invoice); break;
      default: logger.debug('Unhandled Stripe webhook event type', { type: event.type });
    }
  }

  private async handleCheckoutCompleted(session: Stripe.Checkout.Session): Promise<void> {
    const metadata = session.metadata ?? {};
    const subscriptionId = typeof session.subscription === 'string' ? session.subscription : session.subscription?.id;
    const customerId = typeof session.customer === 'string' ? session.customer : session.customer?.id;
    if (!subscriptionId || !customerId || await Subscription.findOne({ stripeSubscriptionId: subscriptionId })) return;
    const tier = metadata.tier as BillingTier;
    const cycle = metadata.billingCycle as BillingCycle;
    const amount = session.amount_total != null ? session.amount_total / 100 : (await pricingService.getEffectivePrice(tier, cycle)).amount;
    const startDate = new Date();
    const contract = checkoutTerms(metadata, tier, cycle, startDate);

    if (metadata.intent === 'signup') {
      let user = await User.findOne({ email: metadata.email });
      const isNew = !user;
      if (!user) user = await User.create({ email: metadata.email, password: crypto.randomBytes(16).toString('hex'), fullName: metadata.fullName, role: 'member', emailVerified: false });
      user.stripeCustomerId = customerId;
      await user.save();
      await Subscription.updateMany({ userId: user._id, status: 'active' }, { status: 'cancelled', cancelledAt: new Date() });
      const saved = await Subscription.create({ userId: user._id, tier, status: 'active', startDate, endDate: periodEndOfCheckout(session), billingCycle: cycle, amount, currency: 'GBP', transactionId: session.id, stripeSubscriptionId: subscriptionId, lastPaymentAt: startDate, lastPaymentStatus: 'paid', ...contract });
      await referralService.recordReferralWithFirstPayment(metadata.referralCode || undefined, user._id.toString(), { tier, billingCycle: cycle, amount, paidAt: saved.startDate, subscriptionId: saved._id });
      if (isNew) { const token = await authRepository.setPasswordResetToken(user._id.toString()); void EmailService.sendAccountSetupEmail(user.email, user.fullName, token); }
      logger.info('New member created from Stripe Checkout', { userId: user._id.toString(), tier });
      return;
    }

    if (metadata.intent === 'renew') {
      const user = await User.findById(metadata.userId);
      if (!user) { logger.error('checkout.session.completed userId not found', { userId: metadata.userId }); return; }
      if (!user.stripeCustomerId) { user.stripeCustomerId = customerId; await user.save(); }
      await Subscription.updateMany({ userId: user._id, status: 'active' }, { status: 'cancelled', cancelledAt: new Date() });
      await Subscription.create({ userId: user._id, tier, status: 'active', startDate, endDate: periodEndOfCheckout(session), billingCycle: cycle, amount, currency: 'GBP', transactionId: session.id, stripeSubscriptionId: subscriptionId, lastPaymentAt: startDate, lastPaymentStatus: 'paid', ...contract });
      void EmailService.sendSubscriptionConfirmation(user.email, user.fullName, tier, amount * 100, cycle);
    }
  }

  private async handleSubscriptionUpdated(subscription: Stripe.Subscription): Promise<void> {
    const local = await Subscription.findOne({ stripeSubscriptionId: subscription.id });
    if (!local) return;
    local.status = toLocalStatus(subscription.status);
    local.autoRenew = !subscription.cancel_at_period_end;
    local.endDate = periodEndOf(subscription);
    await local.save();
  }

  private async handleSubscriptionDeleted(subscription: Stripe.Subscription): Promise<void> {
    const local = await Subscription.findOne({ stripeSubscriptionId: subscription.id });
    if (local) { local.status = 'expired'; await local.save(); }
  }

  private async handleInvoicePaymentSucceeded(invoice: Stripe.Invoice): Promise<void> {
    const id = invoiceSubscriptionId(invoice);
    if (!id) return;
    const local = await Subscription.findOne({ stripeSubscriptionId: id });
    if (!local) return;
    local.status = 'active'; local.lastPaymentAt = new Date(); local.lastPaymentStatus = 'paid'; local.paymentFailureAt = undefined; local.paymentFailureCode = undefined;
    const periodEnd = (invoice as Stripe.Invoice & { period_end?: number }).period_end;
    if (periodEnd) local.endDate = new Date(periodEnd * 1000);
    await local.save();
    await User.findByIdAndUpdate(local.userId, { $unset: { paymentFailureAt: '', paymentFailureCode: '' } });
  }

  private async handleInvoicePaymentFailed(invoice: Stripe.Invoice): Promise<void> {
    const id = invoiceSubscriptionId(invoice);
    if (!id) return;
    const local = await Subscription.findOne({ stripeSubscriptionId: id });
    if (!local) return;
    const paymentIntent = invoice.payment_intent && typeof invoice.payment_intent !== 'string' ? invoice.payment_intent : null;
    const failureCode = invoice.last_finalization_error?.code ?? paymentIntent?.last_payment_error?.code ?? undefined;
    local.status = 'pending'; local.lastPaymentStatus = 'failed'; local.paymentFailureAt = new Date(); local.paymentFailureCode = failureCode;
    await local.save();
    await User.findByIdAndUpdate(local.userId, { paymentFailureAt: local.paymentFailureAt, paymentFailureCode: failureCode });
    logger.warn('Stripe recurring invoice payment failed', { stripeSubscriptionId: id, userId: local.userId.toString(), failureCode });
  }
}
export const billingService = new BillingService();
