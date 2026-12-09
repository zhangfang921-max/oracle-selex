import {createRoot} from 'react-dom/client'
import './index.css'
import App from './App.tsx'

declare const __AptMiner_CLASSIC__: string | undefined

// Apply AptMiner classic blue theme for k-mer-only version
// Use !== 'true' check — handles both 'false' and undefined
if (__AptMiner_CLASSIC__ === 'true') {
  const r = document.documentElement.style
  r.setProperty('--background', 'oklch(0.97 0.01 270)')
  r.setProperty('--foreground', 'oklch(0.15 0.02 260)')
  r.setProperty('--primary', 'oklch(0.55 0.20 265)')
  r.setProperty('--primary-foreground', 'oklch(0.99 0 0)')
  r.setProperty('--secondary', 'oklch(0.92 0.02 270 / 0.6)')
  r.setProperty('--secondary-foreground', 'oklch(0.25 0.06 260)')
  r.setProperty('--muted', 'oklch(0.94 0.01 270 / 0.5)')
  r.setProperty('--muted-foreground', 'oklch(0.45 0.02 260)')
  r.setProperty('--accent', 'oklch(0.65 0.22 15)')
  r.setProperty('--accent-foreground', 'oklch(0.99 0 0)')
  r.setProperty('--border', 'oklch(0.80 0.01 270 / 0.4)')
  r.setProperty('--input', 'oklch(0.92 0.01 270 / 0.5)')
  r.setProperty('--ring', 'oklch(0.55 0.20 265 / 0.5)')
  r.setProperty('--card', 'oklch(1 0 0 / 0.7)')
  r.setProperty('--card-foreground', 'oklch(0.15 0.02 260)')
  r.setProperty('--success', 'oklch(0.60 0.18 155)')
  r.setProperty('--hero', 'oklch(0.25 0.10 265)')
  r.setProperty('--hero-foreground', 'oklch(0.99 0 0)')
  r.setProperty('--sidebar', 'oklch(0.15 0.04 265 / 0.95)')
  r.setProperty('--sidebar-foreground', 'oklch(0.94 0 0)')
  r.setProperty('--sidebar-primary', 'oklch(0.65 0.18 265)')
  r.setProperty('--sidebar-primary-foreground', 'oklch(0.99 0 0)')
  r.setProperty('--sidebar-accent', 'oklch(0.25 0.06 265 / 0.8)')
  r.setProperty('--sidebar-accent-foreground', 'oklch(0.94 0 0)')
  r.setProperty('--theme-green', 'oklch(0.60 0.18 155)')
  r.setProperty('--theme-blue', 'oklch(0.55 0.18 250)')
  r.setProperty('--chart-1', 'oklch(0.55 0.22 265)')
  r.setProperty('--chart-2', 'oklch(0.65 0.22 15)')
  r.setProperty('--chart-3', 'oklch(0.60 0.18 155)')
  r.setProperty('--chart-4', 'oklch(0.72 0.17 65)')
  r.setProperty('--chart-5', 'oklch(0.60 0.20 310)')
}

createRoot(document.getElementById('root')!).render(<App />)
