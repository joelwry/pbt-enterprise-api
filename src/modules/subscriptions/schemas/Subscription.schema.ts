import { Schema, model, Document, Types } from 'mongoose';

export interface SubscriptionDocument extends Document {
  userId: Types.ObjectId;
  tier: 'pathway' | 'plus' | 'mentorship';
  status: 'active' | 'pending' | 'cancelled' | 'expired';
  startDate: Date;
  endDate: Date;
  commitmentEndDate: Date;
  minimumTermMonths: number;
  contractAcceptedAt?: Date;
  contractAcceptedVersion?: string;
  autoRenew: boolean;
  billingCycle: 'monthly' | 'annual';
  amount: number;
  currency: string;
  transactionId?: string;
  cancelledAt?: Date;
  stripeSubscriptionId?: string;
  lastPaymentAt?: Date;
  lastPaymentStatus?: 'paid' | 'failed' | 'pending';
  paymentFailureAt?: Date;
  paymentFailureCode?: string;
  createdAt: Date;
  updatedAt: Date;
}

const subscriptionSchema = new Schema<SubscriptionDocument>({
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  tier: { type: String, enum: ['pathway', 'plus', 'mentorship'], required: true },
  status: { type: String, enum: ['active', 'pending', 'cancelled', 'expired'], required: true, default: 'active', index: true },
  startDate: { type: Date, required: true, default: () => new Date() },
  endDate: { type: Date, required: true },
  commitmentEndDate: { type: Date, required: true, index: true },
  minimumTermMonths: { type: Number, required: true, min: 1 },
  contractAcceptedAt: { type: Date },
  contractAcceptedVersion: { type: String },
  autoRenew: { type: Boolean, default: true },
  billingCycle: { type: String, enum: ['monthly', 'annual'], required: true, default: 'monthly' },
  amount: { type: Number, required: true, min: 0 },
  currency: { type: String, required: true, default: 'GBP' },
  transactionId: { type: String, sparse: true },
  cancelledAt: { type: Date, default: null },
  stripeSubscriptionId: { type: String, index: true, sparse: true },
  lastPaymentAt: { type: Date },
  lastPaymentStatus: { type: String, enum: ['paid', 'failed', 'pending'], default: 'pending' },
  paymentFailureAt: { type: Date },
  paymentFailureCode: { type: String },
}, { timestamps: true });

subscriptionSchema.index({ userId: 1, status: 1 });
subscriptionSchema.index({ endDate: 1, status: 1 });
subscriptionSchema.index({ tier: 1 });

export const Subscription = model<SubscriptionDocument>('Subscription', subscriptionSchema);
