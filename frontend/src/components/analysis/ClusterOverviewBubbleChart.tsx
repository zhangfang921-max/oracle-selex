import { useMemo, useRef, useCallback } from 'react'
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
  Label,
} from 'recharts'
import { Camera, FileSpreadsheet } from 'lucide-react'
import { downloadChartPanel } from '@/lib/svg-export'
import type { SequenceCluster } from '@/types/analysis'

interface ClusterOverviewBubbleChartProps {
  data: SequenceCluster[]
  clusterMeta?: {
    abundance?: {
      enrichment_scores?: number[]
    }
  } | null
  compact?: boolean  // when true, renders inline without standalone border/header
}

const G4_RISK_COLORS: Record<string, string> = {
  High: 'oklch(0.55 0.20 15)',
  Medium: 'oklch(0.65 0.18 85)',
  Low: 'oklch(0.55 0.18 145)',
}

const G4_RISK_LABELS: Record<string, string> = {
  High: 'High (2–3 / 3 thresholds passed)',
  Medium: 'Medium (1 / 3 thresholds passed)',
  Low: 'Low (0 / 3 thresholds passed)',
}

const AXIS_BLACK = '#1a1a1a'

export function ClusterOverviewBubbleChart({ data, clusterMeta, compact }: ClusterOverviewBubbleChartProps) {
  const panelRef = useRef<HTMLDivElement>(null)

  // Sort by enrichment Z-score descending, matching ClusterPanel ordering
  const sortedData = useMemo(() => {
    const scores = clusterMeta?.abundance?.enrichment_scores
    if (scores && scores.length > 0) {
      return [...data].sort((a, b) => {
        const za = scores[a.id - 1] ?? -Infinity
        const zb = scores[b.id - 1] ?? -Infinity
        return zb - za
      })
    }
    return data
  }, [data, clusterMeta])

  const chartData = useMemo(() => {
    return sortedData.map((c, i) => ({
      x: c.size,
      y: c.avgMaxPercentRead,
      z: Math.max(c.size, 1),
      name: `Cluster ${c.id}`,
      size: c.size,
      enrichment: c.avgMaxPercentRead,
      g4Risk: c.g4Risk,
      g4Motif: c.g4Motifs?.[0]?.motif || '',
      rank: i + 1,
    }))
  }, [data])

  const handleCameraDownload = useCallback((filename: string) => {
    if (!panelRef.current) return
    downloadChartPanel(panelRef.current, filename)
  }, [])

  if (sortedData.length === 0) {
    return (
      <div className="rounded-xl border border-border/50 bg-card p-8 text-center text-muted-foreground text-sm">
        No cluster data available. Run clustering first.
      </div>
    )
  }

  // ── Chart content (shared between compact and full modes) ──
  const chartContent = (
    <>
      {/* Legend + thresholds — compact single line */}
      <div className="flex items-center justify-center flex-wrap" style={{ gap: 10, marginBottom: 6 }}>
        {(['High', 'Medium', 'Low'] as const).map((risk) => (
          <span key={risk} style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 11, color: AXIS_BLACK }}>
            <span style={{ width: 9, height: 9, borderRadius: '50%', backgroundColor: G4_RISK_COLORS[risk], opacity: 0.85, display: 'inline-block', flexShrink: 0 }} />
            {risk}
          </span>
        ))}
        <span style={{ fontSize: 10, color: 'var(--muted-foreground)', marginLeft: 2 }}>
          (cGcC &gt; 4.5 · G4H &gt; 0.9 · G4NN &gt; 0.5)
        </span>
      </div>
      <div style={{ width: '100%', aspectRatio: '3/2' }}><ResponsiveContainer width="100%" height="100%">
        <ScatterChart margin={{ top: 20, right: 30, bottom: 55, left: 65 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="oklch(0.5 0 0 / 0.08)" />
          <XAxis type="number" dataKey="x" name="Cluster Size" domain={[0, 'auto']} tick={{ fontSize: 13, fill: AXIS_BLACK }} stroke={AXIS_BLACK} tickLine={{ stroke: AXIS_BLACK }}>
            <Label value="Cluster Size (members)" position="insideBottom" offset={-12} style={{ fontSize: 14, fontWeight: 600, fill: AXIS_BLACK }} />
          </XAxis>
          <YAxis type="number" dataKey="y" name="Enrichment" domain={[0, 'auto']} tick={{ fontSize: 13, fill: AXIS_BLACK }} stroke={AXIS_BLACK} tickLine={{ stroke: AXIS_BLACK }}>
            <Label value="Avg Max Percent Read" angle={-90} position="center" offset={-45} style={{ fontSize: 14, fontWeight: 600, fill: AXIS_BLACK }} />
          </YAxis>
          <ZAxis type="number" dataKey="z" range={[25, 800]} />
          <Tooltip cursor={{ strokeDasharray: '3 3' }} content={({ payload }) => {
            if (!payload || payload.length === 0) return null
            const d = payload[0].payload
            const color = G4_RISK_COLORS[d.g4Risk] || '#888'
            return (
              <div className="rounded-lg border border-border shadow-lg" style={{ padding: '10px 14px', background: 'var(--card)', fontSize: 12 }}>
                <div style={{ fontWeight: 600, marginBottom: 6, color }}>{d.name}</div>
                <div style={{ color: 'var(--muted-foreground)' }}>
                  <div>Size: <strong>{d.size}</strong> members</div>
                  <div>Enrichment: <strong>{d.enrichment.toFixed(4)}</strong></div>
                  <div>G4 Risk: <strong style={{ color }}>{d.g4Risk}</strong></div>
                  {d.g4Motif && <div>Motif: <strong>{d.g4Motif}</strong></div>}
                </div>
              </div>
            )
          }} />
          <Scatter data={chartData}>
            {chartData.map((entry, idx) => (
              <Cell key={idx} fill={G4_RISK_COLORS[entry.g4Risk] || 'oklch(0.55 0.05 260)'} fillOpacity={0.75} stroke={G4_RISK_COLORS[entry.g4Risk] || 'oklch(0.55 0.05 260)'} strokeOpacity={0.4} strokeWidth={1} />
            ))}
          </Scatter>
          {/* Top 5 cluster labels */}
          <Scatter data={chartData.slice(0, 5)} isAnimationActive={false}
            shape={(props: any) => {
              const x = props.cx ?? 0
              const y = props.cy ?? 0
              return (
                <text x={x} y={y - 10} textAnchor="middle"
                  style={{ fontSize: 12, fontWeight: 700, fill: '#1a1a1a' }}>
                  #{props.payload.rank}
                </text>
              )
            }}
          />
        </ScatterChart>
      </ResponsiveContainer>
    </div>
    </>
  )

  if (compact) {
    return (
      <div ref={panelRef} className="chart-panel">
        <div className="flex items-center justify-between" style={{ marginBottom: 8 }}>
          <p className="text-sm font-semibold text-muted-foreground">A. Cluster Overview</p>
          <div className="flex items-center" style={{ gap: 4 }}>
            <button onClick={(e) => { const panel = (e.target as HTMLElement).closest('.chart-panel') as HTMLElement; downloadChartPanel(panel, 'A_cluster_overview') }} className="flex items-center text-xs rounded-md border border-border bg-background hover:bg-muted transition-colors cursor-pointer" title="Save as SVG" style={{ padding: '4px 8px' }}>
              <Camera size={13} />
            </button>
            <button className="flex items-center text-xs rounded-md border border-border bg-background hover:bg-muted transition-colors cursor-pointer" title="Download CSV" style={{ padding: '4px 8px' }}>
              <FileSpreadsheet size={13} />
            </button>
          </div>
        </div>
        <div style={{ padding: '8px 20px 12px' }}>{chartContent}</div>
      </div>
    )
  }

  return (
    <div ref={panelRef} className="chart-panel rounded-xl border border-border/50 bg-card overflow-hidden" style={{ marginTop: 'var(--spacing-lg)' }}>
      <div className="flex items-center justify-between border-b border-border" style={{ padding: '14px 20px' }}>
        <div>
          <h3 className="font-semibold" style={{ fontSize: 15 }}>30-Cluster Distribution</h3>
          <p className="text-muted-foreground" style={{ marginTop: 2, fontSize: 12 }}>Bubble area ∝ cluster size · Color = G4 Risk (composite cGcC + G4Hunter + G4NN + motif)</p>
        </div>
        <button onClick={() => handleCameraDownload('chart_cluster_overview.svg')} className="flex items-center text-xs text-muted-foreground hover:text-foreground rounded-md border border-border hover:border-primary/30 transition-colors cursor-pointer" style={{ padding: '4px 8px', gap: 4 }} title="Download this chart as SVG">
          <Camera size={13} />SVG
        </button>
      </div>
      <div style={{ padding: '20px' }}>{chartContent}</div>
    </div>
  )
}