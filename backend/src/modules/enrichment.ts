import { Router, Request, Response } from 'express'

export const enrichRouter = Router()

interface RoundInput {
  label: string
  sequences: string[]
  readCounts: number[]
}

enrichRouter.post('/analyze', async (req: Request, res: Response) => {
  const { rounds } = req.body as { rounds: RoundInput[] }

  if (!rounds || !Array.isArray(rounds) || rounds.length < 2) {
    res.status(400).json({ success: false, message: 'At least 2 rounds required' })
    return
  }

  for (const r of rounds) {
    if (!r.sequences || !Array.isArray(r.sequences) || r.sequences.length < 3) {
      res.status(400).json({ success: false, message: `Round "${r.label}" has fewer than 3 sequences` })
      return
    }
  }

  try {
    // 1. Build cross-round sequence index
    const seqMap = new Map<string, Map<string, number>>() // seq -> roundLabel -> readCount
    const allUniqueSeqs: string[] = []

    for (const round of rounds) {
      for (let i = 0; i < round.sequences.length; i++) {
        const seq = round.sequences[i]
        const count = round.readCounts?.[i] ?? 1
        if (!seqMap.has(seq)) {
          seqMap.set(seq, new Map())
          allUniqueSeqs.push(seq)
        }
        seqMap.get(seq)!.set(round.label, (seqMap.get(seq)!.get(round.label) || 0) + count)
      }
    }

    const n = allUniqueSeqs.length
    if (n < 3) {
      res.status(400).json({ success: false, message: 'Need at least 3 unique sequences across rounds' })
      return
    }

    // 2. Call Python clustering service for structure profile clustering
    const clusterResp = await fetch('http://localhost:4003/profile_cluster', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sequences: allUniqueSeqs,
        readCounts: allUniqueSeqs.map(s => {
          let total = 0
          for (const round of rounds) {
            total += seqMap.get(s)?.get(round.label) || 0
          }
          return total
        }),
        maxClusters: 20,
      }),
      signal: AbortSignal.timeout(300000),
    })

    if (!clusterResp.ok) {
      const errText = await clusterResp.text().catch(() => '')
      throw new Error(`Clustering service returned ${clusterResp.status}: ${errText.slice(0, 200)}`)
    }

    const clusterResult: any = await clusterResp.json()
    if (!clusterResult.success) {
      throw new Error(`Clustering failed: ${clusterResult.message || 'unknown'}`)
    }

    const labels: number[] = clusterResult.labels
    const nClusters: number = clusterResult.n_clusters
    const method: string = clusterResult.method
    const silhouette: number = clusterResult.metrics?.silhouette ?? 0
    const quality = silhouette > 0.5 ? 'strong' : silhouette > 0.25 ? 'moderate' : 'weak'

    // 3. Per-cluster enrichment calculation
    const roundLabels = rounds.map(r => r.label)
    const firstRound = roundLabels[0]
    const lastRound = roundLabels[roundLabels.length - 1]

    // Total reads per round
    const roundTotals = new Map<string, number>()
    for (const round of rounds) {
      const total = round.readCounts?.reduce((a: number, b: number) => a + b, 0) ?? round.sequences.length
      roundTotals.set(round.label, total)
    }

    // Aggregate read counts per cluster per round
    const clusterRoundCounts: Map<number, Map<string, number>> = new Map()
    for (let i = 0; i < n; i++) {
      const label = labels[i]
      if (!clusterRoundCounts.has(label)) {
        clusterRoundCounts.set(label, new Map())
        for (const rl of roundLabels) {
          clusterRoundCounts.get(label)!.set(rl, 0)
        }
      }
      const seq = allUniqueSeqs[i]
      for (const rl of roundLabels) {
        const count = seqMap.get(seq)?.get(rl) || 0
        clusterRoundCounts.get(label)!.set(
          rl,
          (clusterRoundCounts.get(label)!.get(rl) || 0) + count
        )
      }
    }

    // Calculate fold change and direction per cluster
    const clusterFoldChanges: number[] = []
    const clusterDirections: string[] = []
    const clusterSizes: number[] = []

    for (let c = 0; c < nClusters; c++) {
      const counts = clusterRoundCounts.get(c)
      clusterSizes.push(labels.filter((l: number) => l === c).length)

      if (!counts) {
        clusterFoldChanges.push(1)
        clusterDirections.push('flat')
        continue
      }

      const firstPct = (counts.get(firstRound) || 0) / (roundTotals.get(firstRound) || 1)
      const lastPct = (counts.get(lastRound) || 0) / (roundTotals.get(lastRound) || 1)

      if (firstPct === 0 && lastPct === 0) {
        clusterFoldChanges.push(1)
        clusterDirections.push('flat')
      } else if (firstPct === 0) {
        clusterFoldChanges.push(100)
        clusterDirections.push('up')
      } else {
        const fold = lastPct / firstPct
        clusterFoldChanges.push(Math.min(fold, 100))
        if (fold >= 2) clusterDirections.push('up')
        else if (fold <= 0.5) clusterDirections.push('down')
        else clusterDirections.push('flat')
      }
    }

    res.json({
      success: true,
      n,
      nClusters,
      method,
      silhouetteScore: silhouette,
      quality,
      roundLabels,
      clusterSizes,
      enrichment: {
        clusterFoldChanges,
        clusterDirections,
        roundLabels,
      },
    })
  } catch (err: any) {
    const isConnRefused = err.message?.includes('ECONNREFUSED') || err.message?.includes('fetch failed')
    const msg = isConnRefused
      ? 'Analysis service (port 4003) is not running. Please restart the application.'
      : `Enrichment error: ${err.message}`
    res.status(503).json({ success: false, message: msg })
  }
})
