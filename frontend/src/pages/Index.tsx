import { useState, useEffect } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { Dna, Upload, Layers, Search, FlaskConical, FileSpreadsheet, Trash2, TrendingUp, BookOpen } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { FadeIn, Stagger, HoverLift } from '@/components/MotionPrimitives'
import { useAnalyses, useCreateAnalysis, useDeleteAnalysis } from '@/hooks/use-analysis'
import { getAuthUser, clearAuth } from '@/lib/auth'
import { apiClient } from '@/lib/api-client'
import { LogOut, KeyRound } from 'lucide-react'
import { toast } from 'sonner'

declare const __ORACLE_CLASSIC__: string | undefined
const IS_ORACLE_CLASSIC = __ORACLE_CLASSIC__ === 'true'

export default function Index() {
  const navigate = useNavigate()
  const [name, setName] = useState('')
  const [dnaMode, setDnaMode] = useState(false)

  useEffect(() => {
    document.title = IS_ORACLE_CLASSIC ? 'OligoForge — SELEX NGS Analysis' : 'OligoForge — SELEX Analysis'
  }, [])
  const { data: analyses, isLoading } = useAnalyses()
  const createAnalysis = useCreateAnalysis()
  const deleteAnalysis = useDeleteAnalysis()

  const handleCreate = async () => {
    if (!getAuthUser()) {
      toast.info('Sign in to start an analysis')
      navigate('/login')
      return
    }
    try {
      const analysis = await createAnalysis.mutateAsync({ name: name || `Analysis ${new Date().toLocaleDateString()}`, dna: dnaMode })
      toast.success('Analysis created')
      navigate(`/upload/${analysis.id}`)
    } catch {
      toast.error('Failed to create analysis')
    }
  }

  const handleDelete = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation()
    if (!confirm('Delete this analysis and all its data?')) return
    try {
      await deleteAnalysis.mutateAsync(id)
      toast.success('Analysis deleted')
    } catch {
      toast.error('Failed to delete')
    }
  }

  const handleLogout = () => {
    clearAuth()
    navigate('/login')
  }

  const [showChangePw, setShowChangePw] = useState(false)
  const [oldPw, setOldPw] = useState('')
  const [newPw, setNewPw] = useState('')

  const handleChangePw = async () => {
    if (!oldPw || !newPw) {
      toast.error('Enter current and new password')
      return
    }
    try {
      await apiClient.post('/auth/change-password', { oldPassword: oldPw, newPassword: newPw })
      toast.success('Password updated')
      setShowChangePw(false)
      setOldPw('')
      setNewPw('')
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to change password')
    }
  }

  const features = [
    { icon: Upload, title: 'Simple Upload', desc: 'Upload a single FASTA file with automatic read count parsing' },
    { icon: Layers, title: 'Sequence & Structure Clustering', desc: 'Group similar sequences by identity or dot-bracket structure' },
    { icon: Search, title: 'Motif Discovery', desc: 'K-mer frequency analysis and consensus motif generation' },
    { icon: FlaskConical, title: 'G4 Screening', desc: 'G-quadruplex formation potential scoring (G4RNA Screener logic)' },
    { icon: Dna, title: 'RNA Folding', desc: 'ViennaRNA RNAfold with G-Quadruplex structure prediction' },
    { icon: FileSpreadsheet, title: 'Excel Export', desc: 'Download all results as formatted multi-sheet spreadsheets' },
  ]

  return (
    <div>
      {/* Hero — Glassmorphism gradient */}
      <section
        className="bg-hero text-hero-foreground relative overflow-hidden"
        style={{ padding: 'var(--spacing-3xl) var(--spacing-xl)' }}
      >
        {/* Gradient orbs for depth */}
        <div
          className="absolute inset-0"
          style={{
            background: IS_ORACLE_CLASSIC
              ? 'radial-gradient(ellipse at 30% 20%, oklch(0.55 0.20 265 / 0.25) 0%, transparent 50%), radial-gradient(ellipse at 70% 80%, oklch(0.55 0.18 250 / 0.12) 0%, transparent 50%)'
              : 'radial-gradient(ellipse at 30% 20%, oklch(0.72 0.13 185 / 0.30) 0%, transparent 50%), radial-gradient(ellipse at 70% 80%, oklch(0.52 0.27 295 / 0.20) 0%, transparent 50%)',
          }}
        />

        <div className="container max-w-4xl relative">
          <FadeIn>
            {/* Glass header bar */}
            <div className="flex items-center justify-between" style={{ marginBottom: 'var(--spacing-lg)', paddingBottom: 'var(--spacing-sm)', borderBottom: '1px solid rgba(255,255,255,0.2)' }}>
              <div className="flex items-center" style={{ gap: 'var(--spacing-sm)' }}>
                <img src="/favicon-32x32.png" alt="OligoForge" style={{ width: 24, height: 24, borderRadius: 5 }} />
                <span
                  className="font-semibold tracking-tight"
                  style={{ fontSize: 'var(--font-size-small)', letterSpacing: '0.02em' }}
                >
                  OligoForge
                </span>
              </div>
              <span className="opacity-50" style={{ fontSize: 'var(--font-size-small)', letterSpacing: '0.05em' }}>
                {IS_ORACLE_CLASSIC ? 'K-mer Sequence Clustering · G4 Screening · ViennaRNA' : 'Structure Profile · G4 Screening · ViennaRNA'}
              </span>
              <Link to="/docs" className="flex items-center gap-1 text-xs opacity-60 hover:opacity-100 transition-opacity" style={{ fontSize: 'var(--font-size-small)' }}>
                <BookOpen size={14} />
                Docs
              </Link>
              {getAuthUser() && (
                <button
                  type="button"
                  onClick={() => setShowChangePw(true)}
                  className="flex items-center gap-1 text-xs opacity-60 hover:opacity-100 transition-opacity cursor-pointer"
                  style={{ fontSize: 'var(--font-size-small)' }}
                >
                  <KeyRound size={14} />
                  Change password
                </button>
              )}
              {getAuthUser() && (
                <button
                  type="button"
                  onClick={handleLogout}
                  className="flex items-center gap-1 text-xs opacity-60 hover:opacity-100 transition-opacity cursor-pointer"
                  style={{ fontSize: 'var(--font-size-small)' }}
                >
                  <LogOut size={14} />
                  {getAuthUser()?.username} · Sign out
                </button>
              )}
            </div>

            {showChangePw && (
              <div
                className="fixed inset-0 flex items-center justify-center"
                style={{ background: 'rgba(0,0,0,0.4)', zIndex: 50 }}
                onClick={() => setShowChangePw(false)}
              >
                <div
                  className="rounded-xl border border-border bg-card shadow-lg"
                  style={{ width: 340, padding: 'var(--spacing-lg)' }}
                  onClick={(e) => e.stopPropagation()}
                >
                  <h3 className="font-semibold" style={{ fontSize: 'var(--font-size-body)', marginBottom: 'var(--spacing-md)' }}>
                    Change password
                  </h3>
                  <div className="flex flex-col" style={{ gap: 'var(--spacing-sm)' }}>
                    <Input type="password" placeholder="Current password" value={oldPw} onChange={(e) => setOldPw(e.target.value)} />
                    <Input type="password" placeholder="New password" value={newPw} onChange={(e) => setNewPw(e.target.value)} />
                    <div className="flex justify-end" style={{ gap: 'var(--spacing-sm)', marginTop: 'var(--spacing-xs)' }}>
                      <Button variant="outline" onClick={() => setShowChangePw(false)} className="cursor-pointer">Cancel</Button>
                      <Button onClick={handleChangePw} className="cursor-pointer">Save</Button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 'var(--spacing-md)' }}>
              <img src="/favicon-512x512.png" alt="OligoForge" style={{ width: 84, height: 84, borderRadius: 18 }} />
            </div>
            <p
              className="uppercase tracking-widest opacity-50"
              style={{ fontSize: 'var(--font-size-small)', letterSpacing: '0.15em', marginBottom: 'var(--spacing-xs)' }}
            >
              Aptamer Discovery &amp; Oligonucleotide Analysis Platform
            </p>
            <h1
              className="font-bold"
              style={{
                fontSize: 'var(--font-size-display)',
                lineHeight: '1.15',
                letterSpacing: 'var(--letter-spacing-tight)',
                marginBottom: 'var(--spacing-sm)',
                fontFamily: 'var(--font-family-heading)',
              }}
            >
              From FASTA to Aptamer Candidates
            </h1>
            <p
              className="opacity-60 max-w-2xl"
              style={{ fontSize: 'var(--font-size-body)', lineHeight: '1.6', marginBottom: 'var(--spacing-xl)' }}
            >
              Automated SELEX NGS data analysis with {IS_ORACLE_CLASSIC ? 'k-mer sequence clustering, motif discovery, G-quadruplex formation screening, and RNA secondary structure prediction.' : 'sequence clustering, motif discovery, G-quadruplex formation screening, RNA secondary structure prediction, and Structure Profile significance testing.'}
            </p>
          </FadeIn>

          <FadeIn delay={0.2}>
            <div className="flex flex-wrap items-end" style={{ gap: 'var(--spacing-sm)' }}>
              <div style={{ minWidth: '280px', flex: 1, maxWidth: '400px' }}>
                <label className="text-sm font-medium opacity-70 block" style={{ marginBottom: '4px', fontSize: 'var(--font-size-small)' }}>
                  Analysis Name
                </label>
                <Input
                  placeholder="e.g. VEGF Aptamer Round 1-8"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="bg-hero-foreground/10 border-hero-foreground/20 text-hero-foreground placeholder:text-hero-foreground/40"
                  onKeyDown={(e) => e.key === 'Enter' && handleCreate()}
                />
              </div>
              <div>
                <label className="text-sm font-medium opacity-70 block" style={{ marginBottom: '4px', fontSize: 'var(--font-size-small)' }}>
                  Nucleic Acid
                </label>
                <select
                  value={dnaMode ? 'dna' : 'rna'}
                  onChange={(e) => setDnaMode(e.target.value === 'dna')}
                  className="h-10 rounded-md border border-hero-foreground/20 bg-hero-foreground/10 text-hero-foreground px-2 text-sm cursor-pointer"
                  style={{ colorScheme: 'dark' }}
                >
                  <option value="rna" style={{ background: '#1E1830', color: '#E5E7EB' }}>RNA</option>
                  <option value="dna" style={{ background: '#1E1830', color: '#E5E7EB' }}>DNA</option>
                </select>
              </div>
              <Button
                onClick={handleCreate}
                disabled={createAnalysis.isPending}
                className="bg-accent text-accent-foreground hover:bg-accent/90 cursor-pointer font-semibold"
                size="lg"
                style={{ padding: 'var(--spacing-sm) var(--spacing-lg)' }}
              >
                <Upload className="w-5 h-5 mr-2" />
                {createAnalysis.isPending ? 'Creating...' : 'New Analysis'}
              </Button>
              {!IS_ORACLE_CLASSIC && (
              <Button
                onClick={() => {
                  if (!getAuthUser()) {
                    toast.info('Sign in to use enrichment')
                    navigate('/login')
                    return
                  }
                  navigate('/enrich')
                }}
                className="bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer font-semibold"
                size="lg"
                style={{ padding: 'var(--spacing-sm) var(--spacing-lg)' }}
              >
                <TrendingUp className="w-5 h-5 mr-2" />
                Cross-Round Enrichment
              </Button>
              )}
            </div>
          </FadeIn>
        </div>
      </section>

      {/* Features — journal article section style */}
      <section className="container max-w-5xl" style={{ padding: 'var(--spacing-2xl) var(--spacing-xl)' }}>
        <FadeIn>
          <div className="text-center" style={{ marginBottom: 'var(--spacing-xl)' }}>
            <h2
              className="font-bold"
              style={{ fontSize: 'var(--font-size-headline)', marginBottom: 'var(--spacing-xs)', fontFamily: 'var(--font-family-heading)' }}
            >
              Analysis Pipeline
            </h2>
            <p
              className="text-muted-foreground max-w-lg mx-auto"
              style={{ fontSize: 'var(--font-size-body)' }}
            >
              Automated, reproducible bioinformatics workflow for aptamer sequence characterization
            </p>
          </div>
        </FadeIn>

        <Stagger stagger={0.06} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3" style={{ gap: 'var(--spacing-md)' }}>
          {features.map((f) => (
            <HoverLift key={f.title}>
              <div
                className="h-full rounded-xl border border-border/50 shadow-sm hover:shadow-md transition-all"
                style={{ padding: 'var(--spacing-lg)', background: 'var(--glass-bg)', backdropFilter: 'blur(var(--glass-blur))' }}
              >
                <div
                  className="rounded-lg flex items-center justify-center"
                  style={{ width: 44, height: 44, marginBottom: 'var(--spacing-sm)', background: 'color-mix(in oklch, var(--primary) 12%, transparent)' }}
                >
                  <f.icon className="w-5 h-5 text-primary" />
                </div>
                <h3 className="font-semibold" style={{ marginBottom: '4px', fontSize: 'var(--font-size-title)' }}>
                  {f.title}
                </h3>
                <p className="text-muted-foreground" style={{ fontSize: 'var(--font-size-label)', lineHeight: 1.6 }}>{f.desc}</p>
              </div>
            </HoverLift>
          ))}
        </Stagger>
      </section>

      {/* Workflow — numbered like a journal Methods section */}
      <section
        className="border-t border-border"
        style={{ padding: 'var(--spacing-2xl) var(--spacing-xl)' }}
      >
        <div className="container max-w-4xl">
          <FadeIn>
            <h2
              className="font-bold"
              style={{ fontSize: 'var(--font-size-title)', marginBottom: 'var(--spacing-lg)', fontFamily: 'var(--font-family-heading)' }}
            >
              Methods
            </h2>
          </FadeIn>
          <Stagger stagger={0.08} className="flex flex-col" style={{ gap: 'var(--spacing-md)' }}>
            {[
              { step: '1', title: 'Upload FASTA File', desc: 'Upload your SELEX sequence file. OligoForge parses sequences and read counts automatically.' },
              { step: '2', title: 'Cluster Sequences', desc: 'Group similar sequences by identity or RNA secondary structure similarity using k-mer feature vectors.' },
              { step: '3', title: 'Screen & Predict', desc: 'Run G4RNA Screener, motif discovery, and ViennaRNA structure prediction on cluster representatives.' },
              { step: '4', title: 'Export Results', desc: 'Download all results as a formatted Excel file with separate sheets for each analysis module.' },
            ].map((item) => (
              <FadeIn key={item.step}>
                <div className="flex items-start" style={{ gap: 'var(--spacing-md)', paddingBottom: 'var(--spacing-md)', borderBottom: '1px solid var(--border)' }}>
                  <span
                    className="flex-shrink-0 font-bold text-primary tabular-nums"
                    style={{ fontSize: 'var(--font-size-title)', lineHeight: 1, width: '1.5rem' }}
                  >
                    {item.step}
                  </span>
                  <div>
                    <h3 className="font-semibold" style={{ marginBottom: '2px', fontSize: 'var(--font-size-body)' }}>{item.title}</h3>
                    <p className="text-muted-foreground" style={{ fontSize: 'var(--font-size-small)', lineHeight: 1.5 }}>{item.desc}</p>
                  </div>
                </div>
              </FadeIn>
            ))}
          </Stagger>
        </div>
      </section>

      {/* Previous Analyses */}
      <section className="container max-w-5xl" style={{ padding: 'var(--spacing-2xl) var(--spacing-xl)' }}>
        <FadeIn>
          <h2
            className="font-semibold"
            style={{ fontSize: 'var(--font-size-headline)', marginBottom: 'var(--spacing-md)' }}
          >
            Previous Analyses
          </h2>
        </FadeIn>

        {isLoading ? (
          <div className="text-muted-foreground text-sm">Loading...</div>
        ) : !analyses || analyses.length === 0 ? (
          <div
            className="border border-dashed border-border rounded-lg text-center text-muted-foreground"
            style={{ padding: 'var(--spacing-2xl)' }}
          >
            No analyses yet. Create one above to get started.
          </div>
        ) : (
          <div className="flex flex-col" style={{ gap: 'var(--spacing-sm)' }}>
            {analyses.map((a) => (
              <div key={a.id}
                className="bg-card border border-border rounded-lg shadow-sm flex items-center cursor-pointer hover:border-primary/30 transition-colors"
                style={{ padding: 'var(--spacing-md) var(--spacing-lg)' }}
                onClick={() => {
                  if (a.rounds.length === 0) {
                    navigate(`/upload/${a.id}`)
                  } else {
                    navigate(`/analysis/${a.id}`)
                  }
                }}
              >
                <div className="flex-1 min-w-0">
                  <h3 className="font-semibold truncate" style={{ fontSize: 'var(--font-size-body)' }}>{a.name}</h3>
                  <div className="flex flex-wrap text-muted-foreground" style={{ fontSize: 'var(--font-size-small)', gap: 'var(--spacing-sm)', marginTop: '4px' }}>
                    <span>{a.rounds.length} round{a.rounds.length !== 1 ? 's' : ''}</span>
                    <span>{new Date(a.createdAt).toLocaleDateString()}</span>
                    {a.rounds.length > 0 && (
                      <span>
                        {a.rounds.reduce((s, r) => s + (Number(r.totalReads) || 0), 0).toLocaleString()} total reads
                      </span>
                    )}
                  </div>
                </div>
                <button
                  onClick={(e) => handleDelete(a.id, e)}
                  className="text-muted-foreground hover:text-destructive transition-colors cursor-pointer"
                  style={{ padding: 'var(--spacing-xs)' }}
                >
                  <Trash2 className="w-5 h-5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Footer */}
      <footer
        className="text-center text-xs text-muted-foreground border-t border-border"
        style={{ padding: 'var(--spacing-lg) var(--spacing-xl)' }}
      >
        OligoForge &mdash; Nucleic-Acid Analysis &amp; Aptamer Discovery Platform
        &middot; {IS_ORACLE_CLASSIC ? 'K-mer Clustering · G4 Screening · Powered by ViennaRNA' : 'Structure Profile · G4 Screening · Powered by ViennaRNA'}
      </footer>
    </div>
  )
}
