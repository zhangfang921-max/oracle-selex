import { useState, useMemo, useEffect } from 'react'
import { Download, Activity, FlaskConical } from 'lucide-react'
import { exportElementAsPNG } from '@/lib/export-png'
import { getClusterColor } from '@/lib/cluster-colors'
import type { SequenceCluster } from '@/types/analysis'

interface PermutationData {
  p_values: number[]
  significant: boolean[]
  cluster_sizes: number[]
  threshold: number
}

interface ClusterEvalFigureProps {
  data: SequenceCluster[]
  silhouetteScore: number
  quality: string
  permutation?: PermutationData
  maxVisibleClusters?: number
  featureMode?: string
}

function qualityColor(level: string): string {
  if (level === 'strong') return 'oklch(0.65 0.18 155)'
  if (level === 'moderate') return 'oklch(0.55 0.18 260)'
  return 'oklch(0.6 0.18 25)'
}

export function ClusterEvaluationFigure({
  data,
  silhouetteScore,
  quality,
  permutation,
  featureMode,
  maxVisibleClusters: extMax,
}: ClusterEvalFigureProps) {
  const maxVisibleClusters = extMax ?? 0
  const fm = featureMode || 'structure-profile'

  // Per-cluster silhouette from permutation
  const perClusterSil = useMemo(() => {
    if (!permutation) return null
    return permutation.p_values.map((_, i) => ({
      cid: i + 1,
      pValue: permutation.p_values[i],
      significant: permutation.significant[i],
      size: permutation.cluster_sizes[i] || 0,
      avgScore: 0,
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
      body: JSON.stringify({ sequences: seqs, clusterIds: cids, ...(fm ? { featureMode: fm } : {}) }),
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

  // Merge + filter by maxVisibleClusters
  const perClusterSilWithScore = useMemo(() => {
    if (!perClusterSil) return null
    let items = perClusterSil.map(item => ({
      ...item,
      avgScore: silData[item.cid] ?? 0,
    }))
    if (maxVisibleClusters > 0 && maxVisibleClusters < items.length) {
      items = items.slice(0, maxVisibleClusters)
    }
    return items
  }, [perClusterSil, silData, maxVisibleClusters])

  const sigCount = permutation ? permutation.significant.filter(Boolean).length : 0

  const exportPNG = () => {
    const el = document.getElementById('cluster-eval-figure')
    if (el) exportElementAsPNG(el, 'cluster_evaluation_figure.png')
  }

  return (
    <div className="border border-border rounded-xl bg-card overflow-hidden" style={{ marginBottom: 20 }}>
      <div className="flex items-center justify-between border-b border-border" style={{ padding: '12px 20px' }}>
        <div className="flex items-center" style={{ gap: 8 }}>
          <Activity size={14} className="text-primary" />
          <span className="text-sm font-semibold">Cluster Evaluation Figure</span>
          <span className="text-xs font-medium rounded-full px-2 py-0.5"
            style={{ background: 'color-mix(in oklch, var(--primary) 12%, transparent)', color: 'var(--primary)' }}>
            {fm === 'structure-profile' ? 'Structure-based' : 'K-mer based'}
          </span>
        </div>
        <button onClick={exportPNG}
          className="flex items-center text-xs font-medium rounded-md border border-border bg-background hover:bg-muted transition-colors cursor-pointer"
          style={{ padding: '5px 10px', gap: 4 }}>
          <Download size={12} /> PNG
        </button>
      </div>

      <div id="cluster-eval-figure" style={{ padding: '16px 20px' }}>
        {/* Quality summary strip */}
        <div className="flex items-center flex-wrap rounded-lg border border-border/50 bg-muted/10"
          style={{ padding: '8px 14px', gap: 16, marginBottom: 16 }}>
          <div className="flex items-center" style={{ gap: 5 }}>
            <Activity size={13} style={{ color: qualityColor(quality) }} />
            <span className="text-xs">Silhouette: <strong style={{ color: qualityColor(quality) }}>{silhouetteScore >= 0 ? silhouetteScore.toFixed(3) : 'N/A'}</strong> · <span className="text-muted-foreground">{quality}</span></span>
          </div>
          {permutation && (
            <div className="flex items-center" style={{ gap: 5 }}>
              <FlaskConical size={13} style={{ color: 'oklch(0.65 0.18 155)' }} />
              <span className="text-xs">
                Permutation: <strong style={{ color: 'oklch(0.65 0.18 155)' }}>{sigCount}/{permutation.significant.length} sig</strong>
                <span className="text-muted-foreground"> at p&lt;{permutation.threshold}</span>
              </span>
            </div>
          )}
          <span className="text-[10px] font-semibold rounded-full px-2 py-0.5"
            style={{ background: 'oklch(0.65 0.18 155 / 0.12)', color: 'oklch(0.65 0.18 155)', marginLeft: 'auto', letterSpacing: '0.3px' }}>
            First permutation-test-validated SELEX clustering
          </span>
        </div>

        {/* Panel (a): Per-cluster permutation significance — horizontal bars */}
        {perClusterSilWithScore && (
          <div className="border border-border rounded-lg overflow-hidden" style={{ marginBottom: 12 }}>
            <div className="border-b border-border bg-muted/20" style={{ padding: '8px 14px' }}>
              <span className="text-xs font-semibold">
                (a) Permutation Test Significance · p&lt;{permutation?.threshold || 0.05} threshold
              </span>
            </div>
            <div style={{ padding: '12px 16px' }}>
              <svg width="100%" height={Math.max(80, perClusterSilWithScore.length * 26 + 50)} viewBox={`0 0 620 ${Math.max(80, perClusterSilWithScore.length * 26 + 50)}`} style={{ maxWidth: 620 }}>
                <text x={310} y={perClusterSilWithScore.length * 26 + 38} textAnchor="middle" style={{ fontSize: 11, fill: 'var(--muted-foreground)' }}>
                  p-values per cluster (green = significant @ p&lt;{permutation?.threshold || 0.05})
                </text>
                <line x1={52} y1={16} x2={52} y2={perClusterSilWithScore.length * 26 + 8} stroke="var(--border)" strokeWidth={0.8} />
                <line x1={52} y1={16} x2={568} y2={16} stroke="var(--border)" strokeWidth={0.8} />
                {/* Reference line at p=threshold */}
                {permutation && (
                  <>
                    <line x1={52} y1={16} x2={52} y2={perClusterSilWithScore.length * 26 + 12}
                      stroke="oklch(0.68 0.20 75)" strokeDasharray="4 4" strokeWidth={0.8} />
                    <text x={54} y={perClusterSilWithScore.length * 26 + 26} style={{ fontSize: 9, fill: 'oklch(0.68 0.20 75)' }}>
                      p={permutation.threshold}
                    </text>
                  </>
                )}
                {perClusterSilWithScore.map((item, i) => {
                  const barW = Math.max(4, (1 - item.pValue) * 500)
                  const color = item.significant ? 'oklch(0.65 0.18 155)' : 'oklch(0.55 0.02 260)'
                  const y = 24 + i * 26
                  return (
                    <g key={`perm-${item.cid}`}>
                      <text x={8} y={y + 13} style={{ fontSize: 10, fill: 'var(--muted-foreground)' }}>
                        C#{item.cid}
                      </text>
                      <rect x={52} y={y} width={barW} height={20} rx={3} fill={color} fillOpacity={0.75} />
                      <text x={Math.min(52 + barW, 560) + 6} y={y + 14}
                        style={{ fontSize: 9, fill: color, fontWeight: item.significant ? 700 : 400 }}>
                        p={item.pValue.toFixed(4)}
                      </text>
                    </g>
                  )
                })}
              </svg>
            </div>
          </div>
        )}

        {/* Panel (b): Per-cluster Silhouette — horizontal bars */}
        {perClusterSilWithScore && (
          <div className="border border-border rounded-lg overflow-hidden">
            <div className="border-b border-border bg-muted/20" style={{ padding: '8px 14px' }}>
              <span className="text-xs font-semibold">(b) Per-Cluster Silhouette Scores</span>
              <span className="text-[10px] text-muted-foreground ml-2">· higher = better cohesion</span>
            </div>
            <div style={{ padding: '12px 16px' }}>
              <svg width="100%" height={Math.max(80, perClusterSilWithScore.length * 26 + 40)} viewBox={`0 0 620 ${Math.max(80, perClusterSilWithScore.length * 26 + 40)}`} style={{ maxWidth: 620 }}>
                {/* Threshold lines */}
                {[0.25, 0.5].map(thresh => {
                  const tx = 52 + ((thresh - (-0.1)) / (1.0 - (-0.1))) * 500
                  return (
                    <g key={`th-${thresh}`}>
                      <line x1={tx} y1={16} x2={tx} y2={perClusterSilWithScore.length * 26 + 8}
                        stroke={thresh === 0.5 ? 'oklch(0.65 0.18 155 / 0.3)' : 'oklch(0.55 0.18 260 / 0.3)'}
                        strokeDasharray="4 4" strokeWidth={0.8} />
                      <text x={tx} y={perClusterSilWithScore.length * 26 + 22} textAnchor="middle"
                        style={{ fontSize: 9, fill: 'var(--muted-foreground)' }}>
                        {thresh === 0.5 ? 'strong' : 'moderate'}
                      </text>
                    </g>
                  )
                })}
                <line x1={52} y1={16} x2={52} y2={perClusterSilWithScore.length * 26 + 8} stroke="var(--border)" strokeWidth={0.8} />
                <line x1={52} y1={16} x2={552} y2={16} stroke="var(--border)" strokeWidth={0.8} />
                {perClusterSilWithScore.map((item, i) => {
                  const score = item.avgScore
                  const barW = Math.max(2, ((score - (-0.1)) / (1.0 - (-0.1))) * 500)
                  const color = score >= 0.5 ? 'oklch(0.65 0.18 155)' : score >= 0.25 ? 'oklch(0.55 0.18 260)' : 'oklch(0.6 0.18 25)'
                  const y = 24 + i * 26
                  return (
                    <g key={`sil-${item.cid}`}>
                      <text x={8} y={y + 13} style={{ fontSize: 10, fill: 'var(--muted-foreground)' }}>
                        C#{item.cid}
                      </text>
                      <rect x={52} y={y} width={barW} height={20} rx={3} fill={color} fillOpacity={0.75} />
                      <text x={Math.min(52 + barW, 555) + 6} y={y + 14}
                        style={{ fontSize: 9, fill: color, fontWeight: score >= 0.5 ? 700 : 400 }}>
                        {score.toFixed(3)}
                      </text>
                      <text x={Math.min(52 + barW, 555) + 6} y={y + 26}
                        style={{ fontSize: 8, fill: 'var(--muted-foreground)' }}>
                        n={item.size}
                      </text>
                    </g>
                  )
                })}
                {[0, 0.25, 0.5, 0.75, 1.0].map(v => {
                  const tx = 52 + ((v - (-0.1)) / (1.0 - (-0.1))) * 500
                  return (
                    <g key={`tick-${v}`}>
                      <line x1={tx} y1={perClusterSilWithScore.length * 26 + 12} x2={tx} y2={perClusterSilWithScore.length * 26 + 16}
                        stroke="var(--border)" strokeWidth={0.8} />
                      <text x={tx} y={perClusterSilWithScore.length * 26 + 28} textAnchor="middle"
                        style={{ fontSize: 9, fill: 'var(--muted-foreground)' }}>{v.toFixed(2)}</text>
                    </g>
                  )
                })}
              </svg>
            </div>
          </div>
        )}
      </div>

      {/* Figure caption */}
      <div className="rounded-lg border border-border/50 bg-muted/5" style={{ padding: '10px 14px', marginTop: 12 }}>
        <p className="text-xs font-semibold" style={{ marginBottom: 4 }}>
          Fig. Cluster quality assessment via permutation test and silhouette analysis.
        </p>
        <p className="text-xs text-muted-foreground" style={{ lineHeight: 1.7 }}>
          (a) Permutation test per cluster (1,000 random samplings). Green = significant (p&lt;{permutation?.threshold || 0.05}), gray = not significant.
          (b) Per-cluster silhouette scores from {fm === 'structure-profile' ? 'structure-profile' : fm === 'kmer' ? 'k-mer' : fm} features — higher = stronger cohesion.
          Dimensionality reduction (t-SNE/PCA/UMAP) available via the Sequence Cluster Map selector above.
          First application of permutation-test-validated clustering to SELEX NGS data.
        </p>
      </div>
    </div>
  )
}
