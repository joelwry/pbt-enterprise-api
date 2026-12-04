import { Request, Response, NextFunction } from 'express';
import { JwtHelper } from '@/core/auth/JwtHelper';
import { User } from '@/modules/users/schemas/User.schema';
import { AuthenticationError, AuthorizationError } from '@/core/errors/AppError';

declare global { namespace Express { interface Request { user?: import('@/core/auth/JwtHelper').JwtPayload } } }

export const authenticate = async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
  try {
    const token = extractToken(req);
    if (!token) throw new AuthenticationError('No token provided');
    const payload = JwtHelper.verifyAccessToken(token);
    if (payload.sessionId) {
      const user = await User.findById(payload.userId).select('activeSessionId isActive');
      if (!user || !user.isActive || user.activeSessionId !== payload.sessionId) {
        throw new AuthenticationError('This account is signed in from another device or browser');
      }
    }
    req.user = payload;
    next();
  } catch (error) {
    if (error instanceof AuthenticationError) throw error;
    throw new AuthenticationError('Invalid or expired token');
  }
};

export const authorize = (...allowedRoles: string[]) => (req: Request, _res: Response, next: NextFunction): void => {
  if (!req.user) throw new AuthenticationError('User not authenticated');
  if (!allowedRoles.includes(req.user.role)) throw new AuthorizationError('Insufficient permissions');
  next();
};

function extractToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header) return null;
  const parts = header.split(' ');
  return parts.length === 2 && parts[0] === 'Bearer' ? parts[1] : null;
}

export const optionalAuth = async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
  try {
    const token = extractToken(req);
    if (token) {
      const payload = JwtHelper.verifyAccessToken(token);
      if (!payload.sessionId) { req.user = payload; return next(); }
      const user = await User.findById(payload.userId).select('activeSessionId isActive');
      if (user?.isActive && user.activeSessionId === payload.sessionId) req.user = payload;
    }
  } catch { /* optional authentication intentionally continues anonymously */ }
  next();
};
