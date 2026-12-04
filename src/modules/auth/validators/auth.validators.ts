import { z } from 'zod';
import { isPasswordStrong, PASSWORD_STRENGTH_MESSAGE } from '@/core/security/passwordPolicy';

const strongPassword = z.string().refine(isPasswordStrong, PASSWORD_STRENGTH_MESSAGE);

export const registerSchema = z.object({
  email: z.string().email('Invalid email address'), password: strongPassword,
  fullName: z.string().min(2, 'Full name must be at least 2 characters'), phone: z.string().optional(), referralCode: z.string().optional(),
});
export const loginSchema = z.object({ email: z.string().email('Invalid email address'), password: z.string().min(1, 'Password is required'), rememberMe: z.boolean().optional().default(false) });
export const refreshTokenSchema = z.object({ refreshToken: z.string().min(1).optional() });
export const forgotPasswordSchema = z.object({ email: z.string().email('Invalid email address') });
export const resetPasswordSchema = z.object({ token: z.string().min(1, 'Token is required'), newPassword: strongPassword, confirmPassword: z.string().min(1, 'Confirm your password') }).refine((d) => d.newPassword === d.confirmPassword, { message: 'Passwords do not match', path: ['confirmPassword'] });
export const validateResetTokenSchema = z.object({ token: z.string().min(1, 'Token is required') });
export const emailVerificationSchema = z.object({ token: z.string().min(1, 'Verification token is required') });
export const updateProfileSchema = z.object({ fullName: z.string().min(2, 'Enter your full name'), email: z.string().email('Enter a valid email address'), phone: z.string().min(6, 'Enter a valid phone number'), location: z.string().min(2, 'Enter your location'), investmentFocus: z.string().min(1, 'Select an investment focus') });
export const changePasswordSchema = z.object({ currentPassword: z.string().min(1, 'Enter your current password'), newPassword: strongPassword });
export const updateNotificationPreferenceSchema = z.object({ key: z.enum(['communityReplies', 'eventReminders', 'newModuleReleases', 'marketingUpdates']), value: z.boolean() });
