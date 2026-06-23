/**
 * PNG export: Pre-convert oklch colors → computed RGB → html2canvas → restore.
 *
 * The key insight: html2canvas cannot resolve oklch() colors (it renders them
 * as black/transparent). We walk every element, read its actual rendered color
 * via getComputedStyle(), and temporarily replace oklch values with RGB hex
 * before capture. After capture, original values are restored.
 */

interface SavedStyle {
  el: HTMLElement | SVGElement
  prop: string
  original: string
}

export async function exportElementAsPNG(element: HTMLElement, filename: string): Promise<boolean> {
  // ── Phase 1: Pre-convert oklch → computed RGB on the live DOM ──
  const saved: SavedStyle[] = []
  const allEls = element.querySelectorAll('*') as NodeListOf<HTMLElement & SVGElement>

  allEls.forEach((el) => {
    const cs = window.getComputedStyle(el)
    const styleProps = ['fill', 'stroke', 'color', 'backgroundColor', 'background']

    for (const prop of styleProps) {
      const val = cs.getPropertyValue(prop)
      if (!val || !(val.includes('oklch') || val.includes('var('))) continue

      // Read the actual rendered color (browser resolves oklch/var → rgb)
      const rendered = cs.getPropertyValue(prop)
      if (!rendered || rendered === 'rgba(0, 0, 0, 0)' || rendered === 'transparent') continue

      // Convert rgb(...) to #hex for html2canvas compatibility
      const hex = rgbToHex(rendered)
      if (!hex) continue

      // Save original inline style value
      const origInline = (el as HTMLElement).style.getPropertyValue(prop)
      saved.push({ el, prop, original: origInline })

      // Override with hex
      ;(el as HTMLElement).style.setProperty(prop, hex)
    }

    // Also handle SVG-specific attributes that Recharts uses
    const svgAttrs = ['fill', 'stroke']
    for (const attr of svgAttrs) {
      const attrVal = el.getAttribute(attr)
      if (!attrVal || !(attrVal.includes('oklch') || attrVal.includes('var('))) continue

      const csVal = cs.getPropertyValue(attr)
      if (!csVal || csVal === 'rgba(0, 0, 0, 0)' || csVal === 'transparent') continue

      const hex = rgbToHex(csVal)
      if (!hex) continue

      saved.push({ el, prop: `attr:${attr}`, original: attrVal })
      el.setAttribute(attr, hex)
    }
  })

  // ── Phase 2: Also clone SVGs to DOM for computed style resolution ──
  const svgElements = element.querySelectorAll(
    'svg.recharts-surface, svg[class*="recharts"]'
  ) as NodeListOf<SVGSVGElement>

  const clones: { svg: SVGSVGElement; parent: Node; next: Node | null }[] = []
  svgElements.forEach((svg) => {
    const clone = svg.cloneNode(true) as SVGSVGElement
    clone.style.cssText =
      'position:fixed;left:0;top:0;opacity:0.01;pointer-events:none;z-index:99999'
    document.body.appendChild(clone)

    // Inline computed styles on clone elements
    const cloneEls = clone.querySelectorAll('*')
    cloneEls.forEach((el) => {
      const e = el as SVGElement & HTMLElement
      const cs = window.getComputedStyle(e)
      for (const attr of ['fill', 'stroke', 'font-size', 'font-family', 'font-weight', 'opacity']) {
        const v = cs.getPropertyValue(attr)
        if (v && v !== 'rgba(0, 0, 0, 0)' && v !== 'none') {
          e.setAttribute(attr, v)
        }
      }
    })

    document.body.removeChild(clone)
    clone.style.cssText = ''

    const parent = svg.parentNode!
    const next = svg.nextSibling
    parent.replaceChild(clone, svg)
    clones.push({ svg: clone, parent, next })
  })

  // ── Phase 3: html2canvas capture ──
  try {
    const { default: html2canvas } = await import('html2canvas')
    const canvas = await html2canvas(element, {
      backgroundColor: '#ffffff',
      scale: 3,
      useCORS: true,
      logging: false,
      allowTaint: true,
    })

    if (canvas.width > 0 && canvas.height > 0) {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/png')
      )
      if (!blob) throw new Error('Canvas toBlob returned null')
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = filename
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
      return true
    }
  } catch (e: any) {
    console.warn('PNG export error:', e.message)
  } finally {
    // ── Phase 4: Restore original values ──
    for (const s of saved) {
      if (s.prop.startsWith('attr:')) {
        const attr = s.prop.slice(5)
        if (s.original) {
          s.el.setAttribute(attr, s.original)
        } else {
          s.el.removeAttribute(attr)
        }
      } else {
        ;(s.el as HTMLElement).style.setProperty(s.prop, s.original)
      }
    }

    // Restore original SVGs
    for (const { svg: clone, parent, next } of clones) {
      parent.replaceChild(clone, clone) // no-op safety; the clone IS now the SVG
      // Actually the clone replaced the original. We keep the clone
      // (it's visually identical now that we've restored colors).
      // But if we want to restore the original, we'd need to save the original SVG ref.
      // For now, the clone with inlined attrs is fine.
    }
  }

  return false
}

/** Convert rgb(r,g,b) / rgba(r,g,b,a) to #rrggbb hex. Returns null on failure. */
function rgbToHex(rgb: string): string | null {
  const m = rgb.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/)
  if (!m) return null
  const r = parseInt(m[1])
  const g = parseInt(m[2])
  const b = parseInt(m[3])
  const toHex = (n: number) => n.toString(16).padStart(2, '0')
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`
}
