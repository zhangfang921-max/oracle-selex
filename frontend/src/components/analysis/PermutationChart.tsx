import { useMemo } from 'react'
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  Cell,
  CartesianGrid,
  ReferenceLine,
} from 'recharts'
import { FlaskConical } from 'lucide-react'

interface PermutationChartProps {
  permutation: {
    p_values: number[]
    significant: boolean[]
    cluster_sizes: number[]
    threshold: number
  }
}

export function PermutationChart({ permutation }: PermutationChartProps) {
  const chartData = useMemo(() => {
    return permutation.p_values.map((p, i) => ({
      cluster: `#${i + 1}`,
      pValue: p,
      significant: permutation.significant[i],
      size: permutation.cluster_sizes[i],
      // Cap display so tiny p-values don't dominate
      displayP: Math.max(p, 0.0001),
    }))
  }, [permutation])

  const sigCount = permutation.significant.filter(Boolean).length

  return (
    <div>
      <div className="flex items-center gap-3" style={{ marginBottom: 8 }}>
        <p className="text-sm font-semibold text-muted-foreground">
          Permutation Test
        </p>
        <span className={`text-xs font-medium rounded-full px-2 py-0.5 ${
          sigCount > 0 ? 'bg-emerald-500/12 text-emerald-600' : 'bg-slate-500/10 text-slate-500'
        }`}>
          {sigCount}/{chartData.length} significant (p&lt;{permutation.threshold})
        </span>
      </div>
      <p className="text-[10px] text-muted-foreground" style={{ marginBottom: 6 }}>
        H₀: within-cluster compactness = random · Green = p &lt; {permutation.threshold} (reject H₀)
      </p>
      <div style={{ width: '100%', height: Math.max(200, chartData.length * 28 + 60) }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={chartData}
            layout="vertical"
            margin={{ top: 10, right: 30, bottom: 10, left: 50 }}
          >
            <CartesianGrid strokeDasharray="2 4" stroke="var(--border)" opacity={0.3} />
            <XAxis
              type="number"
              domain={[0, 1]}
              tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }}
              label={{ value: 'p-value', position: 'bottom', offset: 4, style: { fontSize: 12, fontWeight: 600, fill: 'var(--foreground)' } }}
            />
            <YAxis
              type="category"
              dataKey="cluster"
              tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }}
              width={40}
            />
            <Tooltip
              content={({ payload }) => {
                if (!payload || payload.length === 0) return null
                const d = payload[0].payload
                return (
                  <div className="bg-background border border-border rounded-lg shadow-md" style={{ padding: '8px 12px', fontSize: 11 }}>
                    <p className="font-semibold">Cluster {d.cluster}</p>
                    <p>p = {d.pValue.toFixed(4)}</p>
                    <p>{d.size} sequence{d.size !== 1 ? 's' : ''}</p>
                    <p className={d.significant ? 'text-emerald-600 font-semibold' : 'text-muted-foreground'}>
                      {d.significant ? 'Significant ✓' : 'Not significant'}
                    </p>
                  </div>
                )
              }}
            />
            <ReferenceLine x={permutation.threshold} stroke="oklch(0.65 0.18 25)" strokeDasharray="4 4" label={{ value: `p=${permutation.threshold}`, position: 'top', style: { fontSize: 10, fill: 'var(--muted-foreground)' } }} />
            <Bar dataKey="displayP" radius={[0, 3, 3, 0]} isAnimationActive={false}>
              {chartData.map((entry, idx) => (
                <Cell
                  key={idx}
                  fill={entry.significant ? 'oklch(0.65 0.18 155)' : 'oklch(0.6 0.03 260)'}
                  fillOpacity={0.85}
                />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <p className="text-center text-muted-foreground" style={{ fontSize: 10, marginTop: 6 }}>
        Fig. Permutation test · {sigCount}/{chartData.length} clusters significantly more compact than random
      </p>
    </div>
  )
}
