import { useState, useMemo, Fragment } from 'react'
import { FadeIn } from '@/components/MotionPrimitives'
import {
  ArrowLeft, Upload, FlaskConical, TrendingUp, TrendingDown, Minus, Loader2,
  AlertCircle, Search, Download, X, ChevronDown, ChevronRight, CheckCircle2,
} from 'lucide-react'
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

interface AlgoResult {
  method: string
  K: number
  silhouette: number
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
  featureMode?: string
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
  // Transparency block. Computed by the service all along, returned since the
  // method-selection panel landed. Optional so an older backend still works.
  algorithmResults?: AlgoResult[]
  nPermutations?: number
  permutation?: {
    p_values: number[]
    significant: boolean[]
    cluster_sizes: number[]
    threshold: number
    observed_compactness?: number[]
  }
  params?: {
    topN?: number
    topNBy?: string
    methodRequested?: string
    nInputUnique?: number
    nExcludedByTopN?: number
    kmerSize?: number
    variableLen?: number
    selectionCriterion?: string
    minClusters?: number
    maxClusters?: number
    maxK?: number
    maxKCap?: string
    kCandidates?: number[]
    methodsTried?: string[]
    abundanceWeighted?: boolean
    abundanceThreshold?: number
  }
}

// Per-sequence cross-round record. Built in the browser from the parsed round
// files, so it also covers sequences the backend dropped at the topN cut.
interface SeqRecord {
  reads: number[]
  rpm: number[]
  total: number
  fold: number
  cluster: number | null
}

type SortKey = 'share' | 'fold' | 'size' | 'p' | 'id' | 'slope'

// Mirrors AnalysisPage's ProgressStep so both pages read the same way.
interface ProgressStep {
  key: string
  label: string
  status: 'pending' | 'running' | 'done' | 'error'
  detail?: string | null
}

// Client-side stages come first (the backend cannot see file parsing), then the
// backend stages arrive by polling /enrich/progress.
const CLIENT_STAGES: ProgressStep[] = [
  { key: 'parse', label: 'Reading and de-duplicating the round files', status: 'pending' },
  { key: 'upload', label: 'Sending rounds to the analysis service', status: 'pending' },
]
const BACKEND_STAGE_LABELS: [string, string][] = [
  ['merge', 'Merging sequences across rounds'],
  ['topn', 'Selecting the top N by total reads'],
  ['features', 'Extracting k-mer features'],
  ['sweep', 'Searching algorithms and cluster counts'],
  ['permutation', 'Permutation test on cluster compactness'],
  ['abundance', 'Abundance model'],
  ['enrichment', 'Computing per-cluster trajectories and fold changes'],
]

// Above this many unique sequences the per-sequence index is restricted to the
// clustered subset, otherwise the Map alone would blow up the tab.
const INDEX_LIMIT = 300000
const SUBSTR_HITS = 50
const MEMBER_ROWS = 100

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

function dirOf(fold: number): string {
  if (fold > 2) return 'up'
  if (fold < 0.5) return 'down'
  return 'stable'
}

function fmtFold(f: number): string {
  if (!isFinite(f)) return 'n/a'
  return f >= 100 ? '>100×' : f.toFixed(2) + '×'
}

function fmtP(p: number): string {
  if (p < 0.001) return '<0.001'
  return p.toFixed(3)
}

// Small inline trajectory. Values are RPM per round, scaled to the box.
function Sparkline({ values }: { values: number[] }) {
  if (!values || values.length < 2) return null
  const w = 96
  const h = 24
  const max = Math.max(...values)
  const min = Math.min(...values)
  const span = max - min || 1
  const pts = values.map((v, i) => {
    const x = (i / (values.length - 1)) * (w - 4) + 2
    const y = h - 2 - ((v - min) / span) * (h - 4)
    return `${x.toFixed(1)},${y.toFixed(1)}`
  })
  const rising = values[values.length - 1] >= values[0]
  return (
    <svg width={w} height={h} style={{ display: 'block' }}>
      <polyline
        points={pts.join(' ')}
        fill="none"
        stroke={rising ? '#10b981' : '#ef4444'}
        strokeWidth={1.5}
      />
      {values.map((v, i) => {
        const x = (i / (values.length - 1)) * (w - 4) + 2
        const y = h - 2 - ((v - min) / span) * (h - 4)
        return <circle key={i} cx={x} cy={y} r={1.8} fill={rising ? '#10b981' : '#ef4444'} />
      })}
    </svg>
  )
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
  // Parsed round data is kept so per-sequence cross-round reads stay available
  // after the analysis returns. The backend only sends cluster assignments.
  const [roundData, setRoundData] = useState<RoundData[] | null>(null)
  const [error, setError] = useState('')
  const [expandedCluster, setExpandedCluster] = useState<number | null>(null)
  const [topN, setTopN] = useState(500)
  // 'auto' runs the whole sweep and keeps the best (silhouette). Fixing one
  // algorithm makes runs reproducible and comparable across samples, which
  // matters here because the silhouette gaps between algorithms are tiny
  // (~0.01 on weak-structure SELEX data) -- the auto winner can flip on noise.
  const [algoMethod, setAlgoMethod] = useState('auto')
  // Which sequences survive the topN cut. Default is the max within-round
  // share, not the raw read sum, which is biased toward the deepest round.
  const [topNBy, setTopNBy] = useState('max_share')
  const [query, setQuery] = useState('')
  const [selectedSeq, setSelectedSeq] = useState<string | null>(null)
  const [showMethod, setShowMethod] = useState(false)
  // Default ordering is aggregate share of the final round: 'which family owns
  // the final library'. Fold change is available but ranks a 1 -> 20 read jump
  // above a family that actually took over the pool.
  const [sortKey, setSortKey] = useState<SortKey>('share')
  const [steps, setSteps] = useState<ProgressStep[]>([])
  const [elapsed, setElapsed] = useState(0)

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
    setRoundData(null)
    setQuery('')
    setSelectedSeq(null)
    setExpandedCluster(null)
    setAnalyzing(true)

    const jobId = (crypto as any).randomUUID
      ? (crypto as any).randomUUID()
      : `job-${Date.now()}-${Math.random().toString(36).slice(2)}`
    const t0 = Date.now()
    const timer = window.setInterval(() => setElapsed(Math.round((Date.now() - t0) / 1000)), 1000)
    let poller = 0

    // Local stages first; backend stages are appended as pending so the whole
    // pipeline is visible from the start instead of appearing one by one.
    let local: ProgressStep[] = [
      ...CLIENT_STAGES.map(s => ({ ...s })),
      ...BACKEND_STAGE_LABELS.map(([key, label]) => ({ key, label, status: 'pending' as const })),
    ]
    const setLocal = (key: string, status: ProgressStep['status'], detail?: string) => {
      local = local.map(s => (s.key === key ? { ...s, status, detail } : s))
      setSteps(local)
    }
    setSteps(local)

    try {
      // Parse all files
      setLocal('parse', 'running', `0/${rounds.filter(r => r.file).length} files`)
      const parsedRounds: RoundData[] = []
      for (const r of rounds) {
        if (!r.file) continue
        console.log(`[Enrich] Parsing ${r.round}: ${r.file.name} (${(r.file.size / 1024).toFixed(1)} KB)`)
        const parsed = await parseFile(r.file)
        console.log(`[Enrich] ${r.round}: ${parsed.sequences.length} sequences, total reads: ${parsed.counts.reduce((a,b) => a+b, 0)}`)
        parsedRounds.push({ label: r.round, sequences: parsed.sequences, readCounts: parsed.counts })
        setLocal('parse', 'running',
          `${parsedRounds.length}/${rounds.filter(x => x.file).length} files, ` +
          `${parsedRounds.reduce((a, x) => a + x.sequences.length, 0).toLocaleString()} unique so far`)
      }

      if (parsedRounds.length < 2) {
        setLocal('parse', 'error', 'need at least 2 rounds')
        setError('Need at least 2 rounds with valid files')
        window.clearInterval(timer)
        setAnalyzing(false)
        return
      }
      setLocal('parse', 'done',
        `${parsedRounds.length} rounds, ${parsedRounds.reduce((a, x) => a + x.sequences.length, 0).toLocaleString()} sequence entries`)

      // Poll the backend progress side channel while the POST is in flight
      setLocal('upload', 'running')
      poller = window.setInterval(async () => {
        try {
          const pr = await fetch(`/api/analysis/enrich/progress?jobId=${jobId}`)
          const pj = await pr.json()
          if (!pj.success || !pj.steps) return
          const backend: Record<string, ProgressStep> = {}
          for (const s of pj.steps) backend[s.key] = s
          local = local.map(s => {
            if (s.key === 'parse') return s
            if (s.key === 'upload') {
              const anyBackend = pj.steps.some((x: ProgressStep) => x.status !== 'pending')
              return anyBackend ? { ...s, status: 'done' as const } : s
            }
            const b = backend[s.key]
            return b ? { ...s, status: b.status as ProgressStep['status'], detail: b.detail } : s
          })
          setSteps(local)
        } catch { /* transient poll failure is not fatal */ }
      }, 1000)

      // Call API
      console.log(`[Enrich] Sending ${parsedRounds.length} rounds to API (job ${jobId})...`)
      const resp = await fetch('/api/analysis/enrich/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rounds: parsedRounds,
          topN,
          jobId,
          topNBy,
          ...(algoMethod !== 'auto' ? { method: algoMethod } : {}),
        }),
      })

      console.log(`[Enrich] API response: ${resp.status} ${resp.statusText}`)
      const json = await resp.json()
      if (!json.success) {
        console.error('[Enrich] API error:', json.message)
        // Mark whichever stage was still running as the failure point.
        local = local.map(s => (s.status === 'running' ? { ...s, status: 'error' as const } : s))
        setSteps(local)
        setError(json.message || 'Analysis failed')
      } else {
        console.log(`[Enrich] Success: ${json.numClusters} clusters, ${json.enrichment?.clusterFoldChanges?.length || 0} fold-changes`)
        local = local.map(s => ({ ...s, status: 'done' as const }))
        setSteps(local)
        setResult(json)
        setRoundData(parsedRounds)
      }
    } catch (e: any) {
      console.error('[Enrich] Exception:', e.message, e.stack)
      local = local.map(s => (s.status === 'running' ? { ...s, status: 'error' as const } : s))
      setSteps(local)
      setError(e.message || 'Network error')
    } finally {
      if (poller) window.clearInterval(poller)
      window.clearInterval(timer)
      setAnalyzing(false)
    }
  }

  // ---------------------------------------------------------------------------
  // Per-sequence index. Read counts come from the parsed files, RPM uses the
  // same denominators the backend used (round depth before the topN cut), and
  // the pseudocount matches compute_cluster_enrichment so per-sequence folds
  // are on the same scale as the cluster-level ones.
  // ---------------------------------------------------------------------------
  const seqIndex = useMemo(() => {
    if (!result || !roundData) return null

    const depths = result.enrichment.roundTotals
      || roundData.map(r => r.readCounts.reduce((a, b) => a + b, 0))
    const positive = depths.filter(d => d > 0)
    const pseudo = positive.length ? (1 / Math.max(...positive)) * 1e6 * 0.5 : 1e-6

    const clusterOf = new Map<string, number>()
    result.clusterIds.forEach((cid, i) => clusterOf.set(result.sequences[i], cid))

    // Count unique sequences first so huge runs can fall back to the clustered
    // subset instead of indexing the whole library.
    const seen = new Set<string>()
    for (const r of roundData) for (const s of r.sequences) seen.add(s)
    const restricted = seen.size > INDEX_LIMIT

    const reads = new Map<string, number[]>()
    roundData.forEach((r, ri) => {
      for (let i = 0; i < r.sequences.length; i++) {
        const s = r.sequences[i]
        if (restricted && !clusterOf.has(s)) continue
        let arr = reads.get(s)
        if (!arr) {
          arr = new Array(roundData.length).fill(0)
          reads.set(s, arr)
        }
        arr[ri] += r.readCounts[i] ?? 0
      }
    })

    const records = new Map<string, SeqRecord>()
    reads.forEach((arr, s) => {
      const rpm = arr.map((c, i) => (depths[i] > 0 ? (c / depths[i]) * 1e6 : 0))
      const total = arr.reduce((a, b) => a + b, 0)
      records.set(s, {
        reads: arr,
        rpm,
        total,
        fold: (rpm[rpm.length - 1] + pseudo) / (rpm[0] + pseudo),
        cluster: clusterOf.has(s) ? (clusterOf.get(s) as number) : null,
      })
    })

    const members = new Map<number, string[]>()
    clusterOf.forEach((cid, s) => {
      const list = members.get(cid)
      if (list) list.push(s)
      else members.set(cid, [s])
    })
    members.forEach(list => list.sort(
      (a, b) => (records.get(b)?.total || 0) - (records.get(a)?.total || 0)))

    return { records, members, restricted, totalUnique: seen.size }
  }, [result, roundData])

  // Cluster-level abundance metrics. All of these come from data already on hand:
  // the trajectory endpoint is the aggregate share of the final round, and the
  // per-sequence index gives the within-cluster distribution.
  //   share    = sum of member shares in the final round  (= aggregate RPM / 1e4)
  //   medShare = median member share, "how rich is a typical member"
  //   top1     = largest member as % of the cluster, i.e. concentration:
  //              ~100% means one sequence carries the cluster, ~100/size means
  //              every member is enriched together
  const clusterStats = useMemo(() => {
    if (!result) return null
    const traj = result.enrichment.clusterTrajectories
    const out = new Map<number, { share: number; top1: number; medShare: number; size: number; slope: number; r2: number }>()
    for (let cid = 1; cid <= result.numClusters; cid++) {
      const t = traj?.[cid - 1]
      const aggRpm = t && t.length ? t[t.length - 1] : 0
      const members = seqIndex?.members.get(cid)
      let top1 = NaN
      let medShare = NaN
      if (members && members.length && aggRpm > 0) {
        const lastRpm = members
          .map(s => {
            const r = seqIndex?.records.get(s)
            return r ? r.rpm[r.rpm.length - 1] : 0
          })
          .sort((a, b) => b - a)
        top1 = (100 * lastRpm[0]) / aggRpm
        const mid = Math.floor(lastRpm.length / 2)
        medShare = (lastRpm.length % 2 ? lastRpm[mid] : (lastRpm[mid - 1] + lastRpm[mid]) / 2) / 1e4
      }
      // Per-round average growth: least-squares slope of log10(share) vs round
      // index, converted back to a multiplicative factor. Uses every round, not
      // just the first and last, and R² says how much the trajectory actually
      // follows a steady trend -- a low R² means the fold number is not to be
      // trusted even though it uses the same endpoints.
      let slope = NaN
      let r2 = NaN
      if (t && t.length >= 3) {
        const pseudo = 1e-6
        const ys = t.map(v => Math.log10((v > 0 ? v : 0) + pseudo))
        const n = ys.length
        const mx = (n - 1) / 2
        const my = ys.reduce((a, b) => a + b, 0) / n
        let sxx = 0, sxy = 0
        for (let i = 0; i < n; i++) {
          sxx += (i - mx) * (i - mx)
          sxy += (i - mx) * (ys[i] - my)
        }
        const b = sxy / sxx
        const a = my - b * mx
        let ssr = 0, sst = 0
        for (let i = 0; i < n; i++) {
          ssr += (a + b * i - ys[i]) ** 2
          sst += (ys[i] - my) ** 2
        }
        slope = Math.pow(10, b)
        r2 = sst > 0 ? 1 - ssr / sst : 1
      }
      out.set(cid, {
        share: aggRpm / 1e4,
        top1,
        medShare,
        size: members ? members.length : 0,
        slope,
        r2,
      })
    }
    return out
  }, [result, seqIndex])

  // Search: exact match first, substring fallback (ranked by total reads).
  const search = useMemo(() => {
    if (!seqIndex) return null
    const q = query.trim().toUpperCase().replace(/\s/g, '')
    if (q.length < 4) return null
    if (seqIndex.records.has(q)) {
      return { kind: 'exact' as const, hits: [q], totalHits: 1 }
    }
    const hits: string[] = []
    let totalHits = 0
    seqIndex.records.forEach((_v, s) => {
      if (s.includes(q)) {
        totalHits++
        if (hits.length < SUBSTR_HITS) hits.push(s)
      }
    })
    hits.sort((a, b) => (seqIndex.records.get(b)?.total || 0) - (seqIndex.records.get(a)?.total || 0))
    return { kind: totalHits ? ('substr' as const) : ('none' as const), hits, totalHits }
  }, [query, seqIndex])

  // Per-cluster rollup of the current substring search: how many matches land
  // in each cluster, what fraction of that cluster they are, and whether that
  // cluster is rising or falling. "575 sequences contain the motif" becomes
  // "the motif lives in up-cluster #4 (95% of it) and lingers in down-cluster
  // #1 (40%)" -- the actual biological readout.
  const clusterBreakdown = useMemo(() => {
    if (!search || search.kind !== 'substr' || !seqIndex || !result) return null
    const q = query.trim().toUpperCase().replace(/\s/g, '')
    if (q.length < 4) return null
    const rows: { cid: number; hits: number; clusterSize: number; share: number; slope: number; direction: string }[] = []
    for (let cid = 1; cid <= result.numClusters; cid++) {
      const members = seqIndex.members.get(cid)
      if (!members || members.length === 0) continue
      let h = 0
      for (const s of members) if (s.includes(q)) h++
      if (h > 0) {
        const cs = clusterStats?.get(cid)
        rows.push({
          cid,
          hits: h,
          clusterSize: members.length,
          share: cs?.share ?? 0,
          slope: cs?.slope ?? 0,
          direction: result.enrichment.clusterDirections[cid - 1] ?? 'stable',
        })
      }
    }
    rows.sort((a, b) => b.hits - a.hits)
    return rows
  }, [search, seqIndex, result, query, clusterStats])

  const focusSeq = (s: string) => {
    setSelectedSeq(s)
    const cid = seqIndex?.records.get(s)?.cluster ?? null
    if (cid !== null) setExpandedCluster(cid)
  }

  const downloadCsv = () => {
    if (!result || !seqIndex) return
    const labels = result.enrichment.roundLabels || result.roundLabels
    const enr = result.enrichment
    const perm = result.permutation
    const head = [
      'sequence', 'length', 'cluster', 'cluster_size',
      'cluster_share_last_pct', 'cluster_member_share_median_pct', 'cluster_top1_pct',
      'cluster_fold', 'cluster_slope_per_round', 'cluster_slope_r2', 'cluster_direction', 'cluster_monotonic', 'cluster_perm_p',
      'rank_in_cluster',
      ...labels.map(l => `reads_${l}`),
      ...labels.map(l => `rpm_${l}`),
      'total_reads', 'own_fold', 'own_direction', 'in_clustering',
    ]
    const rows: string[] = [head.join(',')]
    const ordered = Array.from(seqIndex.records.keys()).sort(
      (a, b) => (seqIndex.records.get(b)?.total || 0) - (seqIndex.records.get(a)?.total || 0))
    for (const s of ordered) {
      const rec = seqIndex.records.get(s) as SeqRecord
      const cid = rec.cluster
      let cpart: (string | number)[] = ['', '', '', '', '', '', '', '', '', '', '', '', '']
      if (cid !== null) {
        const i = cid - 1
        const list = seqIndex.members.get(cid) || []
        const cs = clusterStats?.get(cid)
        cpart = [
          cid,
          list.length,
          cs ? cs.share.toFixed(6) : '',
          cs && isFinite(cs.medShare) ? cs.medShare.toFixed(6) : '',
          cs && isFinite(cs.top1) ? cs.top1.toFixed(2) : '',
          (enr.clusterFoldChanges[i] ?? 0).toFixed(4),
          cs && isFinite(cs.slope) ? cs.slope.toFixed(4) : '',
          cs && isFinite(cs.r2) ? cs.r2.toFixed(4) : '',
          enr.clusterDirections[i] ?? '',
          enr.clusterMonotonic?.[i] ? 'yes' : 'no',
          perm?.p_values?.[i] !== undefined ? perm.p_values[i].toExponential(3) : '',
          list.indexOf(s) + 1,
        ]
      }
      rows.push([
        s, s.length, ...cpart,
        ...rec.reads,
        ...rec.rpm.map(v => v.toFixed(2)),
        rec.total, rec.fold.toFixed(4), dirOf(rec.fold),
        cid !== null ? 'yes' : 'no',
      ].join(','))
    }
    const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `enrichment_per_sequence_${result.method}_K${result.numClusters}.csv`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
  }

  const labels = result ? (result.enrichment.roundLabels || result.roundLabels) : []
  const lastLabel = labels.length ? labels[labels.length - 1] : ''

  // Sortable column header. Clicking sets the ordering key; the active one is
  // marked so the table never silently reorders on you.
  const SortTh = ({ k, label, hint, width }: {
    k: SortKey; label: string; hint?: string; width?: number
  }) => (
    <th style={{ padding: '8px 12px', fontWeight: 600, width }} title={hint}>
      <button
        onClick={() => setSortKey(k)}
        className="transition-colors"
        style={{
          fontWeight: 600,
          textDecoration: 'underline',
          textDecorationStyle: 'dotted',
          textUnderlineOffset: 3,
          color: sortKey === k ? 'var(--primary)' : 'inherit',
        }}
      >
        {label}{sortKey === k ? ' ↓' : ''}
      </button>
    </th>
  )

  // Detail card for one sequence: cluster assignment + its own trajectory.
  const renderSeqDetail = (s: string) => {
    if (!seqIndex || !result) return null
    const rec = seqIndex.records.get(s)
    if (!rec) return null
    const enr = result.enrichment
    const cid = rec.cluster
    const own = dirOf(rec.fold)
    const clusterDir = cid !== null ? enr.clusterDirections[cid - 1] : null
    const list = cid !== null ? (seqIndex.members.get(cid) || []) : []
    return (
      <div className="rounded-lg border border-border/50" style={{ padding: '12px 14px', marginTop: 10, background: 'var(--background)' }}>
        <div className="flex items-start justify-between" style={{ gap: 10 }}>
          <span className="font-mono" style={{ fontSize: 'var(--font-size-tiny)', wordBreak: 'break-all' }}>{s}</span>
          <span className="text-muted-foreground" style={{ fontSize: 'var(--font-size-tiny)', flexShrink: 0 }}>{s.length} nt</span>
        </div>

        <div style={{ marginTop: 8 }}>
          {cid === null ? (
            <span className="text-amber-600 font-semibold" style={{ fontSize: 'var(--font-size-small)' }}>
              Not clustered — present in the input but below the topN cut, so it never entered clustering
            </span>
          ) : (
            <span style={{ fontSize: 'var(--font-size-small)' }}>
              <button
                onClick={() => setExpandedCluster(expandedCluster === cid ? null : cid)}
                className="font-mono font-bold hover:underline"
                style={{ color: 'var(--primary)' }}
              >
                Cluster #{cid}
              </button>
              <span className="text-muted-foreground">
                {'  '}· {list.length} members · rank {list.indexOf(s) + 1}/{list.length} by total reads
                {'  '}· cluster {fmtFold(enr.clusterFoldChanges[cid - 1])} {clusterDir}
                {enr.clusterMonotonic?.[cid - 1] ? ' · monotonic' : ''}
                {result.permutation?.p_values?.[cid - 1] !== undefined
                  ? ` · perm p=${fmtP(result.permutation.p_values[cid - 1])}` : ''}
              </span>
            </span>
          )}
        </div>

        <div className="flex items-end" style={{ gap: 20, marginTop: 10, flexWrap: 'wrap' }}>
          <table style={{ fontSize: 'var(--font-size-tiny)' }}>
            <thead>
              <tr className="text-muted-foreground">
                <th style={{ textAlign: 'left', padding: '0 10px 2px 0', fontWeight: 600 }}>round</th>
                {labels.map(l => (
                  <th key={l} style={{ textAlign: 'right', padding: '0 0 2px 12px', fontWeight: 600 }}>{l}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="text-muted-foreground" style={{ padding: '1px 10px 1px 0' }}>reads</td>
                {rec.reads.map((c, i) => (
                  <td key={i} className="tabular-nums" style={{ textAlign: 'right', padding: '1px 0 1px 12px' }}>{c.toLocaleString()}</td>
                ))}
              </tr>
              <tr>
                <td className="text-muted-foreground" style={{ padding: '1px 10px 1px 0' }}>RPM</td>
                {rec.rpm.map((v, i) => (
                  <td key={i} className="tabular-nums" style={{ textAlign: 'right', padding: '1px 0 1px 12px' }}>{v.toFixed(1)}</td>
                ))}
              </tr>
            </tbody>
          </table>

          <div>
            <div className="text-muted-foreground" style={{ fontSize: 'var(--font-size-tiny)', marginBottom: 2 }}>own trajectory (RPM)</div>
            <Sparkline values={rec.rpm} />
          </div>

          <div style={{ fontSize: 'var(--font-size-small)' }}>
            <span className="text-muted-foreground">own fold </span>
            <span className={`font-bold tabular-nums ${own === 'up' ? 'text-emerald-600' : own === 'down' ? 'text-red-500' : ''}`}>
              {fmtFold(rec.fold)}
            </span>
            <span className="text-muted-foreground"> ({own}) · total {rec.total.toLocaleString()} reads</span>
          </div>
        </div>

        {cid !== null && clusterDir && own !== clusterDir && (
          <div className="text-amber-600" style={{ fontSize: 'var(--font-size-tiny)', marginTop: 8 }}>
            ! This sequence trends {own} while cluster #{cid} aggregates to {clusterDir} — the cluster is
            heterogeneous, read the member list rather than the cluster fold alone.
          </div>
        )}
      </div>
    )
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
          Back to OligoForge+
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

            <div className="rounded-lg border border-border/40 mt-5" style={{ padding: '14px 16px', background: 'var(--background)' }}>
              <div className="text-muted-foreground mb-3" style={{ fontSize: 'var(--font-size-tiny)', fontWeight: 600, letterSpacing: '0.02em', textTransform: 'uppercase' }}>
                Clustering settings
              </div>
              <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 14 }}>
                <div>
                  <div className="font-semibold mb-1" style={{ fontSize: 'var(--font-size-small)' }}>Sequences to cluster (TopN)</div>
                  <div className="flex items-center" style={{ gap: 10 }}>
                  <input type="number" min={50} max={2000} step={50} value={topN}
                    onChange={e => setTopN(parseInt(e.target.value) || 500)}
                    className="rounded border border-border/50 bg-background text-center font-mono"
                    style={{ width: 88, padding: '6px 8px', fontSize: 'var(--font-size-body)', fontWeight: 600 }} />
                  <span className="text-muted-foreground" style={{ fontSize: 'var(--font-size-tiny)', lineHeight: 1.5 }}>
                    ranked by {topNBy === 'total_reads' ? 'raw read sum' : topNBy === 'last_share' ? 'final-round share' : 'max within-round share'}
                  </span>
                  </div>
                </div>
                <div>
                  <div className="font-semibold mb-1" style={{ fontSize: 'var(--font-size-small)' }}>Clustering algorithm</div>
                  <select value={algoMethod} onChange={e => setAlgoMethod(e.target.value)}
                    className="rounded border border-border/50 bg-background w-full"
                    style={{ padding: '6px 8px', fontSize: 'var(--font-size-small)' }}>
                    <option value="auto">auto — sweep all, keep best</option>
                    <option value="kmeans">kmeans (fixed)</option>
                    <option value="hierarchical">hierarchical (fixed)</option>
                    <option value="gmm">gmm (fixed)</option>
                    <option value="spectral">spectral (fixed)</option>
                    <option value="hdbscan">hdbscan (fixed)</option>
                    <option value="dbscan">dbscan (fixed)</option>
                  </select>
                </div>
                <div>
                  <div className="font-semibold mb-1" style={{ fontSize: 'var(--font-size-small)' }}>Rank TopN by</div>
                  <select value={topNBy} onChange={e => setTopNBy(e.target.value)}
                    className="rounded border border-border/50 bg-background w-full"
                    style={{ padding: '6px 8px', fontSize: 'var(--font-size-small)' }}>
                    <option value="max_share">max within-round share</option>
                    <option value="last_share">final-round share</option>
                    <option value="total_reads">raw read sum (legacy)</option>
                  </select>
                </div>
              </div>
              <details className="text-muted-foreground mt-3" style={{ fontSize: 'var(--font-size-tiny)' }}>
                <summary style={{ cursor: 'pointer', fontWeight: 600 }}>What these do</summary>
                <div style={{ marginTop: 4, lineHeight: 1.6 }}>
                  {algoMethod === 'auto'
                    ? 'auto sweeps 6 algorithm families across a K range and keeps the best silhouette. On weak-structure data the top algorithms are often within ~0.01 of each other, so the winner can flip between runs — fix one algorithm for reproducible, cross-sample-comparable results.'
                    : `${algoMethod} is fixed: same algorithm every run, faster, directly comparable. K is still chosen by silhouette.`}
                  {' '}
                  {topNBy === 'total_reads'
                    ? 'Ranking by raw read sum favours the deepest-sequenced round, so families dominant early and then selected away tend to miss the cut.'
                    : topNBy === 'last_share'
                    ? 'Ranking by final-round share keeps only what survived, so decaying families are deliberately excluded.'
                    : 'Ranking by max within-round share keeps both risers and early dominants, so decaying families stay visible.'}
                </div>
              </details>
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

        {steps.length > 0 && (analyzing || error) && (
          <FadeIn>
            <div className="rounded-xl border overflow-hidden mt-8"
              style={{ background: 'var(--card)', borderColor: 'color-mix(in oklch, var(--primary) 25%, var(--border))' }}>
              <div className="flex items-center border-b border-border" style={{ padding: '12px 20px', gap: 8 }}>
                {analyzing
                  ? <Loader2 size={14} className="animate-spin text-primary" />
                  : <AlertCircle size={14} className="text-red-500" />}
                <span className="text-sm font-semibold">
                  {analyzing ? 'Analysis in progress...' : 'Analysis stopped'}
                </span>
                <span className="text-xs text-muted-foreground">
                  {steps.filter(s => s.status === 'done').length}/{steps.length} steps · {elapsed}s
                </span>
              </div>
              <div style={{ padding: '16px 20px' }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {steps.map((step, idx) => (
                    <div key={idx} className="flex items-start" style={{ gap: 10 }}>
                      <div style={{ width: 20, flexShrink: 0, paddingTop: 1 }}>
                        {step.status === 'done' && <CheckCircle2 size={16} className="text-green-500" />}
                        {step.status === 'running' && <Loader2 size={16} className="animate-spin text-primary" />}
                        {step.status === 'error' && (
                          <div className="rounded-full" style={{ width: 16, height: 16, background: 'var(--destructive)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                            <span style={{ color: 'white', fontSize: 10, fontWeight: 700 }}>!</span>
                          </div>
                        )}
                        {step.status === 'pending' && (
                          <div className="rounded-full border-2 border-muted-foreground/30" style={{ width: 16, height: 16 }} />
                        )}
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <p className={`text-sm ${
                          step.status === 'running' ? 'font-semibold text-foreground' :
                          step.status === 'done' ? 'text-muted-foreground' :
                          step.status === 'error' ? 'font-semibold text-red-600' :
                          'text-muted-foreground/60'
                        }`}>{step.label}</p>
                        {step.detail && (
                          <p className="text-muted-foreground" style={{ fontSize: 'var(--font-size-tiny)', marginTop: 1 }}>
                            {step.detail}
                          </p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
                <div className="rounded-full" style={{ height: 4, background: 'var(--muted)', marginTop: 14, overflow: 'hidden' }}>
                  <div style={{
                    height: '100%',
                    width: `${(steps.filter(s => s.status === 'done').length / steps.length) * 100}%`,
                    background: steps.some(s => s.status === 'error') ? 'var(--destructive)' : 'var(--primary)',
                    transition: 'width 0.3s ease',
                  }} />
                </div>
              </div>
            </div>
          </FadeIn>
        )}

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
                  {result.n} sequences · {result.numClusters} clusters ·{' '}
                  <span className="font-semibold text-foreground">
                    algorithm: {result.method}
                  </span>
                  {result.params?.methodRequested && result.params.methodRequested !== 'auto'
                    ? ' (fixed)'
                    : result.algorithmResults && result.algorithmResults.length > 0
                    ? ` (auto-selected from ${result.algorithmResults.length} fits)`
                    : ''}
                </span>
              </div>

              {/* Sequence lookup */}
              {seqIndex && (
                <div className="rounded-lg border border-border/40" style={{ padding: '12px 14px', marginBottom: 20 }}>
                  <div className="flex items-center" style={{ gap: 8 }}>
                    <Search size={14} className="text-muted-foreground" />
                    <input
                      type="text"
                      value={query}
                      onChange={e => { setQuery(e.target.value); setSelectedSeq(null) }}
                      placeholder="Paste a full sequence, or a motif / fragment (≥4 nt) to search"
                      className="flex-1 rounded border border-border/50 bg-transparent font-mono"
                      style={{ padding: '6px 8px', fontSize: 'var(--font-size-tiny)' }}
                    />
                    {query && (
                      <button onClick={() => { setQuery(''); setSelectedSeq(null) }}
                        className="text-muted-foreground hover:text-foreground" title="Clear">
                        <X size={14} />
                      </button>
                    )}
                  </div>

                  <p className="text-muted-foreground" style={{ fontSize: 'var(--font-size-tiny)', marginTop: 6 }}>
                    Searches all {seqIndex.totalUnique.toLocaleString()} unique sequences in the uploaded rounds
                    {seqIndex.restricted ? ' (library too large: index restricted to clustered sequences)' : ''},
                    including those excluded by topN. Exact match first, otherwise substring.
                  </p>

                  {search && search.kind === 'none' && (
                    <div className="text-amber-600" style={{ fontSize: 'var(--font-size-small)', marginTop: 8 }}>
                      Not present in any round — this sequence does not occur in the uploaded files at all.
                    </div>
                  )}

                  {search && search.kind === 'exact' && renderSeqDetail(search.hits[0])}

                  {search && search.kind === 'substr' && (
                    <div style={{ marginTop: 8 }}>
                      <div className="text-muted-foreground" style={{ fontSize: 'var(--font-size-tiny)', marginBottom: 4 }}>
                        No exact match. {search.totalHits.toLocaleString()} sequences contain this fragment
                        {search.totalHits > SUBSTR_HITS ? ` (showing top ${SUBSTR_HITS} by total reads)` : ''} — click one to inspect.
                      </div>

                      {clusterBreakdown && clusterBreakdown.length > 0 && (
                        <div className="rounded-lg border border-border/50" style={{ margin: '8px 0', background: 'var(--background)' }}>
                          <div className="text-muted-foreground" style={{ fontSize: 'var(--font-size-tiny)', fontWeight: 600, padding: '6px 10px 2px' }}>
                            Where this motif lands, by cluster
                          </div>
                          <table className="w-full" style={{ fontSize: 'var(--font-size-tiny)' }}>
                            <thead>
                              <tr className="text-left text-muted-foreground">
                                <th style={{ padding: '3px 10px', fontWeight: 600 }}>Cluster</th>
                                <th style={{ padding: '3px 8px', fontWeight: 600, textAlign: 'right' }}>motif hits</th>
                                <th style={{ padding: '3px 8px', fontWeight: 600, textAlign: 'right' }}>of cluster</th>
                                <th style={{ padding: '3px 8px', fontWeight: 600, textAlign: 'right' }}>Share</th>
                                <th style={{ padding: '3px 8px', fontWeight: 600, textAlign: 'right' }}>× / round</th>
                                <th style={{ padding: '3px 10px', fontWeight: 600 }}>Direction</th>
                              </tr>
                            </thead>
                            <tbody>
                              {clusterBreakdown.map(r => (
                                <tr key={r.cid} className="border-t border-border/40 hover:bg-muted/20 cursor-pointer"
                                    onClick={() => setExpandedCluster(expandedCluster === r.cid ? null : r.cid)}>
                                  <td style={{ padding: '3px 10px' }} className="font-mono font-bold">#{r.cid}</td>
                                  <td style={{ padding: '3px 8px', textAlign: 'right' }} className="tabular-nums font-semibold">{r.hits}</td>
                                  <td style={{ padding: '3px 8px', textAlign: 'right' }} className="tabular-nums text-muted-foreground">
                                    {r.clusterSize ? Math.round(100 * r.hits / r.clusterSize) + '%' : '—'}
                                  </td>
                                  <td style={{ padding: '3px 8px', textAlign: 'right' }} className="tabular-nums">
                                    {r.share >= 0.01 ? r.share.toFixed(2) : r.share.toExponential(1)}%
                                  </td>
                                  <td style={{ padding: '3px 8px', textAlign: 'right' }} className="tabular-nums">
                                    {isFinite(r.slope) ? r.slope.toFixed(1) + '×' : '—'}
                                  </td>
                                  <td style={{ padding: '3px 10px' }}>
                                    <span className={`flex items-center ${r.direction === 'up' ? 'text-emerald-600' : r.direction === 'down' ? 'text-red-500' : 'text-muted-foreground'}`} style={{ gap: 4 }}>
                                      <DirectionIcon direction={r.direction} />
                                      <span className="capitalize">{r.direction}</span>
                                    </span>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                          <div className="text-muted-foreground" style={{ fontSize: 'var(--font-size-tiny)', padding: '2px 10px 6px' }}>
                            Click a row to expand that cluster below. An up-cluster carrying most of the motif is
                            your winner; a down-cluster carrying it is a historical remnant.
                          </div>
                        </div>
                      )}
                      <div style={{ maxHeight: 150, overflow: 'auto' }}>
                        {search.hits.map(s => {
                          const rec = seqIndex.records.get(s) as SeqRecord
                          return (
                            <button
                              key={s}
                              onClick={() => focusSeq(s)}
                              className={`flex items-center w-full hover:bg-muted/30 transition-colors rounded ${selectedSeq === s ? 'bg-muted/40' : ''}`}
                              style={{ gap: 10, padding: '2px 4px', textAlign: 'left' }}
                            >
                              <span className="font-mono tabular-nums text-muted-foreground" style={{ fontSize: 'var(--font-size-tiny)', width: 62, flexShrink: 0 }}>
                                {rec.cluster !== null ? `#${rec.cluster}` : '—'}
                              </span>
                              <span className="tabular-nums text-muted-foreground" style={{ fontSize: 'var(--font-size-tiny)', width: 78, flexShrink: 0 }}>
                                {rec.total.toLocaleString()} rd
                              </span>
                              <span className="tabular-nums" style={{ fontSize: 'var(--font-size-tiny)', width: 62, flexShrink: 0 }}>
                                {fmtFold(rec.fold)}
                              </span>
                              <span className="font-mono" style={{ fontSize: 'var(--font-size-tiny)', wordBreak: 'break-all' }}>{s}</span>
                            </button>
                          )
                        })}
                      </div>
                      {selectedSeq && renderSeqDetail(selectedSeq)}
                    </div>
                  )}
                </div>
              )}

              {/* Silhouette badge + CSV export */}
              <div className="flex items-center justify-between mb-4" style={{ gap: 10 }}>
                <div className="flex items-center" style={{ gap: 10 }}>
                  <span className="text-xs text-muted-foreground">Silhouette:</span>
                  <span className="text-sm font-bold tabular-nums">{result.silhouetteScore.toFixed(3)}</span>
                  <span className={`text-xs font-semibold px-2 py-0.5 rounded-full border ${
                    result.quality === 'strong' ? 'text-emerald-700 bg-emerald-500/10 border-emerald-500/30' :
                    result.quality === 'moderate' ? 'text-blue-700 bg-blue-500/10 border-blue-500/30' :
                    'text-amber-700 bg-amber-500/10 border-amber-500/30'
                  }`}>{result.quality}</span>
                </div>
                {seqIndex && (
                  <button
                    onClick={downloadCsv}
                    className="flex items-center rounded border border-border/50 hover:bg-muted/30 transition-colors"
                    style={{ gap: 6, padding: '5px 10px', fontSize: 'var(--font-size-tiny)' }}
                    title="Every sequence with its cluster, per-round reads/RPM and own fold change (topN-excluded sequences included)"
                  >
                    <Download size={13} />
                    Download per-sequence CSV
                  </button>
                )}
              </div>

              {/* Method selection — what was searched, and why this winner */}
              {(result.algorithmResults?.length || result.params) && (
                <div className="rounded-lg border border-border/40" style={{ marginBottom: 20 }}>
                  <button
                    onClick={() => setShowMethod(!showMethod)}
                    className="flex items-center w-full hover:bg-muted/20 transition-colors"
                    style={{ gap: 6, padding: '9px 14px', fontSize: 'var(--font-size-small)' }}
                  >
                    {showMethod ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                    <span className="font-semibold">Method selection</span>
                    <span className="text-muted-foreground">
                      {result.method} K={result.numClusters} won on{' '}
                      {result.params?.selectionCriterion || 'silhouette'} out of{' '}
                      {result.algorithmResults?.length || 0} (algorithm, K) fits
                    </span>
                  </button>

                  {showMethod && (
                    <div style={{ padding: '4px 14px 14px' }}>
                      <div className="text-muted-foreground" style={{ fontSize: 'var(--font-size-tiny)', lineHeight: 1.7, marginBottom: 10 }}>
                        <div>
                          features: <strong>{result.featureMode || 'kmer'}</strong>
                          {result.params?.kmerSize ? ` (k=${result.params.kmerSize}` : ''}
                          {result.params?.variableLen ? `, variable region ≈${result.params.variableLen} nt` : ''}
                          {result.params?.kmerSize ? ')' : ''} · distance: cosine ·
                          secondary structure is <strong>not</strong> used on this page
                        </div>
                        <div>
                          algorithms tried: {(result.params?.methodsTried || []).join(', ') || 'n/a'}
                          {' '}· K candidates: {(result.params?.kCandidates || []).join(', ') || 'n/a'}
                          {result.params?.maxK !== undefined
                            ? ` · K capped at ${result.params.maxK}${result.params?.maxKCap === 'n//5' ? ' by n/5' : result.params?.maxKCap === 'maxClusters' ? ' by maxClusters' : ''}`
                            : ''}
                        </div>
                        <div>
                          selection: {result.params?.methodRequested === 'auto' || !result.params?.methodRequested
                            ? 'auto sweep, best silhouette'
                            : `fixed to ${result.params.methodRequested}`}
                          {' '}· topN ranked by <strong>{result.params?.topNBy || 'max_share'}</strong>
                        </div>
                        <div>
                          topN: {result.params?.topN ?? topN} ·
                          {' '}input pool: {(result.params?.nInputUnique ?? result.n).toLocaleString()} unique
                          {result.params?.nExcludedByTopN
                            ? ` · ${result.params.nExcludedByTopN.toLocaleString()} excluded by topN (searchable below, not clustered)`
                            : ''}
                        </div>
                        <div>
                          read counts are <strong>not</strong> used as clustering weights (every unique sequence
                          counts once); they enter RPM, fold change and the negative-binomial abundance model only
                          {result.nPermutations ? ` · permutation test: ${result.nPermutations} shuffles` : ''}
                        </div>
                      </div>

                      {result.algorithmResults && result.algorithmResults.length > 0 && (
                        <div style={{ maxHeight: 220, overflow: 'auto' }}>
                          <table className="w-full" style={{ fontSize: 'var(--font-size-tiny)' }}>
                            <thead>
                              <tr className="text-left text-muted-foreground">
                                <th style={{ padding: '4px 8px', fontWeight: 600 }}>algorithm</th>
                                <th style={{ padding: '4px 8px', fontWeight: 600 }}>K</th>
                                <th style={{ padding: '4px 8px', fontWeight: 600 }}>
                                  {result.params?.selectionCriterion === 'davies_bouldin' ? '−Davies-Bouldin'
                                    : result.params?.selectionCriterion === 'calinski_harabasz' ? 'Calinski-Harabasz'
                                    : 'silhouette'}
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {[...result.algorithmResults]
                                .sort((a, b) => b.silhouette - a.silhouette)
                                .map((a, i) => {
                                  const isWinner = a.method === result.method && a.K === result.numClusters
                                  return (
                                    <tr key={`${a.method}-${a.K}-${i}`}
                                      className={isWinner ? 'bg-emerald-500/10' : ''}
                                      style={{ borderTop: '1px solid var(--border)' }}>
                                      <td style={{ padding: '3px 8px' }} className={isWinner ? 'font-bold' : ''}>
                                        {a.method}{isWinner ? '  ← selected' : ''}
                                      </td>
                                      <td style={{ padding: '3px 8px' }} className="tabular-nums">{a.K}</td>
                                      <td style={{ padding: '3px 8px' }} className="tabular-nums">{a.silhouette.toFixed(4)}</td>
                                    </tr>
                                  )
                                })}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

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
              <p className="text-muted-foreground" style={{ fontSize: 'var(--font-size-tiny)', marginBottom: 6 }}>
                Cluster IDs are assigned by cluster size (unique sequences), so #1 is the largest cluster — the ID is
                not a rank of enrichment. Click any underlined column header to reorder; the default is
                Share, the aggregate percentage of the final round each cluster occupies.
              </p>
              <div className="overflow-x-auto">
                <table className="w-full" style={{ fontSize: 'var(--font-size-small)' }}>
                  <thead>
                    <tr className="text-left text-muted-foreground border-b border-border/50">
                      <SortTh k="id" label="Cluster" width={72}
                        hint="Cluster ID is a size rank (#1 = most unique sequences), not an enrichment rank. Click to order by ID." />
                      <SortTh k="size" label="Sequences"
                        hint="Number of unique sequences in the cluster" />
                      <SortTh k="share" label={`Share ${lastLabel}`}
                        hint="Aggregate share of the final round: sum of member read percentages. This is the default ordering." />
                      <SortTh k="fold" label="Fold Change"
                        hint="Final-round share divided by first-round share, on depth-normalised abundance" />
                      <SortTh k="slope" label="× / round"
                        hint="Average per-round growth, from a least-squares fit of log(share) across every round. R² in the tooltip says how steadily it follows that trend." />
                      <th style={{ padding: '8px 12px', fontWeight: 600 }}>Direction</th>
                      <th style={{ padding: '8px 12px', fontWeight: 600 }}
                        title="Concentration: the largest member as a percentage of the whole cluster. Near 100% means a single sequence carries the cluster; near 100/size means every member is enriched together.">Top1</th>
                      {result.permutation?.p_values && (
                        <SortTh k="p" label="p (perm)"
                          hint="Permutation test on cluster compactness. Click to order by p, smallest first." />
                      )}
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
                          if (sortKey === 'id') return a - b
                          if (sortKey === 'size') {
                            return (groups[b].length - groups[a].length) || (a - b)
                          }
                          if (sortKey === 'fold') {
                            return result.enrichment.clusterFoldChanges[b - 1]
                              - result.enrichment.clusterFoldChanges[a - 1]
                          }
                          if (sortKey === 'p') {
                            const pA = result.permutation?.p_values?.[a - 1] ?? 1
                            const pB = result.permutation?.p_values?.[b - 1] ?? 1
                            return pA - pB  // ascending: most significant first
                          }
                          if (sortKey === 'slope') {
                            const sA = clusterStats?.get(a)?.slope ?? 0
                            const sB = clusterStats?.get(b)?.slope ?? 0
                            return sB - sA
                          }
                          // 'share' (default): aggregate share of the final round
                          return (clusterStats?.get(b)?.share ?? 0) - (clusterStats?.get(a)?.share ?? 0)
                        })
                      const nCols = result.permutation?.p_values ? 8 : 7

                      return cids.map((cid) => {
                        // Members sorted by total reads when the per-sequence index is
                        // available, so the dominant sequences show up first.
                        const seqs = seqIndex?.members.get(cid) || groups[cid]
                        const idx = cid - 1  // enrichment arrays are 0-indexed
                        const fc = result.enrichment.clusterFoldChanges[idx]
                        const dir = result.enrichment.clusterDirections[idx]
                        const perRound = result.enrichment.clusterMemberCounts?.[idx]
                        const traj = result.enrichment.clusterTrajectories?.[idx]
                        const isMono = result.enrichment.clusterMonotonic?.[idx]
                        const pVal = result.permutation?.p_values?.[idx]
                        const isSig = result.permutation?.significant?.[idx]
                        const st = clusterStats?.get(cid)
                        const isExpanded = expandedCluster === cid
                        const hasHit = selectedSeq
                          ? seqIndex?.records.get(selectedSeq)?.cluster === cid
                          : search?.kind === 'exact'
                            ? seqIndex?.records.get(search.hits[0])?.cluster === cid
                            : false

                        return (
                          <Fragment key={cid}>
                            <tr
                              onClick={() => setExpandedCluster(isExpanded ? null : cid)}
                              className={`border-b border-border/30 hover:bg-muted/20 transition-colors cursor-pointer ${hasHit ? 'bg-emerald-500/10' : ''}`}
                            >
                              <td style={{ padding: '10px 12px' }}>
                                <span className="font-mono font-bold">#{cid}</span>
                              </td>
                              <td style={{ padding: '10px 12px' }}>
                                <span className="text-muted-foreground">{seqs.length} seqs {isExpanded ? '▾' : '▸'}</span>
                              </td>
                              <td style={{ padding: '10px 12px' }}>
                                <span className="font-semibold tabular-nums"
                                  title={st && isFinite(st.medShare)
                                    ? `median member share ${st.medShare < 0.01 ? st.medShare.toExponential(1) : st.medShare.toFixed(3)}%`
                                    : undefined}>
                                  {st ? (st.share >= 0.01 ? st.share.toFixed(2) : st.share.toExponential(1)) + '%' : '—'}
                                </span>
                              </td>
                              <td style={{ padding: '10px 12px' }}>
                                <span
                                  className={`tabular-nums ${st && isFinite(st.r2) && st.r2 < 0.7 ? 'text-muted-foreground/70' : ''}`}
                                  title={st && isFinite(st.r2)
                                    ? `R² = ${st.r2.toFixed(2)} — ${st.r2 >= 0.85 ? 'steady trend, trustworthy' : st.r2 >= 0.7 ? 'moderately steady' : 'erratic trajectory; do not trust the fold value'}. Slope ${st.slope.toFixed(2)}× per round.`
                                    : 'Needs 3+ rounds for a slope'}
                                >
                                  {st && isFinite(st.slope)
                                    ? (st.slope >= 10 ? st.slope.toFixed(1) : st.slope.toFixed(2)) + '×'
                                    : '—'}
                                </span>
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
                                <span className={`tabular-nums ${st && st.top1 > 80 ? 'text-amber-600' : 'text-muted-foreground'}`}
                                  title={st && isFinite(st.top1)
                                    ? (st.top1 > 80
                                        ? 'One sequence carries this cluster — treat it as a single hit, not a family'
                                        : 'Members are enriched together — family-level signal')
                                    : 'Needs the per-sequence index'}>
                                  {st && isFinite(st.top1)
                                    ? (st.top1 >= 99.5 ? '>99%' : st.top1.toFixed(0) + '%')
                                    : '—'}
                                </span>
                              </td>
                              {result.permutation?.p_values && (
                                <td style={{ padding: '10px 12px' }}>
                                  <span className={`tabular-nums ${isSig ? 'font-semibold' : 'text-muted-foreground'}`}>
                                    {pVal !== undefined ? fmtP(pVal) : '—'}{isSig ? ' *' : ''}
                                  </span>
                                </td>
                              )}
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
                                <td colSpan={nCols} style={{ padding: 0 }}>
                                  <div style={{ padding: '12px 16px', background: 'var(--muted)', borderBottom: '1px solid var(--border)' }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                                      <span className="font-semibold" style={{ fontSize: 'var(--font-size-small)' }}>
                                        Sequences in Cluster #{cid} ({seqs.length} total
                                        {seqIndex ? ', ranked by total reads' : ''})
                                      </span>
                                      <button
                                        onClick={(e) => {
                                          e.stopPropagation()
                                          navigator.clipboard.writeText(seqs.join('\n'))
                                        }}
                                        className="px-3 py-1 rounded border border-border/50 hover:bg-background transition-colors"
                                        style={{ fontSize: 'var(--font-size-tiny)' }}
                                      >
                                        Copy all
                                      </button>
                                    </div>
                                    <div style={{ maxHeight: 240, overflow: 'auto' }}>
                                      {seqs.slice(0, MEMBER_ROWS).map((seq, si) => {
                                        const rec = seqIndex?.records.get(seq)
                                        const isHit = seq === selectedSeq
                                          || (search?.kind === 'exact' && seq === search.hits[0])
                                        return (
                                          <div key={si}
                                            className={`flex items-center font-mono ${isHit ? 'bg-emerald-500/20 rounded' : ''}`}
                                            style={{ fontSize: 'var(--font-size-tiny)', padding: '2px 0', gap: 10 }}>
                                            <span className="text-muted-foreground tabular-nums" style={{ width: 26, flexShrink: 0, textAlign: 'right' }}>{si + 1}.</span>
                                            {rec && (
                                              <>
                                                <span className="text-muted-foreground tabular-nums" style={{ width: 76, flexShrink: 0, textAlign: 'right' }}>
                                                  {rec.total.toLocaleString()} rd
                                                </span>
                                                <span className={`tabular-nums ${dirOf(rec.fold) === 'up' ? 'text-emerald-600' : dirOf(rec.fold) === 'down' ? 'text-red-500' : 'text-muted-foreground'}`}
                                                  style={{ width: 58, flexShrink: 0, textAlign: 'right' }}>
                                                  {fmtFold(rec.fold)}
                                                </span>
                                              </>
                                            )}
                                            <span className="text-muted-foreground" style={{ wordBreak: 'break-all' }}>{seq}</span>
                                          </div>
                                        )
                                      })}
                                      {seqs.length > MEMBER_ROWS && (
                                        <div className="text-muted-foreground mt-2" style={{ fontSize: 'var(--font-size-tiny)', fontStyle: 'italic' }}>
                                          ... and {seqs.length - MEMBER_ROWS} more sequences (use "Copy all", or
                                          "Download per-sequence CSV" for the full table with read counts)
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
