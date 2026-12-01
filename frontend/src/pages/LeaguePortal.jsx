import { useEffect, useState } from 'react'
import { apiRequest, formatDate, normalizeStatus } from '../api'

function eventIcon(type) {
  switch (type) {
    case 'GOAL':
      return '⚽'
    case 'PENALTY_GOAL':
      return '⚽ (P)'
    case 'OWN_GOAL':
      return '🥅 (OG)'
    case 'YELLOW_CARD':
      return '🟨'
    case 'RED_CARD':
      return '🟥'
    default:
      return '•'
  }
}

export default function LeaguePortal({
  slug,
  user,
  onNavigate,
  onLeagueLoaded,
}) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const [statusFilter, setStatusFilter] = useState('ALL')
  const [matchweekFilter, setMatchweekFilter] = useState('ALL')
  const [selectedMatch, setSelectedMatch] = useState(null)
  const [selectedTeamId, setSelectedTeamId] = useState(null)
  const [copied, setCopied] = useState(false)

  // Public Team Registration form
  const [regForm, setRegForm] = useState({
    team_name: '',
    short_name: '',
    captain_name: '',
    captain_email: '',
    captain_phone: '',
    home_ground: '',
    notes: '',
  })
  const [regPlayers, setRegPlayers] = useState([
    { name: '', jersey_number: 9, position: 'FWD' },
  ])
  const [regSending, setRegSending] = useState(false)
  const [regMessage, setRegMessage] = useState('')
  const [regError, setRegError] = useState('')

  useEffect(() => {
    let active = true
    async function load() {
      try {
        setLoading(true)
        setError('')
        const res = await apiRequest(`/api/leagues/${slug}`)
        if (!active) return
        setData(res)
        onLeagueLoaded?.(res.league?.name || '')
        if (res.teams?.length > 0) {
          setSelectedTeamId(res.teams[0].id)
        }
      } catch (err) {
        if (active) setError(err.message || 'Could not load league.')
      } finally {
        if (active) setLoading(false)
      }
    }
    load()
    return () => {
      active = false
    }
  }, [slug, onLeagueLoaded])

  if (loading) {
    return (
      <main className="portal-main">
        <div className="message-card">Loading league portal...</div>
      </main>
    )
  }

  if (error || !data) {
    return (
      <main className="portal-main">
        <div className="message-card error-message">
          <p>{error || 'League not found.'}</p>
          <button
            type="button"
            className="secondary-button compact-btn"
            onClick={() => onNavigate('/')}
          >
            ← Back to All Leagues
          </button>
        </div>
      </main>
    )
  }

  const { league, standings, matches, teams, top_scorers, discipline } = data
  const accent = league.primary_color || '#98f267'
  const canManage =
    user &&
    (user.role === 'superadmin' || user.id === league.owner_user_id)

  const matchweeks = Array.from(
    new Set(matches.map((m) => Number(m.matchweek || 1)))
  ).sort((a, b) => a - b)

  const filteredMatches = matches.filter((m) => {
    const st = normalizeStatus(m.status)
    if (statusFilter !== 'ALL' && st !== statusFilter) return false
    if (
      matchweekFilter !== 'ALL' &&
      Number(m.matchweek || 1) !== Number(matchweekFilter)
    ) {
      return false
    }
    return true
  })

  const activeTeam = teams.find((t) => t.id === selectedTeamId) || teams[0]

  function handleShare() {
    navigator.clipboard?.writeText(window.location.href)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  function updateRegPlayer(idx, field, val) {
    setRegPlayers((prev) =>
      prev.map((p, i) => (i === idx ? { ...p, [field]: val } : p))
    )
  }

  async function handleRegSubmit(e) {
    e.preventDefault()
    setRegSending(true)
    setRegMessage('')
    setRegError('')
    try {
      const cleanedPlayers = regPlayers
        .filter((p) => p.name.trim().length >= 2)
        .map((p) => ({
          name: p.name.trim(),
          jersey_number: Number(p.jersey_number) || 0,
          position: p.position || 'MID',
        }))
      const res = await apiRequest(`/api/leagues/${slug}/register-team`, {
        method: 'POST',
        body: { ...regForm, players: cleanedPlayers },
      })
      setRegMessage(res.message)
      setRegForm({
        team_name: '',
        short_name: '',
        captain_name: '',
        captain_email: '',
        captain_phone: '',
        home_ground: '',
        notes: '',
      })
      setRegPlayers([{ name: '', jersey_number: 9, position: 'FWD' }])
    } catch (err) {
      setRegError(err.message || 'Could not submit team registration.')
    } finally {
      setRegSending(false)
    }
  }

  return (
    <main className="portal-main" style={{ '--green': accent }}>
      <section className="league-banner">
        <div>
          <div className="banner-pills">
            <span className="format-pill">{league.format}</span>
            <span className="demo-tag">{league.season_name}</span>
            {league.city && <span className="demo-tag">📍 {league.city}</span>}
          </div>
          <h1>{league.name}</h1>
          <p>{league.tagline}</p>
          <div className="banner-rules">
            <span>
              Points: Win {league.points_win} · Draw {league.points_draw} ·
              Loss {league.points_loss}
            </span>
            {league.entry_fee_text && (
              <span>· Entry: {league.entry_fee_text}</span>
            )}
          </div>
        </div>

        <div className="banner-actions">
          <button
            type="button"
            className="ghost-button compact-btn"
            onClick={handleShare}
          >
            {copied ? 'Link Copied!' : 'Share League URL'}
          </button>
          {league.registration_open && (
            <a className="secondary-button compact-btn" href="#register-team">
              Register Team
            </a>
          )}
          {canManage && (
            <button
              type="button"
              className="primary-button compact-btn"
              onClick={() => onNavigate(`/admin?league=${league.slug}`)}
            >
              Manage League →
            </button>
          )}
        </div>
      </section>

      <section className="section" id="league-standings">
        <div className="section-heading">
          <div>
            <span className="eyebrow">THE RACE FOR THE TITLE</span>
            <h2>League Standings</h2>
          </div>
          <span className="demo-tag">{standings.length} TEAMS</span>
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
                <th>CS</th>
                <th>PTS</th>
                <th>FORM</th>
              </tr>
            </thead>
            <tbody>
              {standings.map((team) => (
                <tr
                  key={team.team_id}
                  className={`zone-${team.zone || 'mid'}`}
                >
                  <td className="position">{team.position}</td>
                  <td className="team-name">
                    <span className="team-cell">
                      <span
                        className="team-dot"
                        style={{ background: team.badge_color }}
                      />
                      <span>{team.team_name}</span>
                      <span className="short-code">{team.short_name}</span>
                    </span>
                  </td>
                  <td>{team.played}</td>
                  <td>{team.wins}</td>
                  <td>{team.draws}</td>
                  <td>{team.losses}</td>
                  <td>{team.goals_for}</td>
                  <td>{team.goals_against}</td>
                  <td>
                    {team.goal_difference > 0 ? '+' : ''}
                    {team.goal_difference}
                  </td>
                  <td>{team.clean_sheets}</td>
                  <td className="points">{team.points}</td>
                  <td>
                    <div className="form-pills">
                      {(team.form || []).length === 0 ? (
                        <span className="muted">—</span>
                      ) : (
                        team.form.map((res, i) => (
                          <span
                            key={i}
                            className={`form-badge form-${res.toLowerCase()}`}
                          >
                            {res}
                          </span>
                        ))
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {standings.length === 0 && (
                <tr>
                  <td colSpan="12" className="no-data">
                    No teams in this league yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="zone-legend">
          {league.promotion_spots > 0 && (
            <span>
              <i className="legend-dot promo" /> Top {league.promotion_spots}{' '}
              Promotion / Playoffs
            </span>
          )}
          {league.relegation_spots > 0 && (
            <span>
              <i className="legend-dot releg" /> Bottom{' '}
              {league.relegation_spots} Relegation Zone
            </span>
          )}
          <span className="muted">
            PL: Played · CS: Clean Sheets · GD: Goal Difference · PTS: Points
          </span>
        </div>
      </section>

      <section className="section" id="league-fixtures">
        <div className="section-heading">
          <div>
            <span className="eyebrow">MATCH CENTRE</span>
            <h2>Fixtures &amp; Results</h2>
          </div>

          <div className="filter-bar">
            {['ALL', 'LIVE', 'UPCOMING', 'FULL TIME'].map((st) => (
              <button
                key={st}
                type="button"
                className={`filter-pill ${statusFilter === st ? 'active' : ''}`}
                onClick={() => setStatusFilter(st)}
              >
                {st}
              </button>
            ))}
            <select
              className="filter-select"
              value={matchweekFilter}
              onChange={(e) => setMatchweekFilter(e.target.value)}
            >
              <option value="ALL">All Matchweeks</option>
              {matchweeks.map((mw) => (
                <option key={mw} value={mw}>
                  Matchweek {mw}
                </option>
              ))}
            </select>
          </div>
        </div>

        {filteredMatches.length === 0 ? (
          <div className="message-card">
            No matches match the selected filter.
          </div>
        ) : (
          <div className="match-grid">
            {filteredMatches.map((match) => {
              const st = normalizeStatus(match.status)
              const hasScore =
                match.home_score !== null &&
                match.home_score !== undefined &&
                match.away_score !== null &&
                match.away_score !== undefined
              return (
                <article
                  className="match-card match-clickable"
                  key={match.id}
                  onClick={() => setSelectedMatch(match)}
                >
                  <div className="match-card-top">
                    <span
                      className={`match-status ${
                        st === 'LIVE'
                          ? 'status-live'
                          : st === 'FULL TIME'
                            ? 'status-finished'
                            : ''
                      }`}
                    >
                      {st === 'LIVE' && <span className="live-dot" />}
                      {st} · MW {match.matchweek || 1}
                    </span>
                    <span className="match-date">
                      {formatDate(match.match_date)}
                    </span>
                  </div>

                  <div className="match-teams">
                    <div className="match-team">
                      <span className="team-ball">⚽</span>
                      <span>{match.home_team}</span>
                    </div>
                    <strong className="match-score">
                      {hasScore
                        ? `${match.home_score} - ${match.away_score}`
                        : '— : —'}
                    </strong>
                    <div className="match-team">
                      <span className="team-ball">⚽</span>
                      <span>{match.away_team}</span>
                    </div>
                  </div>

                  <div className="match-card-foot">
                    <span>{match.venue || 'Venue TBA'}</span>
                    <span className="view-events-hint">
                      {match.events?.length
                        ? `${match.events.length} match events →`
                        : 'View details →'}
                    </span>
                  </div>
                </article>
              )
            })}
          </div>
        )}
      </section>

      <section className="section" id="league-teams">
        <div className="section-heading">
          <div>
            <span className="eyebrow">CLUBS &amp; SQUADS</span>
            <h2>Teams &amp; Rosters</h2>
          </div>
          <span className="demo-tag">{teams.length} CLUBS</span>
        </div>

        <div className="teams-split">
          <div className="team-selector-list">
            {teams.map((t) => (
              <button
                key={t.id}
                type="button"
                className={`team-select-card ${activeTeam?.id === t.id ? 'active' : ''}`}
                onClick={() => setSelectedTeamId(t.id)}
              >
                <span
                  className="team-dot lg"
                  style={{ background: t.badge_color }}
                />
                <div className="team-select-meta">
                  <strong>{t.name}</strong>
                  <span>
                    {t.coach_name || 'Coach TBA'} ·{' '}
                    {t.home_ground || 'Ground TBA'}
                  </span>
                </div>
                {t.record && (
                  <span className="demo-tag">{t.record.points} PTS</span>
                )}
              </button>
            ))}
          </div>

          {activeTeam && (
            <div className="roster-panel">
              <div className="roster-header">
                <div>
                  <span className="eyebrow">{activeTeam.short_name}</span>
                  <h3>{activeTeam.name}</h3>
                  <p className="muted">
                    {activeTeam.coach_name || 'Coach TBA'} ·{' '}
                    {activeTeam.home_ground || 'Home ground TBA'}
                  </p>
                </div>
                {activeTeam.record && (
                  <div className="mini-record">
                    <span>W {activeTeam.record.wins}</span>
                    <span>D {activeTeam.record.draws}</span>
                    <span>L {activeTeam.record.losses}</span>
                  </div>
                )}
              </div>

              <div className="table-container">
                <table>
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>PLAYER</th>
                      <th>POS</th>
                      <th>G</th>
                      <th>A</th>
                      <th>YC</th>
                      <th>RC</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(activeTeam.roster || []).map((p) => (
                      <tr key={p.player_id || p.id}>
                        <td className="position">{p.jersey_number}</td>
                        <td className="team-name">
                          {p.player_name || p.name}
                        </td>
                        <td>
                          <span className="pos-badge">{p.position}</span>
                        </td>
                        <td className="points">{p.goals ?? 0}</td>
                        <td>{p.assists ?? 0}</td>
                        <td>{p.yellow_cards ?? 0}</td>
                        <td>{p.red_cards ?? 0}</td>
                      </tr>
                    ))}
                    {(activeTeam.roster || []).length === 0 && (
                      <tr>
                        <td colSpan="7" className="no-data">
                          No players added to this squad yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </section>

      <section className="section" id="league-scorers">
        <div className="section-heading">
          <div>
            <span className="eyebrow">THE GOLDEN BOOT &amp; FAIR PLAY</span>
            <h2>Player Leaderboards</h2>
          </div>
          <span className="demo-tag">PLAYER STATS</span>
        </div>

        <div className="stats-split">
          <div className="table-container">
            <div className="table-title-bar">
              <strong>🏆 Top Scorers &amp; Assists</strong>
            </div>
            <table>
              <thead>
                <tr>
                  <th>#</th>
                  <th>PLAYER</th>
                  <th>TEAM</th>
                  <th>G</th>
                  <th>PEN</th>
                  <th>A</th>
                </tr>
              </thead>
              <tbody>
                {top_scorers.map((p, idx) => (
                  <tr key={p.player_id}>
                    <td className="position">{idx + 1}</td>
                    <td className="team-name">{p.player_name}</td>
                    <td>{p.team_short_name || p.team_name}</td>
                    <td className="points">{p.goals}</td>
                    <td>{p.penalty_goals}</td>
                    <td>{p.assists}</td>
                  </tr>
                ))}
                {top_scorers.length === 0 && (
                  <tr>
                    <td colSpan="6" className="no-data">
                      No goals recorded yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="table-container">
            <div className="table-title-bar">
              <strong>🟨 Discipline &amp; Cards</strong>
            </div>
            <table>
              <thead>
                <tr>
                  <th>PLAYER</th>
                  <th>TEAM</th>
                  <th>YC</th>
                  <th>RC</th>
                </tr>
              </thead>
              <tbody>
                {discipline.map((p) => (
                  <tr key={p.player_id}>
                    <td className="team-name">{p.player_name}</td>
                    <td>{p.team_short_name || p.team_name}</td>
                    <td>{p.yellow_cards}</td>
                    <td>{p.red_cards}</td>
                  </tr>
                ))}
                {discipline.length === 0 && (
                  <tr>
                    <td colSpan="4" className="no-data">
                      Clean sheet on discipline — no cards issued yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {league.registration_open && (
        <section className="section" id="register-team">
          <div className="section-heading">
            <div>
              <span className="eyebrow">JOIN THE LEAGUE</span>
              <h2>Register Your Team</h2>
            </div>
            <span className="demo-tag">OPEN FOR ENTRIES</span>
          </div>

          <form className="panel-form" onSubmit={handleRegSubmit}>
            <div className="form-grid-3">
              <label>
                <span>Team Name *</span>
                <input
                  required
                  value={regForm.team_name}
                  onChange={(e) =>
                    setRegForm({ ...regForm, team_name: e.target.value })
                  }
                  placeholder="e.g. Worli Sea Hawks"
                />
              </label>
              <label>
                <span>Short Code (3 letters)</span>
                <input
                  maxLength={5}
                  value={regForm.short_name}
                  onChange={(e) =>
                    setRegForm({ ...regForm, short_name: e.target.value })
                  }
                  placeholder="WSH"
                />
              </label>
              <label>
                <span>Home Ground</span>
                <input
                  value={regForm.home_ground}
                  onChange={(e) =>
                    setRegForm({ ...regForm, home_ground: e.target.value })
                  }
                  placeholder="Preferred turf/stadium"
                />
              </label>
              <label>
                <span>Captain / Manager Name *</span>
                <input
                  required
                  value={regForm.captain_name}
                  onChange={(e) =>
                    setRegForm({ ...regForm, captain_name: e.target.value })
                  }
                  placeholder="Full name"
                />
              </label>
              <label>
                <span>Captain Email *</span>
                <input
                  type="email"
                  required
                  value={regForm.captain_email}
                  onChange={(e) =>
                    setRegForm({ ...regForm, captain_email: e.target.value })
                  }
                  placeholder="captain@club.in"
                />
              </label>
              <label>
                <span>Phone / WhatsApp</span>
                <input
                  value={regForm.captain_phone}
                  onChange={(e) =>
                    setRegForm({ ...regForm, captain_phone: e.target.value })
                  }
                  placeholder="+91 98..."
                />
              </label>
            </div>

            <div className="squad-builder">
              <div className="squad-builder-head">
                <strong>Initial Squad Players</strong>
                <button
                  type="button"
                  className="ghost-button compact-btn"
                  onClick={() =>
                    setRegPlayers([
                      ...regPlayers,
                      { name: '', jersey_number: 10, position: 'MID' },
                    ])
                  }
                >
                  + Add Player
                </button>
              </div>
              {regPlayers.map((pl, idx) => (
                <div className="squad-row" key={idx}>
                  <input
                    placeholder="Player name"
                    value={pl.name}
                    onChange={(e) =>
                      updateRegPlayer(idx, 'name', e.target.value)
                    }
                  />
                  <input
                    type="number"
                    min={0}
                    max={99}
                    placeholder="#"
                    value={pl.jersey_number}
                    onChange={(e) =>
                      updateRegPlayer(idx, 'jersey_number', e.target.value)
                    }
                  />
                  <select
                    value={pl.position}
                    onChange={(e) =>
                      updateRegPlayer(idx, 'position', e.target.value)
                    }
                  >
                    <option value="GK">GK</option>
                    <option value="DEF">DEF</option>
                    <option value="MID">MID</option>
                    <option value="FWD">FWD</option>
                  </select>
                  {regPlayers.length > 1 && (
                    <button
                      type="button"
                      className="danger-ghost compact-btn"
                      onClick={() =>
                        setRegPlayers(regPlayers.filter((_, i) => i !== idx))
                      }
                    >
                      ✕
                    </button>
                  )}
                </div>
              ))}
            </div>

            <label>
              <span>Notes for Organizer</span>
              <textarea
                rows={2}
                value={regForm.notes}
                onChange={(e) =>
                  setRegForm({ ...regForm, notes: e.target.value })
                }
                placeholder="Kit color, preferred kickoff slots..."
              />
            </label>

            {regMessage && <div className="alert-success">{regMessage}</div>}
            {regError && <div className="alert-error">{regError}</div>}

            <button
              type="submit"
              className="primary-button"
              disabled={regSending}
            >
              {regSending ? 'Submitting...' : 'Submit Team Registration'}
            </button>
          </form>
        </section>
      )}

      {selectedMatch && (
        <div
          className="modal-backdrop"
          onClick={() => setSelectedMatch(null)}
        >
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-top">
              <span className="demo-tag">
                MATCHWEEK {selectedMatch.matchweek || 1} ·{' '}
                {normalizeStatus(selectedMatch.status)}
              </span>
              <button
                type="button"
                className="ghost-button compact-btn"
                onClick={() => setSelectedMatch(null)}
              >
                Close ✕
              </button>
            </div>

            <div className="modal-scoreboard">
              <div>
                <strong>{selectedMatch.home_team}</strong>
              </div>
              <div className="modal-score">
                {selectedMatch.home_score !== null &&
                selectedMatch.away_score !== null
                  ? `${selectedMatch.home_score} - ${selectedMatch.away_score}`
                  : '— : —'}
              </div>
              <div>
                <strong>{selectedMatch.away_team}</strong>
              </div>
            </div>

            <div className="modal-meta">
              <span>📅 {formatDate(selectedMatch.match_date)}</span>
              <span>🏟 {selectedMatch.venue || 'Venue TBA'}</span>
              {selectedMatch.referee && (
                <span>🏁 {selectedMatch.referee}</span>
              )}
            </div>

            <div className="timeline-box">
              <h4>Match Events Timeline</h4>
              {(selectedMatch.events || []).length === 0 ? (
                <p className="muted">
                  No goals or cards logged for this match yet.
                </p>
              ) : (
                <ul className="timeline-list">
                  {selectedMatch.events.map((ev) => (
                    <li key={ev.id}>
                      <span className="ev-min">{ev.minute}&apos;</span>
                      <span className="ev-icon">
                        {eventIcon(ev.event_type)}
                      </span>
                      <span className="ev-text">
                        <strong>{ev.player_name || 'Team Event'}</strong>
                        {ev.assist_player_name && (
                          <span className="muted">
                            {' '}
                            (Assist: {ev.assist_player_name})
                          </span>
                        )}
                      </span>
                      <span className="ev-team">{ev.team_short_name}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </main>
  )
}
