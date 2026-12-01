import { useEffect, useState } from 'react'
import { apiRequest } from '../api'

const FEATURES = [
  {
    icon: '📊',
    title: 'Auto Points Table & Tiebreakers',
    desc: 'Instant standings calculation (PL, W, D, L, GF, GA, GD, PTS, recent Form & promotion/relegation zones) the moment scores are saved.',
  },
  {
    icon: '📅',
    title: '1-Click Round-Robin Scheduler',
    desc: 'Generate balanced single or double round-robin matchweeks automatically with custom start dates, match intervals, and venues.',
  },
  {
    icon: '⏱️',
    title: 'Match-Day Live Console',
    desc: 'Update live scores, log goals, assists, penalties, own goals, and yellow/red cards minute-by-minute with auto score syncing.',
  },
  {
    icon: '🏆',
    title: 'Golden Boot & Discipline Stats',
    desc: 'Track top goal scorers, assist leaders, clean sheets, and card tallies across every squad in your tournament.',
  },
  {
    icon: '📝',
    title: 'Online Team Registration',
    desc: 'Captains submit team details and squad rosters online; organizers approve into the league with a single click.',
  },
  {
    icon: '🎨',
    title: 'White-Label League Portals',
    desc: 'Every local league gets its own shareable URL, custom accent color, configurable points rules, and season branding.',
  },
]

const PLANS = [
  {
    name: 'Starter',
    price: 'Free',
    cadence: 'Up to 6 teams',
    badge: 'Try Live',
    highlighted: false,
    points: [
      'Public standings & fixtures page',
      'Up to 6 teams & 1 active season',
      'Manual & round-robin fixtures',
      'Golden Boot leaderboard',
    ],
  },
  {
    name: 'Pro League',
    price: '₹2,499',
    cadence: 'per season',
    badge: 'Most Popular',
    highlighted: true,
    points: [
      'Unlimited teams & matchweeks',
      'Online team & squad registration',
      'Custom league colors & points rules',
      'Live match-day event timeline',
    ],
  },
  {
    name: 'Multi-Division',
    price: '₹5,999',
    cadence: 'per season',
    badge: 'For Organizers',
    highlighted: false,
    points: [
      'Multiple divisions & cups under 1 account',
      'Promotion & relegation zone tracking',
      'Priority onboarding & data import',
      'Custom domain & branding support',
    ],
  },
]

export default function LandingPage({ onNavigate, user }) {
  const [leagues, setLeagues] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [copiedSlug, setCopiedSlug] = useState('')

  const [inquiry, setInquiry] = useState({
    league_name: '',
    organizer_name: '',
    email: '',
    phone: '',
    city: '',
    plan: 'Pro League',
    team_count: 8,
    message: '',
  })
  const [inquirySending, setInquirySending] = useState(false)
  const [inquiryDone, setInquiryDone] = useState('')
  const [inquiryError, setInquiryError] = useState('')

  useEffect(() => {
    let active = true
    async function load() {
      try {
        setLoading(true)
        const data = await apiRequest('/api/leagues')
        if (active) setLeagues(data.leagues || [])
      } catch (err) {
        if (active) setError(err.message || 'Could not load leagues.')
      } finally {
        if (active) setLoading(false)
      }
    }
    load()
    return () => {
      active = false
    }
  }, [])

  function handleCopyLink(slug) {
    const url = `${window.location.origin}/league/${slug}`
    navigator.clipboard?.writeText(url)
    setCopiedSlug(slug)
    setTimeout(() => setCopiedSlug(''), 2000)
  }

  function handleSelectPlan(planName) {
    setInquiry((prev) => ({ ...prev, plan: planName }))
    document.getElementById('contact')?.scrollIntoView({ behavior: 'smooth' })
  }

  async function handleInquirySubmit(e) {
    e.preventDefault()
    setInquirySending(true)
    setInquiryDone('')
    setInquiryError('')
    try {
      const res = await apiRequest('/api/inquiries', {
        method: 'POST',
        body: {
          ...inquiry,
          team_count: Number(inquiry.team_count) || 8,
        },
      })
      setInquiryDone(res.message || 'Inquiry submitted!')
      setInquiry({
        league_name: '',
        organizer_name: '',
        email: '',
        phone: '',
        city: '',
        plan: inquiry.plan,
        team_count: 8,
        message: '',
      })
    } catch (err) {
      setInquiryError(err.message || 'Could not submit inquiry.')
    } finally {
      setInquirySending(false)
    }
  }

  return (
    <main className="saas-main">
      <section className="hero">
        <div className="hero-content">
          <span className="eyebrow">WHITE-LABEL FOOTBALL LEAGUE PLATFORM</span>
          <h1>
            Run your local league
            <br />
            <span>like the pros.</span>
          </h1>
          <p>
            Give every Sunday league, corporate cup, or turf championship its
            own live standings table, automated round-robin fixtures, match-day
            scorer timeline, and online team registration.
          </p>
          <div className="hero-actions">
            <button
              type="button"
              className="primary-button"
              onClick={() =>
                onNavigate(user ? '/admin' : '/auth?mode=register')
              }
            >
              {user ? 'Open Admin Console →' : 'Launch Your League Free →'}
            </button>
            <a className="secondary-button large-btn" href="#leagues">
              Explore Live Leagues ↓
            </a>
          </div>
        </div>

        <div className="hero-card">
          <div className="hero-decoration" />
          <div className="hero-ball">⚽</div>
          <span className="eyebrow">ALL-IN-ONE MATCH CENTRE</span>
          <h2>
            90 minutes.
            <br />
            Zero spreadsheets.
          </h2>
          <p>
            Auto-calculated points, goal difference, Golden Boot &amp; round-robin
            scheduling in seconds.
          </p>
        </div>
      </section>

      <section className="section" id="leagues">
        <div className="section-heading">
          <div>
            <span className="eyebrow">ACTIVE TOURNAMENTS</span>
            <h2>Live Local Leagues</h2>
          </div>
          <span className="demo-tag">
            {loading ? 'LOADING' : `${leagues.length} HOSTED LEAGUES`}
          </span>
        </div>

        {loading ? (
          <div className="message-card">Loading hosted leagues...</div>
        ) : error ? (
          <div className="message-card error-message">{error}</div>
        ) : leagues.length === 0 ? (
          <div className="message-card">
            No active leagues yet. Launch the first league in 30 seconds!
          </div>
        ) : (
          <div className="league-grid">
            {leagues.map((league) => (
              <article
                className="league-card"
                key={league.id}
                style={{ '--card-accent': league.primary_color || '#98f267' }}
              >
                <div className="league-card-stripe" />
                <div className="league-card-top">
                  <span className="format-pill">{league.format || '11v11'}</span>
                  {league.live_count > 0 && (
                    <span className="match-status status-live">
                      <span className="live-dot" />
                      {league.live_count} LIVE
                    </span>
                  )}
                </div>

                <h3>{league.name}</h3>
                <p className="league-tagline">{league.tagline}</p>

                <div className="league-meta-row">
                  <span>📍 {league.city || 'Local'}</span>
                  <span>🗓 {league.season_name}</span>
                </div>

                <div className="league-stats-row">
                  <div>
                    <strong>{league.team_count}</strong>
                    <span>Teams</span>
                  </div>
                  <div>
                    <strong>{league.match_count}</strong>
                    <span>Matches</span>
                  </div>
                  <div>
                    <strong>{league.completed_count}</strong>
                    <span>Completed</span>
                  </div>
                </div>

                <div className="league-card-actions">
                  <button
                    type="button"
                    className="primary-button compact-btn"
                    onClick={() => onNavigate(`/league/${league.slug}`)}
                  >
                    Open League Portal →
                  </button>
                  <button
                    type="button"
                    className="ghost-button compact-btn"
                    onClick={() => handleCopyLink(league.slug)}
                  >
                    {copiedSlug === league.slug ? 'Copied!' : 'Copy URL'}
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="section" id="features">
        <div className="section-heading">
          <div>
            <span className="eyebrow">BUILT FOR ORGANIZERS &amp; PLAYERS</span>
            <h2>Everything a Football League Needs</h2>
          </div>
          <span className="demo-tag">END-TO-END</span>
        </div>

        <div className="feature-grid">
          {FEATURES.map((f) => (
            <div className="feature-card" key={f.title}>
              <div className="feature-icon">{f.icon}</div>
              <h3>{f.title}</h3>
              <p>{f.desc}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="section" id="pricing">
        <div className="section-heading">
          <div>
            <span className="eyebrow">SIMPLE SEASONAL PRICING</span>
            <h2>Sell or Subscribe per Season</h2>
          </div>
          <span className="demo-tag">TRANSPARENT PLANS</span>
        </div>

        <div className="pricing-grid">
          {PLANS.map((plan) => (
            <div
              key={plan.name}
              className={`pricing-card ${plan.highlighted ? 'pricing-featured' : ''}`}
            >
              <span className="demo-tag">{plan.badge}</span>
              <h3>{plan.name}</h3>
              <div className="price-row">
                <strong>{plan.price}</strong>
                <span>{plan.cadence}</span>
              </div>
              <ul className="plan-list">
                {plan.points.map((pt) => (
                  <li key={pt}>✓ {pt}</li>
                ))}
              </ul>
              <div className="pricing-actions">
                <button
                  type="button"
                  className={
                    plan.highlighted
                      ? 'primary-button compact-btn full-width'
                      : 'secondary-button compact-btn full-width'
                  }
                  onClick={() =>
                    plan.name === 'Starter'
                      ? onNavigate(user ? '/admin' : '/auth?mode=register')
                      : handleSelectPlan(plan.name)
                  }
                >
                  {plan.name === 'Starter'
                    ? 'Start Free Now'
                    : `Choose ${plan.name}`}
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="section" id="contact">
        <div className="contact-split">
          <div className="contact-pitch">
            <span className="eyebrow">ONBOARD YOUR LEAGUE</span>
            <h2>Ready to launch your next season?</h2>
            <p>
              Organizers can create a league immediately with self-serve signup,
              or request a guided setup for multi-division tournaments and
              custom domains.
            </p>
            <div className="demo-callout">
              <strong>Try the Admin Console right now:</strong>
              <p>
                Click &ldquo;Organizer Login&rdquo; and use the 1-click Demo
                Admin button (<code>admin@leaguepulse.app</code>) to test score
                entry, goal logging, round-robin generation, and registration
                approvals.
              </p>
              <button
                type="button"
                className="secondary-button compact-btn"
                onClick={() => onNavigate('/auth')}
              >
                Open Demo Login →
              </button>
            </div>
          </div>

          <form className="panel-form" onSubmit={handleInquirySubmit}>
            <h3>Request League Setup / Sales Inquiry</h3>
            <div className="form-grid-2">
              <label>
                <span>League Name *</span>
                <input
                  required
                  value={inquiry.league_name}
                  onChange={(e) =>
                    setInquiry({ ...inquiry, league_name: e.target.value })
                  }
                  placeholder="e.g. Pune Corporate Cup"
                />
              </label>
              <label>
                <span>Organizer Name *</span>
                <input
                  required
                  value={inquiry.organizer_name}
                  onChange={(e) =>
                    setInquiry({ ...inquiry, organizer_name: e.target.value })
                  }
                  placeholder="Your full name"
                />
              </label>
              <label>
                <span>Email *</span>
                <input
                  type="email"
                  required
                  value={inquiry.email}
                  onChange={(e) =>
                    setInquiry({ ...inquiry, email: e.target.value })
                  }
                  placeholder="you@league.in"
                />
              </label>
              <label>
                <span>Phone / WhatsApp</span>
                <input
                  value={inquiry.phone}
                  onChange={(e) =>
                    setInquiry({ ...inquiry, phone: e.target.value })
                  }
                  placeholder="+91 98..."
                />
              </label>
              <label>
                <span>City</span>
                <input
                  value={inquiry.city}
                  onChange={(e) =>
                    setInquiry({ ...inquiry, city: e.target.value })
                  }
                  placeholder="Mumbai, Bengaluru..."
                />
              </label>
              <label>
                <span>Plan</span>
                <select
                  value={inquiry.plan}
                  onChange={(e) =>
                    setInquiry({ ...inquiry, plan: e.target.value })
                  }
                >
                  <option value="Starter">Starter (Free)</option>
                  <option value="Pro League">Pro League (₹2,499/season)</option>
                  <option value="Multi-Division">
                    Multi-Division (₹5,999/season)
                  </option>
                </select>
              </label>
            </div>
            <label>
              <span>Number of Teams</span>
              <input
                type="number"
                min={2}
                max={200}
                value={inquiry.team_count}
                onChange={(e) =>
                  setInquiry({ ...inquiry, team_count: e.target.value })
                }
              />
            </label>
            <label>
              <span>Notes / Requirements</span>
              <textarea
                rows={3}
                value={inquiry.message}
                onChange={(e) =>
                  setInquiry({ ...inquiry, message: e.target.value })
                }
                placeholder="Tell us about your format, start date, or custom branding needs..."
              />
            </label>

            {inquiryDone && <div className="alert-success">{inquiryDone}</div>}
            {inquiryError && <div className="alert-error">{inquiryError}</div>}

            <button
              type="submit"
              className="primary-button full-width"
              disabled={inquirySending}
            >
              {inquirySending ? 'Submitting...' : 'Submit League Inquiry'}
            </button>
          </form>
        </div>
      </section>
    </main>
  )
}
