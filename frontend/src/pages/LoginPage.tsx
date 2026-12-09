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
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!username || !password) {
      toast.error('Username and password required')
      return
    }
    setLoading(true)
    try {
      const { data } = await apiClient.post('/auth/login', { username, password })
      setAuth(data.token, data.user)
      toast.success(`Welcome, ${data.user.username}`)
      navigate('/')
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Login failed')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center" style={{ padding: 'var(--spacing-xl)' }}>
      <FadeIn>
        <div
          className="rounded-xl border border-border bg-card shadow-sm"
          style={{ width: 360, padding: 'var(--spacing-2xl)' }}
        >
          <div className="flex items-center gap-2" style={{ marginBottom: 'var(--spacing-lg)' }}>
            <Dna className="w-6 h-6 text-primary" />
            <span
              className="font-bold tracking-widest uppercase"
              style={{ fontSize: 'var(--font-size-small)', letterSpacing: '0.2em' }}
            >
              ORACLE Plus
            </span>
          </div>
          <h1 className="font-semibold" style={{ fontSize: 'var(--font-size-large)', marginBottom: 'var(--spacing-sm)' }}>
            Sign in
          </h1>
          <p
            className="text-muted-foreground"
            style={{ fontSize: 'var(--font-size-small)', marginBottom: 'var(--spacing-lg)' }}
          >
            Use the account issued by the administrator.
          </p>
          <form onSubmit={handleLogin} className="flex flex-col" style={{ gap: 'var(--spacing-md)' }}>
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
              Sign in
            </Button>
          </form>
        </div>
      </FadeIn>
    </div>
  )
}
