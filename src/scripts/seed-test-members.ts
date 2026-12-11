/**
 * Seed a spread of test member accounts across every membership tier and
 * subscription state, for manually testing tier-gating, upgrade prompts,
 * and expiry/renewal messaging.
 *
 * Usage:
 *   npx ts-node -r tsconfig-paths/register src/scripts/seed-test-members.ts
 *
 * All seeded accounts share the password printed below unless overridden
 * with --password=<password>. Re-running resets only the fixed @pbt.test
 * QA accounts and their subscription/invoice/referral rows; no real member
 * account is touched.
 */
import { connectDB, disconnectDB } from '@/database/connection';
import { User } from '@/modules/users/schemas/User.schema';
import { Subscription } from '@/modules/subscriptions/schemas/Subscription.schema';
import { BillingInvoice } from '@/modules/subscriptions/schemas/BillingInvoice.schema';
import { Referral } from '@/modules/referrals/schemas/Referral.schema';

type Tier = 'pathway' | 'plus' | 'mentorship';

interface SeedUser {
  email: string;
  fullName: string;
  /** Every member needs a real subscription -- Pathway is a paid tier, not a free fallback. */
  subscription: {
    tier: Tier;
    status: 'active' | 'cancelled' | 'expired';
    daysFromNowToEnd: number;
  };
}

const SEED_USERS: SeedUser[] = [
  {
    email: 'test.pathway@pbt.test',
    fullName: 'Paula Pathway',
    subscription: { tier: 'pathway', status: 'active', daysFromNowToEnd: 25 },
  },
  {
    email: 'test.pathway.expired@pbt.test',
    fullName: 'Xavier Expired-Pathway',
    subscription: { tier: 'pathway', status: 'expired', daysFromNowToEnd: -10 },
  },
  {
    email: 'test.plus@pbt.test',
    fullName: 'Peter Plus',
    subscription: { tier: 'plus', status: 'active', daysFromNowToEnd: 25 },
  },
  {
    email: 'test.masterplan@pbt.test',
    fullName: 'Maya Masterplan',
    subscription: { tier: 'mentorship', status: 'active', daysFromNowToEnd: 25 },
  },
  {
    email: 'test.plus.expiring@pbt.test',
    fullName: 'Eli Expiring-Plus',
    subscription: { tier: 'plus', status: 'active', daysFromNowToEnd: 3 },
  },
  {
    email: 'test.masterplan.expiring@pbt.test',
    fullName: 'Mona Expiring-Masterplan',
    subscription: { tier: 'mentorship', status: 'active', daysFromNowToEnd: 3 },
  },
  {
    email: 'test.plus.expired@pbt.test',
    fullName: 'Xander Expired-Plus',
    subscription: { tier: 'plus', status: 'expired', daysFromNowToEnd: -10 },
  },
  {
    email: 'test.masterplan.expired@pbt.test',
    fullName: 'Zara Expired-Masterplan',
    subscription: { tier: 'mentorship', status: 'expired', daysFromNowToEnd: -10 },
  },
];

function parseArgs() {
  const args = new Map<string, string>();
  for (const raw of process.argv.slice(2)) {
    const match = raw.match(/^--([^=]+)=(.*)$/);
    if (match) args.set(match[1], match[2]);
  }
  return args;
}

async function main() {
  const password = parseArgs().get('password') ?? 'TestPass123!';

  await connectDB();

  for (const seed of SEED_USERS) {
    const email = seed.email.toLowerCase();
    // Reset only the fixed pbt.test seed accounts, including soft-deleted
    // ones hidden by the normal User query middleware. This removes the old
    // QA subscriptions with the former £39/£49/£149 seed rates and recreates
    // clean current-rate records without touching real member accounts.
    const rawExisting = await User.collection.findOne({ email });
    if (rawExisting) {
      await Promise.all([
        Subscription.deleteMany({ userId: rawExisting._id }),
        BillingInvoice.deleteMany({ userId: rawExisting._id }),
        Referral.deleteMany({ $or: [{ referrerId: rawExisting._id }, { referredUserId: rawExisting._id }] }),
      ]);
      await User.collection.deleteOne({ _id: rawExisting._id });
    }
    const user = await User.create({
      email,
      password,
      fullName: seed.fullName,
      role: 'member',
      emailVerified: true,
      isActive: true,
    });

    const { tier, status, daysFromNowToEnd } = seed.subscription;
    const endDate = new Date();
    endDate.setDate(endDate.getDate() + daysFromNowToEnd);
    const startDate = new Date(endDate);
<<<<<<< HEAD
    const contractMonths = tier === 'pathway' ? 4 : tier === 'plus' ? 6 : 12;
=======
    const contractMonths = tier === 'pathway' ? 6 : tier === 'plus' ? 6 : 12;
>>>>>>> main
    startDate.setMonth(startDate.getMonth() - contractMonths);

    await Subscription.create({
      userId: user._id,
      tier,
      status,
      startDate,
      endDate,
      autoRenew: status === 'active',
      billingCycle: 'monthly',
      amount: tier === 'pathway' ? 99 : tier === 'plus' ? 249 : 449,
      currency: 'GBP',
      minimumTermMonths: contractMonths,
      commitmentEndDate: new Date(startDate.getFullYear(), startDate.getMonth() + contractMonths, startDate.getDate()),
    });

    console.log(`Seeded ${user.email} (${tier}/${status})`);
  }

  console.log(`\nAll seeded accounts share the password: ${password}`);

  await disconnectDB();
}

main().catch(async (error) => {
  console.error(error);
  await disconnectDB();
  process.exit(1);
});
