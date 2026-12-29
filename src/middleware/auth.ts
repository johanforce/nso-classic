import type { Request, Response, NextFunction } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../lib/firebase-admin.ts';

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
}

export async function verifyFirebaseBearer(headerValue: string | undefined): Promise<DecodedIdToken | null> {
  if (!headerValue || !headerValue.startsWith('Bearer ')) return null;
  const token = headerValue.slice('Bearer '.length).trim();
  if (!token) return null;
  try {
    return await adminAuth.verifyIdToken(token);
  } catch (error) {
    console.error('Error verifying Firebase ID token:', error);
    return null;
  }
}

export const requireFirebaseAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const decoded = await verifyFirebaseBearer(req.headers.authorization);
  if (!decoded) {
    res.status(401).json({ error: 'Chưa xác thực tài khoản Google.' });
    return;
  }
  req.user = decoded;
  next();
};
