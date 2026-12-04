import crypto from 'crypto';

export interface IActiveSessionJwtPayload {
  userId: string;
  email: string;
  role: string;
  sessionId: string;
  iat?: number;
  exp?: number;
}

export function createSessionId(): string {
  return crypto.randomUUID();
}
