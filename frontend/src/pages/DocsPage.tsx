import { BookOpen } from 'lucide-react'
import { FadeIn } from '@/components/MotionPrimitives'

declare const __ORACLE_CLASSIC__: string | undefined
const IS_ORACLE_CLASSIC = __ORACLE_CLASSIC__ === 'true'

function Section({ id, title, children }: { id?: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} className="mb-12">
      <h2 className="text-lg font-bold mb-4 pb-2 border-b border-border" style={{ fontFamily: 'var(--font-family-heading)' }}>
        {title}
      </h2>
      {children}
    </section>
  )
}

export default function DocsPage() {
  return (
    <div className="container max-w-4xl" style={{ padding: 'var(--spacing-2xl) var(--spacing-xl)' }}>
      {/* Header */}
      <FadeIn>
        <div className="flex items-center gap-3 mb-2">
          <BookOpen className="w-6 h-6 text-primary" />
          <h1 className="text-2xl font-bold">OligoForge{!IS_ORACLE_CLASSIC && <span className="ml-1 px-2 py-0.5 rounded text-xs font-bold" style={{background:'var(--accent)', color:'var(--accent-foreground)'}}>PLUS</span>} — User Guide</h1>
        </div>
        <p className="text-muted-foreground text-sm mb-8">
          Version 2.0 · <a href="https://oracle.oligocluster.com" className="text-primary hover:underline">oracle.oligocluster.com</a>
        </p>
      </FadeIn>

      {/* Table of Contents */}
      <FadeIn delay={0.05}>
        <nav className="bg-muted/30 border border-border rounded-lg p-5 mb-12">
          <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-3">Contents</p>
          <ol className="text-sm space-y-1.5 text-muted-foreground">
            {[
              'What is OligoForge?',
              'Quick Start',
              'Input File Format',
              'Clustering Modes',
              'Understanding Your Results',
              'Downloading & Exporting',
              'Algorithm Reference',
              'Frequently Asked Questions',
              'Citing OligoForge',
            ].map((item, i) => (
              <li key={i}>
                <a href={`#${item.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')}`} className="hover:text-primary transition-colors">
                  {i + 1}. {item}
                </a>
              </li>
            ))}
          </ol>
        </nav>
      </FadeIn>

      {/* 1. What is OligoForge */}
      <FadeIn delay={0.1}>
        <Section id="what-is-oracle" title="1. What is OligoForge?">
          <p className="text-muted-foreground leading-relaxed text-sm mb-3">
            OligoForge (<strong>O</strong>ligonucleotide <strong>R</strong>ead <strong>A</strong>nalysis &amp; <strong>C</strong>andidate <strong>L</strong>ibrary <strong>E</strong>xplorer) is a free, web-based platform for analyzing high-throughput sequencing data from SELEX (Systematic Evolution of Ligands by EXponential Enrichment) experiments. You upload your NGS reads — OligoForge returns clustered aptamer candidates with statistical validation, structural annotation, and publication-ready figures.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
            {[
              { label: 'Designed for', value: 'DNA / RNA / L-RNA aptamer SELEX data' },
              { label: 'Input', value: 'FASTA or FASTQ file with read counts' },
              { label: 'Core analysis', value: 'Unsupervised clustering + G4 screening + RNA structure prediction' },
              { label: 'Output', value: 'Interactive cluster maps, quality metrics, export-ready CSV / SVG' },
            ].map((row) => (
              <div key={row.label} className="flex gap-2" style={{ padding: '6px 10px', background: 'var(--muted)', borderRadius: 6 }}>
                <span className="font-semibold shrink-0">{row.label}:</span>
                <span className="text-muted-foreground">{row.value}</span>
              </div>
            ))}
          </div>
        </Section>
      </FadeIn>

      {/* 2. Quick Start */}
      <FadeIn delay={0.15}>
        <Section id="quick-start" title="2. Quick Start">
          <div className="space-y-4 text-sm">
            {[
              { step: '1', title: 'Create a new analysis', desc: 'From the home page, enter a name (e.g. "VEGF Round 1-8") and click New Analysis.' },
              { step: '2', title: 'Upload your file', desc: 'Upload a FASTA file containing your SELEX sequences. OligoForge automatically parses read counts from the header (see Input File Format below).' },
              { step: '3', title: 'Choose a clustering mode', desc: 'Select from four modes in the Analysis page. For most users, Sequence Auto-Optimal ML is the recommended starting point — it automatically selects the best algorithm and cluster number.' },
              { step: '4', title: 'Run clustering', desc: 'Click the Cluster button. The pipeline runs in your browser; results appear within seconds to minutes depending on library size.' },
              { step: '5', title: 'Explore results', desc: 'Switch between tabs: Cluster Visualization (t-SNE / UMAP / PCA maps), Evaluation (quality metrics and permutation tests), Enrichment, and Motif analysis.' },
              { step: '6', title: 'Export', desc: 'Download cluster data as CSV, or save individual chart panels as publication-quality SVG.' },
            ].map((item) => (
              <div key={item.step} className="flex items-start gap-4">
                <span className="flex-shrink-0 w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold" style={{ background: 'var(--primary)', color: 'var(--primary-foreground)' }}>
                  {item.step}
                </span>
                <div>
                  <h3 className="font-semibold">{item.title}</h3>
                  <p className="text-muted-foreground">{item.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </Section>
      </FadeIn>

      {/* 3. Input File Format */}
      <FadeIn delay={0.2}>
        <Section id="input-file-format" title="3. Input File Format">
          <p className="text-muted-foreground leading-relaxed text-sm mb-3">
            OligoForge accepts plain-text FASTA or FASTQ files. Each entry should look like:
          </p>
          <pre className="bg-muted/40 border border-border rounded-lg p-4 text-xs font-mono overflow-x-auto mb-3">
{`>sequence_id-1234
CGCCGCCNNNNNNNNNNNNNNNNNNGGCGGCG
>sequence_id-5678
CGCCGCCNNNNNNNNNNNNNNNNNNGGCGGCG`}
          </pre>
          <ul className="text-sm text-muted-foreground space-y-2 mb-3">
            <li><strong>Read counts</strong> are parsed automatically from the header. OligoForge looks for the last numeric value in the header line (e.g. the <code>1234</code> in <code>&gt;seq-1234</code>). If your FASTQ file was generated by Illumina, read counts are derived from duplicate read collapsing.</li>
            <li><strong>Primer trimming</strong> is automatic — OligoForge detects and trims constant primer regions using a consensus algorithm. You can also specify primer sequences manually in the Settings panel.</li>
            <li><strong>Maximum sequences</strong>: the top 500 most abundant unique sequences (cumulative read count ≥ 2) are retained for clustering. Larger libraries are sampled to this limit.</li>
            <li><strong>RNA alphabet</strong>: T is automatically converted to U. Non-standard nucleotides are filtered.</li>
          </ul>
        </Section>
      </FadeIn>

      {/* 4. Clustering Modes */}
      <FadeIn delay={0.25}>
        <Section id="clustering-modes" title="4. Clustering Modes">
          <p className="text-muted-foreground leading-relaxed text-sm mb-4">
            Four modes are available, organized by <em>what you compare</em> (sequence or structure) and <em>how you decide cluster boundaries</em> (manual threshold or automatic ML).
          </p>
          <div className="overflow-x-auto mb-4">
            <table className="w-full text-sm border-collapse" style={{ border: '1px solid var(--border)' }}>
              <thead>
                <tr style={{ background: 'var(--muted)' }}>
                  <th className="px-3 py-2 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground border-b border-border" style={{ borderRight: '1px solid var(--border)' }}>Mode</th>
                  <th className="px-3 py-2 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground border-b border-border" style={{ borderRight: '1px solid var(--border)' }}>Best for</th>
                  <th className="px-3 py-2 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground border-b border-border">How it works</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="px-3 py-2.5 font-medium border-b border-border align-top" style={{ borderRight: '1px solid var(--border)' }}><span className="text-primary">★</span> Sequence Auto-Optimal ML</td>
                  <td className="px-3 py-2.5 text-muted-foreground border-b border-border align-top" style={{ borderRight: '1px solid var(--border)' }}>Standard SELEX analysis. Identify aptamer families by sequence composition.</td>
                  <td className="px-3 py-2.5 text-muted-foreground border-b border-border align-top">4-mer frequency vectors → 6 clustering algorithms evaluated across K = 2–20 → optimal partition selected by maximum silhouette score. Includes permutation testing.</td>
                </tr>
                <tr>
                  <td className="px-3 py-2.5 font-medium border-b border-border align-top" style={{ borderRight: '1px solid var(--border)' }}>Structure Profile</td>
                  <td className="px-3 py-2.5 text-muted-foreground border-b border-border align-top" style={{ borderRight: '1px solid var(--border)' }}>Structure-driven SELEX. Group sequences by predicted RNA folding patterns.</td>
                  <td className="px-3 py-2.5 text-muted-foreground border-b border-border align-top">ViennaRNA dot-bracket → 48-dim per-position profiles → same multi-algorithm pipeline as Auto-Optimal ML.</td>
                </tr>
                <tr>
                  <td className="px-3 py-2.5 font-medium border-b border-border align-top" style={{ borderRight: '1px solid var(--border)' }}>Sequence Identity</td>
                  <td className="px-3 py-2.5 text-muted-foreground border-b border-border align-top" style={{ borderRight: '1px solid var(--border)' }}>CD-HIT-style analysis. Manual control over clustering stringency.</td>
                  <td className="px-3 py-2.5 text-muted-foreground border-b border-border align-top">Position-weighted Levenshtein distance with user-defined identity threshold (e.g., cluster sequences with ≥ 80% identity).</td>
                </tr>
                <tr>
                  <td className="px-3 py-2.5 font-medium align-top" style={{ borderRight: '1px solid var(--border)' }}>Structure (dot-bracket)</td>
                  <td className="px-3 py-2.5 text-muted-foreground align-top" style={{ borderRight: '1px solid var(--border)' }}>RNA structure similarity grouping with manual threshold.</td>
                  <td className="px-3 py-2.5 text-muted-foreground align-top">ViennaRNA folding → Levenshtein distance on dot-bracket strings with user-defined similarity threshold.</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="text-xs text-muted-foreground">
            <span className="text-primary">★</span> Recommended for first-time users and most SELEX experiments.
          </p>
        </Section>
      </FadeIn>

      {/* 5. Understanding Your Results */}
      <FadeIn delay={0.3}>
        <Section id="understanding-your-results" title="5. Understanding Your Results">
          <p className="text-muted-foreground leading-relaxed text-sm mb-4">
            The Analysis page has several tabs. Here is what each one tells you:
          </p>

          <div className="space-y-4 text-sm">
            <div>
              <h3 className="font-semibold mb-1">Cluster Visualization</h3>
              <p className="text-muted-foreground">
                Interactive t-SNE, UMAP, or PCA maps showing the distribution of your sequences in 2D space. Each dot is a sequence, colored by cluster assignment. Clusters that are far apart are compositionally distinct. The Network Graph shows pairwise similarity relationships between clusters. The Distance Matrix heatmap quantifies inter-cluster distances (green diagonal = within-cluster cohesion; purple off-diagonal = between-cluster separation).
              </p>
            </div>

            <div>
              <h3 className="font-semibold mb-1">Evaluation</h3>
              <p className="text-muted-foreground">
                <strong>Quality Dashboard (A–B):</strong> Algorithm selection curves showing how silhouette score varies with K for each algorithm. The permutation test panel (violin plots) tests whether each cluster is statistically real — red dots mark clusters with P &lt; 0.05.<br/>
                <strong>Significance &amp; Silhouette (C–D):</strong> Bar chart of permutation P-values and waterfall plot of per-point silhouette scores.<br/>
                <strong>Distance Matrix (F):</strong> Pairwise cosine distances between all cluster pairs. Diagonal = intra-cluster average distance (lower = tighter). Off-diagonal = average distance between two clusters (values near 1 = very different composition).
              </p>
            </div>

            <div>
              <h3 className="font-semibold mb-1">Enrichment (Multi-Round)</h3>
              <p className="text-muted-foreground">
                Track how cluster abundance changes across SELEX rounds. Positive enrichment fold-change suggests the sequence family is being selected for by the target.
              </p>
            </div>

            <div>
              <h3 className="font-semibold mb-1">G4 &amp; RNA Structure</h3>
              <p className="text-muted-foreground">
                Cluster representatives are scored for G-quadruplex-forming potential using three complementary metrics (cGcC, G4Hunter, G4NN) and classified as Low / Medium / High risk. RNA secondary structures are predicted by ViennaRNA RNAfold, with and without G4 constraints.
              </p>
            </div>

            <div>
              <h3 className="font-semibold mb-1">Motif</h3>
              <p className="text-muted-foreground">
                Position-specific k-mer frequency logos for each cluster. Reveals conserved sequence motifs that may be important for target binding.
              </p>
            </div>
          </div>
        </Section>
      </FadeIn>

      {/* 6. Downloading & Exporting */}
      <FadeIn delay={0.35}>
        <Section id="downloading--exporting" title="6. Downloading &amp; Exporting">
          <ul className="text-sm text-muted-foreground space-y-2">
            <li><strong>CSV:</strong> Cluster membership tables, distance matrix values, enrichment scores, and G4 predictions can all be downloaded as CSV for further analysis in Excel or Python.</li>
            <li><strong>SVG:</strong> Individual chart panels (t-SNE, silhouette, permutation violin, distance matrix, etc.) can be saved as vector SVG files — suitable for direct inclusion in manuscripts.</li>
            <li><strong>Excel:</strong> The full analysis pipeline output can be downloaded as a multi-sheet Excel workbook from the Overview tab.</li>
          </ul>
        </Section>
      </FadeIn>

      {/* 7. Algorithm Reference */}
      <FadeIn delay={0.4}>
        <Section id="algorithm-reference" title="7. Algorithm Reference">
          <p className="text-muted-foreground leading-relaxed text-sm mb-3">
            For users who want full methodological detail — this section describes the computational pipeline underlying the Sequence Auto-Optimal ML mode.
          </p>

          <div className="space-y-3 text-sm">
            <div>
              <h3 className="font-semibold">Pre-processing</h3>
              <p className="text-muted-foreground">Raw NGS reads are merged by exact nucleotide match. Sequences with cumulative read count &lt; 2 are filtered as likely sequencing errors. The 5′- and 3′-constant primer regions are trimmed, retaining only the variable region. The top 500 most abundant unique sequences are retained.</p>
            </div>

            <div>
              <h3 className="font-semibold">Feature Extraction</h3>
              <p className="text-muted-foreground">Variable-region sequences are encoded as 4-mer frequency vectors (256 dimensions, L1-normalized). For sequences shorter than 10 nt, k = 2 (16 dimensions); for sequences 10–17 nt, k = 3 (64 dimensions). Features are z-score standardized and zero-variance columns are removed before clustering.</p>
            </div>

            <div>
              <h3 className="font-semibold">Clustering</h3>
              <p className="text-muted-foreground">Six algorithms are evaluated: agglomerative hierarchical (average linkage on cosine distance + Ward on Euclidean), K-means (Lloyd), Gaussian mixture models (full covariance), spectral clustering, DBSCAN (auto-estimated ε), and HDBSCAN (Excess of Mass). A grid search over K ∈ {'{'}2, 3, …, 20{'}'} is performed for each algorithm. The optimal partition maximizes the mean silhouette score on the cosine distance matrix.</p>
            </div>

            <div>
              <h3 className="font-semibold">Statistical Validation</h3>
              <p className="text-muted-foreground">Permutation testing (1,000 random reassignments) assesses cluster robustness. For each cluster, observed within-cluster mean cosine similarity is compared against an empirical null distribution. Clusters exceeding random expectation (P &lt; 0.05) are considered significant.</p>
            </div>

            <div>
              <h3 className="font-semibold">Inter-Cluster Distance Matrix</h3>
              <p className="text-muted-foreground">Computed using raw (non-standardized) normalized 4-mer frequency vectors with cosine distance, guaranteeing values in [0, 1]. For each pair of clusters (i, j), off-diagonal cells report the mean of all cross-cluster pairwise cosine distances. Diagonal cells report intra-cluster cohesion: the mean upper-triangle pairwise distance within a cluster. Values near 0 indicate similar k-mer composition; values near 1 indicate orthogonal profiles.</p>
            </div>

            <div>
              <h3 className="font-semibold">Post-processing</h3>
              <p className="text-muted-foreground">Noise points from DBSCAN/HDBSCAN are reassigned to the nearest cluster centroid. Clusters are re-indexed by descending size. The sequence with the highest read count per cluster is designated as the representative.</p>
            </div>
          </div>
        </Section>
      </FadeIn>

      {/* 8. FAQ */}
      <FadeIn delay={0.45}>
        <Section id="frequently-asked-questions" title="8. Frequently Asked Questions">
          <div className="space-y-4 text-sm">
            {[
              { q: 'My evaluation tab is blank — what happened?', a: 'This can happen with older saved analyses. Re-run clustering (click the Cluster button) to regenerate the evaluation metrics with the current pipeline version.' },
              { q: 'Why do some clusters have low silhouette scores but significant permutation P-values?', a: 'This is expected in SELEX data. Enriched libraries often contain sequence families that share core motifs but have variable flanking regions — geometrically diffuse but statistically real. Significant permutation P-values confirm the cluster is not random.' },
              { q: 'How do I cite OligoForge?', a: 'See the Citing OligoForge section below. Use the URL https://oracle.oligocluster.com and the Zenodo DOI for the source code.' },
              { q: 'Can I analyze multiple SELEX rounds together?', a: 'Yes. Upload each round as a separate file within the same analysis. The Enrichment tab will show how cluster abundances change across rounds.' },
              { q: 'What is the maximum file size?', a: 'There is no hard limit, but only the top 500 most abundant unique sequences are used for clustering. Files with millions of reads are automatically collapsed by exact sequence match.' },
              { q: 'Is my data stored?', a: 'Uploaded sequence data is stored in the analysis database for session persistence only. No data is shared with third parties.' },
            ].map((faq, i) => (
              <div key={i}>
                <p className="font-semibold mb-1">Q: {faq.q}</p>
                <p className="text-muted-foreground">A: {faq.a}</p>
              </div>
            ))}
          </div>
        </Section>
      </FadeIn>

      {/* 9. Citing */}
      <FadeIn delay={0.5}>
        <Section id="citing-oracle" title="9. Citing OligoForge">
          <p className="text-muted-foreground leading-relaxed text-sm mb-3">
            If OligoForge contributes to your published research, please cite:
          </p>
          <div className="bg-muted/40 border border-border rounded-lg p-5">
            <p className="text-sm leading-relaxed mb-2" style={{ fontFamily: 'Georgia, serif' }}>
              The OligoForge platform is freely accessible at <a href="https://oracle.oligocluster.com" className="text-primary hover:underline">https://oracle.oligocluster.com</a>. Source code and documentation are available on Zenodo (<a href="https://doi.org/10.5281/zenodo.XXXXXXX" className="text-primary hover:underline">10.5281/zenodo.XXXXXXX</a>).
            </p>
            <p className="text-xs text-muted-foreground">
              For the underlying methodology, please also cite the relevant publication describing your specific use case (e.g., G4-SLSELEX-seq, Structure Profiling, etc.).
            </p>
          </div>
        </Section>
      </FadeIn>

      {/* Footer */}
      <footer className="text-center text-xs text-muted-foreground border-t border-border pt-8 mt-8">
        OligoForge{!IS_ORACLE_CLASSIC && <span className="ml-0.5 px-1.5 py-0.5 rounded text-[9px] font-bold" style={{background:'var(--accent)', color:'var(--accent-foreground)'}}>PLUS</span>} &mdash; Oligonucleotide Read Analysis &amp; Candidate Library Explorer
        <br />
        City University of Hong Kong · The Hong Kong Polytechnic University · Powered by ViennaRNA
      </footer>
    </div>
  )
}
