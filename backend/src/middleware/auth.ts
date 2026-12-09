import { Request, Response, NextFunction } from 'express'
import jwt from 'jsonwebtoken'
import { env } from '../config/env'

export interface AuthUser {
  userId: string
  username: string
  role: string
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser
    }
  }
}

/**
 * Dual auth guard: JWT (web users) first, then shared access token (scripts).
 * If neither JWT_SECRET nor ACCESS_TOKEN is configured, passes through
 * (local development).
 */
export const authMiddleware = (req: Request, res: Response, next: NextFunction) => {
  const header = req.headers.authorization
  const token = header?.replace(/^Bearer\s+/i, '')

  // 1. JWT (web users)
  if (token && env.JWT_SECRET) {
    try {
      const payload = jwt.verify(token, env.JWT_SECRET) as AuthUser
      req.user = { userId: payload.userId, username: payload.username, role: payload.role }
      next()
      return
    } catch {
      // invalid/expired JWT — fall through to shared token
    }
  }

  // 2. Shared access token (scripts / automation)
  if (env.ACCESS_TOKEN && token === env.ACCESS_TOKEN) {
    next()
    return
  }

  // 3. Neither configured — development passthrough
  if (!env.ACCESS_TOKEN && !env.JWT_SECRET) {
    next()
    return
  }

  res.status(401).json({ error: 'Unauthorized' })
}
