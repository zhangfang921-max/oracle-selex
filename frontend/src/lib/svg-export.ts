/**
 * Inline all computed styles into an SVG so it renders correctly standalone.
 * Attaches to DOM temporarily for accurate getComputedStyle.
 */
export function flattenSVG(svgElement: SVGSVGElement): void {
  const wasAttached = !!svgElement.parentNode
  if (!wasAttached) {
    svgElement.style.cssText = 'position:fixed;left:0;top:0;opacity:0.01;pointer-events:none;z-index:99999'
    document.body.appendChild(svgElement)
  }

  try {
    const allEls = svgElement.querySelectorAll('*')
    allEls.forEach((el) => {
      const e = el as SVGElement & HTMLElement
      const cs = window.getComputedStyle(e)
      if (!cs) return

      const tag = e.tagName.toLowerCase()

      // --- Force color attributes ---
      const attrsToResolve = ['fill', 'stroke']
      for (const attr of attrsToResolve) {
        const val = e.getAttribute(attr) || ''
        const needsResolve = val.includes('var(') || val.includes('oklch') || val === 'none' || val === ''
        if (needsResolve) {
          const c = cs.getPropertyValue(attr)
          if (c && c !== 'rgba(0, 0, 0, 0)' && c !== 'none' && !c.includes('var(')) {
            e.setAttribute(attr, c)
          }
        }
      }

      // --- Text elements: force all text rendering props ---
      if (tag === 'text' || tag === 'tspan') {
        for (const p of ['fill', 'font-size', 'font-family', 'font-weight', 'text-anchor']) {
          const c = cs.getPropertyValue(p)
          if (c && c !== 'rgba(0, 0, 0, 0)' && !c.includes('var(')) {
            e.setAttribute(p, c)
          }
        }
      }

      // --- Shape elements ---
      if (['rect', 'path', 'circle', 'ellipse', 'line'].includes(tag)) {
        for (const p of ['fill', 'stroke', 'stroke-width', 'opacity']) {
          const c = cs.getPropertyValue(p)
          if (c && c !== 'rgba(0, 0, 0, 0)' && c !== 'none' && !c.includes('var(')) {
            e.setAttribute(p, c)
          }
        }
      }
    })
  } finally {
    if (!wasAttached) {
      const p = svgElement.parentNode
      if (p) (p as Node).removeChild(svgElement)
      svgElement.style.cssText = ''
    }
  }
}

/**
 * Download a single chart panel as colored SVG.
 */
export function downloadChartPanel(containerEl: HTMLElement | null, name: string, opts?: { transparent?: boolean }): void {
  if (!containerEl) return
  const svg = containerEl.querySelector('svg.recharts-surface, svg[class*="recharts"]') as SVGSVGElement | null
  if (!svg) return

  const clone = svg.cloneNode(true) as SVGSVGElement
  flattenSVG(clone)

  const w = parseInt(svg.getAttribute('width') || '800')
  const h = parseInt(svg.getAttribute('height') || '400')

  const svgNS = 'http://www.w3.org/2000/svg'
  const out = document.createElementNS(svgNS, 'svg')
  out.setAttribute('xmlns', svgNS)
  out.setAttribute('width', String(w))
  out.setAttribute('height', String(h))
  out.setAttribute('viewBox', `0 0 ${w} ${h}`)

  if (!opts?.transparent) {
    const bg = document.createElementNS(svgNS, 'rect')
    bg.setAttribute('width', '100%')
    bg.setAttribute('height', '100%')
    bg.setAttribute('fill', '#ffffff')
    out.appendChild(bg)
  }

  while (clone.firstChild) out.appendChild(clone.firstChild)

  const svgStr = '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(out)
  const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `chart_${name}.svg`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}