import { z } from 'zod';

const tierSchema = z.enum(['Pathway', 'Plus', 'Mentorship']);
const billingCycleSchema = z.enum(['monthly', 'annual']);

export const signupCheckoutSchema = z.object({
  fullName: z.string().min(2, 'Full name must be at least 2 characters'),
  email: z.string().email('Invalid email address'),
  tier: tierSchema,
  billingCycle: billingCycleSchema,
  agreedToMinimumTerm: z.boolean().refine((value) => value, 'You must acknowledge the minimum contract term'),
  referralCode: z.string().optional(),
});

export const memberCheckoutSchema = z.object({
  tier: tierSchema,
  billingCycle: billingCycleSchema,
  agreedToMinimumTerm: z.boolean().optional().default(false),
}).superRefine((value, ctx) => {
  if (value.billingCycle === 'monthly' || value.tier !== 'Pathway') {
    if (!value.agreedToMinimumTerm) ctx.addIssue({ code: 'custom', path: ['agreedToMinimumTerm'], message: 'You must acknowledge the minimum contract term' });
  }
});
