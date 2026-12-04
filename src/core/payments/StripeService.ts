import type Stripe from 'stripe';
import { config } from '@/config/environment';
import logger from '@/core/logger/logger';
export type BillingTier = 'pathway' | 'plus' | 'mentorship';
export type BillingCycle = 'monthly' | 'annual';
export class StripeService {
  private static client: Stripe | null | undefined;
  static isConfigured(): boolean { return Boolean(config.STRIPE_SECRET_KEY); }
  private static getClient(): Stripe {
    if (!this.isConfigured()) throw new Error('Stripe is not configured (STRIPE_SECRET_KEY missing)');
    if (!this.client) this.client = new (require('stripe'))(config.STRIPE_SECRET_KEY, { httpClient: (require('stripe') as typeof import('stripe')).createFetchHttpClient() });
    return this.client!;
  }
  static async findOrCreateProduct(tier: BillingTier, label: string): Promise<Stripe.Product> {
    const existing = await this.getClient().products.search({ query: `metadata['tierKey']:'${tier}'` });
    if (existing.data[0]) return existing.data[0];
    const product = await this.getClient().products.create({ name: label, metadata: { tierKey: tier } });
    logger.info('Stripe Product created', { tier, productId: product.id }); return product;
  }
  static async createPrice(productId: string, tier: BillingTier, cycle: BillingCycle, amount: number, currency = 'gbp'): Promise<Stripe.Price> {
    return this.getClient().prices.create({ product: productId, currency, unit_amount: Math.round(amount * 100), recurring: { interval: cycle === 'monthly' ? 'month' : 'year' }, tax_behavior: 'exclusive', metadata: { tierKey: tier, billingCycle: cycle } });
  }
  static async deactivatePrice(priceId: string): Promise<void> { await this.getClient().prices.update(priceId, { active: false }); }
  static async createCheckoutSession(options: { priceId: string; successUrl: string; cancelUrl: string; metadata: Record<string, string>; customerId?: string; customerEmail?: string }): Promise<Stripe.Checkout.Session> {
    const session = await this.getClient().checkout.sessions.create({ mode: 'subscription', line_items: [{ price: options.priceId, quantity: 1 }], success_url: options.successUrl, cancel_url: options.cancelUrl, metadata: options.metadata, subscription_data: { metadata: options.metadata }, ...(options.customerId ? { customer: options.customerId } : options.customerEmail ? { customer_email: options.customerEmail } : {}) });
    logger.info('Stripe Checkout Session created', { sessionId: session.id, metadata: options.metadata }); return session;
  }
  static async cancelSubscriptionAtPeriodEnd(subscriptionId: string): Promise<Stripe.Subscription> {
    return this.getClient().subscriptions.update(subscriptionId, { cancel_at_period_end: true });
  }
  static constructWebhookEvent(rawBody: Buffer, signature: string): Stripe.Event {
    const override = Number(process.env.STRIPE_WEBHOOK_TOLERANCE_SECONDS);
    return (require('stripe') as typeof import('stripe')).webhooks.constructEvent(rawBody, signature, config.STRIPE_WEBHOOK_SECRET, Number.isFinite(override) && override > 0 ? override : 300);
  }
  static generateTestWebhookHeader(payload: string): string {
    return (require('stripe') as typeof import('stripe')).webhooks.generateTestHeaderString({ payload, secret: config.STRIPE_WEBHOOK_SECRET });
  }
  static async createCustomer(userId: string, email: string, name: string): Promise<Stripe.Customer> { return this.getClient().customers.create({ email, name, metadata: { userId } }); }
}
