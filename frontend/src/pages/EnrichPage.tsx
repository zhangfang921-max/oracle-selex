import { useState, Fragment } from 'react'
import { FadeIn } from '@/components/MotionPrimitives'
import { ArrowLeft, Upload, FlaskConical, TrendingUp, TrendingDown, Minus, Loader2, AlertCircle } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { ClusterEnrichmentTrajectory } from '@/components/analysis/ClusterEnrichmentTrajectory'

interface RoundFile {
  file: File | null
  round: string
}

interface RoundData {
  label: string
  sequences: string[]
  readCounts: number[]
}

interface EnrichResult {
  success: boolean
  message?: string
  // Backend returns numClusters; the previous `nClusters` field never existed
  // on the response, so the results header rendered "undefined clusters".
  numClusters: number
  method: string
  silhouetteScore: number
  quality: string
  clusterIds: number[]
  sequences: string[]
  enrichment: {
    clusterFoldChanges: number[]
    clusterDirections: string[]
    roundLabels: string[]
    // Added when depth normalisation landed. Optional so an older backend
    // response still type-checks.
    clusterTrajectories?: number[][]
    clusterMemberCounts?: number[][]
    clusterMonotonic?: boolean[]
    clusterSizes?: number[]
    roundTotals?: number[]
    normalization?: string
  }
  roundLabels: string[]
  n: number
}

function parseFasta(text: string): { sequences: string[]; counts: number[] } {
  const seqMap = new Map<string, number>()
  const lines = text.split('\n')
  let currentSeq = ''
  let currentCount = 1

  for (const line of lines) {
    const trimmed = line.trim()
    if (trimmed.startsWith('>')) {
      // Save previous sequence
      if (currentSeq) {
        seqMap.set(currentSeq, (seqMap.get(currentSeq) || 0) + currentCount)
        currentSeq = ''
      }
      // Try to extract read count from header
      // Format: >seq_id-481  or  >seq_id count=481  or  >seq_id (481)
      currentCount = 1
      const countMatch = trimmed.match(/[-_](\d+)$/) || trimmed.match(/count[=:](\d+)/i) || trimmed.match(/\((\d+)\)$/)
      if (countMatch) {
        const parsed = parseInt(countMatch[1], 10)
        if (parsed > 0) currentCount = parsed
      }
    } else if (trimmed && !trimmed.startsWith('@') && !trimmed.startsWith('+')) {
      currentSeq += trimmed.replace(/\s/g, '')
    }
  }
  if (currentSeq) {
    seqMap.set(currentSeq, (seqMap.get(currentSeq) || 0) + currentCount)
  }

  return {
    sequences: Array.from(seqMap.keys()),
    counts: Array.from(seqMap.values()),
  }
}

function parseFastq(text: string): { sequences: string[]; counts: number[] } {
  const seqMap = new Map<string, number>()
  const lines = text.split('\n')

  for (let i = 0; i < lines.length; i += 4) {
    if (i + 1 >= lines.length) break
    const seq = lines[i + 1].trim().replace(/\s/g, '')
    if (seq && !seq.startsWith('+')) {
      seqMap.set(seq, (seqMap.get(seq) || 0) + 1)
    }
  }

  return {
    sequences: Array.from(seqMap.keys()),
    counts: Array.from(seqMap.values()),
  }
}

function detectFormat(text: string): 'fasta' | 'fastq' {
  const firstLine = text.split('\n')[0]?.trim() || ''
  if (firstLine.startsWith('@')) return 'fastq'
  return 'fasta'
}

async function parseFile(file: File): Promise<{ sequences: string[]; counts: number[] }> {
  const text = await file.text()
  const format = detectFormat(text)
  if (format === 'fastq') return parseFastq(text)
  return parseFasta(text)
}

function DirectionIcon({ direction }: { direction: string }) {
  if (direction === 'up') return <TrendingUp size={14} className="text-emerald-500" />
  if (direction === 'down') return <TrendingDown size={14} className="text-red-500" />
  return <Minus size={14} className="text-muted-foreground" />
}

export default function EnrichPage() {
  const navigate = useNavigate()
  const [rounds, setRounds] = useState<RoundFile[]>([
    { file: null, round: 'R1' },
    { file: null, round: 'R2' },
    { file: null, round: 'R3' },
  ])
  const [analyzing, setAnalyzing] = useState(false)
  const [result, setResult] = useState<EnrichResult | null>(null)
  const [error, setError] = useState('')
  const [expandedCluster, setExpandedCluster] = useState<number | null>(null)
  const [topN, setTopN] = useState(500)

  const addRound = () => setRounds([...rounds, { file: null, round: `R${rounds.length + 1}` }])

  const removeRound = (idx: number) => {
    if (rounds.length <= 2) return
    setRounds(rounds.filter((_, i) => i !== idx).map((r, i) => ({ ...r, round: `R${i + 1}` })))
  }

  const updateFile = (idx: number, file: File | null) => {
    const next = [...rounds]
    next[idx] = { ...next[idx], file }
    setRounds(next)
  }

  const updateRound = (idx: number, label: string) => {
    const next = [...rounds]
    next[idx] = { ...next[idx], round: label }
    setRounds(next)
  }

  const allFilled = rounds.every(r => r.file !== null)

  const handleAnalyze = async () => {
    setError('')
    setResult(null)
    setAnalyzing(true)

    try {
      // Parse all files
      const roundData: RoundData[] = []
      for (const r of rounds) {
        if (!r.file) continue
        console.log(`[Enrich] Parsing ${r.round}: ${r.file.name} (${(r.file.size / 1024).toFixed(1)} KB)`)
        const parsed = await parseFile(r.file)
        console.log(`[Enrich] ${r.round}: ${parsed.sequences.length} sequences, total reads: ${parsed.counts.reduce((a,b) => a+b, 0)}`)
        roundData.push({ label: r.round, sequences: parsed.sequences, readCounts: parsed.counts })
      }

      if (roundData.length < 2) {
        setError('Need at least 2 rounds with valid files')
        setAnalyzing(false)
        return
      }

      // Call API
      console.log(`[Enrich] Sending ${roundData.length} rounds to API...`)
      const resp = await fetch('/api/analysis/enrich/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rounds: roundData, topN }),
      })

      console.log(`[Enrich] API response: ${resp.status} ${resp.statusText}`)
      const json = await resp.json()
      if (!json.success) {
        console.error('[Enrich] API error:', json.message)
        setError(json.message || 'Analysis failed')
      } else {
        console.log(`[Enrich] Success: ${json.numClusters} clusters, ${json.enrichment?.clusterFoldChanges?.length || 0} fold-changes`)
        setResult(json)
      }
    } catch (e: any) {
      console.error('[Enrich] Exception:', e.message, e.stack)
      setError(e.message || 'Network error')
    } finally {
      setAnalyzing(false)
    }
  }

  return (
    <div style={{ minHeight: '100vh', background: 'var(--background)' }}>
      <div style={{ maxWidth: 880, margin: '0 auto', padding: '60px 24px' }}>
        <button
          onClick={() => navigate('/')}
          className="flex items-center text-muted-foreground hover:text-foreground transition-colors mb-8"
          style={{ gap: 6, fontSize: 'var(--font-size-small)' }}
        >
          <ArrowLeft size={16} />
          Back to ORACLE+
        </button>

        <FadeIn>
          <div className="flex items-center mb-2" style={{ gap: 10 }}>
            <div className="flex items-center justify-center rounded-xl"
              style={{ width: 44, height: 44, background: 'color-mix(in oklch, var(--primary) 12%, transparent)', color: 'var(--primary)' }}>
              <TrendingUp size={22} />
            </div>
            <div>
              <h1 className="font-bold" style={{ fontSize: 'var(--font-size-headline)', fontFamily: 'var(--font-family-heading)', letterSpacing: 'var(--letter-spacing-tight)' }}>
                Cross-Round Enrichment Analysis
              </h1>
              <p className="text-muted-foreground" style={{ fontSize: 'var(--font-size-small)', marginTop: 2 }}>
                Track sequence enrichment across SELEX rounds
              </p>
            </div>
          </div>
        </FadeIn>

        <FadeIn>
          <div className="rounded-xl border border-border/50 mt-8" style={{ padding: 28, background: 'var(--glass-bg)', backdropFilter: 'blur(var(--glass-blur))' }}>
            <div className="flex items-center mb-5" style={{ gap: 8 }}>
              <Upload size={16} className="text-muted-foreground" />
              <span className="font-semibold" style={{ fontSize: 'var(--font-size-body)' }}>Upload SELEX Round Data</span>
            </div>

            <p className="text-muted-foreground mb-6" style={{ fontSize: 'var(--font-size-small)' }}>
              Upload FASTQ or FASTA files for each round. Sequences are matched across rounds by exact match. Sequences absent in a round are treated as zero reads.
            </p>
            <p className="text-muted-foreground" style={{ fontSize: 'var(--font-size-small)', marginBottom: 18 }}>
              <strong>Order matters:</strong> list rounds from earliest to latest, so the first box is the earliest
              round and the last box is the final round. Fold change is computed as last round over first round on
              depth-normalised abundance, so uploading the rounds in reverse inverts every result. Round labels are
              free text, rename them to match your own scheme (R0, R3, cycle5 ...) without changing the order.
            </p>

            {rounds.map((r, idx) => (
              <div key={idx} className="flex items-center rounded-lg border border-border/30 mb-3"
                style={{ padding: '12px 16px', gap: 12, background: 'var(--background)' }}>
                <input type="text" value={r.round} onChange={e => updateRound(idx, e.target.value)}
                  className="font-mono font-bold text-center rounded border border-border/50 bg-transparent"
                  style={{ width: 56, padding: '6px 0', fontSize: 'var(--font-size-small)' }} />
                <div className="flex-1">
                  <input type="file" accept=".fastq,.fasta,.fq,.fa,.txt" onChange={e => updateFile(idx, e.target.files?.[0] || null)}
                    style={{ fontSize: 'var(--font-size-small)', width: '100%' }} />
                </div>
                {rounds.length > 2 && (
                  <button onClick={() => removeRound(idx)} className="text-muted-foreground hover:text-red-500 transition-colors"
                    style={{ fontSize: 'var(--font-size-small)', flexShrink: 0 }}>Remove</button>
                )}
              </div>
            ))}

            <button onClick={addRound} className="text-muted-foreground hover:text-foreground transition-colors flex items-center"
              style={{ gap: 6, fontSize: 'var(--font-size-small)', marginTop: 4 }}>+ Add round</button>

            <div className="flex items-center mt-4" style={{ gap: 12 }}>
              <label className="text-muted-foreground flex items-center" style={{ gap: 6, fontSize: 'var(--font-size-small)' }}>
                <span>TopN:</span>
                <input type="number" min={50} max={5000} step={50} value={topN}
                  onChange={e => setTopN(parseInt(e.target.value) || 500)}
                  className="rounded border border-border/50 bg-transparent text-center font-mono"
                  style={{ width: 72, padding: '4px 6px', fontSize: 'var(--font-size-small)' }} />
              </label>
              <span className="text-muted-foreground" style={{ fontSize: 'var(--font-size-tiny)' }}>
                sequences retained before clustering
              </span>
            </div>

            <div style={{ marginTop: 24 }}>
              <button onClick={handleAnalyze} disabled={!allFilled || analyzing}
                className="flex items-center justify-center font-semibold rounded-xl transition-all"
                style={{
                  width: '100%', padding: '14px 0', gap: 8, fontSize: 'var(--font-size-body)',
                  background: allFilled ? 'var(--primary)' : 'var(--muted)',
                  color: allFilled ? 'var(--primary-foreground)' : 'var(--muted-foreground)',
                  cursor: allFilled ? 'pointer' : 'not-allowed', opacity: allFilled ? 1 : 0.5,
                }}>
                {analyzing ? <Loader2 size={18} className="animate-spin" /> : <FlaskConical size={18} />}
                {analyzing ? 'Analyzing...' : 'Analyze Enrichment'}
              </button>
            </div>
          </div>
        </FadeIn>

        {error && (
          <div className="rounded-xl border border-red-500/30 mt-8 flex items-center" style={{ padding: 16, gap: 10, background: 'color-mix(in oklch, #ef4444 8%, transparent)' }}>
              <AlertCircle size={16} className="text-red-500" />
              <span className="text-red-600" style={{ fontSize: 'var(--font-size-small)' }}>{error}</span>
            </div>
        )}

        {result && (
          <div className="rounded-xl border border-border/50 mt-8" style={{ padding: 28, background: 'var(--glass-bg)', backdropFilter: 'blur(var(--glass-blur))' }}>
              <div className="flex items-center justify-between mb-4">
                <span className="font-semibold" style={{ fontSize: 'var(--font-size-body)' }}>Enrichment Results</span>
                <span className="text-muted-foreground" style={{ fontSize: 'var(--font-size-small)' }}>
                  {result.n} sequences · {result.numClusters} clusters · {result.method}
                </span>
              </div>

              {/* Silhouette badge */}
              <div className="flex items-center mb-6" style={{ gap: 10 }}>
                <span className="text-xs text-muted-foreground">Silhouette:</span>
                <span className="text-sm font-bold tabular-nums">{result.silhouetteScore.toFixed(3)}</span>
                <span className={`text-xs font-semibold px-2 py-0.5 rounded-full border ${
                  result.quality === 'strong' ? 'text-emerald-700 bg-emerald-500/10 border-emerald-500/30' :
                  result.quality === 'moderate' ? 'text-blue-700 bg-blue-500/10 border-blue-500/30' :
                  'text-amber-700 bg-amber-500/10 border-amber-500/30'
                }`}>{result.quality}</span>
              </div>

              {/* Cross-round trajectory */}
              {result.enrichment.clusterTrajectories &&
                result.enrichment.clusterTrajectories.length > 0 && (
                  <ClusterEnrichmentTrajectory
                    roundLabels={result.enrichment.roundLabels || result.roundLabels}
                    trajectories={result.enrichment.clusterTrajectories}
                    directions={result.enrichment.clusterDirections}
                    foldChanges={result.enrichment.clusterFoldChanges}
                    clusterSizes={
                      result.enrichment.clusterSizes ||
                      result.enrichment.clusterFoldChanges.map(() => 0)
                    }
                    monotonic={result.enrichment.clusterMonotonic}
                  />
                )}

              {/* Sequencing depth per round — makes the normalisation explicit */}
              {result.enrichment.roundTotals && result.enrichment.roundTotals.length > 0 && (
                <div
                  className="rounded-lg border border-border/40"
                  style={{ padding: '10px 14px', marginBottom: 20 }}
                >
                  <span className="text-muted-foreground" style={{ fontSize: 'var(--font-size-small)' }}>
                    Sequencing depth per round:{' '}
                    {(result.enrichment.roundLabels || result.roundLabels).map((lbl, i) => (
                      <span key={lbl} style={{ marginRight: 12 }}>
                        <span className="font-semibold">{lbl}</span>{' '}
                        {(result.enrichment.roundTotals?.[i] ?? 0).toLocaleString()}
                      </span>
                    ))}
                  </span>
                  <p className="text-muted-foreground" style={{ fontSize: 'var(--font-size-small)', marginTop: 4 }}>
                    Fold changes are computed on{' '}
                    {result.enrichment.normalization === 'rpm' ? 'depth-normalised (RPM)' : 'raw'} abundance, so
                    differing round depths do not inflate them.
                  </p>
                </div>
              )}

              {/* Cluster table */}
              <div className="overflow-x-auto">
                <table className="w-full" style={{ fontSize: 'var(--font-size-small)' }}>
                  <thead>
                    <tr className="text-left text-muted-foreground border-b border-border/50">
                      <th style={{ padding: '8px 12px', fontWeight: 600, width: 70 }}>Cluster</th>
                      <th style={{ padding: '8px 12px', fontWeight: 600 }}>Sequences</th>
                      <th style={{ padding: '8px 12px', fontWeight: 600 }}>Fold Change</th>
                      <th style={{ padding: '8px 12px', fontWeight: 600 }}>Direction</th>
                      <th style={{ padding: '8px 12px', fontWeight: 600 }}>Members per round</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(() => {
                      // Group sequences by cluster ID, sort by fold-change descending
                      const groups: Record<number, string[]> = {}
                      result.clusterIds.forEach((cid, si) => {
                        if (!groups[cid]) groups[cid] = []
                        groups[cid].push(result.sequences[si])
                      })
                      const cids = Object.keys(groups).map(Number)
                        .sort((a, b) => {
                          const fcA = result.enrichment.clusterFoldChanges[a - 1]
                          const fcB = result.enrichment.clusterFoldChanges[b - 1]
                          return fcB - fcA  // descending
                        })

                      return cids.map((cid) => {
                        const seqs = groups[cid]
                        const idx = cid - 1  // enrichment arrays are 0-indexed
                        const fc = result.enrichment.clusterFoldChanges[idx]
                        const dir = result.enrichment.clusterDirections[idx]
                        const perRound = result.enrichment.clusterMemberCounts?.[idx]
                        const traj = result.enrichment.clusterTrajectories?.[idx]
                        const isMono = result.enrichment.clusterMonotonic?.[idx]
                        const isExpanded = expandedCluster === cid

                        return (
                          <Fragment key={cid}>
                            <tr
                              onClick={() => setExpandedCluster(isExpanded ? null : cid)}
                              className="border-b border-border/30 hover:bg-muted/20 transition-colors cursor-pointer"
                            >
                              <td style={{ padding: '10px 12px' }}>
                                <span className="font-mono font-bold">#{cid}</span>
                              </td>
                              <td style={{ padding: '10px 12px' }}>
                                <span className="text-muted-foreground">{seqs.length} seqs {isExpanded ? '▾' : '▸'}</span>
                              </td>
                              <td style={{ padding: '10px 12px' }}>
                                <span className={`font-bold tabular-nums ${
                                  dir === 'up' ? 'text-emerald-600' :
                                  dir === 'down' ? 'text-red-500' :
                                  'text-muted-foreground'
                                }`}>
                                  {fc >= 100 ? '>100×' : fc.toFixed(1) + '×'}
                                </span>
                              </td>
                              <td style={{ padding: '10px 12px' }}>
                                <span className="flex items-center" style={{ gap: 4 }}>
                                  <DirectionIcon direction={dir} />
                                  <span className="capitalize">{dir}</span>
                                </span>
                              </td>
                              <td style={{ padding: '10px 12px' }}>
                                {perRound && perRound.length > 0 ? (
                                  <span
                                    className="text-muted-foreground tabular-nums"
                                    title={
                                      traj
                                        ? (result.enrichment.roundLabels || result.roundLabels)
                                            .map((lbl, ri) => `${lbl}: ${perRound[ri] ?? 0} members, ${Math.round(traj[ri] ?? 0).toLocaleString()} RPM`)
                                            .join('\n')
                                        : undefined
                                    }
                                  >
                                    {perRound.join(' → ')}
                                    {isMono && (
                                      <span className="text-emerald-600" style={{ marginLeft: 6, fontWeight: 600 }} title="Monotonic across rounds">
                                        ↑
                                      </span>
                                    )}
                                  </span>
                                ) : (
                                  <span className="text-muted-foreground">
                                    {(result.enrichment.roundLabels || result.roundLabels).join(' → ')}
                                  </span>
                                )}
                              </td>
                            </tr>
                            {isExpanded && (
                              <tr>
                                <td colSpan={5} style={{ padding: 0 }}>
                                  <div style={{ padding: '12px 16px', background: 'var(--muted)', borderBottom: '1px solid var(--border)' }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                                      <span className="font-semibold" style={{ fontSize: 'var(--font-size-small)' }}>
                                        Sequences in Cluster #{cid} ({seqs.length} total)
                                      </span>
                                      <button
                                        onClick={(e) => {
                                          e.stopPropagation()
                                          navigator.clipboard.writeText(seqs.join('\\n'))
                                        }}
                                        className="px-3 py-1 rounded border border-border/50 hover:bg-background transition-colors"
                                        style={{ fontSize: 'var(--font-size-tiny)' }}
                                      >
                                        Copy all
                                      </button>
                                    </div>
                                    <div style={{ maxHeight: 200, overflow: 'auto' }}>
                                      {seqs.slice(0, 50).map((seq, si) => (
                                        <div key={si} className="font-mono text-muted-foreground" style={{
                                          fontSize: 'var(--font-size-tiny)',
                                          padding: '2px 0',
                                          wordBreak: 'break-all'
                                        }}>
                                          {si + 1}. {seq}
                                        </div>
                                      ))}
                                      {seqs.length > 50 && (
                                        <div className="text-muted-foreground mt-2" style={{ fontSize: 'var(--font-size-tiny)', fontStyle: 'italic' }}>
                                          ... and {seqs.length - 50} more sequences (click "Copy all" to get full list)
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                </td>
                              </tr>
                            )}
                          </Fragment>
                        )
                      })
                    })()}
                  </tbody>
                </table>
              </div>
            </div>
        )}

        {!result && !error && (
          <FadeIn>
            <div className="rounded-xl border border-dashed border-border/50 mt-8 text-center"
              style={{ padding: 60, background: 'var(--glass-bg)', backdropFilter: 'blur(var(--glass-blur))' }}>
              <TrendingUp size={32} className="text-muted-foreground mx-auto mb-3" style={{ opacity: 0.3 }} />
              <p className="text-muted-foreground" style={{ fontSize: 'var(--font-size-small)' }}>
                Upload files and click Analyze to see cross-round enrichment results
              </p>
            </div>
          </FadeIn>
        )}
      </div>
    </div>
  )
}
