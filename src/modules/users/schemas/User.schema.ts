import { Schema, model, Document } from 'mongoose';
import bcrypt from 'bcryptjs';
import { PASSWORD_MIN_LENGTH, PASSWORD_MIN_LENGTH_MESSAGE } from '@/core/security/passwordPolicy';

export interface INotificationPreferences {
  communityReplies: boolean;
  eventReminders: boolean;
  newModuleReleases: boolean;
  marketingUpdates: boolean;
}

export interface IUser extends Document {
  email: string;
  password: string;
  fullName: string;
  phone?: string;
  avatarUrl?: string;
  location?: string;
  investmentFocus?: string;
  /** Set by admin/mentor-matching tooling, not editable by the member. */
  assignedLeader?: string;
  /** Stripe Customer id, set the first time this member ever completes a Checkout Session. */
  stripeCustomerId?: string;
  notificationPreferences: INotificationPreferences;
  role: 'member' | 'admin' | 'super_admin' | 'visitor';
  /**
   * Fine-grained admin role label shown in the admin portal (Admin Users &
   * Roles). Only meaningful when `role` is 'admin' or 'super_admin' --
   * `authorize()` middleware still checks the coarse `role` field, this is
   * purely a display/permissions-hint field for the frontend's section-gating.
   */
  adminRole?: 'Super Admin' | 'Admin' | 'Content Manager' | 'Community Moderator' | 'Support Staff';
  /** Per-account section access for admin portal staff, editable after the role's suggested defaults are applied. Ignored for Super Admin, who always has full access. */
  adminSections?: string[];
  emailVerified: boolean;
  emailVerificationToken?: string;
  emailVerificationExpiry?: Date;
  passwordResetToken?: string;
  passwordResetExpiry?: Date;
  isActive: boolean;
  /** Incremented on each successful login; invalidates previously issued access/refresh JWTs. */
  sessionVersion: number;
  lastLoginAt?: Date;
  createdAt: Date;
  updatedAt: Date;
  deletedAt?: Date;
  comparePassword(password: string): Promise<boolean>;
}

const userSchema = new Schema<IUser>(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      match: [/^\w+([\.-]?\w+)*@\w+([\.-]?\w+)*(\.\w{2,})+$/, 'Please provide a valid email'],
      index: true,
    },
    password: {
      type: String,
      required: true,
      select: false,
      minlength: [PASSWORD_MIN_LENGTH, PASSWORD_MIN_LENGTH_MESSAGE],
    },
    fullName: {
      type: String,
      required: true,
      trim: true,
    },
    phone: {
      type: String,
      trim: true,
    },
    avatarUrl: {
      type: String,
    },
    location: {
      type: String,
      trim: true,
    },
    investmentFocus: {
      type: String,
      trim: true,
    },
    assignedLeader: {
      type: String,
      trim: true,
    },
    stripeCustomerId: {
      type: String,
      index: true,
    },
    notificationPreferences: {
      communityReplies: { type: Boolean, default: true },
      eventReminders: { type: Boolean, default: true },
      newModuleReleases: { type: Boolean, default: true },
      marketingUpdates: { type: Boolean, default: false },
    },
    role: {
      type: String,
      enum: ['member', 'admin', 'super_admin', 'visitor'],
      default: 'member',
      index: true,
    },
    adminRole: {
      type: String,
      enum: ['Super Admin', 'Admin', 'Content Manager', 'Community Moderator', 'Support Staff'],
    },
    adminSections: {
      type: [String],
      default: undefined,
    },
    emailVerified: {
      type: Boolean,
      default: false,
    },
    emailVerificationToken: {
      type: String,
      select: false,
    },
    emailVerificationExpiry: {
      type: Date,
      select: false,
    },
    passwordResetToken: {
      type: String,
      select: false,
    },
    passwordResetExpiry: {
      type: Date,
      select: false,
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
    sessionVersion: { type: Number, default: 0, min: 0 },
    lastLoginAt: {
      type: Date,
    },
    deletedAt: {
      type: Date,
      index: true,
    },
  },
  {
    timestamps: true,
    collection: 'users',
  }
);

// Hash password before saving
userSchema.pre('save', async function (this: any) {
  if (!this.isModified('password')) return;

  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
});

// Compare password method
userSchema.methods.comparePassword = async function (password: string): Promise<boolean> {
  return bcrypt.compare(password, this.password);
};

// Soft delete query middleware
userSchema.pre(/^find|^countDocuments|^distinct/, function (this: any) {
  if (this.where) {
    this.where({ deletedAt: { $exists: false } });
  }
});

// Create indexes
userSchema.index({ email: 1, deletedAt: 1 });
userSchema.index({ role: 1, isActive: 1 });

export const User = model<IUser>('User', userSchema);
