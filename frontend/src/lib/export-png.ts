/**
 * Safe PNG export utility that handles html2canvas limitations
 * (e.g., unsupported oklch color function errors).
 * Falls back to SVG download if PNG fails.
 */
export async function exportElementAsPNG(element: HTMLElement, filename: string): Promise<boolean> {
  // Phase 1: Try html2canvas PNG export
  try {
    const { default: html2canvas } = await import('html2canvas')
    const canvas = await html2canvas(element, {
      backgroundColor: '#ffffff',
      scale: 3,
      useCORS: true,
      logging: false,
      allowTaint: true,
      onclone: (clonedDoc) => {
        const allElements = clonedDoc.querySelectorAll('*')
        allElements.forEach((el) => {
          const style = (el as HTMLElement).style
          if (style) {
            if (style.backgroundColor?.includes('oklch')) style.backgroundColor = '#ffffff'
            if (style.color?.includes('oklch')) style.color = '#333333'
            if (style.fill?.includes('oklch')) style.fill = '#666666'
          }
        })
        // Force recharts SVG elements to have explicit background
        clonedDoc.querySelectorAll('svg.recharts-surface').forEach((svg) => {
          const existingBg = svg.querySelector('rect[fill="white"], rect[fill="#ffffff"]')
          if (!existingBg) {
            const bg = clonedDoc.createElementNS('http://www.w3.org/2000/svg', 'rect')
            bg.setAttribute('width', svg.getAttribute('width') || '800')
            bg.setAttribute('height', svg.getAttribute('height') || '600')
            bg.setAttribute('fill', 'white')
            svg.insertBefore(bg, svg.firstChild)
          }
        })
      },
    })

    if (canvas.width === 0 || canvas.height === 0) {
      throw new Error('html2canvas produced empty canvas')
    }

    const url = canvas.toDataURL('image/png')
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    return true
  } catch (pngErr: any) {
    console.warn('PNG export failed, falling back to SVG:', pngErr.message)

    // Phase 2: Fallback — download as SVG
    try {
      const svgElements = element.querySelectorAll('svg.recharts-surface')
      if (svgElements.length === 0) {
        throw new Error('No SVG elements found for fallback')
      }

      const svgNS = 'http://www.w3.org/2000/svg'
      const exportSvg = document.createElementNS(svgNS, 'svg')
      exportSvg.setAttribute('xmlns', svgNS)
      exportSvg.setAttribute('width', '1200')
      exportSvg.setAttribute('height', String(svgElements.length * 420))

      const bg = document.createElementNS(svgNS, 'rect')
      bg.setAttribute('width', '1200')
      bg.setAttribute('height', String(svgElements.length * 420))
      bg.setAttribute('fill', 'white')
      exportSvg.appendChild(bg)

      let yOffset = 0
      svgElements.forEach((svg) => {
        const clone = svg.cloneNode(true) as SVGElement
        const existingBg = clone.querySelector('rect[fill="white"], rect[fill="#ffffff"]')
        if (!existingBg) {
          const rect = document.createElementNS(svgNS, 'rect')
          rect.setAttribute('width', clone.getAttribute('width') || '800')
          rect.setAttribute('height', clone.getAttribute('height') || '400')
          rect.setAttribute('fill', 'white')
          clone.insertBefore(rect, clone.firstChild)
        }
        const g = document.createElementNS(svgNS, 'g')
        g.setAttribute('transform', `translate(0, ${yOffset})`)
        g.appendChild(clone)
        exportSvg.appendChild(g)
        yOffset += parseInt(clone.getAttribute('height') || '400') + 20
      })

      const serializer = new XMLSerializer()
      const svgStr = serializer.serializeToString(exportSvg)
      const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = filename.replace('.png', '.svg')
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
      return true
    } catch (svgErr: any) {
      console.error('SVG fallback also failed:', svgErr.message)
      return false
    }
  }
}
