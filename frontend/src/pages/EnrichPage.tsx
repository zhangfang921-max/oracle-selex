import { useState } from 'react'
import { FadeIn } from '@/components/MotionPrimitives'
import { ArrowLeft, Upload, FlaskConical, TrendingUp } from 'lucide-react'
import { useNavigate } from 'react-router-dom'

interface RoundFile {
  file: File | null
  round: string
}

export default function EnrichPage() {
  const navigate = useNavigate()
  const [rounds, setRounds] = useState<RoundFile[]>([
    { file: null, round: 'R1' },
    { file: null, round: 'R2' },
    { file: null, round: 'R3' },
  ])

  const addRound = () => {
    setRounds([...rounds, { file: null, round: `R${rounds.length + 1}` }])
  }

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

  const handleAnalyze = () => {
    // TODO: cross-round enrichment pipeline
  }

  return (
    <div style={{ minHeight: '100vh', background: 'var(--background)' }}>
      <div style={{ maxWidth: 880, margin: '0 auto', padding: '60px 24px' }}>
        {/* Back */}
        <button
          onClick={() => navigate('/')}
          className="flex items-center text-muted-foreground hover:text-foreground transition-colors mb-8"
          style={{ gap: 6, fontSize: 'var(--font-size-small)' }}
        >
          <ArrowLeft size={16} />
          Back to ORACLE+
        </button>

        {/* Header */}
        <FadeIn>
          <div className="flex items-center mb-2" style={{ gap: 10 }}>
            <div
              className="flex items-center justify-center rounded-xl"
              style={{
                width: 44, height: 44,
                background: 'color-mix(in oklch, var(--primary) 12%, transparent)',
                color: 'var(--primary)',
              }}
            >
              <TrendingUp size={22} />
            </div>
            <div>
              <h1
                className="font-bold"
                style={{
                  fontSize: 'var(--font-size-headline)',
                  fontFamily: 'var(--font-family-heading)',
                  letterSpacing: 'var(--letter-spacing-tight)',
                }}
              >
                Cross-Round Enrichment Analysis
              </h1>
              <p className="text-muted-foreground" style={{ fontSize: 'var(--font-size-small)', marginTop: 2 }}>
                Track sequence enrichment across SELEX rounds
              </p>
            </div>
          </div>
        </FadeIn>

        {/* Upload section */}
        <FadeIn>
          <div
            className="rounded-xl border border-border/50 mt-8"
            style={{ padding: 28, background: 'var(--glass-bg)', backdropFilter: 'blur(var(--glass-blur))' }}
          >
            <div className="flex items-center mb-5" style={{ gap: 8 }}>
              <Upload size={16} className="text-muted-foreground" />
              <span className="font-semibold" style={{ fontSize: 'var(--font-size-body)' }}>
                Upload SELEX Round Data
              </span>
            </div>

            <p className="text-muted-foreground mb-6" style={{ fontSize: 'var(--font-size-small)' }}>
              Upload FASTQ/FASTA files for each round. Sequences are matched across rounds by exact match.
              Rounds with zero reads are treated as absent.
            </p>

            {rounds.map((r, idx) => (
              <div
                key={idx}
                className="flex items-center rounded-lg border border-border/30 mb-3"
                style={{ padding: '12px 16px', gap: 12, background: 'var(--background)' }}
              >
                {/* Round label */}
                <input
                  type="text"
                  value={r.round}
                  onChange={e => updateRound(idx, e.target.value)}
                  className="font-mono font-bold text-center rounded border border-border/50 bg-transparent"
                  style={{ width: 56, padding: '6px 0', fontSize: 'var(--font-size-small)' }}
                />

                {/* File input */}
                <div className="flex-1">
                  <input
                    type="file"
                    accept=".fastq,.fasta,.fq,.fa,.txt"
                    onChange={e => updateFile(idx, e.target.files?.[0] || null)}
                    style={{ fontSize: 'var(--font-size-small)', width: '100%' }}
                  />
                </div>

                {/* Remove button */}
                {rounds.length > 2 && (
                  <button
                    onClick={() => removeRound(idx)}
                    className="text-muted-foreground hover:text-red-500 transition-colors"
                    style={{ fontSize: 'var(--font-size-small)', flexShrink: 0 }}
                  >
                    Remove
                  </button>
                )}
              </div>
            ))}

            {/* Add round */}
            <button
              onClick={addRound}
              className="text-muted-foreground hover:text-foreground transition-colors flex items-center"
              style={{ gap: 6, fontSize: 'var(--font-size-small)', marginTop: 4 }}
            >
              + Add round
            </button>

            {/* Analyze button */}
            <div style={{ marginTop: 24 }}>
              <button
                onClick={handleAnalyze}
                disabled={!allFilled}
                className="flex items-center justify-center font-semibold rounded-xl transition-all"
                style={{
                  width: '100%',
                  padding: '14px 0',
                  gap: 8,
                  fontSize: 'var(--font-size-body)',
                  background: allFilled ? 'var(--primary)' : 'var(--muted)',
                  color: allFilled ? 'var(--primary-foreground)' : 'var(--muted-foreground)',
                  cursor: allFilled ? 'pointer' : 'not-allowed',
                  opacity: allFilled ? 1 : 0.5,
                }}
              >
                <FlaskConical size={18} />
                Analyze Enrichment
              </button>
            </div>
          </div>
        </FadeIn>

        {/* Results placeholder */}
        <FadeIn>
          <div
            className="rounded-xl border border-dashed border-border/50 mt-8 text-center"
            style={{ padding: 60, background: 'var(--glass-bg)', backdropFilter: 'blur(var(--glass-blur))' }}
          >
            <TrendingUp size={32} className="text-muted-foreground mx-auto mb-3" style={{ opacity: 0.3 }} />
            <p className="text-muted-foreground" style={{ fontSize: 'var(--font-size-small)' }}>
              Upload files and click Analyze to see cross-round enrichment results
            </p>
          </div>
        </FadeIn>
      </div>
    </div>
  )
}
