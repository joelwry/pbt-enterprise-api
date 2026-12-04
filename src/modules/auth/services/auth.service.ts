import crypto from 'crypto';
import { AuthRepository, authRepository as defaultAuthRepository } from '@/modules/auth/repositories/auth.repository';
import { JwtHelper } from '@/core/auth/JwtHelper';
import { EmailService } from '@/core/email/EmailService';
import { referralService } from '@/modules/referrals/services/referral.service';
import { ConflictError, AuthenticationError, NotFoundError } from '@/core/errors/AppError';
import logger from '@/core/logger/logger';
import { User } from '@/modules/users/schemas/User.schema';

export interface AuthTokens { accessToken: string; refreshToken: string; }
export interface LoginResponse { user: { id:string; email:string; fullName:string; role:string; clientId:string }; tokens: AuthTokens; }
function maskEmail(email:string):string { const [local,domain]=email.split('@'); if(!local||!domain)return email; return `${local[0]}${'*'.repeat(Math.max(local.length-1,3))}@${domain}`; }

export class AuthService {
  constructor(private authRepository: AuthRepository = defaultAuthRepository) {}
  async register(email:string,password:string,fullName:string,referralCode?:string):Promise<LoginResponse> {
    if(await this.authRepository.findByEmail(email)) throw new ConflictError('User already registered with this email');
    const user=await this.authRepository.create({email,password,fullName,role:'member',emailVerified:false});
    await referralService.recordReferral(referralCode,user._id.toString());
    const sessionId=crypto.randomUUID(); user.activeSessionId=sessionId; await user.save();
    const tokens=this.generateTokens(user._id.toString(),user.email,user.role,sessionId);
    return {user:{id:user._id.toString(),email:user.email,fullName:user.fullName,role:user.role,clientId:user._id.toString()},tokens};
  }
  async login(email:string,password:string):Promise<LoginResponse> {
    const user=await User.findOne({email:email.toLowerCase()}).select('+password');
    if(!user||!await user.comparePassword(password)) throw new AuthenticationError('Invalid email or password');
    if(!user.isActive) throw new AuthenticationError('Account is inactive');
    await this.authRepository.updateLastLogin(user._id.toString());
    const sessionId=crypto.randomUUID(); user.activeSessionId=sessionId; await user.save();
    const tokens=this.generateTokens(user._id.toString(),user.email,user.role,sessionId);
    logger.info(`User logged in: ${user.email}`);
    return {user:{id:user._id.toString(),email:user.email,fullName:user.fullName,role:user.role,clientId:user._id.toString()},tokens};
  }
  async refreshAccessToken(refreshToken:string):Promise<AuthTokens> {
    const payload=JwtHelper.verifyRefreshToken(refreshToken);
    const user=await this.authRepository.findById(payload.userId);
    if(!user||!user.isActive) throw payload.userId ? new AuthenticationError('Session is no longer active') : new NotFoundError('User not found');
    if(payload.sessionId && user.activeSessionId !== payload.sessionId) throw new AuthenticationError('This account is signed in from another device or browser');
    const sessionId=payload.sessionId || crypto.randomUUID();
    if(!user.activeSessionId){user.activeSessionId=sessionId;await user.save();}
    return this.generateTokens(user._id.toString(),user.email,user.role,sessionId);
  }
  async logout(userId:string):Promise<void> {
    await User.findByIdAndUpdate(userId,{$unset:{activeSessionId:''}});
  }
  async resetPassword(token:string,newPassword:string):Promise<void> {
    const user=await this.authRepository.findByPasswordResetToken(token); if(!user)throw new AuthenticationError('Invalid or expired password reset token');
    user.password=newPassword; await user.save(); await this.authRepository.completePasswordSetup(user._id.toString());
  }
  async validateResetToken(token:string):Promise<{valid:boolean;email?:string}> { const user=await this.authRepository.findByPasswordResetToken(token); return user?{valid:true,email:maskEmail(user.email)}:{valid:false}; }
  async requestPasswordReset(email:string):Promise<string> { const generic='If an account exists for this email, a password reset link has been sent.'; const user=await this.authRepository.findByEmail(email); if(!user)return generic; const token=await this.authRepository.setPasswordResetToken(user._id.toString()); void EmailService.sendPasswordResetEmail(user.email,token).catch(()=>{}); return generic; }
  async verifyEmail(token:string):Promise<void> { const user=await this.authRepository.findByEmailVerificationToken(token); if(!user)throw new AuthenticationError('Invalid or expired verification token'); await this.authRepository.verifyEmail(user._id.toString()); }
  async getCurrentUser(userId:string) { const user=await this.authRepository.findById(userId); if(!user)throw new NotFoundError('User not found'); return {id:user._id,email:user.email,fullName:user.fullName,phone:user.phone,avatarUrl:user.avatarUrl,location:user.location,investmentFocus:user.investmentFocus,assignedLeader:user.assignedLeader,notificationPreferences:user.notificationPreferences,role:user.role,emailVerified:user.emailVerified,isActive:user.isActive}; }
  async updateProfile(userId:string,updates:{fullName:string;email:string;phone:string;location:string;investmentFocus:string}) { const existing=await this.authRepository.findById(userId); if(!existing)throw new NotFoundError('User not found'); const emailChanged=updates.email.toLowerCase()!=existing.email; const updated=await this.authRepository.update(userId,{...updates,email:updates.email.toLowerCase(),...(emailChanged?{emailVerified:false}:{})}); return {fullName:updated.fullName,email:updated.email,phone:updated.phone,location:updated.location,investmentFocus:updated.investmentFocus,assignedLeader:updated.assignedLeader}; }
  async changePassword(userId:string,currentPassword:string,newPassword:string):Promise<void> { const user=await User.findById(userId).select('+password'); if(!user)throw new NotFoundError('User not found'); if(!await user.comparePassword(currentPassword))throw new AuthenticationError('Your current password is incorrect'); user.password=newPassword; await user.save(); }
  async updateNotificationPreference(userId:string,key:keyof import('@/modules/users/schemas/User.schema').INotificationPreferences,value:boolean) { const user=await this.authRepository.findById(userId); if(!user)throw new NotFoundError('User not found'); user.notificationPreferences[key]=value; await user.save(); return user.notificationPreferences; }
  private generateTokens(userId:string,email:string,role:string,sessionId:string):AuthTokens { const payload={userId,email,role,sessionId}; return {accessToken:JwtHelper.generateAccessToken(payload),refreshToken:JwtHelper.generateRefreshToken(payload)}; }
}
export const authService=new AuthService();
