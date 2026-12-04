import { Request, Response } from 'express';
import { authService } from '@/modules/auth/services/auth.service';
import { ResponseHandler } from '@/core/response/ResponseHandler';
import { AuthenticationError, AuthorizationError } from '@/core/errors/AppError';
import { registerSchema, loginSchema, refreshTokenSchema, emailVerificationSchema, forgotPasswordSchema, resetPasswordSchema, validateResetTokenSchema, updateProfileSchema, changePasswordSchema, updateNotificationPreferenceSchema } from '@/modules/auth/validators/auth.validators';
import logger from '@/core/logger/logger';

const ADMIN_ROLES=new Set(['admin','super_admin']);
const REFRESH_COOKIE_OPTIONS={httpOnly:true,secure:process.env.NODE_ENV==='production',sameSite:(process.env.NODE_ENV==='production?'none':'lax') as 'none'|'lax',maxAge:7*24*60*60*1000};

export class AuthController {
  async register(req:Request,res:Response){const{email,password,fullName,referralCode}=registerSchema.parse(req.body);const result=await authService.register(email,password,fullName,referralCode);ResponseHandler.created(res,'Registration successful',result)}
  async login(req:Request,res:Response){const{email,password,rememberMe}=loginSchema.parse(req.body);const result=await authService.login(email,password);if(rememberMe)res.cookie('refreshToken',result.tokens.refreshToken,REFRESH_COOKIE_OPTIONS);ResponseHandler.ok(res,'Login successful',result)}
  async adminLogin(req:Request,res:Response){const{email,password,rememberMe}=loginSchema.parse(req.body);const result=await authService.login(email,password);if(!ADMIN_ROLES.has(result.user.role))throw new AuthorizationError('This account does not have admin access');if(rememberMe)res.cookie('adminRefreshToken',result.tokens.refreshToken,REFRESH_COOKIE_OPTIONS);ResponseHandler.ok(res,'Login successful',result)}
  async refreshToken(req:Request,res:Response){const{refreshToken:body}=refreshTokenSchema.parse(req.body??{});const cookie=req.cookies?.refreshToken as string|undefined;const token=body||cookie;if(!token)throw new AuthenticationError('No refresh token provided');const tokens=await authService.refreshAccessToken(token);if(!body&&cookie)res.cookie('refreshToken',tokens.refreshToken,REFRESH_COOKIE_OPTIONS);ResponseHandler.ok(res,'Token refreshed',tokens)}
  async adminRefreshToken(req:Request,res:Response){const{refreshToken:body}=refreshTokenSchema.parse(req.body??{});const cookie=req.cookies?.adminRefreshToken as string|undefined;const token=body||cookie;if(!token)throw new AuthenticationError('No refresh token provided');const tokens=await authService.refreshAccessToken(token);if(!body&&cookie)res.cookie('adminRefreshToken',tokens.refreshToken,REFRESH_COOKIE_OPTIONS);ResponseHandler.ok(res,'Token refreshed',tokens)}
  async verifyEmail(req:Request,res:Response){await authService.verifyEmail(emailVerificationSchema.parse(req.body).token);ResponseHandler.ok(res,'Email verified successfully',{})}
  async forgotPassword(req:Request,res:Response){const message=await authService.requestPasswordReset(forgotPasswordSchema.parse(req.body).email);ResponseHandler.ok(res,message,{})}
  async resetPassword(req:Request,res:Response){const{token,newPassword}=resetPasswordSchema.parse(req.body);await authService.resetPassword(token,newPassword);ResponseHandler.ok(res,'Password reset successful',{})}
  async validateResetToken(req:Request,res:Response){const result=await authService.validateResetToken(validateResetTokenSchema.parse(req.body).token);ResponseHandler.ok(res,result.valid?'Link is valid':'Link is invalid or has expired',result)}
  async getCurrentUser(req:Request,res:Response){if(!req.user)return ResponseHandler.unauthorized(res);ResponseHandler.ok(res,'Current user retrieved',await authService.getCurrentUser(req.user.userId))}
  async updateProfile(req:Request,res:Response){if(!req.user)return ResponseHandler.unauthorized(res);ResponseHandler.ok(res,'Profile updated successfully',await authService.updateProfile(req.user.userId,updateProfileSchema.parse(req.body)))}
  async changePassword(req:Request,res:Response){if(!req.user)return ResponseHandler.unauthorized(res);const{currentPassword,newPassword}=changePasswordSchema.parse(req.body);await authService.changePassword(req.user.userId,currentPassword,newPassword);ResponseHandler.ok(res,'Password updated successfully',{})}
  async updateNotificationPreference(req:Request,res:Response){if(!req.user)return ResponseHandler.unauthorized(res);const{key,value}=updateNotificationPreferenceSchema.parse(req.body);ResponseHandler.ok(res,'Preference updated successfully',await authService.updateNotificationPreference(req.user.userId,key,value))}
  async logout(req:Request,res:Response){if(req.user)await authService.logout(req.user.userId);res.clearCookie('refreshToken',{httpOnly:true,secure:REFRESH_COOKIE_OPTIONS.secure,sameSite:REFRESH_COOKIE_OPTIONS.sameSite});ResponseHandler.ok(res,'Logout successful',{})}
  async adminLogout(req:Request,res:Response){if(req.user)await authService.logout(req.user.userId);res.clearCookie('adminRefreshToken',{httpOnly:true,secure:REFRESH_COOKIE_OPTIONS.secure,sameSite:REFRESH_COOKIE_OPTIONS.sameSite});ResponseHandler.ok(res,'Logout successful',{})}
}
export const authController=new AuthController();
