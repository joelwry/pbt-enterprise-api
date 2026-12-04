import { Subscription, SubscriptionDocument } from '@/modules/subscriptions/schemas/Subscription.schema';
import { User } from '@/modules/users/schemas/User.schema';
import { pricingService } from '@/modules/pricing/services/pricing.service';
import { StripeService } from '@/core/payments/StripeService';
import { AppError } from '@/core/errors/AppError';
import logger from '@/core/logger/logger';
import { Types } from 'mongoose';

export function isEntitled(sub: SubscriptionDocument | null): boolean { return sub !== null && sub.status === 'active' && sub.endDate > new Date(); }
export async function mostRecentSubscriptionsFor(userIds: (string | Types.ObjectId)[]): Promise<Map<string, SubscriptionDocument>> {
  const subs = await Subscription.find({ userId: { $in: userIds } }).sort({ endDate: -1 });
  const result = new Map<string, SubscriptionDocument>();
  for (const sub of subs) if (!result.has(sub.userId.toString())) result.set(sub.userId.toString(), sub);
  return result;
}

export class SubscriptionService {
  async getCurrentSubscription(userId: string): Promise<SubscriptionDocument | null> {
    try { return await Subscription.findOne({ userId: new Types.ObjectId(userId), status: 'active', endDate: { $gt: new Date() } }).sort({ startDate: -1 }); }
    catch (error) { logger.error('Failed to get current subscription', { userId, error }); throw new AppError(500, 'Failed to retrieve subscription', ['ERR_5001']); }
  }
  async getSubscriptionById(id: string) { try { return await Subscription.findById(id); } catch (error) { logger.error('Failed subscription lookup', { id, error }); throw new AppError(500, 'Failed to retrieve subscription', ['ERR_5001']); } }
  async createSubscription(userId: string, tier: 'pathway'|'plus'|'mentorship', billingCycle: 'monthly'|'annual', amount: number, currency='GBP', transactionId?: string): Promise<SubscriptionDocument> {
    try {
      const startDate = new Date();
      const minimumTermMonths = billingCycle === 'annual' ? 12 : tier === 'pathway' ? 3 : tier === 'plus' ? 6 : 12;
      const commitmentEndDate = new Date(startDate); commitmentEndDate.setMonth(commitmentEndDate.getMonth() + minimumTermMonths);
      const endDate = new Date(startDate); if (billingCycle === 'annual') endDate.setFullYear(endDate.getFullYear()+1); else endDate.setMonth(endDate.getMonth()+1);
      return await new Subscription({ userId: new Types.ObjectId(userId), tier, status:'active', startDate, endDate, commitmentEndDate, minimumTermMonths, autoRenew:true, billingCycle, amount, currency, transactionId }).save();
    } catch (error) { logger.error('Failed to create subscription', { userId, tier, error }); throw new AppError(500, 'Failed to create subscription', ['ERR_5002']); }
  }
  async upgradeSubscription(userId: string, newTier: 'pathway'|'plus'|'mentorship'): Promise<SubscriptionDocument> {
    const current = await this.getCurrentSubscription(userId);
    if (!current) throw new AppError(404, 'No active subscription found', ['ERR_4010']);
    const rank = { pathway:1, plus:2, mentorship:3 };
    if (rank[newTier] <= rank[current.tier]) throw new AppError(400, 'Can only upgrade to a higher tier', ['ERR_3001']);
    current.cancelledAt = new Date(); current.status = 'cancelled'; await current.save();
    return this.createSubscription(userId, newTier, current.billingCycle, await this.getPriceForTier(newTier, current.billingCycle));
  }
  async downgradeSubscription(userId: string, newTier: 'pathway'|'plus'|'mentorship'): Promise<SubscriptionDocument> {
    const current = await this.getCurrentSubscription(userId);
    if (!current) throw new AppError(404, 'No active subscription found', ['ERR_4010']);
    const rank = { pathway:1, plus:2, mentorship:3 };
    if (rank[newTier] >= rank[current.tier]) throw new AppError(400, 'Can only downgrade to a lower tier', ['ERR_3001']);
    current.cancelledAt = new Date(); current.status = 'cancelled'; await current.save();
    return this.createSubscription(userId, newTier, current.billingCycle, await this.getPriceForTier(newTier, current.billingCycle));
  }
  async cancelSubscription(userId: string, overrideMinimumTerm = false): Promise<SubscriptionDocument> {
    const subscription = await this.getCurrentSubscription(userId);
    if (!subscription) throw new AppError(404, 'No active subscription found', ['ERR_4010']);
    if (!overrideMinimumTerm && subscription.commitmentEndDate && subscription.commitmentEndDate > new Date()) {
      const unlockDate = subscription.commitmentEndDate.toLocaleDateString('en-GB', { day:'numeric', month:'long', year:'numeric' });
      throw new AppError(409, `Your minimum contract is still active. Cancellation is available from ${unlockDate}.`, ['CONTRACT_MINIMUM_TERM']);
    }
    if (subscription.stripeSubscriptionId) await StripeService.cancelSubscriptionAtPeriodEnd(subscription.stripeSubscriptionId);
    subscription.autoRenew = false; subscription.cancelledAt = new Date();
    return subscription.save();
  }
  async getBillingHistory(userId:string,page:number,limit:number) {
    const filter={userId:new Types.ObjectId(userId)};
    const [items,totalItems]=await Promise.all([Subscription.find(filter).sort({createdAt:-1}).skip((page-1)*limit).limit(limit),Subscription.countDocuments(filter)]);
    return {items,totalItems};
  }
  async getOwnedBillingRecord(userId:string,id:string) { return Subscription.findOne({_id:id,userId:new Types.ObjectId(userId)}); }
  getTierHierarchy() { return { pathway:{level:1,name:'PBT Pathway',features:['basic-learning','community-access','resource-library']}, plus:{level:2,name:'PBT Plus',features:['basic-learning','community-access','resource-library','premium-resources','event-access']}, mentorship:{level:3,name:'PBT Masterplan Programme',features:['basic-learning','community-access','resource-library','premium-resources','event-access','mentorship-access','power-team-access']} }; }
  async getPriceForTier(tier:'pathway'|'plus'|'mentorship',cycle:'monthly'|'annual') { return (await pricingService.getEffectivePrice(tier,cycle)).amount; }
  async canAccessTier(userId:string,requiredTier:'Pathway'|'Plus'|'Mentorship'):Promise<boolean> { const sub=await this.getCurrentSubscription(userId); if(!sub)return false; const rank={pathway:1,plus:2,mentorship:3}; return rank[sub.tier]>=rank[requiredTier.toLowerCase() as keyof typeof rank]; }
  isSubscriptionValid(sub:SubscriptionDocument|null):boolean { return !!sub && sub.status==='active' && sub.endDate>new Date(); }
  getSubscriptionStatus(sub:SubscriptionDocument|null):string { if(!sub)return 'none'; if(sub.status==='cancelled')return 'cancelled'; if(sub.endDate<new Date())return 'expired'; return sub.status; }
  async getAdminStats() {
    const now=new Date(); const [activeSubs,cancelledCount,totalCount,users]=await Promise.all([Subscription.find({status:'active',endDate:{$gt:now}}),Subscription.countDocuments({cancelledAt:{$ne:null}}),Subscription.countDocuments({}),User.find({role:'member',isActive:true}).select('_id')]);
    const recent=await mostRecentSubscriptionsFor(users.map(u=>u._id)); const failedPaymentsCount=users.filter(u=>{const s=recent.get(u._id.toString());return s&&!isEntitled(s)}).length;
    const mrr=activeSubs.reduce((sum,s)=>sum+(s.billingCycle==='monthly'?s.amount:s.amount/12),0);
    return {mrr:Math.round(mrr*100)/100,mrrDeltaLabel:'vs. last month',payingMembers:activeSubs.length,failedPaymentsCount,churnRatePercent:totalCount?Math.round(cancelledCount/totalCount*1000)/10:0};
  }
  async getRevenueByTier() {
    const subs=await Subscription.find({status:'active',endDate:{$gt:new Date()}}); const names={pathway:'PBT Pathway',plus:'PBT Plus',mentorship:'PBT Masterplan Programme'}; const totals={pathway:0,plus:0,mentorship:0};
    for(const s of subs) totals[s.tier]+=s.billingCycle==='monthly'?s.amount:s.amount/12;
    const total=totals.pathway+totals.plus+totals.mentorship;
    const segments=await Promise.all((['pathway','plus','mentorship'] as const).map(async tier=>{const price=await this.getPriceForTier(tier,'monthly');return{tier:tier.charAt(0).toUpperCase()+tier.slice(1),label:`${names[tier]} — £${price}/mo`,priceLabel:`£${price}/mo`,percent:total?Math.round(totals[tier]/total*100):0};}));
    return {mrrLabel:`£${Math.round(total).toLocaleString('en-GB')}`,segments};
  }
  async getAdminInvoices(query:{search?:string;page:number;limit:number}) { const [items,totalItems]=await Promise.all([Subscription.find({}).populate('userId','fullName').sort({createdAt:-1}).skip((query.page-1)*query.limit).limit(query.limit),Subscription.countDocuments({})]); const filtered=query.search?.trim()?items.filter((s:any)=>(s.userId?.fullName??'').toLowerCase().includes(query.search!.trim().toLowerCase())):items; return {items:filtered,totalItems:query.search?.trim()?filtered.length:totalItems}; }
}
export const subscriptionService=new SubscriptionService();
