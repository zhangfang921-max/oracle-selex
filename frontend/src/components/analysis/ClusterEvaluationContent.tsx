import { useState, useMemo } from 'react'
import {
  Download,
  Image,
} from 'lucide-react'
import { exportElementAsPNG } from '@/lib/export-png'
import { TSNEChart } from './TSNEChart'
import { PCAChart } from './PCAChart'
import { UMAPChart } from './UMAPChart'
import { QualityDashboard } from './QualityDashboard'
import type { SequenceCluster } from '@/types/analysis'

interface PermutationData {
  p_values: number[]
  significant: boolean[]
  cluster_sizes: number[]
  threshold: number
}

interface ClusterEvaluationContentProps {
  data: SequenceCluster[]
  featureMode?: string
  silhouetteScore: number
  quality: string
  permutation?: PermutationData
}

export function ClusterEvaluationContent({
  data,
  featureMode,
  silhouetteScore,
  quality,
  permutation,
}: ClusterEvaluationContentProps) {
  const [dimMethod, setDimMethod] = useState<'tsne' | 'pca' | 'umap'>('tsne')
  const [shapeMode, setShapeMode] = useState<'auto' | 'circle'>('auto')
  const [maxVisibleClusters, setMaxVisibleClusters] = useState(0) // 0 = all

  const effectiveFeatureMode = useMemo(() => {
    if (!featureMode || featureMode === 'n/a') return undefined
    return featureMode
  }, [featureMode])

  // Filter data by cluster count
  const filteredData = useMemo(() => {
    if (maxVisibleClusters <= 0 || maxVisibleClusters >= data.length) return data
    return data.slice(0, maxVisibleClusters)
  }, [data, maxVisibleClusters])

  if (data.length === 0) return null

  return (
    <div className="border border-border rounded-xl bg-card" style={{ marginBottom: 20 }}>
      {/* Header with export buttons */}
      <div
        className="flex items-center justify-between border-b border-border"
        style={{ padding: '12px 20px' }}
      >
        <h3 className="text-sm font-semibold flex items-center" style={{ gap: 6 }}>
          <Image size={14} className="text-muted-foreground" />
          Cluster Quality Evaluation
          <span className="text-xs font-normal text-muted-foreground ml-2">
            Silhouette · Permutation · Dimensionality Reduction
          </span>
        </h3>
        <div className="flex items-center" style={{ gap: 6 }}>
          <button
            onClick={() => {
              const el = document.getElementById('cluster-eval-content')
              if (el) exportElementAsPNG(el, 'cluster_evaluation.png')
            }}
            className="flex items-center text-xs font-medium rounded-md border border-border bg-background hover:bg-muted transition-colors cursor-pointer"
            style={{ padding: '5px 10px', gap: 4 }}
          >
            <Download size={12} />
            PNG (300dpi)
          </button>
        </div>
      </div>

      {/* Quality dashboard — silhouette × permutation (all modes) */}
      {silhouetteScore !== undefined && (
        <QualityDashboard
          silhouetteScore={silhouetteScore}
          quality={quality || 'unknown'}
          permutation={permutation}
          data={data}
          featureMode={featureMode}
        />
      )}

      {/* Charts area */}
      <div id="cluster-eval-content" style={{ padding: '16px 20px' }}>
        {/* Dimensionality reduction — switchable */}
        <div style={{ marginBottom: 20 }}>
          <div className="flex items-center flex-wrap gap-3" style={{ marginBottom: 8 }}>
            <select
              value={dimMethod}
              onChange={(e) => setDimMethod(e.target.value as 'tsne' | 'pca' | 'umap')}
              className="text-xs border border-border rounded px-2 py-1 bg-background text-foreground cursor-pointer hover:border-primary/50 transition-colors"
            >
              <option value="tsne">t-SNE</option>
              <option value="pca">PCA</option>
              <option value="umap">UMAP</option>
            </select>
            <span className="text-[10px] text-muted-foreground">|</span>
            <select
              value={shapeMode}
              onChange={(e) => setShapeMode(e.target.value as 'auto' | 'circle')}
              className="text-xs border border-border rounded px-2 py-1 bg-background text-foreground cursor-pointer hover:border-primary/50 transition-colors"
            >
              <option value="auto">Shapes: Auto (per cluster)</option>
              <option value="circle">Shapes: All circles</option>
            </select>
            <span className="text-[10px] text-muted-foreground">|</span>
            <label className="text-[10px] text-muted-foreground whitespace-nowrap">Clusters</label>
            <input
              type="range"
              min={2}
              max={data.length}
              step={1}
              value={maxVisibleClusters || data.length}
              onChange={(e) => {
                const v = Number(e.target.value)
                setMaxVisibleClusters(v >= data.length ? 0 : v)
              }}
              className="w-24 h-1.5 cursor-pointer accent-primary"
            />
            <span className="text-[10px] text-muted-foreground tabular-nums">
              {maxVisibleClusters <= 0 ? `All (${data.length})` : `${maxVisibleClusters}/${data.length}`}
            </span>
            <span className="text-[10px] rounded px-1.5 py-0.5" style={{ background: 'color-mix(in oklch, var(--primary) 8%, transparent)', color: 'var(--primary)' }}>
              {(() => {
                const fm = effectiveFeatureMode
                if (fm === 'structure-profile') return '特征: 结构轮廓 (48-dim)'
                if (fm === 'kmer') return '特征: k-mer'
                if (fm === 'hybrid') return '特征: k-mer + 结构混合'
                if (fm === 'levenshtein') return '方法: Levenshtein 编辑距离'
                if (fm === 'dot-bracket') return '方法: dot-bracket 结构匹配'
                return '特征: k-mer (4-mer)'
              })()}
            </span>
          </div>
          <div style={{ display: dimMethod === 'tsne' ? 'block' : 'none' }}>
            <TSNEChart data={data} maxVisibleClusters={maxVisibleClusters} featureMode={effectiveFeatureMode} shapeMode={shapeMode} />
          </div>
          <div style={{ display: dimMethod === 'pca' ? 'block' : 'none' }}>
            <PCAChart data={data} maxVisibleClusters={maxVisibleClusters} featureMode={effectiveFeatureMode} shapeMode={shapeMode} />
          </div>
          <div style={{ display: dimMethod === 'umap' ? 'block' : 'none' }}>
            <UMAPChart data={data} maxVisibleClusters={maxVisibleClusters} featureMode={effectiveFeatureMode} shapeMode={shapeMode} />
          </div>
        </div>
      </div>
    </div>
  )
}
