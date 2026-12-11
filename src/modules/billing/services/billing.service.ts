import crypto from 'crypto';
import type Stripe from 'stripe';
import { User } from '@/modules/users/schemas/User.schema';
import { Subscription, SubscriptionDocument } from '@/modules/subscriptions/schemas/Subscription.schema';
import { BillingInvoice } from '@/modules/subscriptions/schemas/BillingInvoice.schema';
import { StripeService, BillingTier, BillingCycle } from '@/core/payments/StripeService';
import { pricingService } from '@/modules/pricing/services/pricing.service';
import { authRepository } from '@/modules/auth/repositories/auth.repository';
import { referralService } from '@/modules/referrals/services/referral.service';
import { EmailService } from '@/core/email/EmailService';
import { config } from '@/config/environment';
import { AppError, ConflictError, NotFoundError } from '@/core/errors/AppError';
import logger from '@/core/logger/logger';

type FrontendTier = 'Pathway' | 'Plus' | 'Mentorship';

function toBackendTier(tier: FrontendTier): BillingTier {
  return tier.toLowerCase() as BillingTier;
}

function minimumTermFor(tier: BillingTier, cycle: BillingCycle): number {
  if (cycle === 'annual') return 12;
<<<<<<< HEAD
  return tier === 'pathway' ? 4 : tier === 'plus' ? 6 : 12;
=======
  return tier === 'pathway' ? 6 : tier === 'plus' ? 6 : 12;
>>>>>>> main
}
function addMonths(date: Date, months: number): Date {
  const result = new Date(date);
  const day = result.getDate();
  result.setDate(1); result.setMonth(result.getMonth() + months);
  const lastDay = new Date(result.getFullYear(), result.getMonth() + 1, 0).getDate();
  result.setDate(Math.min(day, lastDay));
  return result;
}

/** Maps Stripe's own subscription lifecycle status onto our simpler local enum. */
function toLocalStatus(stripeStatus: Stripe.Subscription.Status): SubscriptionDocument['status'] {
  switch (stripeStatus) {
    case 'active':
    case 'trialing':
      return 'active';
    case 'past_due':
    case 'unpaid':
    case 'incomplete':
      return 'pending';
    case 'canceled':
    case 'paused':
      return 'cancelled';
    case 'incomplete_expired':
      return 'expired';
    default:
      return 'pending';
  }
}

function periodEndOf(subscription: Stripe.Subscription): Date {
  // `current_period_end` lives on the subscription item, not the subscription
  // itself, as of this SDK's pinned API version.
  const seconds = subscription.items.data[0]?.current_period_end ?? Math.floor(Date.now() / 1000);
  return new Date(seconds * 1000);
}

export class BillingService {
  /**
   * A brand new visitor picking a tier and paying for the first time -- no
   * account exists until the webhook confirms payment. The frontend never
   * gets to "create" a member itself; only a real, verified Stripe payment
   * does.
   */
  async createSignupCheckout(input: {
    fullName: string;
    email: string;
    tier: FrontendTier;
    billingCycle: BillingCycle;
    referralCode?: string;
    acceptedMinimumCommitment: true;
  }) {
    const email = input.email.toLowerCase();
    const existing = await User.findOne({ email });
    if (existing) {
      throw new ConflictError('An account with this email already exists -- try signing in instead.');
    }

    const backendTier = toBackendTier(input.tier);
    const { stripePriceId } = await pricingService.getCheckoutPrice(backendTier, input.billingCycle);

    const session = await StripeService.createCheckoutSession({
      priceId: stripePriceId,
      customerEmail: email,
      successUrl: `${config.FRONTEND_URL}/join/success?session_id={CHECKOUT_SESSION_ID}`,
      cancelUrl: `${config.FRONTEND_URL}/join?cancelled=true`,
      metadata: {
        intent: 'signup',
        fullName: input.fullName,
        email,
        tier: backendTier,
        billingCycle: input.billingCycle,
        minimumTermMonths: String(minimumTermFor(backendTier, input.billingCycle)),
        commitmentEndDate: addMonths(new Date(), minimumTermFor(backendTier, input.billingCycle)).toISOString(),
        referralCode: input.referralCode ?? '',
      },
    });

    if (!session.url) throw new AppError(500, 'Stripe did not return a Checkout URL', ['ERR_6001']);
    return { checkoutUrl: session.url };
  }

  /** An existing, logged-in member renewing their current tier or switching to a different one. */
  async createMemberCheckout(userId: string, input: { tier: FrontendTier; billingCycle: BillingCycle; acceptedMinimumCommitment: true }) {
    const user = await User.findById(userId);
    if (!user) throw new NotFoundError('Member not found');

    const backendTier = toBackendTier(input.tier);
    const { stripePriceId } = await pricingService.getCheckoutPrice(backendTier, input.billingCycle);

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
      metadata: {
        intent: 'renew',
        userId,
        tier: backendTier,
        billingCycle: input.billingCycle,
        minimumTermMonths: String(minimumTermFor(backendTier, input.billingCycle)),
        commitmentEndDate: addMonths(new Date(), minimumTermFor(backendTier, input.billingCycle)).toISOString(),
      },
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
      case 'invoice.paid':
      case 'invoice.payment_succeeded':
        await this.handleInvoiceEvent(event.data.object as Stripe.Invoice, 'paid');
        break;
      case 'invoice.payment_failed':
      case 'invoice.payment_action_required':
        await this.handleInvoiceEvent(event.data.object as Stripe.Invoice, 'failed');
        break;
      default:
        logger.debug('Unhandled Stripe webhook event type', { type: event.type });
    }
  }

  private async handleCheckoutCompleted(session: Stripe.Checkout.Session): Promise<void> {
    const metadata = session.metadata ?? {};
    const stripeSubscriptionId = typeof session.subscription === 'string' ? session.subscription : session.subscription?.id;
    const stripeCustomerId = typeof session.customer === 'string' ? session.customer : session.customer?.id;

    if (!stripeSubscriptionId || !stripeCustomerId) {
      logger.warn('checkout.session.completed missing subscription/customer id', { sessionId: session.id });
      return;
    }

    // Idempotency: Stripe can and does redeliver webhooks. If we've already
    // recorded this Stripe subscription locally, there's nothing left to do.
    const alreadyProcessed = await Subscription.findOne({ stripeSubscriptionId });
    if (alreadyProcessed) {
      logger.info('checkout.session.completed already processed, skipping', { stripeSubscriptionId });
      return;
    }

    const tier = metadata.tier as BillingTier;
    const billingCycle = metadata.billingCycle as BillingCycle;
    // session.amount_total is what was actually charged (in pence) -- more
    // authoritative than re-reading "current" pricing, which could have
    // changed between checkout-session creation and this webhook firing.
    const committedMonths = Number(metadata.minimumTermMonths) || minimumTermFor(tier, billingCycle);
    const effectivePrice = session.amount_total == null
      ? await pricingService.getEffectivePrice(tier, billingCycle)
      : null;
    const checkoutAmount = session.amount_total != null
      ? session.amount_total / 100
      : (effectivePrice!.amount * (billingCycle === 'monthly' ? committedMonths : 1));
<<<<<<< HEAD
    // Monthly contracts are collected as a single upfront commitment block (e.g. £99 x 4).
=======
    // Monthly contracts are collected as a single upfront commitment block (e.g. £99 x 6).
>>>>>>> main
    // Store the normalized monthly catalogue rate locally; Stripe invoice history stores actual charges.
    const amountBeforeTax = session.amount_subtotal != null ? session.amount_subtotal / 100 : checkoutAmount;
    const amount = billingCycle === 'monthly' ? amountBeforeTax / committedMonths : amountBeforeTax;
    const subscriptionStartDate = new Date();
<<<<<<< HEAD
    const metadataCommitmentDate = metadata.commitmentEndDate ? new Date(metadata.commitmentEndDate) : null;
    const actualCommitmentEndDate = metadataCommitmentDate && Number.isFinite(metadataCommitmentDate.getTime())
      ? metadataCommitmentDate
      : addMonths(subscriptionStartDate, committedMonths);
=======
    // The Checkout Session can remain open for hours or days. Calculate the
    // legal commitment from the actual successful-payment/webhook start date,
    // not the earlier time the visitor first opened Checkout.
    const actualCommitmentEndDate = addMonths(subscriptionStartDate, committedMonths);
>>>>>>> main

    if (metadata.intent === 'signup') {
      let user = await User.findOne({ email: metadata.email });
      const isNewUser = !user;

      if (!user) {
        const temporaryPassword = crypto.randomBytes(16).toString('hex');
        user = await User.create({
          email: metadata.email,
          password: temporaryPassword,
          fullName: metadata.fullName,
          role: 'member',
          emailVerified: false,
        });
      }

      user.stripeCustomerId = stripeCustomerId;
      await user.save();

      // Two genuinely distinct completed checkout sessions for the same
      // person (e.g. they click Join twice, or resume an abandoned
      // checkout and then complete a fresh one) each carry their own
      // stripeSubscriptionId, so the alreadyProcessed check above never
      // catches this -- without it, the member ends up with two active
      // subscriptions and is billed twice. Same rule the 'renew' branch
      // below already applies.
      await this.schedulePriorSubscriptionsForReplacement(user._id.toString(), stripeSubscriptionId);

      const newSubscription = await Subscription.create({
        userId: user._id,
        tier,
        status: 'active',
        startDate: subscriptionStartDate,
        endDate: periodEndOfCheckout(session),
        billingCycle,
        minimumTermMonths: committedMonths,
        commitmentEndDate: actualCommitmentEndDate,
        amount,
        currency: 'GBP',
        transactionId: session.id,
        stripeSubscriptionId,
      });

      await BillingInvoice.updateMany({ stripeCustomerId, userId: { $exists: false } }, { $set: { userId: user._id, subscriptionId: newSubscription._id, stripeSubscriptionId } });

      // This is the referred member's qualifying first payment -- the only
      // moment a referral reward is ever calculated. `amount` here is what
      // Stripe actually charged (see above), never a tier's list price.
      await referralService.recordReferralWithFirstPayment(metadata.referralCode || undefined, user._id.toString(), {
        tier,
        billingCycle,
        amount: checkoutAmount,
        paidAt: newSubscription.startDate,
        subscriptionId: newSubscription._id,
      });

      if (isNewUser) {
        const setupToken = await authRepository.setPasswordResetToken(user._id.toString());
        // Not awaited -- Stripe expects a fast webhook response and retries
        // on timeout; the subscription is already durably recorded above,
        // so a slow/unreachable SMTP server shouldn't hold up the ack.
        EmailService.sendAccountSetupEmail(user.email, user.fullName, setupToken).catch(() => {});
      }

      logger.info('New member created from Stripe Checkout', { userId: user._id.toString(), tier });
      return;
    }

    if (metadata.intent === 'renew') {
      const user = await User.findById(metadata.userId);
      if (!user) {
        logger.error('checkout.session.completed: userId in metadata not found', { userId: metadata.userId });
        return;
      }

      if (!user.stripeCustomerId) {
        user.stripeCustomerId = stripeCustomerId;
        await user.save();
      }

      // Superseding whatever active subscription this member already has,
      // same rule createSubscription() already applies for every other path.
      await this.schedulePriorSubscriptionsForReplacement(user._id.toString(), stripeSubscriptionId);

      await Subscription.create({
        userId: user._id,
        tier,
        status: 'active',
        startDate: subscriptionStartDate,
        endDate: periodEndOfCheckout(session),
        billingCycle,
        minimumTermMonths: committedMonths,
        commitmentEndDate: actualCommitmentEndDate,
        amount,
        currency: 'GBP',
        transactionId: session.id,
        stripeSubscriptionId,
      });

      const createdSubscription = await Subscription.findOne({ stripeSubscriptionId });
      await BillingInvoice.updateMany({ stripeCustomerId, userId: { $exists: false } }, { $set: { userId: user._id, subscriptionId: createdSubscription?._id, stripeSubscriptionId } });

      // Not awaited -- same reasoning as the signup branch above.
      EmailService.sendSubscriptionConfirmation(user.email, user.fullName, tier, checkoutAmount * 100, billingCycle === 'monthly' ? `${committedMonths}-month commitment paid upfront` : 'annual upfront').catch(() => {});
      logger.info('Member subscription renewed/changed via Stripe Checkout', { userId: user._id.toString(), tier });
    }
  }

  /** End a replaced Stripe subscription immediately after the new Checkout succeeds, prorating unused time. */
  private async schedulePriorSubscriptionsForReplacement(userId: string, newStripeSubscriptionId: string): Promise<void> {
    const existing = await Subscription.find({ userId, status: 'active' });
    for (const prior of existing) {
      if (prior.stripeSubscriptionId && prior.stripeSubscriptionId !== newStripeSubscriptionId) {
        try {
          await StripeService.cancelReplacedSubscription(prior.stripeSubscriptionId);
          prior.autoRenew = false;
          prior.cancelledAt = new Date();
          prior.supersededBySubscriptionId = newStripeSubscriptionId;
          prior.status = 'cancelled';
          await prior.save();
        } catch (error) {
          logger.error('Could not cancel replaced Stripe subscription', {
            userId, stripeSubscriptionId: prior.stripeSubscriptionId, error,
          });
          throw error;
        }
      } else if (!prior.stripeSubscriptionId) {
        prior.status = 'cancelled';
        prior.autoRenew = false;
        prior.cancelledAt = new Date();
        await prior.save();
      }
    }
  }

  /** Persist Stripe's recurring invoice lifecycle so billing history includes renewals, not just Checkout starts. */
  private async handleInvoiceEvent(invoice: Stripe.Invoice, status: 'paid' | 'failed'): Promise<void> {
    const data = invoice as any;
    const customerValue = data.customer;
    const stripeCustomerId = typeof customerValue === 'string' ? customerValue : customerValue?.id;
    const subValue = data.subscription ?? data.parent?.subscription_details?.subscription;
    const stripeSubscriptionId = typeof subValue === 'string' ? subValue : subValue?.id;
    if (!stripeCustomerId) {
      logger.warn('Stripe invoice event did not include a customer id', { invoiceId: data.id, status });
      return;
    }

    const [user, localSubscription] = await Promise.all([
      User.findOne({ stripeCustomerId }),
      stripeSubscriptionId ? Subscription.findOne({ stripeSubscriptionId }) : Promise.resolve(null),
    ]);
    const amountMinor = status === 'paid' ? (data.amount_paid ?? data.total ?? 0) : (data.amount_due ?? data.total ?? 0);
    const linePeriod = data.lines?.data?.[0]?.period;
    const paidAtSeconds = data.status_transitions?.paid_at;

    const priorInvoice = await BillingInvoice.findOne({ stripeInvoiceId: data.id }).select('status');
    await BillingInvoice.findOneAndUpdate(
      { stripeInvoiceId: data.id },
      { $set: {
        userId: user?._id,
        stripeCustomerId,
        stripeSubscriptionId,
        subscriptionId: localSubscription?._id,
        invoiceNumber: data.number || data.id,
        amount: Number(amountMinor) / 100,
        currency: String(data.currency || 'gbp').toUpperCase(),
        status,
        hostedInvoiceUrl: data.hosted_invoice_url || '',
        invoicePdfUrl: data.invoice_pdf || '',
        periodStart: linePeriod?.start ? new Date(linePeriod.start * 1000) : undefined,
        periodEnd: linePeriod?.end ? new Date(linePeriod.end * 1000) : undefined,
        paidAt: status === 'paid' ? new Date((paidAtSeconds || Math.floor(Date.now() / 1000)) * 1000) : undefined,
      } },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    if (status === 'failed' && priorInvoice?.status !== 'failed' && user) {
      EmailService.sendPaymentFailureNotification(user.email, user.fullName, data.hosted_invoice_url || '')
        .catch((error) => logger.warn('Payment failure email could not be sent', { userId: user._id.toString(), invoiceId: data.id, error }));
    }

    if (localSubscription) {
      if (status === 'failed') {
        localSubscription.status = 'pending';
      } else if (status === 'paid') {
        // A paid retry restores access when Stripe has recovered the recurring payment,
        // except when the member has already replaced this plan with another one.
        if (!localSubscription.supersededBySubscriptionId) localSubscription.status = 'active';
        if (linePeriod?.end) localSubscription.endDate = new Date(linePeriod.end * 1000);
      }
      await localSubscription.save();
    }

    logger.info(`Stripe invoice ${status} persisted`, { invoiceId: data.id, stripeSubscriptionId, userId: user?._id?.toString() });
  }

  private async handleSubscriptionUpdated(subscription: Stripe.Subscription): Promise<void> {
    const local = await Subscription.findOne({ stripeSubscriptionId: subscription.id });
    if (!local) {
      logger.warn('customer.subscription.updated for unknown local subscription', { stripeSubscriptionId: subscription.id });
      return;
    }

    // Stripe can continue sending update/invoice events for a replaced plan
    // until its old paid period ends. Do not let those events replace the new
    // plan's current local entitlement.
    if (!local.supersededBySubscriptionId) local.status = toLocalStatus(subscription.status);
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
}

/** The first local paid period mirrors the Stripe recurring Price cadence: a monthly-labelled price renews every minimum-term block, while annual renews yearly. */
function periodEndOfCheckout(session: Stripe.Checkout.Session): Date {
  const billingCycle = session.metadata?.billingCycle;
  const endDate = new Date();
  if (billingCycle === 'annual') {
    endDate.setFullYear(endDate.getFullYear() + 1);
  } else {
    const months = Number(session.metadata?.minimumTermMonths) || 1;
    endDate.setDate(1); endDate.setMonth(endDate.getMonth() + months);
    const lastDay = new Date(endDate.getFullYear(), endDate.getMonth() + 1, 0).getDate();
    endDate.setDate(Math.min(new Date().getDate(), lastDay));
  }
  return endDate;
}

export const billingService = new BillingService();
