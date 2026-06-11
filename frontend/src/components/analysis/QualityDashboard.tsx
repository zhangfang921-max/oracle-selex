import { useState, useEffect, useMemo } from 'react'
import {
  ScatterChart,
  Scatter,
  XAxis,
  YAxis,
  ZAxis,
  Tooltip,
  ResponsiveContainer,
  Cell,
  CartesianGrid,
  ReferenceLine,
} from 'recharts'
import { Activity, FlaskConical, Loader2 } from 'lucide-react'
import type { SequenceCluster } from '@/types/analysis'

interface PermutationData {
  p_values: number[]
  significant: boolean[]
  cluster_sizes: number[]
  threshold: number
  nPermutations?: number
  null_distributions?: number[][]
  observed_compactness?: number[]
}

interface QualityDashboardProps {
  silhouetteScore: number
  quality: string
  permutation?: PermutationData
  data: SequenceCluster[]
  featureMode?: string
}

interface ScatterPoint {
  cluster: string
  silhouette: number
  negLogP: number
  pValue: number
  size: number
  significant: boolean
}

/* ─── p-value formatting: show < when at floor ────────────────── */
function formatPValue(p: number, nPermutations: number = 1000): string {
  const floor = 1 / (nPermutations + 1)
  if (Math.abs(p - floor) < 1e-9) return `p<${floor.toFixed(4)}`
  return `p=${p.toFixed(4)}`
}

function formatPValueShort(p: number, nPermutations: number = 1000): string {
  const floor = 1 / (nPermutations + 1)
  if (Math.abs(p - floor) < 1e-9) return `<${floor.toFixed(3)}`
  return p.toFixed(3)
}

/* ─── quality label helpers ────────────────────────────────────── */
function qualityLabel(score: number): string {
  return score >= 0.5 ? 'strong' : score >= 0.25 ? 'moderate' : 'weak'
}

function qualityColor(level: string): string {
  if (level === 'strong') return 'oklch(0.65 0.18 155)'
  if (level === 'moderate') return 'oklch(0.55 0.18 260)'
  return 'oklch(0.6 0.18 25)'
}

/* ─── box plot stats ───────────────────────────────────────────── */
interface BoxStats {
  min: number; q1: number; median: number; q3: number; max: number; iqr: number
}

function boxStats(values: number[]): BoxStats {
  const sorted = [...values].sort((a, b) => a - b)
  const n = sorted.length
  if (n === 0) return { min: 0, q1: 0, median: 0, q3: 0, max: 0, iqr: 0 }
  const mid = Math.floor(n / 2)
  const median = n % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
  const q1 = sorted[Math.floor(n * 0.25)]
  const q3 = sorted[Math.floor(n * 0.75)]
  return { min: sorted[0], q1, median, q3, max: sorted[n - 1], iqr: q3 - q1 }
}

function getClusterColor(idx: number): string {
  const hue = (idx * 137.508) % 360
  const lightness = idx % 2 === 0 ? 0.58 : 0.72
  const chroma = idx % 3 === 0 ? 0.26 : 0.22
  return `oklch(${lightness} ${chroma} ${hue.toFixed(1)})`
}

/* ── Silhouette gauge mini-card ─────────────────────────────────── */
function SilhouetteCard({ score, quality }: { score: number; quality: string }) {
  const isNA = score < 0
  const displayScore = isNA ? 'N/A' : score.toFixed(2)
  const pct = isNA ? 0 : Math.min(Math.max((score + 0.2) * 100, 0), 100)
  const color = isNA ? 'oklch(0.5 0.02 260)' : qualityColor(quality)

  return (
    <div className="rounded-xl border border-border/50 flex-1" style={{ padding: '16px 20px', background: 'var(--glass-bg)', backdropFilter: 'blur(8px)' }}>
      <div className="flex items-center gap-2" style={{ marginBottom: 10 }}>
        <Activity size={15} style={{ color }} />
        <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Silhouette</span>
      </div>
      <div className="flex items-end gap-3">
        <span className="font-bold tabular-nums" style={{ fontSize: 28, lineHeight: 1, color }}>{displayScore}</span>
        <span className="text-xs font-medium rounded-full px-2 py-0.5" style={{ marginBottom: 2, background: `color-mix(in oklch, ${color} 12%, transparent)`, color }}>
          {quality}
        </span>
      </div>
      <div className="rounded-full overflow-hidden" style={{ height: 4, marginTop: 10, background: 'var(--muted)' }}>
        <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, background: color }} />
      </div>
    </div>
  )
}

/* ── Permutation mini-card ──────────────────────────────────────── */
function PermutationCard({ permutation }: { permutation: PermutationData }) {
  const sigCount = permutation.significant.filter(Boolean).length
  const total = permutation.significant.length
  const color = sigCount > 0 ? 'oklch(0.65 0.18 155)' : 'oklch(0.6 0.03 260)'

  return (
    <div className="rounded-xl border border-border/50 flex-1" style={{ padding: '16px 20px', background: 'var(--glass-bg)', backdropFilter: 'blur(8px)' }}>
      <div className="flex items-center gap-2" style={{ marginBottom: 10 }}>
        <FlaskConical size={15} style={{ color }} />
        <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Permutation</span>
      </div>
      <div className="flex items-end gap-3">
        <span className="font-bold tabular-nums" style={{ fontSize: 28, lineHeight: 1, color }}>
          {sigCount}<span className="text-lg opacity-50">/{total}</span>
        </span>
        <span className="text-xs text-muted-foreground" style={{ marginBottom: 2 }}>significant at p&lt;{permutation.threshold}</span>
      </div>
      <div className="rounded-full overflow-hidden" style={{ height: 4, marginTop: 10, background: 'var(--muted)' }}>
        <div className="h-full rounded-full transition-all" style={{ width: `${total > 0 ? (sigCount / total) * 100 : 0}%`, background: color }} />
      </div>
    </div>
  )
}

/* ─── Per-cluster silhouette bar panel ──────────────────────────── */
function SilhouetteBarPanel({ clusterIds, clusterSizes, avgScores, globalAvg }: {
  clusterIds: number[]; clusterSizes: number[]; avgScores: number[]; globalAvg: number
}) {
  const width = 520; const h = 180
  const ml = 52; const mr = 16; const mt = 16; const mb = 36
  const pw = width - ml - mr; const ph = h - mt - mb
  const xMin = Math.min(-0.3, Math.floor(Math.min(...avgScores, globalAvg) * 10) / 10)
  const xMax = 1.05
  const xScale = (v: number) => ml + ((v - xMin) / (xMax - xMin)) * pw
  const barH = Math.min(22, ph / Math.max(clusterIds.length, 1) - 4)
  const rowH = barH + 4
  const totalH = rowH * clusterIds.length
  const yOff = mt + (ph - totalH) / 2

  return (
    <div className="border border-border rounded-xl bg-card overflow-hidden">
      <div className="border-b border-border" style={{ padding: '10px 16px' }}>
        <span className="text-sm font-semibold">Per-Cluster Silhouette</span>
      </div>
      <div style={{ padding: '8px 12px' }}>
        <svg width={width} height={h} style={{ display: 'block', margin: '0 auto', maxWidth: '100%' }}>
          {/* reference at 0 */}
          <line x1={xScale(0)} y1={mt} x2={xScale(0)} y2={mt + ph} stroke="var(--border)" strokeWidth={1} />
          {/* reference at global avg */}
          <line x1={xScale(globalAvg)} y1={mt} x2={xScale(globalAvg)} y2={mt + ph} stroke="oklch(0.5 0.2 25)" strokeWidth={1.5} strokeDasharray="5 3" />
          <text x={xScale(globalAvg)} y={mt - 4} textAnchor="middle" style={{ fontSize: 9, fill: 'oklch(0.5 0.2 25)', fontWeight: 600 }}>
            avg={globalAvg.toFixed(2)}
          </text>
          {/* level thresholds */}
          <line x1={xScale(0.5)} y1={mt} x2={xScale(0.5)} y2={mt + ph} stroke="oklch(0.65 0.18 155 / 0.3)" strokeDasharray="3 3" />
          <line x1={xScale(0.25)} y1={mt} x2={xScale(0.25)} y2={mt + ph} stroke="oklch(0.55 0.18 260 / 0.3)" strokeDasharray="3 3" />
          {/* bars */}
          {clusterIds.map((cid, i) => {
            const score = avgScores[i]
            const x0 = xScale(Math.min(0, score))
            const x1 = xScale(Math.max(0, score))
            const y = yOff + rowH * i
            const color = getClusterColor(cid)
            const lvl = qualityLabel(score)
            return (
              <g key={`bar-${cid}`}>
                <rect x={x0} y={y} width={Math.max(1, x1 - x0)} height={barH} rx={3} fill={color} fillOpacity={0.7} />
                <text x={x0 - 4} y={y + barH / 2 + 4} textAnchor="end" style={{ fontSize: 10, fill: 'var(--muted-foreground)' }}>
                  #{cid}
                </text>
                <text x={Math.max(x0, x1) + 6} y={y + barH / 2 + 4} style={{ fontSize: 10, fill: 'var(--foreground)', fontWeight: 600 }}>
                  {score.toFixed(3)}
                </text>
                <text x={Math.max(x0, x1) + 6} y={y + barH / 2 + 16} style={{ fontSize: 8, fill: qualityColor(lvl), opacity: 0.7 }}>
                  {lvl}
                </text>
              </g>
            )
          })}
          {/* x axis */}
          {[xMin, 0, 0.25, 0.5, 0.75, 1.0].filter(v => v >= xMin && v <= xMax).map(v => (
            <text key={`ax-${v}`} x={xScale(v)} y={mt + ph + 15} textAnchor="middle" style={{ fontSize: 10, fill: 'var(--muted-foreground)' }}>
              {v.toFixed(v % 1 === 0 ? 0 : 2)}
            </text>
          ))}
        </svg>
      </div>
    </div>
  )
}

/* ─── Permutation null distribution box plot ────────────────────── */
function PermNullBoxPanel({ permutation }: { permutation: PermutationData }) {
  const nd = permutation.null_distributions
  const obs = permutation.observed_compactness
  if (!nd || !obs || nd.length === 0) return null

  const width = 520; const h = 220
  const ml = 56; const mr = 16; const mt = 16; const mb = 40
  const pw = width - ml - mr; const ph = h - mt - mb

  // Find global range across all null distributions
  const allVals = nd.flat().concat(obs)
  const gMin = Math.min(...allVals); const gMax = Math.max(...allVals)
  const pad = (gMax - gMin) * 0.1 || 0.05
  const yMin = gMin - pad; const yMax = gMax + pad
  const yScale = (v: number) => mt + ph - ((v - yMin) / (yMax - yMin)) * ph

  const nClusters = nd.length
  const clusterIds = permutation.cluster_sizes.map((_, i) => i + 1)
  const slotW = Math.min(70, pw / Math.max(nClusters, 1))
  const totalW = slotW * nClusters
  const offX = ml + (pw - totalW) / 2
  const boxW = slotW * 0.45

  return (
    <div className="border border-border rounded-xl bg-card overflow-hidden">
      <div className="border-b border-border" style={{ padding: '10px 16px' }}>
        <span className="text-sm font-semibold">Permutation Test: Null Distributions</span>
      </div>
      <div style={{ padding: '8px 12px' }}>
        <svg width={width} height={h} style={{ display: 'block', margin: '0 auto', maxWidth: '100%' }}>
          {/* grid */}
          <line x1={ml} y1={yScale(yMin)} x2={ml + pw} y2={yScale(yMin)} stroke="var(--border)" strokeDasharray="3 3" opacity={0.4} />
          <line x1={ml} y1={yScale(yMax)} x2={ml + pw} y2={yScale(yMax)} stroke="var(--border)" strokeDasharray="3 3" opacity={0.4} />
          {clusterIds.map((cid, i) => {
            if (!nd[i] || nd[i].length === 0) return null
            const st = boxStats(nd[i])
            const cx = offX + slotW * i + slotW / 2
            const color = getClusterColor(cid)
            const y0 = yScale(st.max); const y1 = yScale(st.q3)
            const yMed = yScale(st.median); const yq1 = yScale(st.q1); const yMinP = yScale(st.min)
            const obsY = yScale(obs[i])
            const pv = permutation.p_values[i]
            const sig = permutation.significant[i]

            return (
              <g key={`null-${cid}`}>
                {/* whiskers */}
                <line x1={cx} y1={y0} x2={cx} y2={y1} stroke={color} strokeWidth={0.8} opacity={0.5} />
                <line x1={cx} y1={yq1} x2={cx} y2={yMinP} stroke={color} strokeWidth={0.8} opacity={0.5} />
                {/* box */}
                <rect x={cx - boxW / 2} y={y1} width={boxW} height={Math.max(1, yq1 - y1)} fill={color} fillOpacity={0.15} stroke={color} strokeWidth={1} />
                {/* median */}
                <line x1={cx - boxW / 2} y1={yMed} x2={cx + boxW / 2} y2={yMed} stroke={color} strokeWidth={1.2} />
                {/* observed marker */}
                <line x1={cx - boxW * 0.6} y1={obsY} x2={cx + boxW * 0.6} y2={obsY} stroke={sig ? 'oklch(0.65 0.22 25)' : 'oklch(0.5 0.1 260)'} strokeWidth={2.5} />
                <circle cx={cx} cy={obsY} r={4} fill={sig ? 'oklch(0.65 0.22 25)' : 'oklch(0.5 0.1 260)'} />
                {/* p-value label */}
                <text x={cx} y={y0 - 6} textAnchor="middle" style={{ fontSize: 9, fill: sig ? 'oklch(0.65 0.22 25)' : 'var(--muted-foreground)', fontWeight: sig ? 700 : 400 }}>
                  {formatPValueShort(pv, permutation.nPermutations || 1000)}
                </text>
                {/* cluster label */}
                <text x={cx} y={mt + ph + 16} textAnchor="middle" style={{ fontSize: 11, fontWeight: 600, fill: 'var(--muted-foreground)' }}>
                  #{cid}
                </text>
                <text x={cx} y={mt + ph + 29} textAnchor="middle" style={{ fontSize: 9, fill: 'var(--muted-foreground)', opacity: 0.7 }}>
                  ({permutation.cluster_sizes[i]})
                </text>
              </g>
            )
          })}
          {/* legend */}
          <g transform={`translate(${ml}, ${mt + ph + 4})`}>
            <line x1={0} y1={0} x2={20} y2={0} stroke="oklch(0.65 0.22 25)" strokeWidth={2} />
            <text x={24} y={4} style={{ fontSize: 9, fill: 'var(--muted-foreground)' }}>observed compactness</text>
            <rect x={120} y={-3} width={14} height={6} fill="oklch(0.55 0.18 260)" fillOpacity={0.3} stroke="oklch(0.55 0.18 260)" strokeWidth={0.5} rx={1} />
            <text x={138} y={4} style={{ fontSize: 9, fill: 'var(--muted-foreground)' }}>null distribution (median ± IQR)</text>
          </g>
        </svg>
      </div>
    </div>
  )
}

/* ── Main component ──────────────────────────────────────────────── */
export function QualityDashboard({ silhouetteScore, quality, permutation, data, featureMode }: QualityDashboardProps) {
  const [clusterSilData, setClusterSilData] = useState<{ clusterId: number; scores: number[]; avgScore: number; size: number }[]>([])
  const [silLoading, setSilLoading] = useState(false)

  useEffect(() => {
    if (!data || data.length < 2) return
    setSilLoading(true)
    const seqs: string[] = []
    const cids: number[] = []
    data.forEach((c) => {
      c.members.forEach((m) => { seqs.push(m.sequence); cids.push(c.id) })
      if (c.members.length === 0) { seqs.push(c.representative); cids.push(c.id) }
    })
    fetch('/api/analysis/silhouette', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sequences: seqs, clusterIds: cids, ...(featureMode ? { featureMode } : {}) }),
    })
      .then(r => r.json())
      .then(res => {
        if (res.success && res.data) {
          setClusterSilData(res.data.map((d: any) => ({
            clusterId: d.clusterId,
            scores: d.scores || [],
            avgScore: d.avgScore,
            size: d.size,
          })))
        }
      })
      .catch(() => {})
      .finally(() => setSilLoading(false))
  }, [data])

  const scatterData = useMemo<ScatterPoint[]>(() => {
    if (!permutation || clusterSilData.length === 0) return []
    return permutation.p_values.map((p, i) => {
      const sil = clusterSilData[i]
      return {
        cluster: `#${i + 1}`,
        silhouette: sil ? sil.avgScore : 0,
        negLogP: -Math.log10(Math.max(p, 1e-10)),
        pValue: p,
        size: permutation.cluster_sizes[i] || 1,
        significant: permutation.significant[i],
      }
    })
  }, [permutation, clusterSilData])

  const sigCount = permutation ? permutation.significant.filter(Boolean).length : 0
  const totalClusters = permutation ? permutation.significant.length : 0

  return (
    <div style={{ marginBottom: 20 }}>
      {/* Summary cards */}
      <div className="flex flex-wrap" style={{ gap: 12, marginBottom: 16 }}>
        <SilhouetteCard score={silhouetteScore} quality={quality} />
        {permutation && <PermutationCard permutation={permutation} />}
        {!permutation && (
          <div className="rounded-xl border border-border/50 flex-1 flex items-center justify-center" style={{ padding: '16px 20px', background: 'var(--glass-bg)' }}>
            <span className="text-xs text-muted-foreground italic">Permutation test not available for this mode</span>
          </div>
        )}
      </div>

      {/* Scatter plot: silhouette × significance */}
      {scatterData.length > 0 && (
        <div className="border border-border rounded-xl bg-card overflow-hidden" style={{ marginBottom: 12 }}>
          <div className="flex items-center justify-between border-b border-border" style={{ padding: '12px 20px' }}>
            <div className="flex items-center" style={{ gap: 8 }}>
              <Activity size={14} className="text-primary" />
              <span className="text-sm font-semibold">Cluster Quality: Silhouette × Significance</span>
            </div>
            {silLoading && <Loader2 size={14} className="animate-spin text-muted-foreground" />}
            <span className="text-xs text-muted-foreground">
              ● = p&lt;{permutation?.threshold || 0.05} · bubble size = members · {totalClusters} clusters
            </span>
          </div>
          <div style={{ padding: '16px 20px' }}>
            <div style={{ width: '100%', height: 320 }}>
              <ResponsiveContainer width="100%" height="100%">
                <ScatterChart margin={{ top: 20, right: 50, bottom: 40, left: 40 }}>
                  <CartesianGrid strokeDasharray="2 4" stroke="var(--border)" opacity={0.4} />
                  <XAxis type="number" dataKey="silhouette" domain={[-0.1, 1]}
                    tick={{ fontSize: 12, fill: 'var(--muted-foreground)' }}
                    label={{ value: 'Per-cluster Silhouette Score', position: 'bottom', offset: 16, style: { fontSize: 13, fontWeight: 600, fill: 'var(--foreground)' } }} />
                  <YAxis type="number" dataKey="negLogP"
                    tick={{ fontSize: 12, fill: 'var(--muted-foreground)' }}
                    label={{ value: '-log₁₀(p-value)', angle: -90, position: 'insideLeft', offset: -20, style: { fontSize: 13, fontWeight: 600, fill: 'var(--foreground)' } }} />
                  <ZAxis type="number" dataKey="size" range={[60, 500]} name="Members" />
                  <ReferenceLine x={0.5} stroke="oklch(0.65 0.18 155 / 0.4)" strokeDasharray="4 4"
                    label={{ value: 'strong', position: 'top', style: { fontSize: 10, fill: 'oklch(0.65 0.18 155)' } }} />
                  <ReferenceLine x={0.25} stroke="oklch(0.55 0.18 260 / 0.4)" strokeDasharray="4 4"
                    label={{ value: 'moderate', position: 'top', style: { fontSize: 10, fill: 'oklch(0.55 0.18 260)' } }} />
                  <ReferenceLine y={-Math.log10(permutation?.threshold || 0.05)}
                    stroke="oklch(0.68 0.20 75)" strokeDasharray="4 4"
                    label={{ value: `p=${permutation?.threshold || 0.05}`, position: 'right', style: { fontSize: 11, fill: 'var(--muted-foreground)' } }} />
                  <Tooltip content={({ payload }) => {
                    if (!payload || payload.length === 0) return null
                    const d: ScatterPoint = payload[0]?.payload
                    if (!d) return null
                    return (
                      <div className="bg-background border border-border rounded-lg shadow-md" style={{ padding: '8px 12px', fontSize: 11 }}>
                        <p className="font-semibold">Cluster {d.cluster}</p>
                        <p>Silhouette: {d.silhouette.toFixed(3)} ({qualityLabel(d.silhouette)})</p>
                        <p>{formatPValue(d.pValue, permutation?.nPermutations || 1000)}</p>
                        <p>{d.size} sequence{d.size !== 1 ? 's' : ''}</p>
                        <p className={d.significant ? 'text-emerald-600 font-semibold' : 'text-muted-foreground'}>
                          {d.significant ? 'Significant ✓' : 'Not significant'}
                        </p>
                      </div>
                    )
                  }} />
                  <Scatter data={scatterData} isAnimationActive={false}>
                    {scatterData.map((entry, idx) => (
                      <Cell key={idx}
                        fill={entry.significant ? 'oklch(0.65 0.18 155)' : 'oklch(0.6 0.03 260)'}
                        fillOpacity={entry.significant ? 0.85 : 0.5}
                        stroke="rgba(255,255,255,0.4)" strokeWidth={0.8} />
                    ))}
                  </Scatter>
                </ScatterChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

    </div>
  )
}
