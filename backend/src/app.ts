import express, { Application } from 'express'
import cors from 'cors'
import compression from 'compression'
import rateLimit from 'express-rate-limit'
import 'express-async-errors'
import path from 'path'
import { env } from './config/env'
import { errorHandler } from './middleware/errorHandler'
import { httpLogger } from './middleware/logger'
import { authMiddleware } from './middleware/auth'
import { systemRouter } from './modules/system'
import { authRouter } from './modules/auth'
import { analysisRouter } from './modules/analysis'
import { enrichRouter } from './modules/enrichment'

export const createApp = (): Application => {
  const app = express()

  // Enable BigInt JSON serialization (Prisma returns BigInt for large integer columns)
  app.set('json replacer', (_key: string, value: unknown) =>
    typeof value === 'bigint' ? Number(value) : value
  )

  // HTTP request logging
  app.use(httpLogger)

  app.use(
    cors({
      origin: env.CORS_ORIGIN === '*' ? '*' : env.CORS_ORIGIN,
      credentials: env.CORS_ORIGIN !== '*',
    })
  )

  // Rate limiting — protects against DoS on compute-intensive endpoints.
  // Progress polling is exempted: it is a lightweight read that fires once a
  // second while an analysis runs, and counting it against the shared quota
  // means a single long analysis (30s -> 30 polls) can trip the limiter and
  // 429 its own POST. The compute-heavy endpoints are still protected.
  const apiLimiter = rateLimit({
    windowMs: env.RATE_LIMIT_WINDOW_MS,
    max: env.RATE_LIMIT_MAX_REQUESTS,
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) => /\/progress(\?|$)/.test(req.originalUrl || req.url || ''),
    message: { error: 'Too many requests, please try again later.' },
  })

  // Body parsing and compression
  app.use(express.json({ limit: '100mb' }))
  app.use(express.urlencoded({ extended: true, limit: '100mb' }))
  app.use(compression())

  // API routes — apply rate limiting to analysis and enrich endpoints
  app.use(env.API_PREFIX, systemRouter)
  app.use(`${env.API_PREFIX}/auth`, authRouter)
  app.use(`${env.API_PREFIX}/analysis`, apiLimiter, authMiddleware, analysisRouter)
  app.use(`${env.API_PREFIX}/enrich`, apiLimiter, authMiddleware, enrichRouter)

  // Serve React frontend (production build)
  app.use(express.static(path.resolve(__dirname, '../../frontend/dist')))
  app.get(/^(?!\/api\/).*/, (_req, res) => {
    res.sendFile(path.resolve(__dirname, '../../frontend/dist/index.html'))
  })

  // Error handling
  app.use(errorHandler)

  return app
}
