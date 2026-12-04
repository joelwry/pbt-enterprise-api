import { Session } from '@/modules/sessions/schemas/Session.schema';
import { Types } from 'mongoose';
import crypto from 'crypto';
import { AppError } from '@/core/errors/AppError';
import logger from '@/core/logger/logger';
export class SessionService {
  private hashToken(token:string){return crypto.createHash('sha256').update(token).digest('hex')}
  async createSession(userId:string,refreshToken:string,ipAddress:string,userAgent:string,deviceId?:string){
    const expiresAt=new Date();expiresAt.setDate(expiresAt.getDate()+7);
    try{return await new Session({userId:new Types.ObjectId(userId),deviceId:deviceId?new Types.ObjectId(deviceId):undefined,refreshTokenHash:this.hashToken(refreshToken),refreshTokenExpiresAt:expiresAt,ipAddress,userAgent,isActive:true,lastActivityAt:new Date(),expiresAt}).save()}
    catch(error){logger.error('Failed to create session',{userId,error});throw new AppError(500,'Failed to create session',['ERR_5006'])}
  }
  async verifyRefreshToken(userId:string,refreshToken:string){const session=await Session.findOne({userId:new Types.ObjectId(userId),refreshTokenHash:this.hashToken(refreshToken),isActive:true,refreshTokenExpiresAt:{$gt:new Date()}});if(!session)throw new AppError(401,'Invalid or expired refresh token',['ERR_2011']);session.lastActivityAt=new Date();await session.save();return session;}
  async rotateRefreshToken(userId:string,oldToken:string,newToken:string,ip:string,agent:string){const old=await this.verifyRefreshToken(userId,oldToken);old.isActive=false;await old.save();return this.createSession(userId,newToken,ip,agent);}
  async getUserSessions(userId:string){return Session.find({userId:new Types.ObjectId(userId),isActive:true}).sort({lastActivityAt:-1})}
  async terminateSession(userId:string,sessionId:string){const result=await Session.updateOne({_id:new Types.ObjectId(sessionId),userId:new Types.ObjectId(userId)},{isActive:false});if(!result.matchedCount)throw new AppError(404,'Session not found',['ERR_4010'])}
  async terminateAllSessions(userId:string){const result=await Session.updateMany({userId:new Types.ObjectId(userId)},{isActive:false});return result.modifiedCount}
  async updateSessionActivity(sessionId:string){try{await Session.updateOne({_id:new Types.ObjectId(sessionId)},{lastActivityAt:new Date()})}catch(error){logger.error('Failed to update session activity',{sessionId,error})}}
  async cleanExpiredSessions(){try{const result=await Session.deleteMany({expiresAt:{$lt:new Date()}});return result.deletedCount??0}catch(error){logger.error('Failed to clean expired sessions',{error});return 0}}
}
export const sessionService=new SessionService();
