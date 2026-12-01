export default function Navbar({
  route,
  user,
  onNavigate,
  onLogout,
  leagueName,
}) {
  const isLeagueView = route.startsWith('/league/')
  const isAdminView = route.startsWith('/admin')

  return (
    <header className="navbar">
      <button
        type="button"
        className="brand brand-btn"
        onClick={() => onNavigate('/')}
        aria-label="LeaguePulse home"
      >
        <span className="brand-icon">⚽</span>
        <span>
          LEAGUE<span className="brand-highlight">PULSE</span>
        </span>
        {isLeagueView && leagueName && (
          <span className="brand-divider">· {leagueName}</span>
        )}
      </button>

      <nav className="nav-links">
        {isLeagueView ? (
          <>
            <button type="button" onClick={() => onNavigate('/')}>
              All Leagues
            </button>
            <a href="#league-standings">Standings</a>
            <a href="#league-fixtures">Fixtures</a>
            <a href="#league-teams">Teams</a>
            <a href="#league-scorers">Top Scorers</a>
          </>
        ) : isAdminView ? (
          <>
            <button type="button" onClick={() => onNavigate('/')}>
              Platform Home
            </button>
            <button type="button" onClick={() => onNavigate('/admin')}>
              Admin Console
            </button>
          </>
        ) : (
          <>
            <a href="#leagues">Live Leagues</a>
            <a href="#features">Features</a>
            <a href="#pricing">Pricing</a>
            <a href="#contact">Launch / Contact</a>
          </>
        )}
      </nav>

      <div className="nav-actions">
        {user ? (
          <>
            <button
              type="button"
              className="secondary-button"
              onClick={() => onNavigate('/admin')}
            >
              Admin Console
            </button>
            <button
              type="button"
              className="ghost-button"
              onClick={onLogout}
            >
              Log out
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className="ghost-button"
              onClick={() => onNavigate('/auth')}
            >
              Organizer Login
            </button>
            <button
              type="button"
              className="admin-button"
              onClick={() => onNavigate('/auth?mode=register')}
            >
              Launch League
            </button>
          </>
        )}
      </div>
    </header>
  )
}
