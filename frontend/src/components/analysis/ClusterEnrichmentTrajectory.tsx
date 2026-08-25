import { useMemo, useState } from 'react'
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts'

const AXIS_BLACK = '#1a1a1a'

const DIR_COLOR: Record<string, string> = {
  up: 'oklch(0.60 0.17 150)',
  down: 'oklch(0.58 0.20 25)',
  stable: 'oklch(0.62 0.02 260)',
}

interface ClusterEnrichmentTrajectoryProps {
  roundLabels: string[]
  /** Per cluster, per round: depth-normalised abundance (RPM). */
  trajectories: number[][]
  directions: string[]
  foldChanges: number[]
  clusterSizes: number[]
  monotonic?: boolean[]
}

/**
 * Cluster enrichment trajectory across SELEX rounds.
 *
 * Y axis is RPM (reads per million within each round), not raw read count:
 * rounds are sequenced to different depths, so raw counts are not comparable
 * across rounds. A log Y axis is offered because cluster abundances typically
 * span several orders of magnitude.
 */
export function ClusterEnrichmentTrajectory({
  roundLabels,
  trajectories,
  directions,
  foldChanges,
  clusterSizes,
  monotonic,
}: ClusterEnrichmentTrajectoryProps) {
  const [minSize, setMinSize] = useState(2)
  const [logScale, setLogScale] = useState(true)
  // Which cluster's line is emphasised. null = no emphasis. Hovering a line or
  // clicking a legend entry sets it, so a cluster can be picked out from a
  // dozen same-coloured lines (lines share one colour per direction).
  const [highlightedCid, setHighlightedCid] = useState<number | null>(null)

  // Clusters passing the size filter, ordered by fold change descending
  const visible = useMemo(() => {
    return trajectories
      .map((traj, i) => ({
        cid: i + 1,
        traj,
        direction: directions[i] ?? 'stable',
        fold: foldChanges[i] ?? 1,
        size: clusterSizes[i] ?? 0,
        mono: monotonic?.[i] ?? false,
      }))
      .filter((c) => c.size >= minSize)
      .sort((a, b) => b.fold - a.fold)
  }, [trajectories, directions, foldChanges, clusterSizes, monotonic, minSize])

  // Recharts wants one row per round with a column per cluster
  const chartData = useMemo(() => {
    return roundLabels.map((label, ri) => {
      const row: Record<string, number | string> = { round: label }
      for (const c of visible) {
        const v = c.traj[ri] ?? 0
        // A log axis cannot render zero; substitute a small floor so the line
        // stays continuous instead of breaking.
        row[`c${c.cid}`] = logScale && v <= 0 ? 0.1 : v
      }
      return row
    })
  }, [roundLabels, visible, logScale])

  const allValues = useMemo(
    () => visible.flatMap((c) => c.traj).filter((v) => Number.isFinite(v) && v > 0),
    [visible]
  )

  if (trajectories.length === 0 || roundLabels.length < 2) {
    return null
  }

  const hiddenCount = trajectories.length - visible.length

  return (
    <div className="rounded-xl border border-border/50" style={{ padding: 20, marginBottom: 24 }}>
      <div className="flex items-center justify-between" style={{ marginBottom: 12, flexWrap: 'wrap', gap: 10 }}>
        <div>
          <span className="font-semibold" style={{ fontSize: 'var(--font-size-body)' }}>
            Cluster Enrichment Trajectory
          </span>
          <p className="text-muted-foreground" style={{ fontSize: 'var(--font-size-small)', marginTop: 2 }}>
            Depth-normalised abundance (RPM) per round. {visible.length} of {trajectories.length} clusters shown
            {hiddenCount > 0 ? ` (${hiddenCount} below size ${minSize})` : ''}.
          </p>
        </div>
        <div className="flex items-center" style={{ gap: 12 }}>
          <label className="flex items-center text-muted-foreground" style={{ gap: 5, fontSize: 'var(--font-size-small)' }}>
            Min size
            <input
              type="number"
              min={1}
              value={minSize}
              onChange={(e) => setMinSize(Math.max(1, parseInt(e.target.value, 10) || 1))}
              className="rounded border border-border bg-background"
              style={{ width: 56, padding: '2px 6px', fontSize: 'var(--font-size-small)' }}
            />
          </label>
          <label className="flex items-center text-muted-foreground cursor-pointer" style={{ gap: 5, fontSize: 'var(--font-size-small)' }}>
            <input type="checkbox" checked={logScale} onChange={(e) => setLogScale(e.target.checked)} className="cursor-pointer" />
            Log scale
          </label>
        </div>
      </div>

      <div style={{ width: '100%', aspectRatio: '2/1', minHeight: 260 }}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={chartData} margin={{ top: 10, right: 24, bottom: 30, left: 12 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e8e8e8" />
            <XAxis
              dataKey="round"
              tick={{ fontSize: 13, fill: AXIS_BLACK, fontWeight: 600 }}
              stroke={AXIS_BLACK}
              label={{
                value: 'Selection Round',
                position: 'bottom',
                offset: 8,
                style: { fontSize: 14, fontWeight: 600, fill: AXIS_BLACK },
              }}
            />
            <YAxis
              scale={logScale ? 'log' : 'linear'}
              domain={logScale ? ['auto', 'auto'] : [0, 'auto']}
              allowDataOverflow={false}
              tick={{ fontSize: 12, fill: AXIS_BLACK, fontWeight: 600 }}
              stroke={AXIS_BLACK}
              width={70}
              tickFormatter={(v: number) =>
                v >= 1000 ? `${(v / 1000).toFixed(0)}k` : String(Math.round(v * 10) / 10)
              }
              label={{
                content: ({ viewBox }: any) => {
                  const { x, y, height } = viewBox || { x: 0, y: 0, height: 0 }
                  return (
                    <text
                      x={x - 12}
                      y={y + height / 2}
                      textAnchor="middle"
                      transform={`rotate(-90, ${x - 12}, ${y + height / 2})`}
                      fontSize={14}
                      fontWeight={600}
                      fill={AXIS_BLACK}
                    >
                      Abundance (RPM)
                    </text>
                  )
                },
              }}
            />
            <Tooltip
              contentStyle={{ fontSize: 12 }}
              formatter={(value: number, name: string) => {
                const cid = Number(String(name).replace('c', ''))
                const c = visible.find((x) => x.cid === cid)
                return [
                  `${Math.round(value).toLocaleString()} RPM`,
                  `Cluster ${cid}${c ? ` — ${c.size} seqs, ${c.fold.toFixed(2)}x ${c.direction}${c.mono ? ', monotonic' : ''}` : ''}`,
                ]
              }}
              labelFormatter={(label) => `Round ${label}`}
            />
            {visible.map((c) => {
              const dimmed = highlightedCid !== null && highlightedCid !== c.cid
              const emphasised = highlightedCid === c.cid
              return (
                <Line
                  key={c.cid}
                  type="monotone"
                  dataKey={`c${c.cid}`}
                  stroke={DIR_COLOR[c.direction] || DIR_COLOR.stable}
                  strokeWidth={emphasised ? 4 : (c.mono ? 2.4 : 1.6)}
                  strokeDasharray={c.mono ? undefined : '5 3'}
                  strokeOpacity={dimmed ? 0.12 : 1}
                  dot={{ r: emphasised ? 4 : 3 }}
                  activeDot={{ r: 6 }}
                  isAnimationActive={false}
                  onMouseEnter={() => setHighlightedCid(c.cid)}
                  onMouseLeave={() => setHighlightedCid(null)}
                />
              )
            })}
          </LineChart>
        </ResponsiveContainer>
      </div>

      {/* Legend */}
      <div
        data-legend="trajectory"
        className="flex items-center"
        style={{
          flexWrap: 'wrap',
          gap: '4px 14px',
          marginTop: 8,
          background: 'rgba(255,255,255,0.12)',
          borderRadius: 6,
          padding: '5px 9px',
        }}
      >
        {visible.map((c) => {
          const dimmed = highlightedCid !== null && highlightedCid !== c.cid
          return (
            <button
              key={c.cid}
              onClick={() => setHighlightedCid(highlightedCid === c.cid ? null : c.cid)}
              className="inline-flex items-center"
              style={{
                gap: 5, fontSize: 12, fontWeight: 600, color: AXIS_BLACK,
                opacity: dimmed ? 0.4 : 1, cursor: 'pointer',
                background: 'transparent', border: 'none', padding: '2px 4px',
              }}
              title={`Cluster ${c.cid}: ${c.size} sequences, ${c.fold.toFixed(2)}x fold, ${c.direction}${c.mono ? ', monotonic' : ''}`}
            >
              <span style={{ width: 16, height: 3, background: DIR_COLOR[c.direction] || DIR_COLOR.stable, borderRadius: 2 }} />
              #{c.cid} {c.fold.toFixed(1)}× {c.direction === 'up' ? '↑' : c.direction === 'down' ? '↓' : '→'}
            </button>
          )
        })}
        <span className="inline-flex items-center" style={{ gap: 5, fontSize: 13, fontWeight: 600, color: AXIS_BLACK }}>
          <span style={{ width: 16, height: 2.4, background: AXIS_BLACK, borderRadius: 2 }} />
          solid = monotonic
        </span>
        <span className="inline-flex items-center" style={{ gap: 5, fontSize: 13, fontWeight: 600, color: AXIS_BLACK }}>
          <span
            style={{
              width: 16,
              height: 0,
              borderTop: `2px dashed ${AXIS_BLACK}`,
            }}
          />
          dashed = fluctuating
        </span>
      </div>

      {allValues.length === 0 && (
        <p className="text-muted-foreground" style={{ fontSize: 'var(--font-size-small)', marginTop: 8 }}>
          No positive abundance values to plot.
        </p>
      )}
    </div>
  )
}
