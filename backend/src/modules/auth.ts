import { Router, Request, Response } from 'express'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { prisma } from '../config/database'
import { env } from '../config/env'
import { authMiddleware } from '../middleware/auth'

export const authRouter = Router()

// POST /auth/login
authRouter.post('/login', async (req: Request, res: Response) => {
  const { username, password } = req.body
  if (!username || !password) {
    res.status(400).json({ success: false, message: 'Username and password required' })
    return
  }

  const user = await prisma.user.findUnique({ where: { username } })
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    res.status(401).json({ success: false, message: 'Invalid credentials' })
    return
  }

  if (!env.JWT_SECRET) {
    res.status(500).json({ success: false, message: 'JWT_SECRET not configured' })
    return
  }

  const token = jwt.sign(
    { userId: user.id, username: user.username, role: user.role },
    env.JWT_SECRET,
    { expiresIn: '7d' },
  )

  res.json({
    success: true,
    token,
    user: { id: user.id, username: user.username, email: user.email, role: user.role },
  })
})

// POST /auth/register — self-service email registration
authRouter.post('/register', async (req: Request, res: Response) => {
  const { username, email, password } = req.body
  if (!username || !email || !password) {
    res.status(400).json({ success: false, message: 'Username, email and password required' })
    return
  }

  const existing = await prisma.user.findFirst({ where: { OR: [{ username }, { email }] } })
  if (existing) {
    res.status(409).json({ success: false, message: 'Username or email already registered' })
    return
  }

  const passwordHash = await bcrypt.hash(password, 10)
  const user = await prisma.user.create({
    data: { username, email, passwordHash, role: 'member' },
  })

  if (!env.JWT_SECRET) {
    res.status(500).json({ success: false, message: 'JWT_SECRET not configured' })
    return
  }

  const token = jwt.sign(
    { userId: user.id, username: user.username, role: user.role },
    env.JWT_SECRET,
    { expiresIn: '7d' },
  )

  res.json({
    success: true,
    token,
    user: { id: user.id, username: user.username, email: user.email, role: user.role },
  })
})

// GET /auth/me — returns the authenticated user
authRouter.get('/me', authMiddleware, async (req: Request, res: Response) => {
  if (!req.user) {
    res.status(401).json({ success: false, message: 'Not authenticated' })
    return
  }
  res.json({ success: true, user: req.user })
})

// POST /auth/change-password — user changes own password (requires current password)
authRouter.post('/change-password', authMiddleware, async (req: Request, res: Response) => {
  const { oldPassword, newPassword } = req.body
  if (!oldPassword || !newPassword) {
    res.status(400).json({ success: false, message: 'Current and new password required' })
    return
  }
  if (!req.user) {
    res.status(401).json({ success: false, message: 'Not authenticated' })
    return
  }

  const user = await prisma.user.findUnique({ where: { id: req.user.userId } })
  if (!user || !(await bcrypt.compare(oldPassword, user.passwordHash))) {
    res.status(401).json({ success: false, message: 'Current password is incorrect' })
    return
  }

  const passwordHash = await bcrypt.hash(newPassword, 10)
  await prisma.user.update({ where: { id: req.user.userId }, data: { passwordHash } })
  res.json({ success: true, message: 'Password updated' })
})
