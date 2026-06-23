/**
 * Minimal Express server for oracle.oligocluster.com (port 3000).
 * Serves the k-mer-only frontend build and proxies API calls to
 * the full ORACLE+ backend on port 4000.
 */
const http = require('http')
const httpProxy = require('http-proxy')
const express = require('express')
const path = require('path')

const app = express()
const PORT = 3000

// Create raw HTTP proxy for API requests (preserves POST body)
const apiProxy = httpProxy.createProxyServer({
  target: 'http://localhost:4000',
  changeOrigin: true,
  proxyTimeout: 300000,
})

apiProxy.on('error', (err, req, res) => {
  console.error('[K-mer Proxy] Error:', err.message)
  if (res.writeHead) {
    res.writeHead(502, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ success: false, message: 'Backend unavailable' }))
  }
})

// Proxy all /api requests — restore prefix stripped by Express
app.use('/api', (req, res) => {
  req.url = '/api' + req.url  // Express strips /api prefix
  apiProxy.web(req, res, { target: 'http://localhost:4000' })
})

// Serve k-mer-only frontend
const frontendDir = path.resolve(__dirname, '../frontend/dist-kmer-only')
app.use(express.static(frontendDir))
app.get(/^(?!\/api\/).*/, (_req, res) => {
  res.sendFile(path.join(frontendDir, 'index.html'))
})

const server = app.listen(PORT, () => {
  console.log(`[ORACLE K-mer] oracle.oligocluster.com on port ${PORT}`)
})

// Handle server-level errors
server.on('error', (err) => {
  console.error('[K-mer Server] Fatal:', err.message)
  process.exit(1)
})
