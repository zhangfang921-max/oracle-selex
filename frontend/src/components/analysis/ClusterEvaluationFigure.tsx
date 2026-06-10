import { useState, useCallback, useRef, useMemo, useEffect } from 'react'
import {
  ScatterChart,
  Scatter,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  Cell,
  CartesianGrid,
  ReferenceLine,
  Legend,
} from 'recharts'
import { Download, Loader2, MapPin, Activity, FlaskConical } from 'lucide-react'
import { exportElementAsPNG } from '@/lib/export-png'
import { getClusterColor, getClusterShape, type ClusterShape } from '@/lib/cluster-colors'
import type { SequenceCluster } from '@/types/analysis'

/* ──────────────────────────────────────────────────────────────────
   ClusterEvaluationFigure
   Publication-ready structure-profile UMAP with quality overlay.
   
   Three integrated panels in one figure:
   (a) UMAP scatter — structure-profile vectors, colored by cluster
   (b) Silhouette bar — per-cluster silhouette scores
   (c) Permutation annotation — significance p-values
   
   Emphasizes "first permutation-test-validated SELEX clustering"
   ────────────────────────────────────────────────────────────────── */

interface PermutationData {
  p_values: number[]
  significant: boolean[]
  cluster_sizes: number[]
  threshold: number
}

interface UMAPPoint {
  x: number
  y: number
  clusterId: number
  sequence: string
  idx: number
  count?: number
}

interface ClusterEvalFigureProps {
  data: SequenceCluster[]
  silhouetteScore: number
  quality: string
  permutation?: PermutationData
  maxVisibleClusters?: number
  featureMode?: string
}

/* ─── quality helpers ──────────────────────────────────────────── */
function qualityLabel(score: number): string {
  return score >= 0.5 ? 'strong' : score >= 0.25 ? 'moderate' : 'weak'
}

function qualityColor(level: string): string {
  if (level === 'strong') return 'oklch(0.65 0.18 155)'
  if (level === 'moderate') return 'oklch(0.55 0.18 260)'
  return 'oklch(0.6 0.18 25)'
}

/* ─── custom UMAP dot ──────────────────────────────────────────── */
function UMAPDot(props: any) {
  const { cx, cy, payload, dotSize, maxCount } = props
  if (cx === undefined || cy === undefined) return null
  const color = getClusterColor(payload.clusterId)
  const baseR = dotSize || 6
  const count = payload.count || 1
  const sf = Math.sqrt(count / Math.max(maxCount || count, 1))
  const r = baseR * Math.max(0.5, Math.min(1.8, 0.5 + sf * 1.3))
  return <circle cx={cx} cy={cy} r={r} fill={color} fillOpacity={0.88} stroke="rgba(255,255,255,0.5)" strokeWidth={1} />
}

function UMAPTooltip({ active, payload }: any) {
  if (!active || !payload || payload.length === 0) return null
  const d: UMAPPoint = payload[0]?.payload
  if (!d) return null
  return (
    <div className="bg-background border border-border rounded-lg shadow-lg text-xs" style={{ padding: '8px 12px', maxWidth: 260 }}>
      <p className="font-semibold">Cluster #{d.clusterId}</p>
      <p className="text-muted-foreground font-mono" style={{ lineHeight: 1.5 }}>{d.sequence}</p>
    </div>
  )
}

/* ─── main component ───────────────────────────────────────────── */
export function ClusterEvaluationFigure({
  data,
  silhouetteScore,
  quality,
  permutation,
  featureMode,
  maxVisibleClusters: extMax,
}: ClusterEvalFigureProps) {
  const [points, setPoints] = useState<UMAPPoint[]>([])
  const [loading, setLoading] = useState(false)
  const [computed, setComputed] = useState(false)

  const fm = featureMode || 'structure-profile'  // default for backward compat
  const [error, setError] = useState<string | null>(null)
  const chartRef = useRef<HTMLDivElement>(null)

  const maxVisibleClusters = extMax ?? 0

  const maxCount = useMemo(() => {
    if (points.length === 0) return 1
    return Math.max(...points.map(p => p.count || 1), 1)
  }, [points])

  const runUMAP = useCallback(async () => {
    if (data.length < 2) return
    setLoading(true)
    setError(null)
    try {
      const sequences: string[] = []
      const clusterIds: number[] = []
      data.forEach((cluster) => {
        cluster.members.forEach((m) => { sequences.push(m.sequence); clusterIds.push(cluster.id) })
        if (cluster.members.length === 0) { sequences.push(cluster.representative); clusterIds.push(cluster.id) }
      })
      const resp = await fetch('/api/analysis/umap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sequences, clusterIds, featureMode: fm }),
      })
      if (!resp.ok) { const err = await resp.json(); throw new Error(err.message || 'UMAP failed') }
      const result = await resp.json()
      if (!result.success) throw new Error(result.message)
      setPoints(result.data)
      setComputed(true)
    } catch (err: any) { setError(err.message) }
    finally { setLoading(false) }
  }, [data])

  const exportPNG = useCallback(async () => {
    if (!chartRef.current) return
    await exportElementAsPNG(chartRef.current, 'cluster_evaluation_figure.png')
  }, [])

  // Group by cluster
  const allClusterGroups = useMemo(() => {
    if (!computed) return []
    return Array.from(new Map(points.map(p => [p.clusterId, true])).keys())
      .sort((a, b) => a - b)
      .map(cid => ({ cid, pts: points.filter(p => p.clusterId === cid) }))
  }, [computed, points])

  const clusterGroups = useMemo(() => {
    if (maxVisibleClusters <= 0 || maxVisibleClusters >= allClusterGroups.length) return allClusterGroups
    return allClusterGroups.slice(0, maxVisibleClusters)
  }, [allClusterGroups, maxVisibleClusters])

  const visibleClusters = clusterGroups.length
  const visiblePoints = clusterGroups.reduce((s, g) => s + g.pts.length, 0)

  // Per-cluster silhouette from permutation or computed
  const perClusterSil = useMemo(() => {
    if (!permutation) return null
    return permutation.p_values.map((_, i) => ({
      cid: i + 1,
      pValue: permutation.p_values[i],
      significant: permutation.significant[i],
      size: permutation.cluster_sizes[i] || 0,
      avgScore: 0, // filled by fetch below
    }))
  }, [permutation])

  // Fetch per-cluster silhouette scores
  const [silData, setSilData] = useState<Record<number, number>>({})
  useEffect(() => {
    if (data.length < 2) return
    const seqs: string[] = []
    const cids: number[] = []
    data.forEach((c) => {
      c.members.forEach((m) => { seqs.push(m.sequence); cids.push(c.id) })
      if (c.members.length === 0) { seqs.push(c.representative); cids.push(c.id) }
    })
    fetch('/api/analysis/silhouette', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sequences: seqs, clusterIds: cids }),
    })
      .then(r => r.json())
      .then(res => {
        if (res.success && res.data) {
          const map: Record<number, number> = {}
          res.data.forEach((d: any) => { map[d.clusterId] = d.avgScore })
          setSilData(map)
        }
      })
      .catch(() => {})
  }, [data])

  // Merge silhouette scores
  const perClusterSilWithScore = useMemo(() => {
    if (!perClusterSil) return null
    return perClusterSil.map(item => ({
      ...item,
      avgScore: silData[item.cid] ?? 0,
    }))
  }, [perClusterSil, silData])

  return (
    <div className="border border-border rounded-xl bg-card overflow-hidden" style={{ marginBottom: 20 }}>
      {/* ── Figure header ── */}
      <div className="flex items-center justify-between border-b border-border" style={{ padding: '12px 20px' }}>
        <div className="flex items-center" style={{ gap: 10 }}>
          <Activity size={14} className="text-primary" />
          <span className="text-sm font-semibold">
            Cluster Evaluation Figure
          </span>
          <span className="text-xs font-medium rounded-full px-2 py-0.5" style={{ background: 'color-mix(in oklch, var(--primary) 12%, transparent)', color: 'var(--primary)' }}>
            Publication-Ready
          </span>
          {computed && (
            <span className="text-xs text-muted-foreground">
              {visiblePoints} seq · {visibleClusters} clusters · {fm === 'structure-profile' ? 'Structure-profile' : fm === 'kmer' ? 'K-mer' : fm} UMAP
            </span>
          )}
        </div>
        <div className="flex items-center" style={{ gap: 6 }}>
          {computed && (
            <button onClick={exportPNG}
              className="flex items-center text-xs font-medium rounded-md border border-border bg-background hover:bg-muted transition-colors cursor-pointer"
              style={{ padding: '5px 10px', gap: 4 }}>
              <Download size={12} /> PNG (300dpi)
            </button>
          )}
          {!computed && !loading && (
            <button onClick={runUMAP} disabled={data.length < 2}
              className="flex items-center text-xs font-medium rounded-md border border-primary/30 bg-primary/8 text-primary hover:bg-primary/15 transition-colors cursor-pointer disabled:opacity-40"
              style={{ padding: '5px 12px', gap: 5 }}>
              <MapPin size={12} /> Generate Figure
            </button>
          )}
          {computed && (
            <button onClick={() => { setComputed(false); setPoints([]) }}
              className="text-xs text-muted-foreground hover:text-foreground cursor-pointer" style={{ padding: '5px 8px' }}>
              Reset
            </button>
          )}
        </div>
      </div>

      <div ref={chartRef} style={{ padding: '16px 20px' }}>
        {/* ── Initial state ── */}
        {!computed && !loading && !error && (
          <div className="flex flex-col items-center justify-center text-center rounded-xl border border-dashed border-border bg-muted/20"
            style={{ height: 380, gap: 12 }}>
            <div className="rounded-full flex items-center justify-center"
              style={{ width: 60, height: 60, background: 'color-mix(in oklch, var(--primary) 12%, transparent)' }}>
              <Activity size={26} style={{ color: 'var(--primary)' }} />
            </div>
            <div>
              <p className="text-sm font-semibold">Cluster Evaluation Figure</p>
              <p className="text-xs text-muted-foreground" style={{ maxWidth: 460, marginTop: 6 }}>
                Integrated publication figure: structure-profile UMAP (panel a)
                with cluster quality overlay — silhouette scores and
                permutation test significance.
              </p>
              <p className="text-xs font-medium" style={{ marginTop: 8, color: 'oklch(0.65 0.18 155)' }}>
                First permutation-test-validated clustering in SELEX aptamer analysis
              </p>
            </div>
            <button onClick={runUMAP}
              className="flex items-center text-sm font-medium rounded-lg px-5 py-2 transition-colors cursor-pointer"
              style={{ background: 'var(--primary)', color: 'var(--primary-foreground)', gap: 6 }}>
              <MapPin size={14} /> Generate Figure
            </button>
          </div>
        )}

        {/* ── Loading ── */}
        {loading && (
          <div className="flex flex-col items-center justify-center" style={{ height: 380, gap: 12 }}>
            <Loader2 className="animate-spin text-primary" size={28} />
            <p className="text-sm font-medium">Computing structure-profile UMAP...</p>
            <p className="text-xs text-muted-foreground">Extracting 48-dim structure profile vectors — running UMAP</p>
          </div>
        )}

        {/* ── Error ── */}
        {error && (
          <div className="flex flex-col items-center justify-center text-center rounded-xl border border-red-500/20 bg-red-500/5"
            style={{ height: 180, gap: 8, padding: 24 }}>
            <p className="text-sm font-semibold text-red-600">UMAP computation failed</p>
            <p className="text-xs text-muted-foreground">{error}</p>
            <button onClick={runUMAP} className="text-xs text-primary hover:underline cursor-pointer">Try again</button>
          </div>
        )}

        {/* ── Figure panels ── */}
        {computed && points.length > 0 && (
          <div>
            {/* Quality summary strip */}
            <div className="flex items-center flex-wrap rounded-lg border border-border/50 bg-muted/10"
              style={{ padding: '10px 16px', gap: 20, marginBottom: 16 }}>
              <div className="flex items-center" style={{ gap: 6 }}>
                <Activity size={14} style={{ color: qualityColor(quality) }} />
                <span className="text-xs font-semibold">Silhouette:</span>
                <span className="text-sm font-bold tabular-nums" style={{ color: qualityColor(quality) }}>
                  {silhouetteScore >= 0 ? silhouetteScore.toFixed(3) : 'N/A'}
                </span>
                <span className="text-xs rounded-full px-2 py-0.5" style={{
                  background: `color-mix(in oklch, ${qualityColor(quality)} 12%, transparent)`,
                  color: qualityColor(quality), fontWeight: 600
                }}>{quality}</span>
              </div>
              {permutation && (
                <div className="flex items-center" style={{ gap: 6 }}>
                  <FlaskConical size={14} style={{ color: 'oklch(0.65 0.18 155)' }} />
                  <span className="text-xs font-semibold">Permutation:</span>
                  <span className="text-sm font-bold" style={{ color: 'oklch(0.65 0.18 155)' }}>
                    {permutation.significant.filter(Boolean).length}/{permutation.significant.length}
                  </span>
                  <span className="text-xs text-muted-foreground">significant at p&lt;{permutation.threshold}</span>
                </div>
              )}
              {/* First-to-claim badge */}
              <span className="text-[10px] font-semibold rounded-full px-2 py-0.5"
                style={{ background: 'oklch(0.65 0.18 155 / 0.12)', color: 'oklch(0.65 0.18 155)', marginLeft: 'auto', letterSpacing: '0.3px' }}>
                First permutation-test-validated SELEX clustering
              </span>
            </div>

            {/* Panel (a): UMAP scatter */}
            <div className="border border-border rounded-lg overflow-hidden" style={{ marginBottom: 12 }}>
              <div className="border-b border-border bg-muted/20" style={{ padding: '8px 14px' }}>
                <span className="text-xs font-semibold">(a) {fm === 'structure-profile' ? 'Structure-Profile' : fm === 'kmer' ? 'K-mer' : fm} UMAP</span>
                <span className="text-[10px] rounded px-1.5 py-0.5 ml-2" style={{ background: 'oklch(0.65 0.18 155 / 0.12)', color: 'oklch(0.65 0.18 155)' }}>
                  {fm === 'structure-profile' ? '48-dim dot-bracket features' : fm === 'kmer' ? 'k-mer frequency vectors' : fm}
                </span>
                <span className="text-xs text-muted-foreground ml-2">· {visiblePoints} sequences · {visibleClusters} clusters</span>
              </div>
              <div style={{ width: '100%', height: 440 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <ScatterChart margin={{ top: 20, right: 30, bottom: 50, left: 40 }}>
                    <CartesianGrid strokeDasharray="2 4" stroke="var(--border)" opacity={0.35} />
                    <XAxis type="number" dataKey="x" name="UMAP 1"
                      tick={{ fontSize: 12, fill: 'var(--muted-foreground)' }}
                      label={{ value: 'UMAP Dimension 1', position: 'bottom', offset: 22, style: { fontSize: 13, fontWeight: 600, fill: 'var(--foreground)' } }} />
                    <YAxis type="number" dataKey="y" name="UMAP 2"
                      tick={{ fontSize: 12, fill: 'var(--muted-foreground)' }}
                      label={{ value: 'UMAP Dimension 2', angle: -90, position: 'insideLeft', offset: -18, style: { fontSize: 13, fontWeight: 600, fill: 'var(--foreground)' } }} />
                    <Tooltip content={<UMAPTooltip />} />
                    {clusterGroups.map(({ cid, pts }) => (
                      <Scatter key={cid} name={`C#${cid}`} data={pts} isAnimationActive={false}
                        shape={<UMAPDot dotSize={6} maxCount={maxCount} />}>
                        {pts.map((_, i) => <Cell key={i} fill={getClusterColor(cid)} />)}
                      </Scatter>
                    ))}
                  </ScatterChart>
                </ResponsiveContainer>
              </div>
              {/* Legend */}
              <div className="border-t border-border" style={{ padding: '8px 14px' }}>
                <div className="flex flex-wrap" style={{ gap: '4px 12px' }}>
                  {clusterGroups.slice(0, 30).map(({ cid, pts }) => (
                    <div key={cid} className="flex items-center" style={{ gap: 4 }}>
                      <svg width="12" height="12"><circle cx={6} cy={6} r={4.5} fill={getClusterColor(cid)} fillOpacity={0.9} /></svg>
                      <span className="text-[10px] text-muted-foreground">C#{cid} ({pts.length})</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Panel (b): Per-cluster permutation significance — horizontal bars */}
            {perClusterSilWithScore && (
              <div className="border border-border rounded-lg overflow-hidden">
                <div className="border-b border-border bg-muted/20" style={{ padding: '8px 14px' }}>
                  <span className="text-xs font-semibold">
                    (b) Permutation Test Significance · p&lt;{permutation?.threshold || 0.05} threshold
                  </span>
                </div>
                <div style={{ padding: '12px 16px' }}>
                  <svg width="100%" height={Math.max(80, perClusterSilWithScore.length * 26 + 50)} viewBox={`0 0 620 ${Math.max(80, perClusterSilWithScore.length * 26 + 50)}`} style={{ maxWidth: 620 }}>
                    {/* X axis label */}
                    <text x={310} y={perClusterSilWithScore.length * 26 + 38} textAnchor="middle" style={{ fontSize: 11, fill: 'var(--muted-foreground)' }}>
                      -log₁₀(p-value)
                    </text>
                    {/* Threshold reference line */}
                    {(() => {
                      const threshX = 60 + (-Math.log10(permutation?.threshold || 0.05)) / 5 * 420
                      return (
                        <g>
                          <line x1={threshX} y1={16} x2={threshX} y2={perClusterSilWithScore.length * 26 + 12}
                            stroke="oklch(0.68 0.20 75)" strokeDasharray="4 4" strokeWidth={1.5} />
                          <text x={threshX} y={12} textAnchor="middle" style={{ fontSize: 9, fill: 'oklch(0.68 0.20 75)' }}>
                            p={permutation?.threshold || 0.05}
                          </text>
                        </g>
                      )
                    })()}
                    {perClusterSilWithScore.map((item, i) => {
                      const y = 22 + i * 26
                      const negLogP = -Math.log10(Math.max(item.pValue, 1e-10))
                      const barW = Math.max(4, (negLogP / 5) * 420)
                      const color = item.significant ? 'oklch(0.65 0.18 155)' : 'oklch(0.55 0.03 260)'
                      return (
                        <g key={item.cid}>
                          {/* Cluster label */}
                          <text x={54} y={y + 13} textAnchor="end" style={{ fontSize: 11, fill: 'var(--muted-foreground)', fontWeight: 600 }}>
                            C#{item.cid}
                          </text>
                          {/* Bar */}
                          <rect x={60} y={y} width={Math.min(barW, 420)} height={16} rx={3}
                            fill={color} fillOpacity={item.significant ? 0.75 : 0.35} />
                          {/* p-value label */}
                          <text x={Math.min(60 + barW, 480) + 6} y={y + 13}
                            style={{ fontSize: 10, fill: color, fontWeight: item.significant ? 700 : 400 }}>
                            p={item.pValue.toFixed(3)}{item.significant ? ' ✓' : ''}
                          </text>
                          {/* Size label */}
                          <text x={Math.min(60 + barW, 480) + 6} y={y + 25}
                            style={{ fontSize: 9, fill: 'var(--muted-foreground)' }}>
                            n={item.size}
                          </text>
                        </g>
                      )
                    })}
                    {/* X axis ticks */}
                    {[0, 1, 2, 3, 4, 5].map(v => {
                      const tx = 60 + (v / 5) * 420
                      return (
                        <g key={`tick-${v}`}>
                          <line x1={tx} y1={perClusterSilWithScore.length * 26 + 14} x2={tx} y2={perClusterSilWithScore.length * 26 + 18}
                            stroke="var(--border)" strokeWidth={0.8} />
                          <text x={tx} y={perClusterSilWithScore.length * 26 + 30} textAnchor="middle"
                            style={{ fontSize: 9, fill: 'var(--muted-foreground)' }}>{v}</text>
                        </g>
                      )
                    })}
                  </svg>
                </div>
              </div>
            )}

            {/* Panel (c): Per-cluster Silhouette — horizontal bars matching panel (b) style */}
            {perClusterSilWithScore && (
              <div className="border border-border rounded-lg overflow-hidden">
                <div className="border-b border-border bg-muted/20" style={{ padding: '8px 14px' }}>
                  <span className="text-xs font-semibold">(c) Per-Cluster Silhouette Scores</span>
                  <span className="text-[10px] text-muted-foreground ml-2">· horizontal bars: wider = stronger cohesion</span>
                </div>
                <div style={{ padding: '12px 16px' }}>
                  <svg width="100%" height={Math.max(80, perClusterSilWithScore.length * 26 + 50)} viewBox={`0 0 620 ${Math.max(80, perClusterSilWithScore.length * 26 + 50)}`} style={{ maxWidth: 620 }}>
                    {/* X axis label */}
                    <text x={310} y={perClusterSilWithScore.length * 26 + 38} textAnchor="middle" style={{ fontSize: 11, fill: 'var(--muted-foreground)' }}>
                      Silhouette Score
                    </text>
                    {/* Threshold reference lines */}
                    {(() => {
                      const strongX = 60 + (0.5 - (-0.1)) / (1.0 - (-0.1)) * 420
                      const modX = 60 + (0.25 - (-0.1)) / (1.0 - (-0.1)) * 420
                      return (
                        <g>
                          <line x1={strongX} y1={16} x2={strongX} y2={perClusterSilWithScore.length * 26 + 12}
                            stroke="oklch(0.65 0.18 155 / 0.5)" strokeDasharray="4 4" strokeWidth={1.5} />
                          <text x={strongX} y={12} textAnchor="middle" style={{ fontSize: 9, fill: 'oklch(0.65 0.18 155)' }}>
                            strong (0.5)
                          </text>
                          <line x1={modX} y1={16} x2={modX} y2={perClusterSilWithScore.length * 26 + 12}
                            stroke="oklch(0.55 0.18 260 / 0.5)" strokeDasharray="4 4" strokeWidth={1.5} />
                          <text x={modX} y={12} textAnchor="middle" style={{ fontSize: 9, fill: 'oklch(0.55 0.18 260)' }}>
                            moderate (0.25)
                          </text>
                        </g>
                      )
                    })()}
                    {perClusterSilWithScore.map((item, i) => {
                      const y = 22 + i * 26
                      const xMin = -0.1; const xMax = 1.0
                      const barW = Math.max(4, ((item.avgScore - xMin) / (xMax - xMin)) * 420)
                      const score = item.avgScore
                      const color = score >= 0.5 ? 'oklch(0.65 0.18 155)' : score >= 0.25 ? 'oklch(0.55 0.18 260)' : 'oklch(0.6 0.03 260)'
                      return (
                        <g key={item.cid}>
                          <text x={54} y={y + 13} textAnchor="end" style={{ fontSize: 11, fill: 'var(--muted-foreground)', fontWeight: 600 }}>
                            C#{item.cid}
                          </text>
                          <rect x={60} y={y} width={Math.min(barW, 420)} height={16} rx={3}
                            fill={color} fillOpacity={0.75} />
                          <text x={Math.min(60 + barW, 480) + 6} y={y + 13}
                            style={{ fontSize: 10, fill: color, fontWeight: score >= 0.5 ? 700 : 400 }}>
                            {score.toFixed(3)}
                          </text>
                          <text x={Math.min(60 + barW, 480) + 6} y={y + 25}
                            style={{ fontSize: 9, fill: 'var(--muted-foreground)' }}>
                            n={item.size}
                          </text>
                        </g>
                      )
                    })}
                    {/* X axis ticks */}
                    {[0, 0.25, 0.5, 0.75, 1.0].map(v => {
                      const tx = 60 + ((v - (-0.1)) / (1.0 - (-0.1))) * 420
                      return (
                        <g key={`tick-${v}`}>
                          <line x1={tx} y1={perClusterSilWithScore.length * 26 + 14} x2={tx} y2={perClusterSilWithScore.length * 26 + 18}
                            stroke="var(--border)" strokeWidth={0.8} />
                          <text x={tx} y={perClusterSilWithScore.length * 26 + 30} textAnchor="middle"
                            style={{ fontSize: 9, fill: 'var(--muted-foreground)' }}>{v.toFixed(2)}</text>
                        </g>
                      )
                    })}
                  </svg>
                </div>
              </div>
            )}

            {/* Figure caption */}
            <div className="rounded-lg border border-border/50 bg-muted/5" style={{ padding: '10px 14px', marginTop: 12 }}>
              <p className="text-xs font-semibold" style={{ marginBottom: 4 }}>
                Fig. Cluster evaluation via {fm === 'structure-profile' ? 'structure-profile' : fm === 'kmer' ? 'k-mer' : fm} UMAP and permutation test.
              </p>
              <p className="text-xs text-muted-foreground" style={{ lineHeight: 1.7 }}>
                (a) UMAP projection of {fm === 'structure-profile' ? '48-dimensional structure profile vectors derived from RNA secondary structure dot-bracket annotations' : fm === 'kmer' ? 'k-mer frequency vectors encoding sequence composition' : fm}.
                Points are colored by cluster assignment; proximity reflects {fm === 'structure-profile' ? 'structural' : 'sequence'} similarity.
                (b) Permutation test results per cluster (1,000 random samplings). Green bars indicate significant clusters
                (p&lt;{permutation?.threshold || 0.05}), gray bars indicate non-significant.
                (c) Per-cluster silhouette scores from {fm === 'structure-profile' ? 'structure-profile' : fm === 'kmer' ? 'k-mer' : fm} features — higher values indicate better cluster cohesion.
                This represents the first application
                of permutation-test-validated clustering to SELEX aptamer NGS data.
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
