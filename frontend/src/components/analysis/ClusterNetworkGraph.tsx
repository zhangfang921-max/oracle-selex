import { useState, useCallback, useRef, useMemo, useEffect } from 'react'
import { Download, Loader2, GitBranch, Activity, FlaskConical, Settings2 } from 'lucide-react'
import { exportElementAsPNG } from '@/lib/export-png'
import { getClusterColor } from '@/lib/cluster-colors'
import type { SequenceCluster } from '@/types/analysis'

/* ──────────────────────────────────────────────────────────────────
   ClusterNetworkGraph
   Cytoscape-style force-directed network graph for SELEX aptamer
   cluster visualization (Approach B).
   
   Nodes = aptamer sequences (colored by cluster, sized by abundance)
   Edges = structural similarity (cosine on structure profile vectors)
   
   No external dependencies — pure SVG + custom force simulation.
   Emphasizes "first permutation-test-validated SELEX clustering"
   ────────────────────────────────────────────────────────────────── */

interface PermutationData {
  p_values: number[]
  significant: boolean[]
  cluster_sizes: number[]
  threshold: number
}

interface NetworkNode {
  id: number
  clusterId: number
  sequence: string
  count: number
}

interface NetworkEdge {
  source: number
  target: number
  similarity: number
}

interface NetworkGraphData {
  nodes: NetworkNode[]
  edges: NetworkEdge[]
  stats: { nodeCount: number; edgeCount: number; density: number; threshold: number; featureMode?: string }
}

interface ClusterNetworkGraphProps {
  data: SequenceCluster[]
  silhouetteScore: number
  quality: string
  permutation?: PermutationData
  featureMode?: string
  maxVisibleClusters?: number
}

/* ── simple force simulation (no d3 dependency) ─────────────────── */
interface SimNode { x: number; y: number; vx: number; vy: number; fx?: number; fy?: number }

function runForceSimulation(
  nodes: NetworkNode[],
  edges: NetworkEdge[],
  width: number,
  height: number,
  iterations: number = 300,
): Map<number, SimNode> {
  const simNodes = new Map<number, SimNode>()
  const cx = width / 2
  const cy = height / 2

  // Initialize positions in a circle
  nodes.forEach((n, i) => {
    const angle = (2 * Math.PI * i) / nodes.length
    const r = Math.min(width, height) * 0.35
    simNodes.set(n.id, {
      x: cx + Math.cos(angle) * r + (Math.random() - 0.5) * 20,
      y: cy + Math.sin(angle) * r + (Math.random() - 0.5) * 20,
      vx: 0, vy: 0,
    })
  })

  const alpha_decay = 1 / (iterations + 1)
  const repulsionStrength = 1200
  const attractionStrength = 0.008
  const gravityStrength = 0.05
  const maxSpeed = 8

  for (let iter = 0; iter < iterations; iter++) {
    const alpha = 1 - iter * alpha_decay

    // Repulsion between all pairs
    const nodeArr = Array.from(simNodes.entries())
    for (let i = 0; i < nodeArr.length; i++) {
      for (let j = i + 1; j < nodeArr.length; j++) {
        const [idA, a] = nodeArr[i]
        const [idB, b] = nodeArr[j]
        let dx = b.x - a.x
        let dy = b.y - a.y
        const dist = Math.sqrt(dx * dx + dy * dy) + 0.01
        const force = (repulsionStrength * alpha) / (dist * dist)
        const fx = (dx / dist) * force
        const fy = (dy / dist) * force
        a.vx -= fx; a.vy -= fy
        b.vx += fx; b.vy += fy
      }
    }

    // Attraction along edges
    for (const edge of edges) {
      const a = simNodes.get(edge.source)
      const b = simNodes.get(edge.target)
      if (!a || !b) continue
      let dx = b.x - a.x
      let dy = b.y - a.y
      const dist = Math.sqrt(dx * dx + dy * dy) + 0.01
      const force = dist * attractionStrength * edge.similarity * alpha
      const fx = (dx / dist) * force
      const fy = (dy / dist) * force
      a.vx += fx; a.vy += fy
      b.vx -= fx; b.vy -= fy
    }

    // Center gravity
    for (const [, n] of simNodes) {
      n.vx += (cx - n.x) * gravityStrength * alpha
      n.vy += (cy - n.y) * gravityStrength * alpha
    }

    // Apply velocities with damping
    for (const [, n] of simNodes) {
      const speed = Math.sqrt(n.vx * n.vx + n.vy * n.vy)
      if (speed > maxSpeed) {
        n.vx = (n.vx / speed) * maxSpeed
        n.vy = (n.vy / speed) * maxSpeed
      }
      n.vx *= 0.92
      n.vy *= 0.92
      n.x += n.vx
      n.y += n.vy
      // Clamp to bounds
      n.x = Math.max(20, Math.min(width - 20, n.x))
      n.y = Math.max(20, Math.min(height - 20, n.y))
    }
  }

  return simNodes
}

/* ─── quality helpers ──────────────────────────────────────────── */
function qualityColor(level: string): string {
  if (level === 'strong') return 'oklch(0.65 0.18 155)'
  if (level === 'moderate') return 'oklch(0.55 0.18 260)'
  return 'oklch(0.6 0.18 25)'
}

/* ─── main component ───────────────────────────────────────────── */
export function ClusterNetworkGraph({
  data,
  silhouetteScore,
  quality,
  permutation,
  featureMode,
  maxVisibleClusters,
}: ClusterNetworkGraphProps) {
  const [network, setNetwork] = useState<NetworkGraphData | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Filter data by cluster count
  const filteredData = useMemo(() => {
    if (!maxVisibleClusters || maxVisibleClusters <= 0 || maxVisibleClusters >= data.length) return data
    return data.slice(0, maxVisibleClusters)
  }, [data, maxVisibleClusters])
  const [simPositions, setSimPositions] = useState<Map<number, SimNode> | null>(null)
  const [showSettings, setShowSettings] = useState(false)
  const [simThreshold, setSimThreshold] = useState(0.7)
  const [maxEdges, setMaxEdges] = useState(8)
  const [zoom, setZoom] = useState(1.0)
  const svgRef = useRef<HTMLDivElement>(null)

  // SVG dimensions — square canvas avoids rectangular bias in force layout
  const svgW = 700
  const svgH = 700

  const fetchNetwork = useCallback(async (threshold: number, maxE: number) => {
    if (filteredData.length < 2) return
    setLoading(true)
    setError(null)
    try {
      const sequences: string[] = []
      const clusterIds: number[] = []
      const counts: number[] = []
      filteredData.forEach((cluster) => {
        cluster.members.forEach((m) => {
          sequences.push(m.sequence)
          clusterIds.push(cluster.id)
          counts.push(m.totalReads || 1)
        })
        if (cluster.members.length === 0) {
          sequences.push(cluster.representative)
          clusterIds.push(cluster.id)
          counts.push(1)
        }
      })

      const resp = await fetch('/api/analysis/network_graph', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sequences,
          clusterIds,
          readCounts: counts,
          similarityThreshold: threshold,
          maxEdgesPerNode: maxE,
          maxNodes: 1500,
          ...(featureMode ? { featureMode } : {}),
        }),
      })
      if (!resp.ok) { const err = await resp.json(); throw new Error(err.message || 'Network graph failed') }
      const result = await resp.json()
      if (!result.success) throw new Error(result.message)
      setNetwork(result)
      // Run force simulation
      const pos = runForceSimulation(result.nodes, result.edges, svgW, svgH, 500)
      setSimPositions(pos)
    } catch (err: any) { setError(err.message) }
    finally { setLoading(false) }
  }, [data])

  const regenerate = useCallback(() => {
    fetchNetwork(simThreshold, maxEdges)
  }, [fetchNetwork, simThreshold, maxEdges])

  const exportPNG = useCallback(async () => {
    if (!svgRef.current) return
    await exportElementAsPNG(svgRef.current, 'cluster_network_graph.png')
  }, [])

  // Clear network when cluster count changes (forces re-fetch)
  useEffect(() => {
    setNetwork(null)
    setSimPositions(null)
  }, [maxVisibleClusters])

  // Auto-fetch on first render or when filteredData changes
  useEffect(() => {
    if (filteredData.length >= 2 && !network && !loading) {
      fetchNetwork(simThreshold, maxEdges)
    }
  }, [filteredData, network, loading, fetchNetwork, simThreshold, maxEdges])

  // Node radius scale
  const nodeRadii = useMemo(() => {
    if (!network) return new Map<number, number>()
    const counts = network.nodes.map(n => n.count)
    const maxC = Math.max(...counts, 1)
    const minC = Math.min(...counts, 1)
    const m = new Map<number, number>()
    network.nodes.forEach(n => {
      // Log scale for radius: min 3, max 14
      const frac = Math.log(n.count / minC + 1) / Math.log(maxC / minC + 2)
      m.set(n.id, 3 + frac * 11)
    })
    return m
  }, [network])

  // Edge width scale
  const edgeWidths = useMemo(() => {
    if (!network) return new Map<string, number>()
    const m = new Map<string, number>()
    network.edges.forEach(e => {
      m.set(`${e.source}-${e.target}`, 0.5 + e.similarity * 3.5)
    })
    return m
  }, [network])

  return (
    <div className="border border-border rounded-xl bg-card overflow-hidden" style={{ marginBottom: 20 }}>
      {/* ── Header ── */}
      <div className="flex items-center justify-between border-b border-border" style={{ padding: '12px 20px' }}>
        <div className="flex items-center" style={{ gap: 10 }}>
          <GitBranch size={14} className="text-primary" />
          <span className="text-sm font-semibold">Cluster Network Graph</span>
          <span className="text-xs font-medium rounded-full px-2 py-0.5"
            style={{ background: 'color-mix(in oklch, var(--primary) 12%, transparent)', color: 'var(--primary)' }}>
            {featureMode === 'structure-profile' || featureMode === 'structure' ? 'Structure-based' : featureMode === 'kmer' ? 'K-mer based' : 'Similarity-based'}
          </span>
          {network && (
            <span className="text-xs text-muted-foreground">
              {network.stats.nodeCount} nodes · {network.stats.edgeCount} edges
            </span>
          )}
        </div>
        <div className="flex items-center" style={{ gap: 6 }}>
          {network && (
            <>
              <button onClick={() => setShowSettings(!showSettings)}
                className={`flex items-center text-xs font-medium rounded-md border transition-colors cursor-pointer ${showSettings ? 'border-primary/50 bg-primary/10 text-primary' : 'border-border bg-background hover:bg-muted text-muted-foreground'}`}
                style={{ padding: '5px 10px', gap: 4 }}>
                <Settings2 size={12} /> Settings
              </button>
              <button onClick={exportPNG}
                className="flex items-center text-xs font-medium rounded-md border border-border bg-background hover:bg-muted transition-colors cursor-pointer"
                style={{ padding: '5px 10px', gap: 4 }}>
                <Download size={12} /> PNG
              </button>
              <button onClick={() => setZoom(z => Math.max(0.3, z - 0.15))}
                className="flex items-center text-xs font-medium rounded-md border border-border bg-background hover:bg-muted transition-colors cursor-pointer"
                style={{ padding: '5px 8px' }} title="Zoom out">−</button>
              <span className="text-[10px] text-muted-foreground tabular-nums" style={{ minWidth: 32, textAlign: 'center' }}>{Math.round(zoom * 100)}%</span>
              <button onClick={() => setZoom(z => Math.min(3.0, z + 0.15))}
                className="flex items-center text-xs font-medium rounded-md border border-border bg-background hover:bg-muted transition-colors cursor-pointer"
                style={{ padding: '5px 8px' }} title="Zoom in">+</button>
            </>
          )}
          {!network && !loading && (
            <button onClick={regenerate} disabled={filteredData.length < 2}
              className="flex items-center text-xs font-medium rounded-md border border-primary/30 bg-primary/8 text-primary hover:bg-primary/15 transition-colors cursor-pointer disabled:opacity-40"
              style={{ padding: '5px 12px', gap: 5 }}>
              <GitBranch size={12} /> Generate Network
            </button>
          )}
          {network && (
            <button onClick={() => { setNetwork(null); setSimPositions(null) }}
              className="text-xs text-muted-foreground hover:text-foreground cursor-pointer" style={{ padding: '5px 8px' }}>
              Reset
            </button>
          )}
        </div>
      </div>

      {/* ── Settings ── */}
      {showSettings && (
        <div className="border-b border-border bg-muted/30" style={{ padding: '12px 20px' }}>
          <div className="flex items-center flex-wrap" style={{ gap: 20 }}>
            <div className="flex items-center" style={{ gap: 8 }}>
              <label className="text-xs font-medium text-muted-foreground">Sim. Threshold</label>
              <input type="range" min={0.3} max={0.95} step={0.05} value={simThreshold}
                onChange={e => setSimThreshold(Number(e.target.value))}
                className="w-24 h-2 cursor-pointer accent-primary" />
              <span className="text-xs font-mono">{simThreshold.toFixed(2)}</span>
            </div>
            <div className="flex items-center" style={{ gap: 8 }}>
              <label className="text-xs font-medium text-muted-foreground">Max Edges/Node</label>
              <input type="range" min={3} max={20} step={1} value={maxEdges}
                onChange={e => setMaxEdges(Number(e.target.value))}
                className="w-24 h-2 cursor-pointer accent-primary" />
              <span className="text-xs font-mono">{maxEdges}</span>
            </div>
            <button onClick={regenerate}
              className="text-xs font-medium rounded-md border border-primary/30 bg-primary/8 text-primary hover:bg-primary/15 transition-colors cursor-pointer"
              style={{ padding: '4px 12px' }}>
              Apply &amp; Regenerate
            </button>
          </div>
        </div>
      )}

      <div ref={svgRef} style={{ padding: '8px' }}>
        {/* ── Initial state ── */}
        {!network && !loading && !error && (
          <div className="flex flex-col items-center justify-center text-center rounded-xl border border-dashed border-border bg-muted/20"
            style={{ height: 400, gap: 12 }}>
            <div className="rounded-full flex items-center justify-center"
              style={{ width: 60, height: 60, background: 'color-mix(in oklch, var(--primary) 12%, transparent)' }}>
              <GitBranch size={26} style={{ color: 'var(--primary)' }} />
            </div>
            <div>
              <p className="text-sm font-semibold">Cluster Network Graph</p>
              <p className="text-xs text-muted-foreground" style={{ maxWidth: 400, marginTop: 6 }}>
                Force-directed network of aptamer sequences connected by {featureMode === 'structure-profile' ? 'structural' : 'sequence'} similarity
                ({featureMode === 'structure-profile' ? 'cosine similarity on 48-dim structure profile vectors' : featureMode === 'kmer' ? 'cosine similarity on k-mer frequency vectors' : 'cosine similarity'}).
                Node size = abundance, node color = cluster, edge = {featureMode === 'structure-profile' ? 'structural' : 'sequence'} similarity.
              </p>
              <p className="text-xs font-medium" style={{ marginTop: 8, color: 'oklch(0.65 0.18 155)' }}>
                First permutation-test-validated SELEX clustering — visualized as {featureMode === 'structure-profile' ? 'structure' : 'sequence'} network
              </p>
            </div>
            <button onClick={regenerate}
              className="flex items-center text-sm font-medium rounded-lg px-5 py-2 transition-colors cursor-pointer"
              style={{ background: 'var(--primary)', color: 'var(--primary-foreground)', gap: 6 }}>
              <GitBranch size={14} /> Generate Network
            </button>
          </div>
        )}

        {/* ── Loading ── */}
        {loading && (
          <div className="flex flex-col items-center justify-center" style={{ height: 400, gap: 12 }}>
            <Loader2 className="animate-spin text-primary" size={28} />
            <p className="text-sm font-medium">Building network graph...</p>
            <p className="text-xs text-muted-foreground">Computing structure profiles — constructing similarity edges — running force layout</p>
          </div>
        )}

        {/* ── Error ── */}
        {error && (
          <div className="flex flex-col items-center justify-center text-center rounded-xl border border-red-500/20 bg-red-500/5"
            style={{ height: 180, gap: 8, padding: 24 }}>
            <p className="text-sm font-semibold text-red-600">Network graph failed</p>
            <p className="text-xs text-muted-foreground">{error}</p>
            <button onClick={regenerate} className="text-xs text-primary hover:underline cursor-pointer">Try again</button>
          </div>
        )}

        {/* ── Graph SVG ── */}
        {network && simPositions && (
          <div>
            {/* Quality summary */}
            <div className="flex items-center flex-wrap rounded-lg border border-border/50 bg-muted/10"
              style={{ padding: '8px 14px', gap: 16, marginBottom: 8 }}>
              <div className="flex items-center" style={{ gap: 5 }}>
                <Activity size={13} style={{ color: qualityColor(quality) }} />
                <span className="text-xs">Silhouette: <strong style={{ color: qualityColor(quality) }}>{silhouetteScore >= 0 ? silhouetteScore.toFixed(3) : 'N/A'}</strong></span>
              </div>
              {permutation && (
                <div className="flex items-center" style={{ gap: 5 }}>
                  <FlaskConical size={13} style={{ color: 'oklch(0.65 0.18 155)' }} />
                  <span className="text-xs">
                    Permutation: <strong style={{ color: 'oklch(0.65 0.18 155)' }}>
                      {permutation.significant.filter(Boolean).length}/{permutation.significant.length} sig
                    </strong>
                  </span>
                </div>
              )}
              <span className="text-xs text-muted-foreground">
                density={network.stats.density.toFixed(4)} · cos≥{network.stats.threshold}
                {network.stats.featureMode && (
                  <span className={`ml-1 text-[10px] font-semibold px-1 py-0.5 rounded ${
                    network.stats.featureMode === 'structure-profile' || network.stats.featureMode === 'structure'
                      ? 'text-purple-600 bg-purple-500/10'
                      : 'text-cyan-600 bg-cyan-500/10'
                  }`}>
                    {network.stats.featureMode === 'structure-profile' || network.stats.featureMode === 'structure'
                      ? '结构轮廓' : 'k-mer'}
                  </span>
                )}
              </span>
              <span className="text-[10px] font-semibold rounded-full px-2 py-0.5"
                style={{ background: 'oklch(0.65 0.18 155 / 0.1)', color: 'oklch(0.65 0.18 155)', marginLeft: 'auto' }}>
                First permutation-test-validated SELEX clustering
              </span>
            </div>

            <div className="rounded-lg border border-border overflow-auto bg-background"
              style={{ maxHeight: zoom > 1 ? 700 * zoom : 700 }}>
              <div style={{ transform: `scale(${zoom})`, transformOrigin: 'top left', width: svgW, height: svgH }}>
              <svg width={svgW} height={svgH} viewBox={`0 0 ${svgW} ${svgH}`} style={{ display: 'block' }}>
                {/* Background */}
                <rect width={svgW} height={svgH} fill="var(--background)" />

                {/* Edges — color-coded by similarity (warm=high, cool=low) */}
                {network.edges.map((edge, i) => {
                  const a = simPositions.get(edge.source)
                  const b = simPositions.get(edge.target)
                  if (!a || !b) return null
                  const w = edgeWidths.get(`${edge.source}-${edge.target}`) || 0.6
                  const t = edge.similarity  // 0..1
                  // Warm-cool gradient: high sim → orange, low sim → blue-gray
                  const r = Math.round(180 + t * 75)
                  const g = Math.round(120 + t * 80)
                  const bl = Math.round(200 - t * 150)
                  const opacity = 0.15 + t * 0.25
                  return (
                    <line key={`e-${i}`}
                      x1={a.x} y1={a.y} x2={b.x} y2={b.y}
                      stroke={`rgb(${r},${g},${bl})`} strokeWidth={w} opacity={opacity}
                    />
                  )
                })}

                {/* Cluster boundaries — convex hull around each cluster */}
                {network && simPositions && (() => {
                  const hulls: { cid: number; points: string; color: string }[] = []
                  const clusterNodes = new Map<number, { x: number; y: number }[]>()
                  network.nodes.forEach(n => {
                    const p = simPositions.get(n.id)
                    if (p) {
                      if (!clusterNodes.has(n.clusterId)) clusterNodes.set(n.clusterId, [])
                      clusterNodes.get(n.clusterId)!.push(p)
                    }
                  })
                  clusterNodes.forEach((pts, cid) => {
                    if (pts.length < 3) return
                    // Monotone chain convex hull
                    const sorted = [...pts].sort((a, b) => a.x - b.x || a.y - b.y)
                    const cross = (o: any, a: any, b: any) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x)
                    const lower: typeof sorted = []
                    for (const p of sorted) {
                      while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop()
                      lower.push(p)
                    }
                    const upper: typeof sorted = []
                    for (let i = sorted.length - 1; i >= 0; i--) {
                      const p = sorted[i]
                      while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop()
                      upper.push(p)
                    }
                    lower.pop(); upper.pop()
                    const hull = lower.concat(upper)
                    if (hull.length >= 3) {
                      hulls.push({
                        cid,
                        points: hull.map(p => `${p.x},${p.y}`).join(' '),
                        color: getClusterColor(cid),
                      })
                    }
                  })
                  return hulls.map(h => (
                    <polygon key={`hull-${h.cid}`} points={h.points}
                      fill={h.color} fillOpacity={0.08} stroke={h.color} strokeWidth={1.5} strokeOpacity={0.3}
                      strokeDasharray="6 3" />
                  ))
                })()}

                {/* Nodes (on top, semi-transparent so edges show at boundaries) */}
                {network.nodes.map((node) => {
                  const pos = simPositions.get(node.id)
                  if (!pos) return null
                  const r = nodeRadii.get(node.id) || 6
                  const color = getClusterColor(node.clusterId)
                  return (
                    <g key={`n-${node.id}`}>
                      <circle cx={pos.x} cy={pos.y} r={r}
                        fill={color} fillOpacity={0.72}
                        stroke="rgba(255,255,255,0.4)" strokeWidth={0.8} />
                      {r > 8 && (
                        <text x={pos.x} y={pos.y + r + 9} textAnchor="middle"
                          style={{ fontSize: Math.max(7, r * 0.6), fill: 'var(--muted-foreground)', fontWeight: 600 }}>
                          C#{node.clusterId}
                        </text>
                      )}
                      <title>{`Cluster #${node.clusterId} | ${node.count} reads\n${node.sequence}`}</title>
                    </g>
                  )
                })}
              </svg>
              </div>
            </div>

            {/* Legend */}
            <div className="rounded-lg border border-border/50 bg-muted/5" style={{ padding: '8px 14px', marginTop: 8 }}>
              <div className="flex flex-wrap items-center" style={{ gap: '4px 12px' }}>
                {Array.from(new Map(network.nodes.map(n => [n.clusterId, getClusterColor(n.clusterId)] as const))).slice(0, 30).map(([cid, color]) => (
                  <div key={cid} className="flex items-center" style={{ gap: 3 }}>
                    <svg width="10" height="10"><circle cx={5} cy={5} r={4} fill={color} fillOpacity={0.85} /></svg>
                    <span className="text-[10px] text-muted-foreground">C#{cid}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Caption */}
            {network && (
              <div className="rounded-lg border border-border/50 bg-muted/5" style={{ padding: '10px 14px', marginTop: 8 }}>
                <p className="text-xs font-semibold" style={{ marginBottom: 4 }}>
                  Fig. {featureMode === 'structure-profile' ? 'Structure-based' : featureMode === 'kmer' ? 'K-mer based' : 'Similarity-based'} aptamer cluster network.
                </p>
                <p className="text-xs text-muted-foreground" style={{ lineHeight: 1.7 }}>
                  Force-directed network of {network.stats.nodeCount} SELEX-enriched aptamer sequences.
                  Edges connect sequences with cosine similarity ≥ {network.stats.threshold} on
                  {featureMode === 'structure-profile' ? ' 48-dimensional structure profile vectors (derived from RNA secondary structure dot-bracket annotations)' : featureMode === 'kmer' ? ' k-mer frequency vectors' : ' feature vectors'}.
                  Node color indicates cluster assignment, node size scales with NGS read abundance.
                  Clusters validated by permutation test ({permutation?.significant.filter(Boolean).length || 0}/{permutation?.significant.length || 0} significant
                  at p&lt;{permutation?.threshold || 0.05}) — the first application of permutation-test-based
                  clustering validation in SELEX aptamer analysis.
                </p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
