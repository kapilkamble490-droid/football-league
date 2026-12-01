import { useState } from 'react'
import { apiRequest, setToken } from '../api'

export default function AuthPage({ initialMode = 'login', onAuthSuccess, onNavigate }) {
  const [mode, setMode] = useState(initialMode)
  const [form, setForm] = useState({
    full_name: '',
    email: '',
    password: '',
    league_name: '',
    city: '',
    format: '11v11',
    season_name: 'Season 2026',
  })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  async function handleSubmit(e) {
    e.preventDefault()
    setLoading(true)
    setError('')
    try {
      const endpoint =
        mode === 'register' ? '/api/auth/register' : '/api/auth/login'
      const body =
        mode === 'register'
          ? form
          : { email: form.email, password: form.password }

      const res = await apiRequest(endpoint, { method: 'POST', body })
      setToken(res.token)
      onAuthSuccess(res.user, res.leagues || [], res.created_league)
    } catch (err) {
      setError(err.message || 'Authentication failed.')
    } finally {
      setLoading(false)
    }
  }

  async function handleDemoLogin() {
    setLoading(true)
    setError('')
    try {
      const res = await apiRequest('/api/auth/login', {
        method: 'POST',
        body: {
          email: 'admin@leaguepulse.app',
          password: 'demo1234',
        },
      })
      setToken(res.token)
      onAuthSuccess(res.user, res.leagues || [])
    } catch (err) {
      setError(err.message || 'Demo login failed.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="auth-main">
      <div className="auth-card">
        <div className="auth-tabs">
          <button
            type="button"
            className={mode === 'login' ? 'active' : ''}
            onClick={() => {
              setMode('login')
              setError('')
            }}
          >
            Organizer Login
          </button>
          <button
            type="button"
            className={mode === 'register' ? 'active' : ''}
            onClick={() => {
              setMode('register')
              setError('')
            }}
          >
            Launch New League
          </button>
        </div>

        <h2>
          {mode === 'login'
            ? 'Welcome back, League Organizer'
            : 'Create your LeaguePulse workspace'}
        </h2>
        <p className="muted">
          {mode === 'login'
            ? 'Sign in to manage teams, auto-generate fixtures, and update live scores.'
            : 'Launch a public league website and admin console in seconds.'}
        </p>

        {mode === 'login' && (
          <div className="demo-box">
            <div>
              <strong>Demo Admin Account</strong>
              <span>admin@leaguepulse.app · demo1234</span>
            </div>
            <button
              type="button"
              className="secondary-button compact-btn"
              onClick={handleDemoLogin}
              disabled={loading}
            >
              1-Click Demo Login
            </button>
          </div>
        )}

        <form className="auth-form" onSubmit={handleSubmit}>
          {mode === 'register' && (
            <label>
              <span>Your Full Name *</span>
              <input
                required
                value={form.full_name}
                onChange={(e) =>
                  setForm({ ...form, full_name: e.target.value })
                }
                placeholder="e.g. Arjun Patel"
              />
            </label>
          )}

          <label>
            <span>Email Address *</span>
            <input
              type="email"
              required
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              placeholder="organizer@league.in"
            />
          </label>

          <label>
            <span>Password *</span>
            <input
              type="password"
              required
              minLength={6}
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              placeholder="Minimum 6 characters"
            />
          </label>

          {mode === 'register' && (
            <>
              <label>
                <span>League Name *</span>
                <input
                  required
                  value={form.league_name}
                  onChange={(e) =>
                    setForm({ ...form, league_name: e.target.value })
                  }
                  placeholder="e.g. Bandra Sunday 7s"
                />
              </label>

              <div className="form-grid-2">
                <label>
                  <span>City</span>
                  <input
                    value={form.city}
                    onChange={(e) => setForm({ ...form, city: e.target.value })}
                    placeholder="Mumbai"
                  />
                </label>
                <label>
                  <span>Format</span>
                  <select
                    value={form.format}
                    onChange={(e) =>
                      setForm({ ...form, format: e.target.value })
                    }
                  >
                    <option value="11v11">11v11</option>
                    <option value="7v7">7v7</option>
                    <option value="5v5">5v5</option>
                    <option value="6v6">6v6</option>
                  </select>
                </label>
              </div>
            </>
          )}

          {error && <div className="alert-error">{error}</div>}

          <button
            type="submit"
            className="primary-button full-width"
            disabled={loading}
          >
            {loading
              ? 'Please wait...'
              : mode === 'login'
                ? 'Sign In to Dashboard'
                : 'Create Account & Launch League'}
          </button>
        </form>

        <button
          type="button"
          className="link-back"
          onClick={() => onNavigate('/')}
        >
          ← Back to Platform Home
        </button>
      </div>
    </main>
  )
}
