import { Schema, model, Document, Types } from 'mongoose';

export type BillingInvoiceStatus = 'paid' | 'failed' | 'open';

export interface BillingInvoiceDocument extends Document {
  userId?: Types.ObjectId;
  stripeCustomerId: string;
  stripeSubscriptionId?: string;
  subscriptionId?: Types.ObjectId;
  stripeInvoiceId: string;
  invoiceNumber: string;
  amount: number;
  currency: string;
  status: BillingInvoiceStatus;
  hostedInvoiceUrl?: string;
  invoicePdfUrl?: string;
  periodStart?: Date;
  periodEnd?: Date;
  paidAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const billingInvoiceSchema = new Schema<BillingInvoiceDocument>({
  userId: { type: Schema.Types.ObjectId, ref: 'User', index: true },
  stripeCustomerId: { type: String, required: true, index: true },
  stripeSubscriptionId: { type: String, index: true },
  subscriptionId: { type: Schema.Types.ObjectId, ref: 'Subscription', index: true },
  stripeInvoiceId: { type: String, required: true, unique: true, index: true },
  invoiceNumber: { type: String, required: true },
  amount: { type: Number, required: true, min: 0 },
  currency: { type: String, required: true, default: 'GBP' },
  status: { type: String, enum: ['paid', 'failed', 'open'], required: true, index: true },
  hostedInvoiceUrl: String,
  invoicePdfUrl: String,
  periodStart: Date,
  periodEnd: Date,
  paidAt: Date,
}, { timestamps: true });

billingInvoiceSchema.index({ userId: 1, paidAt: -1 });

export const BillingInvoice = model<BillingInvoiceDocument>('BillingInvoice', billingInvoiceSchema);
