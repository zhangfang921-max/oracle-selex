/**
 * Minimal Express server for oracle.oligocluster.com (port 3000).
 * Serves the k-mer-only frontend build and proxies API calls to
 * the full ORACLE+ backend on port 4000.
 */
const express = require('express')
const { createProxyMiddleware } = require('http-proxy-middleware')
const path = require('path')

const app = express()
const PORT = 3000

// Proxy all /api requests to the main ORACLE+ backend
app.use('/api', createProxyMiddleware({
  target: 'http://localhost:4000',
  changeOrigin: true,
  timeout: 300000,
}))

// Serve k-mer-only frontend
const frontendDir = path.resolve(__dirname, '../frontend/dist-kmer-only')
app.use(express.static(frontendDir))
app.get(/^(?!\/api\/).*/, (_req, res) => {
  res.sendFile(path.join(frontendDir, 'index.html'))
})

app.listen(PORT, () => {
  console.log(`[ORACLE K-mer] oracle.oligocluster.com on port ${PORT}`)
})
