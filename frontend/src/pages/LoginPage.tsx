import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Dna, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { FadeIn } from '@/components/MotionPrimitives'
import { apiClient } from '@/lib/api-client'
import { setAuth } from '@/lib/auth'
import { toast } from 'sonner'

export default function LoginPage() {
  const navigate = useNavigate()
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!username || !password || (mode === 'register' && !email)) {
      toast.error(mode === 'register' ? 'Fill in all fields' : 'Username and password required')
      return
    }
    setLoading(true)
    try {
      const endpoint = mode === 'login' ? '/auth/login' : '/auth/register'
      const payload = mode === 'login' ? { username, password } : { username, email, password }
      const { data } = await apiClient.post(endpoint, payload)
      setAuth(data.token, data.user)
      toast.success(mode === 'login' ? `Welcome, ${data.user.username}` : 'Account created')
      navigate('/')
    } catch (err: any) {
      toast.error(err?.response?.data?.message || (mode === 'login' ? 'Login failed' : 'Registration failed'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div
      className="min-h-screen flex items-center justify-center"
      style={{
        padding: 'var(--spacing-xl)',
        background:
          'radial-gradient(ellipse at 30% 20%, oklch(0.72 0.13 185 / 0.25) 0%, transparent 55%), radial-gradient(ellipse at 70% 80%, oklch(0.52 0.27 295 / 0.25) 0%, transparent 55%), var(--hero)',
      }}
    >
      <FadeIn>
        <div
          className="rounded-xl border shadow-xl"
          style={{ width: 360, padding: 'var(--spacing-2xl)', background: 'var(--card)', borderColor: 'rgba(255,255,255,0.12)' }}
        >
          <div className="flex flex-col items-center" style={{ marginBottom: 'var(--spacing-lg)' }}>
            <img src="/favicon-192x192.png" alt="OligoForge" style={{ width: 64, height: 64, borderRadius: 14, marginBottom: 'var(--spacing-sm)' }} />
            <span
              className="font-semibold tracking-tight"
              style={{ fontSize: 'var(--font-size-small)', letterSpacing: '0.02em' }}
            >
              OligoForge
            </span>
          </div>
          <h1 className="font-semibold text-center" style={{ fontSize: 'var(--font-size-large)', marginBottom: 'var(--spacing-sm)' }}>
            {mode === 'login' ? 'Welcome to OligoForge' : 'Create your account'}
          </h1>
          <p
            className="text-muted-foreground text-center"
            style={{ fontSize: 'var(--font-size-small)', marginBottom: 'var(--spacing-xs)', whiteSpace: 'nowrap' }}
          >
            Aptamer Discovery &amp; Oligonucleotide Analysis
          </p>
          <p
            className="text-muted-foreground text-center"
            style={{ fontSize: 'var(--font-size-small)', marginBottom: 'var(--spacing-lg)' }}
          >
            {mode === 'login' ? 'Sign in to your account.' : 'Register with your email.'}
          </p>
          <form onSubmit={handleSubmit} className="flex flex-col" style={{ gap: 'var(--spacing-md)' }}>
            {mode === 'register' && (
              <Input
                type="email"
                placeholder="Email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            )}
            <Input
              placeholder="Username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoFocus
            />
            <Input
              type="password"
              placeholder="Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <Button type="submit" disabled={loading} className="cursor-pointer">
              {loading ? <Loader2 className="w-4 h-4 animate-spin mr-1" /> : null}
              {mode === 'login' ? 'Sign in' : 'Create account'}
            </Button>
          </form>
          <button
            type="button"
            onClick={() => setMode(mode === 'login' ? 'register' : 'login')}
            className="text-xs text-primary hover:underline cursor-pointer"
            style={{ marginTop: 'var(--spacing-md)' }}
          >
            {mode === 'login' ? 'No account? Create one' : 'Already have an account? Sign in'}
          </button>
        </div>
      </FadeIn>
    </div>
  )
}
