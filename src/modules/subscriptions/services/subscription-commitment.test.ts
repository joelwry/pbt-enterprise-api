import { commitmentEndDateFor, minimumTermMonthsFor } from './subscription.service';
import type { SubscriptionDocument } from '@/modules/subscriptions/schemas/Subscription.schema';

describe('PBT minimum subscription commitments', () => {
  it('uses six months for Pathway monthly subscriptions', () => {
    expect(minimumTermMonthsFor('pathway', 'monthly')).toBe(6);
  });

  it('uses six months for Plus monthly subscriptions', () => {
    expect(minimumTermMonthsFor('plus', 'monthly')).toBe(6);
  });

  it('uses twelve months for Masterplan/Mentorship monthly subscriptions', () => {
    expect(minimumTermMonthsFor('mentorship', 'monthly')).toBe(12);
  });

  it('uses twelve months for every annual subscription', () => {
    expect(minimumTermMonthsFor('pathway', 'annual')).toBe(12);
    expect(minimumTermMonthsFor('plus', 'annual')).toBe(12);
    expect(minimumTermMonthsFor('mentorship', 'annual')).toBe(12);
  });

  it('calculates a Pathway commitment end date six months after its start date', () => {
    const startDate = new Date(2026, 0, 31, 12);
    const subscription = {
      tier: 'pathway',
      billingCycle: 'monthly',
      startDate,
      commitmentEndDate: undefined,
    } as unknown as SubscriptionDocument;

    expect(commitmentEndDateFor(subscription)).toEqual(new Date(2026, 6, 31, 12));
  });

  it('preserves a previously persisted commitment end date', () => {
    const persistedDate = new Date(2026, 4, 15, 12);
    const subscription = {
      tier: 'pathway',
      billingCycle: 'monthly',
      startDate: new Date(2026, 0, 15, 12),
      commitmentEndDate: persistedDate,
    } as unknown as SubscriptionDocument;

    expect(commitmentEndDateFor(subscription)).toBe(persistedDate);
  });
});
