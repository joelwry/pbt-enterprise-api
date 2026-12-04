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
import { AppError, ConflictError, NotFoundError, ValidationError } from '@/core/errors/AppError';
import logger from '@/core/logger/logger';

type FrontendTier = 'Pathway' | 'Plus' | 'Mentorship';

function toBackendTier(tier: FrontendTier): BillingTier { return tier.toLowerCase() as BillingTier; }

function toLocalStatus(stripeStatus: Stripe.Subscription.Status): SubscriptionDocument['status'] {
  switch (stripeStatus) {
    case 'active': case 'trialing': return 'active';
    case 'past_due': case 'unpaid': case 'incomplete': return 'pending';
    case 'canceled': case 'paused': return 'cancelled';
    case 'incomplete_expired': return 'expired';
    default: return 'pending';
  }
}

function periodEndOf(subscription: Stripe.Subscription): Date {
  const seconds = subscription.items.data[0]?.current_period_end ?? Math.floor(Date.now() / 1000);
  return new Date(seconds * 1000);
}

function periodEndOfCheckout(session: Stripe.Checkout.Session): Date {
  const endDate = new Date();
  if (session.metadata?.billingCycle === 'annual') endDate.setFullYear(endDate.getFullYear() + 1);
  else endDate.setMonth(endDate.getMonth() + 1);
  return endDate;
}

export class BillingService {
  async createSignupCheckout(input: { fullName: string; email: string; tier: FrontendTier; billingCycle: BillingCycle; referralCode?: string }) {
    const email = input.email.toLowerCase();
    if (await User.findOne({ email })) throw new ConflictError('An account with this email already exists -- try signing in instead.');

    if (input.tier !== 'Pathway' && input.billingCycle === 'monthly') {
      throw new ValidationError('Plus requires a 6-month minimum contract and Mentorship requires a 12-month minimum contract. Please choose annual billing.', ['billingCycle']);
    }

    const backendTier = toBackendTier(input.tier);
    const { stripePriceId } = await pricingService.getEffectivePrice(backendTier, input.billingCycle);
    const session = await StripeService.createCheckoutSession({
      priceId: stripePriceId,
      customerEmail: email,
      successUrl: `${config.FRONTEND_URL}/join/success?session_id={CHECKOUT_SESSION_ID}`,
      cancelUrl: `${config.FRONTEND_URL}/join?cancelled=true`,
      metadata: { intent: 'signup', fullName: input.fullName, email, tier: backendTier, billingCycle: input.billingCycle, referralCode: input.referralCode ?? '' },
    });
    if (!session.url) throw new AppError(500, 'Stripe did not return a Checkout URL', ['ERR_6001']);
    return { checkoutUrl: session.url };
  }

  async createMemberCheckout(userId: string, input: { tier: FrontendTier; billingCycle: BillingCycle }) {
    const user = await User.findById(userId);
    if (!user) throw new NotFoundError('Member not found');

    if (input.tier !== 'Pathway' && input.billingCycle === 'monthly') {
      throw new ValidationError('Plus requires a 6-month minimum contract and Mentorship requires a 12-month minimum contract. Please choose annual billing.', ['billingCycle']);
    }

    const backendTier = toBackendTier(input.tier);
    const { stripePriceId } = await pricingService.getEffectivePrice(backendTier, input.billingCycle);
    if (!user.stripeCustomerId) {
      const customer = await StripeService.createCustomer(userId, user.email, user.fullName);
      user.stripeCustomerId = customer.id;
      await user.save();
    }
    const session = await StripeService.createCheckoutSession({
      priceId: stripePriceId,
      customerId: user.stripeCustomerId,
      successUrl: `${config.FRONTEND_URL}/my-subscription?checkout=success`,
      cancelUrl: `${config.FRONTEND_URL}/my-subscription?checkout=cancelled`,
      metadata: { intent: 'renew', userId, tier: backendTier, billingCycle: input.billingCycle },
    });
    if (!session.url) throw new AppError(500, 'Stripe did not return a Checkout URL', ['ERR_6001']);
    return { checkoutUrl: session.url };
  }

  async handleWebhookEvent(event: Stripe.Event): Promise<void> {
    switch (event.type) {
      case 'checkout.session.completed':
        await this.handleCheckoutCompleted(event.data.object as Stripe.Checkout.Session);
        break;
      case 'customer.subscription.updated':
        await this.handleSubscriptionUpdated(event.data.object as Stripe.Subscription);
        break;
      case 'customer.subscription.deleted':
        await this.handleSubscriptionDeleted(event.data.object as Stripe.Subscription);
        break;
      case 'invoice.payment_succeeded':
        await this.handleInvoicePaymentSucceeded(event.data.object as Stripe.Invoice);
        break;
      case 'invoice.payment_failed':
        await this.handleInvoicePaymentFailed(event.data.object as Stripe.Invoice);
        break;
      default:
        logger.debug('Unhandled Stripe webhook event type', { type: event.type });
    }
  }

  private async handleCheckoutCompleted(session: Stripe.Checkout.Session): Promise<void> {
    const metadata = session.metadata ?? {};
    const stripeSubscriptionId = typeof session.subscription === 'string' ? session.subscription : session.subscription?.id;
    const stripeCustomerId = typeof session.customer === 'string' ? session.customer : session.customer?.id;
    if (!stripeSubscriptionId || !stripeCustomerId) return;

    if (await Subscription.findOne({ stripeSubscriptionId })) return;

    const tier = metadata.tier as BillingTier;
    const billingCycle = metadata.billingCycle as BillingCycle;
    const amount = session.amount_total != null ? session.amount_total / 100 : (await pricingService.getEffectivePrice(tier, billingCycle)).amount;

    if (metadata.intent === 'signup') {
      let user = await User.findOne({ email: metadata.email });
      const isNewUser = !user;
      if (!user) {
        user = await User.create({ email: metadata.email, password: crypto.randomBytes(16).toString('hex'), fullName: metadata.fullName, role: 'member', emailVerified: false });
      }
      user.stripeCustomerId = stripeCustomerId;
      await user.save();
      await Subscription.updateMany({ userId: user._id, status: 'active' }, { status: 'cancelled', cancelledAt: new Date() });
      const newSubscription = await Subscription.create({
        userId: user._id, tier, status: 'active', startDate: new Date(), endDate: periodEndOfCheckout(session), billingCycle,
        amount, currency: 'GBP', transactionId: session.id, stripeSubscriptionId, lastPaymentAt: new Date(), lastPaymentStatus: 'paid',
      });
      await referralService.recordReferralWithFirstPayment(metadata.referralCode || undefined, user._id.toString(), {
        tier, billingCycle, amount, paidAt: newSubscription.startDate, subscriptionId: newSubscription._id,
      });
      if (isNewUser) {
        const setupToken = await authRepository.setPasswordResetToken(user._id.toString());
        void EmailService.sendAccountSetupEmail(user.email, user.fullName, setupToken);
      }
      logger.info('New member created from Stripe Checkout', { userId: user._id.toString(), tier });
      return;
    }

    if (metadata.intent === 'renew') {
      const user = await User.findById(metadata.userId);
      if (!user) return;
      if (!user.stripeCustomerId) { user.stripeCustomerId = stripeCustomerId; await user.save(); }
      await Subscription.updateMany({ userId: user._id, status: 'active' }, { status: 'cancelled', cancelledAt: new Date() });
      await Subscription.create({
        userId: user._id, tier, status: 'active', startDate: new Date(), endDate: periodEndOfCheckout(session), billingCycle,
        amount, currency: 'GBP', transactionId: session.id, stripeSubscriptionId, lastPaymentAt: new Date(), lastPaymentStatus: 'paid',
      });
      void EmailService.sendSubscriptionConfirmation(user.email, user.fullName, tier, amount * 100, billingCycle);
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
    if (!local) return;
    local.status = 'expired';
    await local.save();
  }

  private async handleInvoicePaymentSucceeded(invoice: Stripe.Invoice): Promise<void> {
    const subscriptionId = typeof invoice.subscription === 'string' ? invoice.subscription : invoice.subscription?.id;
    if (!subscriptionId) return;
    const local = await Subscription.findOne({ stripeSubscriptionId: subscriptionId });
    if (!local) return;
    local.status = 'active';
    local.lastPaymentAt = new Date();
    local.lastPaymentStatus = 'paid';
    local.paymentFailureAt = undefined;
    local.paymentFailureCode = undefined;
    if (invoice.period_end) local.endDate = new Date(invoice.period_end * 1000);
    await local.save();

    const user = await User.findById(local.userId);
    if (user) {
      user.paymentFailureAt = undefined;
      user.paymentFailureCode = undefined;
      await user.save();
    }
  }

  private async handleInvoicePaymentFailed(invoice: Stripe.Invoice): Promise<void> {
    const subscriptionId = typeof invoice.subscription === 'string' ? invoice.subscription : invoice.subscription?.id;
    if (!subscriptionId) return;
    const local = await Subscription.findOne({ stripeSubscriptionId: subscriptionId });
    if (!local) return;

    const failureCode = invoice.last_finalization_error?.code ?? invoice.payment_intent && typeof invoice.payment_intent !== 'string' ? invoice.payment_intent.last_payment_error?.code : undefined;
    local.status = 'pending';
    local.lastPaymentStatus = 'failed';
    local.paymentFailureAt = new Date();
    local.paymentFailureCode = failureCode;
    await local.save();

    const user = await User.findById(local.userId);
    if (user) {
      user.paymentFailureAt = new Date();
      user.paymentFailureCode = failureCode;
      await user.save();
    }
    logger.warn('Stripe recurring invoice payment failed', { stripeSubscriptionId: subscriptionId, userId: local.userId.toString(), failureCode });
  }
}

export const billingService = new BillingService();
