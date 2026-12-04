import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { createSession, deleteSession, findUserById, getValidSession } from './db.ts';

const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 14; // 14 days

export interface AuthenticatedRequest extends Request {
  userId?: string;
  sessionId?: string;
}

export function hashPassword(password: string, existingSalt?: string): { hash: string; salt: string } {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash: derived, salt };
}

export function verifyPassword(password: string, storedHash: string, salt: string): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(storedHash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function signSessionId(sessionId: string): string {
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(sessionId).digest('hex');
  return `${sessionId}.${sig}`;
}

function verifySessionToken(token: string): string | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [sessionId, sig] = parts;
  if (!sessionId || !sig || !/^[a-f0-9-]+$/i.test(sessionId)) return null;

  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(sessionId).digest('hex');
  const a = Buffer.from(sig, 'hex');
  const b = Buffer.from(expectedSig, 'hex');
  if (a.length !== b.length) return null;
  if (!crypto.timingSafeEqual(a, b)) return null;
  return sessionId;
}

export function issueSessionToken(userId: string): { token: string; sessionId: string } {
  const now = Date.now();
  const sessionId = crypto.randomUUID();
  createSession(sessionId, userId, now + SESSION_TTL_MS, now);
  return { token: signSessionId(sessionId), sessionId };
}

export function revokeSessionToken(token: string): void {
  const sessionId = verifySessionToken(token);
  if (sessionId) {
    deleteSession(sessionId);
  }
}

function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  return authHeader.slice(7).trim() || null;
}

export function optionalAuth(req: AuthenticatedRequest, _res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!token) {
    next();
    return;
  }

  const sessionId = verifySessionToken(token);
  if (!sessionId) {
    next();
    return;
  }

  const session = getValidSession(sessionId, Date.now());
  if (!session) {
    next();
    return;
  }

  const user = findUserById(session.userId);
  if (!user) {
    next();
    return;
  }

  req.userId = user.id;
  req.sessionId = sessionId;
  next();
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  optionalAuth(req, res, () => {
    if (!req.userId) {
      res.status(401).json({ error: 'Authentication required. Please sign in to continue.' });
      return;
    }
    next();
  });
}

export function issueWorkspaceToken(): { token: string; workspaceId: string } {
  const workspaceId = crypto.randomUUID();
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(`ws:${workspaceId}`)
    .digest('hex');
  return { token: `${workspaceId}.${sig}`, workspaceId };
}

export function verifyWorkspaceToken(token: string): string | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [workspaceId, sig] = parts;
  if (!workspaceId || !sig || !/^[a-f0-9-]+$/i.test(workspaceId)) return null;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(`ws:${workspaceId}`)
    .digest('hex');
  const a = Buffer.from(sig, 'hex');
  const b = Buffer.from(expectedSig, 'hex');
  if (a.length !== b.length) return null;
  if (!crypto.timingSafeEqual(a, b)) return null;
  return workspaceId;
}

export function resolveProviderOwnerKey(req: AuthenticatedRequest): string | null {
  if (req.userId) {
    return `user:${req.userId}`;
  }
  const wsHeader = req.headers['x-mirai-workspace'];
  if (typeof wsHeader === 'string' && wsHeader.trim()) {
    const wsId = verifyWorkspaceToken(wsHeader.trim());
    if (wsId) {
      return `guest:${wsId}`;
    }
  }
  return null;
}
