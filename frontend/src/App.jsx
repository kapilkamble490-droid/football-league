import { useEffect, useState } from 'react'
import { apiRequest, getToken, setToken } from './api'
import './App.css'
import Navbar from './components/Navbar'
import AdminDashboard from './pages/AdminDashboard'
import AuthPage from './pages/AuthPage'
import LandingPage from './pages/LandingPage'
import LeaguePortal from './pages/LeaguePortal'

function parseRoute() {
  return window.location.pathname + window.location.search
}

export default function App() {
  const [route, setRoute] = useState(parseRoute)
  const [user, setUser] = useState(null)
  const [authReady, setAuthReady] = useState(false)
  const [activeLeagueName, setActiveLeagueName] = useState('')

  useEffect(() => {
    const onPop = () => setRoute(parseRoute())
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  useEffect(() => {
    let active = true
    async function restoreSession() {
      const token = getToken()
      if (!token) {
        if (active) setAuthReady(true)
        return
      }
      try {
        const res = await apiRequest('/api/auth/me')
        if (active) setUser(res.user)
      } catch {
        setToken('')
        if (active) setUser(null)
      } finally {
        if (active) setAuthReady(true)
      }
    }
    restoreSession()
    return () => {
      active = false
    }
  }, [])

  function navigate(target) {
    if (target !== route) {
      window.history.pushState({}, '', target)
      setRoute(target)
      window.scrollTo({ top: 0, behavior: 'smooth' })
    }
  }

  function handleLogout() {
    setToken('')
    setUser(null)
    navigate('/')
  }

  function handleAuthSuccess(loggedInUser, _leagues, createdLeague) {
    setUser(loggedInUser)
    if (createdLeague?.slug) {
      navigate(`/admin?league=${createdLeague.slug}`)
    } else {
      navigate('/admin')
    }
  }

  const [pathname, searchStr = ''] = route.split('?')
  const params = new URLSearchParams(searchStr)

  let content = null
  if (pathname.startsWith('/league/')) {
    const slug = pathname.replace('/league/', '').replace(/\/+$/, '')
    content = (
      <LeaguePortal
        slug={slug}
        user={user}
        onNavigate={navigate}
        onLeagueLoaded={setActiveLeagueName}
      />
    )
  } else if (pathname === '/auth') {
    const initialMode =
      params.get('mode') === 'register' ? 'register' : 'login'
    content = (
      <AuthPage
        initialMode={initialMode}
        onAuthSuccess={handleAuthSuccess}
        onNavigate={navigate}
      />
    )
  } else if (pathname === '/admin') {
    if (!authReady) {
      content = (
        <main className="admin-main">
          <div className="message-card">Checking organizer session...</div>
        </main>
      )
    } else if (!user) {
      content = (
        <AuthPage
          initialMode="login"
          onAuthSuccess={handleAuthSuccess}
          onNavigate={navigate}
        />
      )
    } else {
      content = (
        <AdminDashboard
          user={user}
          initialLeagueSlug={params.get('league') || ''}
          onNavigate={navigate}
        />
      )
    }
  } else {
    content = <LandingPage onNavigate={navigate} user={user} />
  }

  return (
    <div className="app">
      <Navbar
        route={pathname}
        user={user}
        onNavigate={navigate}
        onLogout={handleLogout}
        leagueName={activeLeagueName}
      />

      {content}

      <footer>
        <button
          type="button"
          className="brand brand-btn"
          onClick={() => navigate('/')}
        >
          ⚽ LEAGUE<span className="brand-highlight">PULSE</span>
        </button>
        <p>Multi-tenant football league platform for local tournaments.</p>
        <p className="footer-note">
          Standings · Round-Robin Fixtures · Golden Boot · Team Registration
        </p>
      </footer>
    </div>
  )
}
