import { Request, Response, NextFunction } from 'express'
import { env } from '../config/env'

/**
 * Shared-access-token guard.
 * When ACCESS_TOKEN is configured, every protected route requires
 * `Authorization: Bearer <token>` to match. When it is not configured
 * (e.g. local development), the guard passes through.
 */
export const authMiddleware = (req: Request, res: Response, next: NextFunction) => {
  if (!env.ACCESS_TOKEN) {
    next()
    return
  }
  const header = req.headers.authorization
  const token = header?.replace(/^Bearer\s+/i, '')
  if (token !== env.ACCESS_TOKEN) {
    res.status(401).json({ error: 'Unauthorized' })
    return
  }
  next()
}
