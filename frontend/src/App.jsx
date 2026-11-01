import './App.css'

const teams = [
  { name: 'Mumbai FC', played: 3, won: 2, drawn: 1, lost: 0, gf: 7, ga: 2, pts: 7 },
  { name: 'Nerul United', played: 3, won: 2, drawn: 0, lost: 1, gf: 5, ga: 3, pts: 6 },
  { name: 'Navi Mumbai FC', played: 3, won: 1, drawn: 1, lost: 1, gf: 4, ga: 4, pts: 4 },
  { name: 'Thane City', played: 3, won: 0, drawn: 0, lost: 3, gf: 1, ga: 8, pts: 0 },
]

const matches = [
  { home: 'Mumbai FC', away: 'Nerul United', score: '2 - 1', status: 'FULL TIME' },
  { home: 'Navi Mumbai FC', away: 'Thane City', score: '1 - 1', status: 'FULL TIME' },
  { home: 'Nerul United', away: 'Thane City', score: '— : —', status: 'UPCOMING' },
]

function App() {
  return (
    <div className="app">
      <header className="navbar">
        <a className="brand" href="#home">
          <span className="brand-icon">⚽</span>
          <span>LEAGUE<span className="brand-highlight">PULSE</span></span>
        </a>

        <nav>
          <a href="#home">Home</a>
          <a href="#standings">Standings</a>
          <a href="#fixtures">Fixtures & Results</a>
          <a href="#scorers">Top Scorers</a>
        </nav>

        <button className="admin-button" onClick={() => alert('Admin login will be added in a later step.')}>
          Admin Login ↗
        </button>
      </header>

      <main>
        <section className="hero" id="home">
          <div className="hero-content">
            <span className="eyebrow">YOUR LEAGUE. YOUR GAME.</span>
            <h1>Every match.<br />Every goal.<br /><span>Every moment.</span></h1>
            <p>Follow the action, track every goal and see who's on top of the table.</p>
            <a className="primary-button" href="#standings">Explore the League ↓</a>
          </div>

          <div className="hero-card">
            <div className="hero-ball">⚽</div>
            <span className="hero-card-label">THE BEAUTIFUL GAME</span>
            <h2>90 minutes.<br />One winner.</h2>
            <p>Every point counts.</p>
          </div>
        </section>

        <section className="section" id="fixtures">
          <div className="section-heading">
            <div>
              <span className="eyebrow">MATCH CENTRE</span>
              <h2>Fixtures & Results</h2>
            </div>
            <span className="demo-tag">SAMPLE DATA</span>
          </div>

          <div className="match-grid">
            {matches.map((match, index) => (
              <article className="match-card" key={index}>
                <span className="match-status">{match.status}</span>
                <div className="match-teams">
                  <div className="match-team">
                    <span className="team-ball">⚽</span>
                    <span>{match.home}</span>
                  </div>
                  <strong className="match-score">{match.score}</strong>
                  <div className="match-team">
                    <span className="team-ball">⚽</span>
                    <span>{match.away}</span>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </section>

        <section className="section" id="standings">
          <div className="section-heading">
            <div>
              <span className="eyebrow">THE RACE FOR THE TOP</span>
              <h2>League Standings</h2>
            </div>
            <span className="demo-tag">SAMPLE DATA</span>
          </div>

          <div className="table-container">
            <table>
              <thead>
                <tr>
                  <th>#</th>
                  <th>TEAM</th>
                  <th>PL</th>
                  <th>W</th>
                  <th>D</th>
                  <th>L</th>
                  <th>GF</th>
                  <th>GA</th>
                  <th>GD</th>
                  <th>PTS</th>
                </tr>
              </thead>
              <tbody>
                {teams
                  .slice()
                  .sort((a, b) =>
                    b.pts - a.pts ||
                    (b.gf - b.ga) - (a.gf - a.ga) ||
                    b.gf - a.gf
                  )
                  .map((team, index) => (
                    <tr key={team.name}>
                      <td className="position">{index + 1}</td>
                      <td className="team-name">{team.name}</td>
                      <td>{team.played}</td>
                      <td>{team.won}</td>
                      <td>{team.drawn}</td>
                      <td>{team.lost}</td>
                      <td>{team.gf}</td>
                      <td>{team.ga}</td>
                      <td>{team.gf - team.ga > 0 ? '+' : ''}{team.gf - team.ga}</td>
                      <td className="points">{team.pts}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
          <p className="table-note">PL: Played · GF: Goals For · GA: Goals Against · GD: Goal Difference · PTS: Points</p>
        </section>

        <section className="section scorers" id="scorers">
          <div>
            <span className="eyebrow">THE GOLDEN BOOT</span>
            <h2>Goals make history.</h2>
            <p>Player profiles and the top-scorer leaderboard will be added next.</p>
          </div>
          <div className="scorer-icon">🏆</div>
        </section>
      </main>

      <footer>
        <a className="brand" href="#home">⚽ LEAGUE<span className="brand-highlight">PULSE</span></a>
        <p>Built for the love of football.</p>
        <p className="footer-note">Demo website · Sample results only</p>
      </footer>
    </div>
  )
}

export default App