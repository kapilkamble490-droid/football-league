import { useCallback, useEffect, useState } from 'react'
import {
  apiRequest,
  formatDate,
  normalizeStatus,
  toLocalDateTimeInput,
} from '../api'

export default function AdminDashboard({
  user,
  initialLeagueSlug,
  onNavigate,
  onLeaguesChanged,
}) {
  const [leagues, setLeagues] = useState([])
  const [activeSlug, setActiveSlug] = useState(initialLeagueSlug || '')
  const [portal, setPortal] = useState(null)
  const [registrations, setRegistrations] = useState([])
  const [inquiries, setInquiries] = useState([])
  const [tab, setTab] = useState('matches')
  const [loading, setLoading] = useState(true)
  const [toast, setToast] = useState({ type: '', text: '' })

  // New League modal
  const [showNewLeague, setShowNewLeague] = useState(false)
  const [newLeague, setNewLeague] = useState({
    name: '',
    city: '',
    format: '11v11',
    season_name: 'Season 2026',
    primary_color: '#98f267',
  })

  // Match Console state
  const [selectedMatchId, setSelectedMatchId] = useState(null)
  const [matchEdit, setMatchEdit] = useState({
    status: 'SCHEDULED',
    home_score: '',
    away_score: '',
    match_date: '',
    venue: '',
    referee: '',
  })
  const [eventForm, setEventForm] = useState({
    team_id: '',
    player_id: '',
    assist_player_id: '',
    event_type: 'GOAL',
    minute: 15,
    sync_score: true,
  })

  // Scheduler & Manual Match state
  const [genForm, setGenForm] = useState({
    double_round_robin: false,
    start_date: '',
    days_between_rounds: 7,
    default_venue: '',
    clear_existing_scheduled: true,
  })
  const [manualMatch, setManualMatch] = useState({
    home_team_id: '',
    away_team_id: '',
    matchweek: 1,
    match_date: '',
    venue: '',
    referee: '',
  })

  // Teams & Squads state
  const [teamForm, setTeamForm] = useState({
    name: '',
    short_name: '',
    badge_color: '#98f267',
    coach_name: '',
    home_ground: '',
    contact_email: '',
  })
  const [selectedTeamId, setSelectedTeamId] = useState(null)
  const [playerForm, setPlayerForm] = useState({
    name: '',
    jersey_number: 10,
    position: 'MID',
  })

  // League settings state
  const [settingsForm, setSettingsForm] = useState(null)

  const notify = useCallback((type, text) => {
    setToast({ type, text })
    setTimeout(() => {
      setToast((prev) => (prev.text === text ? { type: '', text: '' } : prev))
    }, 3500)
  }, [])

  const syncMatchSelection = useCallback((m) => {
    setSelectedMatchId(m.id)
    setMatchEdit({
      status: m.status || 'SCHEDULED',
      home_score: m.home_score ?? '',
      away_score: m.away_score ?? '',
      match_date: toLocalDateTimeInput(m.match_date),
      venue: m.venue || '',
      referee: m.referee || '',
    })
    setEventForm((prev) => ({
      ...prev,
      team_id: String(m.home_team_id),
      player_id: '',
      assist_player_id: '',
    }))
  }, [])

  const loadAdminLeagues = useCallback(
    async (preferredSlug) => {
      const res = await apiRequest('/api/admin/leagues')
      const list = res.leagues || []
      setLeagues(list)
      onLeaguesChanged?.(list)
      if (list.length > 0) {
        const target =
          list.find((l) => l.slug === preferredSlug)?.slug || list[0].slug
        setActiveSlug(target)
        return target
      }
      return ''
    },
    [onLeaguesChanged]
  )

  const loadLeagueBundle = useCallback(
    async (slugToLoad, preferredMatchId = null) => {
      if (!slugToLoad) return
      const [bundle, regs] = await Promise.all([
        apiRequest(`/api/leagues/${slugToLoad}`),
        apiRequest(`/api/admin/leagues/${slugToLoad}/registrations`),
      ])
      setPortal(bundle)
      setRegistrations(regs.registrations || [])
      setSettingsForm({
        name: bundle.league.name,
        tagline: bundle.league.tagline,
        season_name: bundle.league.season_name,
        city: bundle.league.city,
        format: bundle.league.format,
        primary_color: bundle.league.primary_color,
        points_win: bundle.league.points_win,
        points_draw: bundle.league.points_draw,
        points_loss: bundle.league.points_loss,
        promotion_spots: bundle.league.promotion_spots,
        relegation_spots: bundle.league.relegation_spots,
        registration_open: Boolean(bundle.league.registration_open),
        entry_fee_text: bundle.league.entry_fee_text,
      })

      const teams = bundle.teams || []
      if (teams.length > 0) {
        setSelectedTeamId((prev) =>
          teams.some((t) => t.id === prev) ? prev : teams[0].id
        )
        setManualMatch((prev) => ({
          ...prev,
          home_team_id: prev.home_team_id || String(teams[0].id),
          away_team_id:
            prev.away_team_id || String((teams[1] || teams[0]).id),
        }))
      }

      const matches = bundle.matches || []
      if (matches.length > 0) {
        setSelectedMatchId((prevId) => {
          const targetId = preferredMatchId ?? prevId
          const matchObj =
            matches.find((m) => m.id === targetId) || matches[0]
          syncMatchSelection(matchObj)
          return matchObj.id
        })
      } else {
        setSelectedMatchId(null)
      }
    },
    [syncMatchSelection]
  )

  useEffect(() => {
    let active = true
    async function init() {
      try {
        setLoading(true)
        const slug = await loadAdminLeagues(initialLeagueSlug)
        if (active && slug) {
          await loadLeagueBundle(slug)
        }
        if (active && user?.role === 'superadmin') {
          const inq = await apiRequest('/api/admin/inquiries')
          if (active) setInquiries(inq.inquiries || [])
        }
      } catch (err) {
        if (active) notify('error', err.message || 'Failed to load dashboard.')
      } finally {
        if (active) setLoading(false)
      }
    }
    init()
    return () => {
      active = false
    }
  }, [
    user?.id,
    user?.role,
    initialLeagueSlug,
    loadAdminLeagues,
    loadLeagueBundle,
    notify,
  ])

  async function handleSwitchLeague(slug) {
    setActiveSlug(slug)
    setSelectedMatchId(null)
    setSelectedTeamId(null)
    try {
      await loadLeagueBundle(slug)
    } catch (err) {
      notify('error', err.message)
    }
  }

  async function handleCreateLeague(e) {
    e.preventDefault()
    try {
      const res = await apiRequest('/api/admin/leagues', {
        method: 'POST',
        body: newLeague,
      })
      setShowNewLeague(false)
      setNewLeague({
        name: '',
        city: '',
        format: '11v11',
        season_name: 'Season 2026',
        primary_color: '#98f267',
      })
      const createdSlug = res.league.slug
      await loadAdminLeagues(createdSlug)
      await loadLeagueBundle(createdSlug)
      notify('success', `Created league "${res.league.name}"!`)
    } catch (err) {
      notify('error', err.message)
    }
  }

  async function handleSaveMatch(e) {
    e.preventDefault()
    if (!selectedMatchId) return
    try {
      await apiRequest(
        `/api/admin/leagues/${activeSlug}/matches/${selectedMatchId}`,
        {
          method: 'PATCH',
          body: {
            status: matchEdit.status,
            home_score:
              matchEdit.home_score === '' ? null : Number(matchEdit.home_score),
            away_score:
              matchEdit.away_score === '' ? null : Number(matchEdit.away_score),
            match_date: matchEdit.match_date
              ? new Date(matchEdit.match_date).toISOString()
              : null,
            venue: matchEdit.venue,
            referee: matchEdit.referee,
          },
        }
      )
      await loadLeagueBundle(activeSlug)
      notify('success', 'Match updated & standings recalculated!')
    } catch (err) {
      notify('error', err.message)
    }
  }

  async function handleAddEvent(e) {
    e.preventDefault()
    if (!selectedMatchId) return
    try {
      await apiRequest(
        `/api/admin/leagues/${activeSlug}/matches/${selectedMatchId}/events`,
        {
          method: 'POST',
          body: {
            team_id: Number(eventForm.team_id),
            player_id: eventForm.player_id ? Number(eventForm.player_id) : null,
            assist_player_id: eventForm.assist_player_id
              ? Number(eventForm.assist_player_id)
              : null,
            event_type: eventForm.event_type,
            minute: Number(eventForm.minute) || 1,
            sync_score: eventForm.sync_score,
          },
        }
      )
      await loadLeagueBundle(activeSlug)
      notify('success', 'Match event logged!')
    } catch (err) {
      notify('error', err.message)
    }
  }

  async function handleDeleteEvent(eventId) {
    try {
      await apiRequest(
        `/api/admin/leagues/${activeSlug}/matches/${selectedMatchId}/events/${eventId}`,
        { method: 'DELETE' }
      )
      await loadLeagueBundle(activeSlug)
      notify('success', 'Event removed.')
    } catch (err) {
      notify('error', err.message)
    }
  }

  async function handleGenerateFixtures(e) {
    e.preventDefault()
    try {
      const res = await apiRequest(
        `/api/admin/leagues/${activeSlug}/generate-fixtures`,
        {
          method: 'POST',
          body: {
            ...genForm,
            days_between_rounds: Number(genForm.days_between_rounds) || 7,
            start_date: genForm.start_date || null,
          },
        }
      )
      await loadLeagueBundle(activeSlug)
      notify('success', `Generated ${res.generated_count} fixtures!`)
    } catch (err) {
      notify('error', err.message)
    }
  }

  async function handleCreateManualMatch(e) {
    e.preventDefault()
    try {
      await apiRequest(`/api/admin/leagues/${activeSlug}/matches`, {
        method: 'POST',
        body: {
          home_team_id: Number(manualMatch.home_team_id),
          away_team_id: Number(manualMatch.away_team_id),
          matchweek: Number(manualMatch.matchweek) || 1,
          match_date: manualMatch.match_date
            ? new Date(manualMatch.match_date).toISOString()
            : null,
          venue: manualMatch.venue,
          referee: manualMatch.referee,
        },
      })
      await loadLeagueBundle(activeSlug)
      notify('success', 'Match added to schedule!')
    } catch (err) {
      notify('error', err.message)
    }
  }

  async function handleDeleteMatch(matchId) {
    try {
      await apiRequest(
        `/api/admin/leagues/${activeSlug}/matches/${matchId}`,
        { method: 'DELETE' }
      )
      await loadLeagueBundle(activeSlug)
      notify('success', 'Match deleted.')
    } catch (err) {
      notify('error', err.message)
    }
  }

  async function handleCreateTeam(e) {
    e.preventDefault()
    try {
      await apiRequest(`/api/admin/leagues/${activeSlug}/teams`, {
        method: 'POST',
        body: teamForm,
      })
      setTeamForm({
        name: '',
        short_name: '',
        badge_color: '#98f267',
        coach_name: '',
        home_ground: '',
        contact_email: '',
      })
      await loadLeagueBundle(activeSlug)
      notify('success', 'Team added to league!')
    } catch (err) {
      notify('error', err.message)
    }
  }

  async function handleDeleteTeam(teamId) {
    try {
      await apiRequest(`/api/admin/leagues/${activeSlug}/teams/${teamId}`, {
        method: 'DELETE',
      })
      await loadLeagueBundle(activeSlug)
      notify('success', 'Team removed.')
    } catch (err) {
      notify('error', err.message)
    }
  }

  async function handleAddPlayer(e) {
    e.preventDefault()
    if (!selectedTeamId) return
    try {
      await apiRequest(
        `/api/admin/leagues/${activeSlug}/teams/${selectedTeamId}/players`,
        {
          method: 'POST',
          body: {
            name: playerForm.name,
            jersey_number: Number(playerForm.jersey_number) || 0,
            position: playerForm.position,
          },
        }
      )
      setPlayerForm({ name: '', jersey_number: 10, position: 'MID' })
      await loadLeagueBundle(activeSlug)
      notify('success', 'Player added to squad!')
    } catch (err) {
      notify('error', err.message)
    }
  }

  async function handleDeletePlayer(playerId) {
    try {
      await apiRequest(
        `/api/admin/leagues/${activeSlug}/players/${playerId}`,
        { method: 'DELETE' }
      )
      await loadLeagueBundle(activeSlug)
      notify('success', 'Player removed.')
    } catch (err) {
      notify('error', err.message)
    }
  }

  async function handleRegDecision(regId, decision) {
    try {
      await apiRequest(
        `/api/admin/leagues/${activeSlug}/registrations/${regId}/decision`,
        { method: 'POST', body: { decision } }
      )
      await loadLeagueBundle(activeSlug)
      notify(
        'success',
        decision === 'approved'
          ? 'Team approved and added to the league!'
          : 'Registration rejected.'
      )
    } catch (err) {
      notify('error', err.message)
    }
  }

  async function handleSaveSettings(e) {
    e.preventDefault()
    try {
      await apiRequest(`/api/admin/leagues/${activeSlug}`, {
        method: 'PATCH',
        body: {
          ...settingsForm,
          points_win: Number(settingsForm.points_win),
          points_draw: Number(settingsForm.points_draw),
          points_loss: Number(settingsForm.points_loss),
          promotion_spots: Number(settingsForm.promotion_spots),
          relegation_spots: Number(settingsForm.relegation_spots),
        },
      })
      await loadAdminLeagues(activeSlug)
      await loadLeagueBundle(activeSlug)
      notify('success', 'League settings saved!')
    } catch (err) {
      notify('error', err.message)
    }
  }

  async function handleInquiryStatus(inqId, status) {
    try {
      await apiRequest(`/api/admin/inquiries/${inqId}`, {
        method: 'PATCH',
        body: { status },
      })
      setInquiries((prev) =>
        prev.map((q) => (q.id === inqId ? { ...q, status } : q))
      )
      notify('success', 'Inquiry status updated.')
    } catch (err) {
      notify('error', err.message)
    }
  }

  if (loading) {
    return (
      <main className="admin-main">
        <div className="message-card">Loading organizer console...</div>
      </main>
    )
  }

  const teams = portal?.teams || []
  const matches = portal?.matches || []
  const selectedMatch = matches.find((m) => m.id === selectedMatchId) || null
  const activeTeam = teams.find((t) => t.id === selectedTeamId) || teams[0]
  const pendingRegsCount = registrations.filter(
    (r) => r.status === 'pending'
  ).length

  const eventTeamObj = teams.find(
    (t) => String(t.id) === String(eventForm.team_id)
  )
  const eventTeamPlayers = eventTeamObj?.roster || []

  return (
    <main className="admin-main">
      {toast.text && (
        <div
          className={`toast-banner ${
            toast.type === 'error' ? 'toast-error' : 'toast-success'
          }`}
        >
          {toast.text}
        </div>
      )}

      <div className="admin-header">
        <div>
          <span className="eyebrow">LEAGUE ORGANIZER CONSOLE</span>
          <h1>{portal?.league?.name || 'Your Leagues'}</h1>
        </div>

        <div className="admin-controls">
          {leagues.length > 0 && (
            <select
              className="filter-select"
              value={activeSlug}
              onChange={(e) => handleSwitchLeague(e.target.value)}
            >
              {leagues.map((l) => (
                <option key={l.id} value={l.slug}>
                  {l.name} ({l.season_name})
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            className="secondary-button compact-btn"
            onClick={() => setShowNewLeague(true)}
          >
            + New League
          </button>
          {activeSlug && (
            <button
              type="button"
              className="primary-button compact-btn"
              onClick={() => onNavigate(`/league/${activeSlug}`)}
            >
              Public League Site ↗
            </button>
          )}
        </div>
      </div>

      {leagues.length === 0 ? (
        <div className="message-card">
          <p>You haven&apos;t created a league yet.</p>
          <button
            type="button"
            className="primary-button compact-btn"
            onClick={() => setShowNewLeague(true)}
          >
            Create Your First League
          </button>
        </div>
      ) : (
        <>
          <div className="admin-tabs">
            <button
              type="button"
              className={tab === 'matches' ? 'active' : ''}
              onClick={() => setTab('matches')}
            >
              Match Day Console ({matches.length})
            </button>
            <button
              type="button"
              className={tab === 'scheduler' ? 'active' : ''}
              onClick={() => setTab('scheduler')}
            >
              Fixtures &amp; Scheduler
            </button>
            <button
              type="button"
              className={tab === 'teams' ? 'active' : ''}
              onClick={() => setTab('teams')}
            >
              Teams &amp; Squads ({teams.length})
            </button>
            <button
              type="button"
              className={tab === 'registrations' ? 'active' : ''}
              onClick={() => setTab('registrations')}
            >
              Registrations{' '}
              {pendingRegsCount > 0 && (
                <span className="count-pill">{pendingRegsCount}</span>
              )}
            </button>
            <button
              type="button"
              className={tab === 'settings' ? 'active' : ''}
              onClick={() => setTab('settings')}
            >
              League Settings
            </button>
            {user?.role === 'superadmin' && (
              <button
                type="button"
                className={tab === 'inquiries' ? 'active' : ''}
                onClick={() => setTab('inquiries')}
              >
                Sales Inquiries ({inquiries.length})
              </button>
            )}
          </div>

          {tab === 'matches' && (
            <div className="admin-split">
              <div className="admin-list-col">
                <h3>Select Match</h3>
                {matches.length === 0 ? (
                  <div className="message-card">
                    No matches yet. Use &ldquo;Fixtures &amp; Scheduler&rdquo;
                    to generate a schedule.
                  </div>
                ) : (
                  <div className="match-list-compact">
                    {matches.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        className={`match-pick ${selectedMatchId === m.id ? 'active' : ''}`}
                        onClick={() => syncMatchSelection(m)}
                      >
                        <div className="match-pick-top">
                          <span>MW {m.matchweek || 1}</span>
                          <span className="demo-tag">
                            {normalizeStatus(m.status)}
                          </span>
                        </div>
                        <strong>
                          {m.home_team}{' '}
                          {m.home_score !== null ? m.home_score : '—'} :{' '}
                          {m.away_score !== null ? m.away_score : '—'}{' '}
                          {m.away_team}
                        </strong>
                        <span className="muted">
                          {formatDate(m.match_date)}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="admin-detail-col">
                {selectedMatch ? (
                  <>
                    <form className="panel-form" onSubmit={handleSaveMatch}>
                      <h3>
                        {selectedMatch.home_team} vs {selectedMatch.away_team}
                      </h3>
                      <div className="form-grid-3">
                        <label>
                          <span>Status</span>
                          <select
                            value={matchEdit.status}
                            onChange={(e) =>
                              setMatchEdit({
                                ...matchEdit,
                                status: e.target.value,
                              })
                            }
                          >
                            <option value="SCHEDULED">SCHEDULED</option>
                            <option value="LIVE">LIVE</option>
                            <option value="FULL TIME">FULL TIME</option>
                            <option value="POSTPONED">POSTPONED</option>
                          </select>
                        </label>
                        <label>
                          <span>{selectedMatch.home_team} Score</span>
                          <input
                            type="number"
                            min={0}
                            max={99}
                            value={matchEdit.home_score}
                            onChange={(e) =>
                              setMatchEdit({
                                ...matchEdit,
                                home_score: e.target.value,
                              })
                            }
                          />
                        </label>
                        <label>
                          <span>{selectedMatch.away_team} Score</span>
                          <input
                            type="number"
                            min={0}
                            max={99}
                            value={matchEdit.away_score}
                            onChange={(e) =>
                              setMatchEdit({
                                ...matchEdit,
                                away_score: e.target.value,
                              })
                            }
                          />
                        </label>
                        <label>
                          <span>Kickoff Date &amp; Time</span>
                          <input
                            type="datetime-local"
                            value={matchEdit.match_date}
                            onChange={(e) =>
                              setMatchEdit({
                                ...matchEdit,
                                match_date: e.target.value,
                              })
                            }
                          />
                        </label>
                        <label>
                          <span>Venue</span>
                          <input
                            value={matchEdit.venue}
                            onChange={(e) =>
                              setMatchEdit({
                                ...matchEdit,
                                venue: e.target.value,
                              })
                            }
                          />
                        </label>
                        <label>
                          <span>Referee</span>
                          <input
                            value={matchEdit.referee}
                            onChange={(e) =>
                              setMatchEdit({
                                ...matchEdit,
                                referee: e.target.value,
                              })
                            }
                          />
                        </label>
                      </div>
                      <button type="submit" className="primary-button compact-btn">
                        Save Score &amp; Status
                      </button>
                    </form>

                    <form className="panel-form" onSubmit={handleAddEvent}>
                      <h4>Log Goal, Assist, or Card</h4>
                      <div className="form-grid-3">
                        <label>
                          <span>Team</span>
                          <select
                            value={eventForm.team_id}
                            onChange={(e) =>
                              setEventForm({
                                ...eventForm,
                                team_id: e.target.value,
                                player_id: '',
                                assist_player_id: '',
                              })
                            }
                          >
                            <option value={selectedMatch.home_team_id}>
                              {selectedMatch.home_team}
                            </option>
                            <option value={selectedMatch.away_team_id}>
                              {selectedMatch.away_team}
                            </option>
                          </select>
                        </label>
                        <label>
                          <span>Event Type</span>
                          <select
                            value={eventForm.event_type}
                            onChange={(e) =>
                              setEventForm({
                                ...eventForm,
                                event_type: e.target.value,
                              })
                            }
                          >
                            <option value="GOAL">Goal ⚽</option>
                            <option value="PENALTY_GOAL">Penalty Goal ⚽(P)</option>
                            <option value="OWN_GOAL">Own Goal 🥅</option>
                            <option value="YELLOW_CARD">Yellow Card 🟨</option>
                            <option value="RED_CARD">Red Card 🟥</option>
                          </select>
                        </label>
                        <label>
                          <span>Minute</span>
                          <input
                            type="number"
                            min={1}
                            max={130}
                            value={eventForm.minute}
                            onChange={(e) =>
                              setEventForm({
                                ...eventForm,
                                minute: e.target.value,
                              })
                            }
                          />
                        </label>
                        <label>
                          <span>Player</span>
                          <select
                            value={eventForm.player_id}
                            onChange={(e) =>
                              setEventForm({
                                ...eventForm,
                                player_id: e.target.value,
                              })
                            }
                          >
                            <option value="">-- Select Player --</option>
                            {eventTeamPlayers.map((p) => (
                              <option
                                key={p.player_id || p.id}
                                value={p.player_id || p.id}
                              >
                                #{p.jersey_number} {p.player_name || p.name} (
                                {p.position})
                              </option>
                            ))}
                          </select>
                        </label>
                        {['GOAL', 'PENALTY_GOAL'].includes(
                          eventForm.event_type
                        ) && (
                          <label>
                            <span>Assist By (optional)</span>
                            <select
                              value={eventForm.assist_player_id}
                              onChange={(e) =>
                                setEventForm({
                                  ...eventForm,
                                  assist_player_id: e.target.value,
                                })
                              }
                            >
                              <option value="">-- None --</option>
                              {eventTeamPlayers.map((p) => (
                                <option
                                  key={p.player_id || p.id}
                                  value={p.player_id || p.id}
                                >
                                  #{p.jersey_number} {p.player_name || p.name}
                                </option>
                              ))}
                            </select>
                          </label>
                        )}
                      </div>

                      <label className="checkbox-row">
                        <input
                          type="checkbox"
                          checked={eventForm.sync_score}
                          onChange={(e) =>
                            setEventForm({
                              ...eventForm,
                              sync_score: e.target.checked,
                            })
                          }
                        />
                        <span>
                          Auto-calculate match score from goal events
                        </span>
                      </label>

                      <button
                        type="submit"
                        className="secondary-button compact-btn"
                      >
                        + Add Match Event
                      </button>

                      <div className="events-admin-list">
                        {(selectedMatch.events || []).map((ev) => (
                          <div className="event-chip" key={ev.id}>
                            <span>
                              <strong>{ev.minute}&apos;</strong> {ev.event_type}{' '}
                              — {ev.player_name || 'Team'}{' '}
                              {ev.assist_player_name
                                ? `(Assist: ${ev.assist_player_name})`
                                : ''}{' '}
                              [{ev.team_short_name}]
                            </span>
                            <button
                              type="button"
                              className="danger-ghost compact-btn"
                              onClick={() => handleDeleteEvent(ev.id)}
                            >
                              Delete
                            </button>
                          </div>
                        ))}
                      </div>
                    </form>
                  </>
                ) : (
                  <div className="message-card">
                    Select a match on the left to update scores and events.
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'scheduler' && (
            <div className="admin-stack">
              <div className="admin-two-col">
                <form
                  className="panel-form"
                  onSubmit={handleGenerateFixtures}
                >
                  <h3>Auto-Generate Round-Robin Schedule</h3>
                  <p className="muted">
                    Uses Berger round-robin tables across all {teams.length}{' '}
                    teams in this league.
                  </p>
                  <div className="form-grid-2">
                    <label>
                      <span>Start Date</span>
                      <input
                        type="date"
                        value={genForm.start_date}
                        onChange={(e) =>
                          setGenForm({ ...genForm, start_date: e.target.value })
                        }
                      />
                    </label>
                    <label>
                      <span>Days Between Matchweeks</span>
                      <input
                        type="number"
                        min={1}
                        max={60}
                        value={genForm.days_between_rounds}
                        onChange={(e) =>
                          setGenForm({
                            ...genForm,
                            days_between_rounds: e.target.value,
                          })
                        }
                      />
                    </label>
                  </div>
                  <label>
                    <span>Default Venue (optional)</span>
                    <input
                      value={genForm.default_venue}
                      onChange={(e) =>
                        setGenForm({
                          ...genForm,
                          default_venue: e.target.value,
                        })
                      }
                      placeholder="Leave empty to use home team grounds"
                    />
                  </label>
                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={genForm.double_round_robin}
                      onChange={(e) =>
                        setGenForm({
                          ...genForm,
                          double_round_robin: e.target.checked,
                        })
                      }
                    />
                    <span>Double round-robin (home &amp; away legs)</span>
                  </label>
                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={genForm.clear_existing_scheduled}
                      onChange={(e) =>
                        setGenForm({
                          ...genForm,
                          clear_existing_scheduled: e.target.checked,
                        })
                      }
                    />
                    <span>Replace existing SCHEDULED fixtures</span>
                  </label>
                  <button
                    type="submit"
                    className="primary-button compact-btn"
                    disabled={teams.length < 2}
                  >
                    Generate Fixtures
                  </button>
                </form>

                <form
                  className="panel-form"
                  onSubmit={handleCreateManualMatch}
                >
                  <h3>Add Single Fixture</h3>
                  <div className="form-grid-2">
                    <label>
                      <span>Home Team</span>
                      <select
                        value={manualMatch.home_team_id}
                        onChange={(e) =>
                          setManualMatch({
                            ...manualMatch,
                            home_team_id: e.target.value,
                          })
                        }
                      >
                        {teams.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      <span>Away Team</span>
                      <select
                        value={manualMatch.away_team_id}
                        onChange={(e) =>
                          setManualMatch({
                            ...manualMatch,
                            away_team_id: e.target.value,
                          })
                        }
                      >
                        {teams.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      <span>Matchweek</span>
                      <input
                        type="number"
                        min={1}
                        value={manualMatch.matchweek}
                        onChange={(e) =>
                          setManualMatch({
                            ...manualMatch,
                            matchweek: e.target.value,
                          })
                        }
                      />
                    </label>
                    <label>
                      <span>Kickoff Date &amp; Time</span>
                      <input
                        type="datetime-local"
                        value={manualMatch.match_date}
                        onChange={(e) =>
                          setManualMatch({
                            ...manualMatch,
                            match_date: e.target.value,
                          })
                        }
                      />
                    </label>
                    <label>
                      <span>Venue</span>
                      <input
                        value={manualMatch.venue}
                        onChange={(e) =>
                          setManualMatch({
                            ...manualMatch,
                            venue: e.target.value,
                          })
                        }
                      />
                    </label>
                    <label>
                      <span>Referee</span>
                      <input
                        value={manualMatch.referee}
                        onChange={(e) =>
                          setManualMatch({
                            ...manualMatch,
                            referee: e.target.value,
                          })
                        }
                      />
                    </label>
                  </div>
                  <button
                    type="submit"
                    className="secondary-button compact-btn"
                    disabled={teams.length < 2}
                  >
                    + Add Match
                  </button>
                </form>
              </div>

              <div className="table-container">
                <table>
                  <thead>
                    <tr>
                      <th>MW</th>
                      <th>FIXTURE</th>
                      <th>SCORE</th>
                      <th>STATUS</th>
                      <th>DATE</th>
                      <th>ACTION</th>
                    </tr>
                  </thead>
                  <tbody>
                    {matches.map((m) => (
                      <tr key={m.id}>
                        <td>{m.matchweek || 1}</td>
                        <td className="team-name">
                          {m.home_team} vs {m.away_team}
                        </td>
                        <td>
                          {m.home_score !== null ? m.home_score : '—'} -{' '}
                          {m.away_score !== null ? m.away_score : '—'}
                        </td>
                        <td>{normalizeStatus(m.status)}</td>
                        <td>{formatDate(m.match_date)}</td>
                        <td>
                          <button
                            type="button"
                            className="danger-ghost compact-btn"
                            onClick={() => handleDeleteMatch(m.id)}
                          >
                            Delete
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'teams' && (
            <div className="admin-split">
              <div className="admin-list-col">
                <form className="panel-form" onSubmit={handleCreateTeam}>
                  <h3>Add Team</h3>
                  <label>
                    <span>Team Name *</span>
                    <input
                      required
                      value={teamForm.name}
                      onChange={(e) =>
                        setTeamForm({ ...teamForm, name: e.target.value })
                      }
                      placeholder="e.g. Worli Warriors"
                    />
                  </label>
                  <div className="form-grid-2">
                    <label>
                      <span>Short Code</span>
                      <input
                        maxLength={5}
                        value={teamForm.short_name}
                        onChange={(e) =>
                          setTeamForm({
                            ...teamForm,
                            short_name: e.target.value,
                          })
                        }
                        placeholder="WOR"
                      />
                    </label>
                    <label>
                      <span>Badge Color</span>
                      <input
                        type="color"
                        value={teamForm.badge_color}
                        onChange={(e) =>
                          setTeamForm({
                            ...teamForm,
                            badge_color: e.target.value,
                          })
                        }
                      />
                    </label>
                  </div>
                  <label>
                    <span>Coach Name</span>
                    <input
                      value={teamForm.coach_name}
                      onChange={(e) =>
                        setTeamForm({ ...teamForm, coach_name: e.target.value })
                      }
                    />
                  </label>
                  <label>
                    <span>Home Ground</span>
                    <input
                      value={teamForm.home_ground}
                      onChange={(e) =>
                        setTeamForm({
                          ...teamForm,
                          home_ground: e.target.value,
                        })
                      }
                    />
                  </label>
                  <button
                    type="submit"
                    className="primary-button compact-btn full-width"
                  >
                    + Add Team
                  </button>
                </form>

                <div className="team-selector-list">
                  {teams.map((t) => (
                    <div
                      key={t.id}
                      className={`team-select-card ${activeTeam?.id === t.id ? 'active' : ''}`}
                    >
                      <button
                        type="button"
                        className="team-select-main"
                        onClick={() => setSelectedTeamId(t.id)}
                      >
                        <span
                          className="team-dot"
                          style={{ background: t.badge_color }}
                        />
                        <strong>{t.name}</strong>
                      </button>
                      <button
                        type="button"
                        className="danger-ghost compact-btn"
                        onClick={() => handleDeleteTeam(t.id)}
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="admin-detail-col">
                {activeTeam ? (
                  <div className="panel-form">
                    <h3>{activeTeam.name} — Squad Roster</h3>
                    <form className="inline-player-form" onSubmit={handleAddPlayer}>
                      <input
                        required
                        placeholder="Player full name"
                        value={playerForm.name}
                        onChange={(e) =>
                          setPlayerForm({ ...playerForm, name: e.target.value })
                        }
                      />
                      <input
                        type="number"
                        min={0}
                        max={99}
                        value={playerForm.jersey_number}
                        onChange={(e) =>
                          setPlayerForm({
                            ...playerForm,
                            jersey_number: e.target.value,
                          })
                        }
                      />
                      <select
                        value={playerForm.position}
                        onChange={(e) =>
                          setPlayerForm({
                            ...playerForm,
                            position: e.target.value,
                          })
                        }
                      >
                        <option value="GK">GK</option>
                        <option value="DEF">DEF</option>
                        <option value="MID">MID</option>
                        <option value="FWD">FWD</option>
                      </select>
                      <button
                        type="submit"
                        className="secondary-button compact-btn"
                      >
                        + Add Player
                      </button>
                    </form>

                    <div className="table-container">
                      <table>
                        <thead>
                          <tr>
                            <th>#</th>
                            <th>PLAYER</th>
                            <th>POS</th>
                            <th>G</th>
                            <th>A</th>
                            <th>ACTION</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(activeTeam.roster || []).map((p) => (
                            <tr key={p.player_id || p.id}>
                              <td>{p.jersey_number}</td>
                              <td className="team-name">
                                {p.player_name || p.name}
                              </td>
                              <td>{p.position}</td>
                              <td>{p.goals ?? 0}</td>
                              <td>{p.assists ?? 0}</td>
                              <td>
                                <button
                                  type="button"
                                  className="danger-ghost compact-btn"
                                  onClick={() =>
                                    handleDeletePlayer(p.player_id || p.id)
                                  }
                                >
                                  Remove
                                </button>
                              </td>
                            </tr>
                          ))}
                          {(activeTeam.roster || []).length === 0 && (
                            <tr>
                              <td colSpan="6" className="no-data">
                                No players yet.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ) : (
                  <div className="message-card">
                    Add a team on the left to manage its squad.
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'registrations' && (
            <div className="admin-stack">
              {registrations.length === 0 ? (
                <div className="message-card">
                  No team registration applications received yet.
                </div>
              ) : (
                registrations.map((reg) => (
                  <div className="panel-form" key={reg.id}>
                    <div className="reg-card-head">
                      <div>
                        <span className="demo-tag">
                          {reg.status.toUpperCase()}
                        </span>
                        <h3>
                          {reg.team_name} ({reg.short_name})
                        </h3>
                        <p className="muted">
                          Captain: {reg.captain_name} · {reg.captain_email} ·{' '}
                          {reg.captain_phone || 'No phone'}
                        </p>
                      </div>
                      {reg.status === 'pending' && (
                        <div className="reg-actions">
                          <button
                            type="button"
                            className="primary-button compact-btn"
                            onClick={() =>
                              handleRegDecision(reg.id, 'approved')
                            }
                          >
                            Approve &amp; Add Team
                          </button>
                          <button
                            type="button"
                            className="danger-ghost compact-btn"
                            onClick={() =>
                              handleRegDecision(reg.id, 'rejected')
                            }
                          >
                            Reject
                          </button>
                        </div>
                      )}
                    </div>
                    {reg.notes && <p className="muted">Notes: {reg.notes}</p>}
                    {(reg.players || []).length > 0 && (
                      <div className="reg-players-pills">
                        {reg.players.map((pl, idx) => (
                          <span className="demo-tag" key={idx}>
                            #{pl.jersey_number} {pl.name} ({pl.position})
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          )}

          {tab === 'settings' && settingsForm && (
            <form className="panel-form" onSubmit={handleSaveSettings}>
              <h3>League Rules &amp; Branding</h3>
              <div className="form-grid-3">
                <label>
                  <span>League Name</span>
                  <input
                    required
                    value={settingsForm.name}
                    onChange={(e) =>
                      setSettingsForm({ ...settingsForm, name: e.target.value })
                    }
                  />
                </label>
                <label>
                  <span>Season Name</span>
                  <input
                    value={settingsForm.season_name}
                    onChange={(e) =>
                      setSettingsForm({
                        ...settingsForm,
                        season_name: e.target.value,
                      })
                    }
                  />
                </label>
                <label>
                  <span>City</span>
                  <input
                    value={settingsForm.city}
                    onChange={(e) =>
                      setSettingsForm({ ...settingsForm, city: e.target.value })
                    }
                  />
                </label>
                <label>
                  <span>Format</span>
                  <select
                    value={settingsForm.format}
                    onChange={(e) =>
                      setSettingsForm({
                        ...settingsForm,
                        format: e.target.value,
                      })
                    }
                  >
                    <option value="11v11">11v11</option>
                    <option value="7v7">7v7</option>
                    <option value="6v6">6v6</option>
                    <option value="5v5">5v5</option>
                  </select>
                </label>
                <label>
                  <span>Accent Color</span>
                  <input
                    type="color"
                    value={settingsForm.primary_color}
                    onChange={(e) =>
                      setSettingsForm({
                        ...settingsForm,
                        primary_color: e.target.value,
                      })
                    }
                  />
                </label>
                <label>
                  <span>Entry Fee Text</span>
                  <input
                    value={settingsForm.entry_fee_text}
                    onChange={(e) =>
                      setSettingsForm({
                        ...settingsForm,
                        entry_fee_text: e.target.value,
                      })
                    }
                  />
                </label>
                <label>
                  <span>Points per Win</span>
                  <input
                    type="number"
                    min={0}
                    max={10}
                    value={settingsForm.points_win}
                    onChange={(e) =>
                      setSettingsForm({
                        ...settingsForm,
                        points_win: e.target.value,
                      })
                    }
                  />
                </label>
                <label>
                  <span>Points per Draw</span>
                  <input
                    type="number"
                    min={0}
                    max={10}
                    value={settingsForm.points_draw}
                    onChange={(e) =>
                      setSettingsForm({
                        ...settingsForm,
                        points_draw: e.target.value,
                      })
                    }
                  />
                </label>
                <label>
                  <span>Points per Loss</span>
                  <input
                    type="number"
                    min={0}
                    max={10}
                    value={settingsForm.points_loss}
                    onChange={(e) =>
                      setSettingsForm({
                        ...settingsForm,
                        points_loss: e.target.value,
                      })
                    }
                  />
                </label>
                <label>
                  <span>Promotion / Playoff Spots</span>
                  <input
                    type="number"
                    min={0}
                    max={10}
                    value={settingsForm.promotion_spots}
                    onChange={(e) =>
                      setSettingsForm({
                        ...settingsForm,
                        promotion_spots: e.target.value,
                      })
                    }
                  />
                </label>
                <label>
                  <span>Relegation Spots</span>
                  <input
                    type="number"
                    min={0}
                    max={10}
                    value={settingsForm.relegation_spots}
                    onChange={(e) =>
                      setSettingsForm({
                        ...settingsForm,
                        relegation_spots: e.target.value,
                      })
                    }
                  />
                </label>
              </div>
              <label>
                <span>Tagline</span>
                <input
                  value={settingsForm.tagline}
                  onChange={(e) =>
                    setSettingsForm({
                      ...settingsForm,
                      tagline: e.target.value,
                    })
                  }
                />
              </label>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={settingsForm.registration_open}
                  onChange={(e) =>
                    setSettingsForm({
                      ...settingsForm,
                      registration_open: e.target.checked,
                    })
                  }
                />
                <span>Allow public team registrations on league portal</span>
              </label>
              <button type="submit" className="primary-button compact-btn">
                Save League Settings
              </button>
            </form>
          )}

          {tab === 'inquiries' && user?.role === 'superadmin' && (
            <div className="table-container">
              <table>
                <thead>
                  <tr>
                    <th>LEAGUE</th>
                    <th>ORGANIZER</th>
                    <th>CONTACT</th>
                    <th>PLAN</th>
                    <th>TEAMS</th>
                    <th>STATUS</th>
                  </tr>
                </thead>
                <tbody>
                  {inquiries.map((inq) => (
                    <tr key={inq.id}>
                      <td className="team-name">
                        {inq.league_name} ({inq.city || 'N/A'})
                      </td>
                      <td>{inq.organizer_name}</td>
                      <td>
                        {inq.email} {inq.phone ? `· ${inq.phone}` : ''}
                      </td>
                      <td>{inq.plan}</td>
                      <td>{inq.team_count}</td>
                      <td>
                        <select
                          className="filter-select"
                          value={inq.status}
                          onChange={(e) =>
                            handleInquiryStatus(inq.id, e.target.value)
                          }
                        >
                          <option value="new">New</option>
                          <option value="contacted">Contacted</option>
                          <option value="onboarded">Onboarded</option>
                        </select>
                      </td>
                    </tr>
                  ))}
                  {inquiries.length === 0 && (
                    <tr>
                      <td colSpan="6" className="no-data">
                        No sales inquiries yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {showNewLeague && (
        <div
          className="modal-backdrop"
          onClick={() => setShowNewLeague(false)}
        >
          <form
            className="modal-card panel-form"
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleCreateLeague}
          >
            <div className="modal-top">
              <h3>Create New League</h3>
              <button
                type="button"
                className="ghost-button compact-btn"
                onClick={() => setShowNewLeague(false)}
              >
                ✕
              </button>
            </div>
            <label>
              <span>League Name *</span>
              <input
                required
                value={newLeague.name}
                onChange={(e) =>
                  setNewLeague({ ...newLeague, name: e.target.value })
                }
                placeholder="e.g. Delhi Turf Championship"
              />
            </label>
            <div className="form-grid-2">
              <label>
                <span>City</span>
                <input
                  value={newLeague.city}
                  onChange={(e) =>
                    setNewLeague({ ...newLeague, city: e.target.value })
                  }
                />
              </label>
              <label>
                <span>Format</span>
                <select
                  value={newLeague.format}
                  onChange={(e) =>
                    setNewLeague({ ...newLeague, format: e.target.value })
                  }
                >
                  <option value="11v11">11v11</option>
                  <option value="7v7">7v7</option>
                  <option value="6v6">6v6</option>
                  <option value="5v5">5v5</option>
                </select>
              </label>
              <label>
                <span>Season</span>
                <input
                  value={newLeague.season_name}
                  onChange={(e) =>
                    setNewLeague({
                      ...newLeague,
                      season_name: e.target.value,
                    })
                  }
                />
              </label>
              <label>
                <span>Brand Color</span>
                <input
                  type="color"
                  value={newLeague.primary_color}
                  onChange={(e) =>
                    setNewLeague({
                      ...newLeague,
                      primary_color: e.target.value,
                    })
                  }
                />
              </label>
            </div>
            <button type="submit" className="primary-button full-width">
              Create League
            </button>
          </form>
        </div>
      )}
    </main>
  )
}
