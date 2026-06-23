import { useState, useCallback, useRef, useMemo } from 'react'
import {
  ScatterChart,
  Scatter,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  Cell,
  CartesianGrid,
} from 'recharts'
import { Download, Loader2, MapPin, Settings2, FileSpreadsheet } from 'lucide-react'
import { downloadChartPanel } from '@/lib/svg-export'
import { downloadCSV } from '@/lib/export-csv'
import { getClusterColor, getClusterShape, type ClusterShape } from '@/lib/cluster-colors'
import type { SequenceCluster } from '@/types/analysis'

interface TSNEPoint {
  x: number
  y: number
  clusterId: number
  sequence: string
  idx: number
  count?: number
}

interface TSNEChartProps {
  data: SequenceCluster[]
  maxVisibleClusters?: number
  featureMode?: string
  shapeMode?: 'auto' | 'circle'
}

// Custom dot renderer — size scales with count (overlapping points merged)
function CustomDot(props: any) {
  const { cx, cy, payload, dotSize, maxCount, shapeMode } = props
  if (cx === undefined || cy === undefined) return null
  const color = getClusterColor(payload.clusterId)
  const shape: ClusterShape = shapeMode === 'circle' ? 'circle' : getClusterShape(payload.clusterId)
  const baseR = dotSize || 7
  const count = payload.readCount || payload.count || 1
  // Area ∝ count: radius = baseR * √(fraction) with floor at 0.55× and ceiling at 1.7×
  const sf = Math.sqrt(count / Math.max(maxCount || count, 1))
  const r = baseR * Math.max(0.30, Math.min(3.2, 0.35 + sf * 2.85))
  const op = 0.92
  const sw = 1.2
  const strokeColor = 'rgba(255,255,255,0.6)'

  if (shape === 'circle') {
    return <circle cx={cx} cy={cy} r={r} fill={color} fillOpacity={op} stroke={strokeColor} strokeWidth={sw} />
  }
  if (shape === 'square') {
    const s = r * 1.65
    return <rect x={cx - s / 2} y={cy - s / 2} width={s} height={s} rx={1.5} fill={color} fillOpacity={op} stroke={strokeColor} strokeWidth={sw} />
  }
  if (shape === 'triangle') {
    const h = r * 1.8
    return <polygon points={`${cx},${cy - h} ${cx - h * 0.95},${cy + h * 0.55} ${cx + h * 0.95},${cy + h * 0.55}`} fill={color} fillOpacity={op} stroke={strokeColor} strokeWidth={sw} />
  }
  if (shape === 'diamond') {
    const d = r * 1.7
    return <polygon points={`${cx},${cy - d} ${cx + d * 0.8},${cy} ${cx},${cy + d} ${cx - d * 0.8},${cy}`} fill={color} fillOpacity={op} stroke={strokeColor} strokeWidth={sw} />
  }
  // cross
  const t = r * 0.42; const o = r * 1.45
  return (
    <path
      d={`M${cx-t},${cy-o} L${cx+t},${cy-o} L${cx+t},${cy-t} L${cx+o},${cy-t} L${cx+o},${cy+t} L${cx+t},${cy+t} L${cx+t},${cy+o} L${cx-t},${cy+o} L${cx-t},${cy+t} L${cx-o},${cy+t} L${cx-o},${cy-t} L${cx-t},${cy-t} Z`}
      fill={color} fillOpacity={op} stroke={strokeColor} strokeWidth={0.8}
    />
  )
}

// Custom tooltip
function TSNETooltip({ active, payload }: any) {
  if (!active || !payload || payload.length === 0) return null
  const d: TSNEPoint = payload[0]?.payload
  if (!d) return null
  return (
    <div
      className="bg-background border border-border rounded-lg shadow-lg text-xs"
      style={{ padding: '8px 12px', maxWidth: 260 }}
    >
      <p className="font-semibold" style={{ marginBottom: 3 }}>Cluster #{d.clusterId}{(d.count && d.count > 1) ? `  (×${d.count})` : ''}</p>
      <p className="text-muted-foreground" style={{ fontFamily: 'var(--font-family-mono)', lineHeight: 1.5 }}>
        {d.sequence}
      </p>
      {(d.count && d.count > 1) && (
        <p className="text-[10px] text-muted-foreground mt-1 italic">
          {d.count} overlapping sequences at this position
        </p>
      )}
    </div>
  )
}

export function TSNEChart({ data, maxVisibleClusters: externalMaxClusters, featureMode, shapeMode = 'auto' }: TSNEChartProps) {
  const [points, setPoints] = useState<TSNEPoint[]>([])
  const [loading, setLoading] = useState(false)
  const [computed, setComputed] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const chartRef = useRef<HTMLDivElement>(null)

  // Interactive controls
  const [dotSize, setDotSize] = useState(7)
  const [showSettings, setShowSettings] = useState(false)

  // Maximum overlap count for sizing
  const maxCount = useMemo(() => {
    if (points.length === 0) return 1
    return Math.max(...points.map(p => (p as any).readCount || p.count || 1), 1)
  }, [points])

  // Use external cluster filter from parent
  const maxVisibleClusters = externalMaxClusters ?? 0

  const runTSNE = useCallback(async () => {
    if (data.length < 2) return
    setLoading(true)
    setError(null)

    try {
      const sequences: string[] = []
      const clusterIds: number[] = []

      const readMap = new Map<string, number>()
      data.forEach((cluster) => {
        cluster.members.forEach((member) => {
          sequences.push(member.sequence)
          clusterIds.push(cluster.id)
          readMap.set(member.sequence.substring(0, 35), (member as any).totalReads || (member as any).readCount || 1)
        })
        if (cluster.members.length === 0) {
          sequences.push(cluster.representative)
          clusterIds.push(cluster.id)
        }
      })

      const resp = await fetch('/api/analysis/tsne', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sequences, clusterIds, ...(featureMode ? { featureMode } : {}) }),
      })

      if (!resp.ok) {
        const err = await resp.json()
        throw new Error(err.message || 't-SNE computation failed')
      }

      const result = await resp.json()
      if (!result.success) throw new Error(result.message)
      const enriched = result.data.map((p: any) => ({
        ...p,
        readCount: readMap.get(p.sequence?.substring?.(0, 35) ?? p.sequence ?? '') || p.count || 1,
      }))
      setPoints(enriched)
      setComputed(true)
    } catch (err: any) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [data])

  const exportSVG = useCallback(() => {
    if (chartRef.current) downloadChartPanel(chartRef.current, 'tsne_cluster_map.svg')
  }, [])

  const exportCSV = useCallback(() => {
    if (points.length === 0) return
    const headers = ['Index', 'Cluster_ID', 'tSNE_1', 'tSNE_2', 'Sequence']
    const rows = points.map(p => [p.idx, p.clusterId, p.x.toFixed(6), p.y.toFixed(6), p.sequence])
    downloadCSV('tsne_coordinates.csv', headers, rows)
  }, [points])

  // Group points by cluster
  const allClusterGroups = useMemo(() => {
    if (!computed) return []
    return Array.from(new Map(points.map((p) => [p.clusterId, true])).keys())
      .sort((a, b) => a - b)
      .map((cid) => ({
        cid,
        pts: points.filter((p) => p.clusterId === cid),
      }))
  }, [computed, points])

  // Apply cluster count filter
  const clusterGroups = useMemo(() => {
    if (maxVisibleClusters <= 0 || maxVisibleClusters >= allClusterGroups.length) {
      return allClusterGroups
    }
    return allClusterGroups.slice(0, maxVisibleClusters)
  }, [allClusterGroups, maxVisibleClusters])

  const numClusters = allClusterGroups.length
  const visibleClusters = clusterGroups.length
  const visiblePoints = clusterGroups.reduce((sum, g) => sum + g.pts.length, 0)

  return (
    <div>
      <div className="border border-border rounded-xl bg-card overflow-hidden">
        {/* Header */}
        <div
          className="flex items-center justify-between border-b border-border"
          style={{ padding: '12px 20px' }}
        >
          <div className="flex items-center" style={{ gap: 8 }}>
            <MapPin size={14} className="text-primary" />
            <span className="text-sm font-semibold">t-SNE Sequence Cluster Map</span>
            <span className="text-xs font-medium rounded-full px-2 py-0.5" style={{ background: 'color-mix(in oklch, var(--primary) 12%, transparent)', color: 'var(--primary)' }}>Primary</span>
            {computed && (
              <span className="text-xs text-muted-foreground">
                {visiblePoints} sequences · {visibleClusters}/{numClusters} clusters
              </span>
            )}
          </div>
          <div className="flex items-center" style={{ gap: 6 }}>
            {computed && (
              <>
                <button
                  onClick={() => setShowSettings(!showSettings)}
                  className={`flex items-center text-xs font-medium rounded-md border transition-colors cursor-pointer ${showSettings ? 'border-primary/50 bg-primary/10 text-primary' : 'border-border bg-background hover:bg-muted text-muted-foreground'}`}
                  style={{ padding: '5px 10px', gap: 4 }}
                >
                  <Settings2 size={12} />
                  Settings
                </button>
                <button
                  onClick={exportCSV}
                  className="flex items-center text-xs font-medium rounded-md border border-border bg-background hover:bg-muted transition-colors cursor-pointer"
                  style={{ padding: '5px 10px', gap: 4 }}
                >
                  <FileSpreadsheet size={12} />
                  CSV
                </button>
                <button
                  onClick={exportSVG}
                  className="flex items-center text-xs font-medium rounded-md border border-border bg-background hover:bg-muted transition-colors cursor-pointer"
                  style={{ padding: '5px 10px', gap: 4 }}
                >
                  <Download size={12} />
                  SVG
                </button>
              </>
            )}
            {!computed && !loading && (
              <button
                onClick={runTSNE}
                disabled={data.length < 2}
                className="flex items-center text-xs font-medium rounded-md border border-primary/30 bg-primary/8 text-primary hover:bg-primary/15 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                style={{ padding: '5px 12px', gap: 5 }}
              >
                <MapPin size={12} />
                Generate t-SNE Map
              </button>
            )}
            {computed && (
              <button
                onClick={() => { setComputed(false); setPoints([]) }}
                className="text-xs text-muted-foreground hover:text-foreground cursor-pointer transition-colors"
                style={{ padding: '5px 8px' }}
              >
                Reset
              </button>
            )}
          </div>
        </div>

        {/* Settings panel */}
        {computed && showSettings && (
          <div className="border-b border-border bg-muted/30" style={{ padding: '12px 20px' }}>
            <div className="flex items-center flex-wrap" style={{ gap: 20 }}>
              <div className="flex items-center" style={{ gap: 8 }}>
                <label className="text-xs font-medium text-muted-foreground whitespace-nowrap">Dot Size</label>
                <input
                  type="range"
                  min={3}
                  max={14}
                  step={1}
                  value={dotSize}
                  onChange={(e) => setDotSize(Number(e.target.value))}
                  className="w-24 h-2 cursor-pointer accent-primary"
                />
                <span className="text-xs font-mono text-muted-foreground w-6">{dotSize}px</span>
              </div>
              <div className="flex items-center" style={{ gap: 8 }}>
                <label className="text-xs font-medium text-muted-foreground whitespace-nowrap">Clusters</label>
                <span className="text-xs font-mono text-muted-foreground">
                  {maxVisibleClusters <= 0 ? `All (${numClusters})` : `${maxVisibleClusters}/${numClusters}`}
                </span>
                <span className="text-[10px] text-muted-foreground italic">(use global Settings)</span>
              </div>
            </div>
          </div>
        )}

        {/* Chart area */}
        <div ref={chartRef} style={{ padding: '16px 20px' }}>
          {/* Initial state */}
          {!computed && !loading && !error && (
            <div
              className="flex flex-col items-center justify-center text-center rounded-xl border border-dashed border-border bg-muted/20"
              style={{ height: 420, gap: 12 }}
            >
              <div
                className="rounded-full flex items-center justify-center"
                style={{
                  width: 60,
                  height: 60,
                  background: 'color-mix(in oklch, var(--primary) 12%, transparent)',
                }}
              >
                <MapPin size={26} style={{ color: 'var(--primary)' }} />
              </div>
              <div>
                <p className="text-sm font-semibold" style={{ marginBottom: 6 }}>
                  t-SNE Sequence Cluster Map
                </p>
                <p className="text-xs text-muted-foreground text-center" style={{ maxWidth: 400 }}>
                  Project all {data.reduce((s, c) => s + c.size, 0)} sequences into 2D space using {featureMode === 'structure-profile' ? 'structure profile vectors (48-dim dot-bracket features)' : 'k-mer frequency features'}.
                  Each point is colored and shaped by cluster — nearby points share sequence similarity.
                </p>
                <p className="text-xs" style={{ marginTop: 6, color: 'var(--muted-foreground)', opacity: 0.75 }}>
                  t-SNE excels at revealing tight local neighborhood structure.
                </p>
              </div>
              <button
                onClick={runTSNE}
                className="flex items-center text-sm font-medium rounded-lg px-5 py-2 transition-colors cursor-pointer"
                style={{
                  background: 'var(--primary)',
                  color: 'var(--primary-foreground)',
                  gap: 6,
                }}
              >
                <MapPin size={14} />
                Generate t-SNE Map
              </button>
            </div>
          )}

          {/* Loading */}
          {loading && (
            <div
              className="flex flex-col items-center justify-center"
              style={{ height: 400, gap: 12 }}
            >
              <Loader2 className="animate-spin text-primary" size={28} />
              <div className="text-center">
                <p className="text-sm font-medium">Computing t-SNE embedding...</p>
                <p className="text-xs text-muted-foreground" style={{ marginTop: 4 }}>
                  Calculating {featureMode === 'structure-profile' ? 'structure profile' : 'k-mer'} features and running dimensionality reduction
                </p>
              </div>
            </div>
          )}

          {/* Error */}
          {error && (
            <div
              className="flex flex-col items-center justify-center text-center rounded-xl border border-red-500/20 bg-red-500/5"
              style={{ height: 200, gap: 8, padding: 24 }}
            >
              <p className="text-sm font-semibold text-red-600">t-SNE computation failed</p>
              <p className="text-xs text-muted-foreground">{error}</p>
              <button
                onClick={runTSNE}
                className="text-xs text-primary hover:underline cursor-pointer mt-2"
              >
                Try again
              </button>
            </div>
          )}

          {/* Chart */}
          {computed && points.length > 0 && (
            <div>
              <div style={{ width: '100%', height: 520 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <ScatterChart margin={{ top: 20, right: 30, bottom: 50, left: 40 }}>
                    <CartesianGrid strokeDasharray="2 4" stroke="var(--border)" opacity={0.4} />
                    <XAxis
                      type="number"
                      dataKey="x"
                      name="t-SNE 1"
                      tick={{ fontSize: 13, fill: '#1a1a1a' }}
                      axisLine={{ stroke: '#1a1a1a', strokeWidth: 1.5 }}
                      tickLine={{ stroke: '#1a1a1a' }}
                      label={{ value: 't-SNE Dimension 1', position: 'bottom', offset: 28, style: { fontSize: 14, fontWeight: 600, fill: 'var(--foreground)' } }}
                    />
                    <YAxis
                      type="number"
                      dataKey="y"
                      name="t-SNE 2"
                      tick={{ fontSize: 13, fill: '#1a1a1a' }}
                      axisLine={{ stroke: '#1a1a1a', strokeWidth: 1.5 }}
                      tickLine={{ stroke: '#1a1a1a' }}
                      label={{ value: 't-SNE Dimension 2', angle: -90, position: 'center', offset: -55, style: { fontSize: 14, fontWeight: 600, fill: 'var(--foreground)' } }}
                    />
                    <Tooltip content={<TSNETooltip />} />
                    {clusterGroups.map(({ cid, pts }) => (
                      <Scatter
                        key={cid}
                        name={`Cluster #${cid}`}
                        data={pts}
                        isAnimationActive={false}
                        shape={<CustomDot dotSize={dotSize} maxCount={maxCount} shapeMode={shapeMode} />}
                      >
                        {pts.map((_, i) => (
                          <Cell key={i} fill={getClusterColor(cid)} />
                        ))}
                      </Scatter>
                    ))}
                    {/* Cluster labels at centroids */}
                    {clusterGroups.map(({ cid, pts }) => {
                      const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length
                      const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length
                      return (
                        <Scatter key={`label-${cid}`} name={`#${cid}`}
                          data={[{ x: cx, y: cy, label: `#${cid}` }]}
                          isAnimationActive={false}
                          shape={(props: any) => {
                            const x = props.cx ?? 0
                            const y = props.cy ?? 0
                            return (
                              <g>
                                <rect x={x - 18} y={y - 10} width={36} height={18} rx={4}
                                  fill="white" fillOpacity={0.85} stroke={getClusterColor(cid)} strokeWidth={1.2} />
                                <text x={x} y={y + 3} textAnchor="middle"
                                  style={{ fontSize: 11, fontWeight: 700, fill: '#1a1a1a' }}>
                                  #{cid}
                                </text>
                              </g>
                            )
                          }}
                        />
                      )
                    })}
                  </ScatterChart>
                </ResponsiveContainer>
              </div>

              {/* Legend */}
              <div
                className="rounded-lg border border-border bg-muted/20"
                style={{ padding: '10px 14px', marginTop: 10 }}
              >
                <p className="text-xs font-semibold text-muted-foreground" style={{ marginBottom: 8 }}>Cluster Legend</p>
                <div
                  className="grid"
                  style={{
                    gridTemplateColumns: `repeat(${visibleClusters > 20 ? 8 : visibleClusters > 12 ? 6 : 5}, minmax(0, 1fr))`,
                    gap: '6px 10px',
                  }}
                >
                  {clusterGroups.map(({ cid, pts }) => {
                    const color = getClusterColor(cid)
                    const shape = shapeMode === 'circle' ? 'circle' : getClusterShape(cid)
                    return (
                      <div key={cid} className="flex items-center" style={{ gap: 5, minWidth: 0 }}>
                        <svg width="14" height="14" viewBox="-7 -7 14 14" style={{ flexShrink: 0 }}>
                          {shape === 'circle' && <circle cx={0} cy={0} r={5.5} fill={color} fillOpacity={0.95} stroke="rgba(255,255,255,0.5)" strokeWidth={0.8} />}
                          {shape === 'square' && <rect x={-4.5} y={-4.5} width={9} height={9} rx={1} fill={color} fillOpacity={0.95} stroke="rgba(255,255,255,0.5)" strokeWidth={0.8} />}
                          {shape === 'triangle' && <polygon points="0,-5.5 -5.2,3.2 5.2,3.2" fill={color} fillOpacity={0.95} stroke="rgba(255,255,255,0.5)" strokeWidth={0.8} />}
                          {shape === 'diamond' && <polygon points="0,-6 5.5,0 0,6 -5.5,0" fill={color} fillOpacity={0.95} stroke="rgba(255,255,255,0.5)" strokeWidth={0.8} />}
                          {shape === 'cross' && <path d="M-1.5,-6 L1.5,-6 L1.5,-1.5 L6,-1.5 L6,1.5 L1.5,1.5 L1.5,6 L-1.5,6 L-1.5,1.5 L-6,1.5 L-6,-1.5 L-1.5,-1.5 Z" fill={color} fillOpacity={0.95} stroke="rgba(255,255,255,0.5)" strokeWidth={0.6} />}
                        </svg>
                        <span className="text-muted-foreground truncate" style={{ fontSize: 10, lineHeight: 1.3 }}>
                          <span style={{ fontWeight: 600, color: 'var(--foreground)' }}>#{cid}</span>
                          <span style={{ opacity: 0.6, marginLeft: 2 }}>({pts.length})</span>
                        </span>
                      </div>
                    )
                  })}
                </div>
              </div>

              {/* Caption */}
              <p className="text-center text-muted-foreground" style={{ fontSize: 10, marginTop: 8, lineHeight: 1.6 }}>
                Fig. t-SNE visualization · {visiblePoints} sequences · {visibleClusters} clusters · {featureMode === 'structure-profile' ? 'structure-profile' : 'k-mer'} features
                {maxCount > 1 && <> · point size ∝ overlap count (max ×{maxCount})</>}
                <br/>
                Points closer together share higher sequence similarity. Shape + color = cluster identity.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
