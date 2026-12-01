"""LeaguePulse Multi-Tenant Football League SaaS API."""

from __future__ import annotations

import json
import os
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import jwt
from dotenv import load_dotenv
from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from db import create_database, hash_password, verify_password
from league_logic import (
    calculate_match_score_from_events,
    compute_player_stats,
    compute_standings,
    generate_round_robin_fixtures,
    is_finished,
    slugify,
)

# --------------------------------------------------
# 1. ENVIRONMENT & DATABASE SETUP
# --------------------------------------------------

ENV_FILE = Path(__file__).resolve().parent / ".env"
load_dotenv(dotenv_path=ENV_FILE, override=True)

JWT_SECRET = os.getenv("JWT_SECRET") or "leaguepulse-dev-secret-change-in-prod"
JWT_ALGORITHM = "HS256"
JWT_EXPIRY_HOURS = 72

db, DB_MODE = create_database()

# --------------------------------------------------
# 2. FASTAPI APP & CORS
# --------------------------------------------------

app = FastAPI(
    title="LeaguePulse SaaS API",
    description="Multi-tenant football league management, standings, fixtures, and Golden Boot API.",
    version="2.0.0",
)

allowed_origins = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:4173",
    "http://127.0.0.1:4173",
]
extra_origin = os.getenv("FRONTEND_ORIGIN", "").strip()
if extra_origin:
    allowed_origins.append(extra_origin)

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# --------------------------------------------------
# 3. REQUEST SCHEMAS
# --------------------------------------------------


class RegisterRequest(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=100)
    email: str = Field(..., min_length=5, max_length=150)
    password: str = Field(..., min_length=6, max_length=128)
    league_name: str | None = Field(default=None, max_length=120)
    city: str = Field(default="", max_length=80)
    format: str = Field(default="11v11", max_length=20)
    season_name: str = Field(default="Season 2026", max_length=60)


class LoginRequest(BaseModel):
    email: str
    password: str


class CreateLeagueRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=120)
    tagline: str = Field(default="Local Football League", max_length=240)
    season_name: str = Field(default="Season 2026", max_length=60)
    city: str = Field(default="", max_length=80)
    format: str = Field(default="11v11", max_length=20)
    primary_color: str = Field(default="#98f267", max_length=20)
    points_win: int = Field(default=3, ge=0, le=10)
    points_draw: int = Field(default=1, ge=0, le=10)
    points_loss: int = Field(default=0, ge=0, le=10)
    promotion_spots: int = Field(default=2, ge=0, le=10)
    relegation_spots: int = Field(default=1, ge=0, le=10)
    registration_open: bool = True
    entry_fee_text: str = Field(default="Free Entry", max_length=80)


class UpdateLeagueRequest(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=120)
    tagline: str | None = Field(default=None, max_length=240)
    season_name: str | None = Field(default=None, max_length=60)
    city: str | None = Field(default=None, max_length=80)
    format: str | None = Field(default=None, max_length=20)
    primary_color: str | None = Field(default=None, max_length=20)
    points_win: int | None = Field(default=None, ge=0, le=10)
    points_draw: int | None = Field(default=None, ge=0, le=10)
    points_loss: int | None = Field(default=None, ge=0, le=10)
    promotion_spots: int | None = Field(default=None, ge=0, le=10)
    relegation_spots: int | None = Field(default=None, ge=0, le=10)
    registration_open: bool | None = None
    entry_fee_text: str | None = Field(default=None, max_length=80)
    status: str | None = None


class TeamRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=100)
    short_name: str = Field(default="", max_length=6)
    badge_color: str = Field(default="#98f267", max_length=20)
    coach_name: str = Field(default="", max_length=100)
    home_ground: str = Field(default="", max_length=120)
    contact_email: str = Field(default="", max_length=150)


class PlayerRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=100)
    jersey_number: int = Field(default=0, ge=0, le=99)
    position: str = Field(default="MID", pattern="^(GK|DEF|MID|FWD)$")


class MatchCreateRequest(BaseModel):
    home_team_id: int
    away_team_id: int
    matchweek: int = Field(default=1, ge=1, le=100)
    match_date: str | None = None
    venue: str = Field(default="", max_length=120)
    referee: str = Field(default="", max_length=100)
    status: str = Field(default="SCHEDULED", pattern="^(SCHEDULED|LIVE|FULL TIME|POSTPONED)$")
    home_score: int | None = Field(default=None, ge=0, le=99)
    away_score: int | None = Field(default=None, ge=0, le=99)


class MatchUpdateRequest(BaseModel):
    matchweek: int | None = Field(default=None, ge=1, le=100)
    match_date: str | None = None
    venue: str | None = Field(default=None, max_length=120)
    referee: str | None = Field(default=None, max_length=100)
    notes: str | None = Field(default=None, max_length=500)
    status: str | None = Field(default=None, pattern="^(SCHEDULED|LIVE|FULL TIME|POSTPONED)$")
    home_score: int | None = Field(default=None, ge=0, le=99)
    away_score: int | None = Field(default=None, ge=0, le=99)


class GenerateFixturesRequest(BaseModel):
    double_round_robin: bool = False
    start_date: str | None = None
    days_between_rounds: int = Field(default=7, ge=1, le=60)
    default_venue: str = Field(default="", max_length=120)
    clear_existing_scheduled: bool = False


class MatchEventRequest(BaseModel):
    team_id: int
    player_id: int | None = None
    assist_player_id: int | None = None
    event_type: str = Field(
        ..., pattern="^(GOAL|PENALTY_GOAL|OWN_GOAL|YELLOW_CARD|RED_CARD)$"
    )
    minute: int = Field(default=1, ge=1, le=130)
    sync_score: bool = True


class RegistrationPlayerItem(BaseModel):
    name: str = Field(..., min_length=2, max_length=100)
    jersey_number: int = Field(default=0, ge=0, le=99)
    position: str = Field(default="MID", pattern="^(GK|DEF|MID|FWD)$")


class TeamRegistrationRequest(BaseModel):
    team_name: str = Field(..., min_length=2, max_length=100)
    short_name: str = Field(default="", max_length=6)
    captain_name: str = Field(..., min_length=2, max_length=100)
    captain_email: str = Field(..., min_length=5, max_length=150)
    captain_phone: str = Field(default="", max_length=40)
    home_ground: str = Field(default="", max_length=120)
    players: list[RegistrationPlayerItem] = Field(default_factory=list)
    notes: str = Field(default="", max_length=500)


class RegistrationDecisionRequest(BaseModel):
    decision: str = Field(..., pattern="^(approved|rejected)$")


class InquiryRequest(BaseModel):
    league_name: str = Field(..., min_length=2, max_length=120)
    organizer_name: str = Field(..., min_length=2, max_length=100)
    email: str = Field(..., min_length=5, max_length=150)
    phone: str = Field(default="", max_length=40)
    city: str = Field(default="", max_length=80)
    plan: str = Field(default="Pro League", max_length=50)
    team_count: int = Field(default=8, ge=2, le=200)
    message: str = Field(default="", max_length=1000)


class InquiryUpdateRequest(BaseModel):
    status: str = Field(..., pattern="^(new|contacted|onboarded)$")


# --------------------------------------------------
# 4. AUTH & HELPER UTILITIES
# --------------------------------------------------


def _issue_token(user: dict[str, Any]) -> str:
    payload = {
        "sub": str(user["id"]),
        "email": user["email"],
        "role": user["role"],
        "exp": datetime.now(timezone.utc) + timedelta(hours=JWT_EXPIRY_HOURS),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)


def _public_user(user: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": user["id"],
        "email": user["email"],
        "full_name": user["full_name"],
        "role": user["role"],
    }


def get_current_user(authorization: str | None = Header(default=None)) -> dict[str, Any]:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="Authentication required.")
    token = authorization.split(" ", 1)[1].strip()
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
        user_id = int(payload["sub"])
    except Exception:
        raise HTTPException(status_code=401, detail="Invalid or expired session token.")

    users = db.select("users", {"id": user_id}, limit=1)
    if not users:
        raise HTTPException(status_code=401, detail="User account no longer exists.")
    return users[0]


def _unique_league_slug(name: str) -> str:
    base = slugify(name)
    candidate = base
    suffix = 2
    while db.select("leagues", {"slug": candidate}, limit=1):
        candidate = f"{base}-{suffix}"
        suffix += 1
    return candidate


def _get_league_or_404(slug: str) -> dict[str, Any]:
    leagues = db.select("leagues", {"slug": slug}, limit=1)
    if not leagues:
        raise HTTPException(status_code=404, detail=f"League '{slug}' not found.")
    return leagues[0]


def _require_league_owner(slug: str, user: dict[str, Any]) -> dict[str, Any]:
    league = _get_league_or_404(slug)
    if user.get("role") != "superadmin" and league.get("owner_user_id") != user["id"]:
        raise HTTPException(
            status_code=403,
            detail="You do not have admin access to this league.",
        )
    return league


def _enrich_events(
    events: list[dict[str, Any]],
    teams: list[dict[str, Any]],
    players: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    team_map = {int(t["id"]): t for t in teams}
    player_map = {int(p["id"]): p for p in players}
    enriched = []
    for ev in sorted(events, key=lambda e: (int(e.get("minute") or 0), int(e.get("id") or 0))):
        team = team_map.get(int(ev["team_id"]), {})
        player = player_map.get(int(ev["player_id"])) if ev.get("player_id") else None
        assist = (
            player_map.get(int(ev["assist_player_id"]))
            if ev.get("assist_player_id")
            else None
        )
        enriched.append(
            {
                **ev,
                "team_name": team.get("name", ""),
                "team_short_name": team.get("short_name", ""),
                "player_name": player.get("name") if player else None,
                "assist_player_name": assist.get("name") if assist else None,
            }
        )
    return enriched


def _get_default_league() -> dict[str, Any]:
    leagues = db.select("leagues", order_by="id", limit=1)
    if not leagues:
        raise HTTPException(status_code=404, detail="No leagues exist yet.")
    return leagues[0]


# --------------------------------------------------
# 5. SYSTEM & HEALTH ENDPOINTS
# --------------------------------------------------


@app.get("/")
def home():
    return {
        "message": "LeaguePulse SaaS API is running!",
        "status": "success",
        "db_mode": DB_MODE,
    }


@app.get("/api/health")
def health_check():
    leagues = db.select("leagues")
    return {
        "status": "healthy",
        "service": "LeaguePulse SaaS Backend",
        "db_mode": DB_MODE,
        "supabase_configured": DB_MODE == "supabase",
        "leagues_count": len(leagues),
    }


# --------------------------------------------------
# 6. AUTHENTICATION & SELF-SERVE ONBOARDING
# --------------------------------------------------


@app.post("/api/auth/register")
def register_organizer(body: RegisterRequest):
    email = body.email.strip().lower()
    if db.select("users", {"email": email}, limit=1):
        raise HTTPException(status_code=409, detail="An account with this email already exists.")

    user = db.insert(
        "users",
        {
            "email": email,
            "password_hash": hash_password(body.password),
            "full_name": body.full_name.strip(),
            "role": "league_admin",
        },
    )

    created_league = None
    if body.league_name and body.league_name.strip():
        slug = _unique_league_slug(body.league_name)
        created_league = db.insert(
            "leagues",
            {
                "slug": slug,
                "name": body.league_name.strip(),
                "tagline": f"Official portal for {body.league_name.strip()}",
                "season_name": body.season_name.strip() or "Season 2026",
                "city": body.city.strip(),
                "format": body.format.strip() or "11v11",
                "primary_color": "#98f267",
                "points_win": 3,
                "points_draw": 1,
                "points_loss": 0,
                "promotion_spots": 2,
                "relegation_spots": 1,
                "registration_open": True,
                "entry_fee_text": "Contact Organizer",
                "owner_user_id": user["id"],
                "status": "active",
            },
        )

    token = _issue_token(user)
    owned = db.select("leagues", {"owner_user_id": user["id"]}, order_by="id")
    return {
        "status": "success",
        "token": token,
        "user": _public_user(user),
        "leagues": owned,
        "created_league": created_league,
    }


@app.post("/api/auth/login")
def login(body: LoginRequest):
    email = body.email.strip().lower()
    users = db.select("users", {"email": email}, limit=1)
    if not users or not verify_password(body.password, users[0]["password_hash"]):
        raise HTTPException(status_code=401, detail="Invalid email or password.")

    user = users[0]
    token = _issue_token(user)
    leagues = (
        db.select("leagues", order_by="id")
        if user["role"] == "superadmin"
        else db.select("leagues", {"owner_user_id": user["id"]}, order_by="id")
    )
    return {
        "status": "success",
        "token": token,
        "user": _public_user(user),
        "leagues": leagues,
    }


@app.get("/api/auth/me")
def get_me(user: dict[str, Any] = Depends(get_current_user)):
    leagues = (
        db.select("leagues", order_by="id")
        if user["role"] == "superadmin"
        else db.select("leagues", {"owner_user_id": user["id"]}, order_by="id")
    )
    return {
        "status": "success",
        "user": _public_user(user),
        "leagues": leagues,
    }


# --------------------------------------------------
# 7. PUBLIC SAAS & LEAGUE PORTAL ENDPOINTS
# --------------------------------------------------


@app.get("/api/leagues")
def list_public_leagues():
    leagues = db.select("leagues", {"status": "active"}, order_by="id")
    all_teams = db.select("teams")
    all_matches = db.select("matches")

    enriched = []
    for league in leagues:
        lid = league["id"]
        l_teams = [t for t in all_teams if t["league_id"] == lid]
        l_matches = [m for m in all_matches if m["league_id"] == lid]
        completed = [m for m in l_matches if is_finished(m.get("status"))]
        live = [m for m in l_matches if str(m.get("status", "")).upper() == "LIVE"]
        enriched.append(
            {
                **league,
                "team_count": len(l_teams),
                "match_count": len(l_matches),
                "completed_count": len(completed),
                "live_count": len(live),
            }
        )
    return {"status": "success", "count": len(enriched), "leagues": enriched}


@app.get("/api/leagues/{slug}")
def get_league_portal(slug: str):
    league = _get_league_or_404(slug)
    lid = league["id"]
    teams = db.select("teams", {"league_id": lid}, order_by="name")
    players = db.select("players", {"league_id": lid}, order_by="jersey_number")
    matches = db.select("matches", {"league_id": lid}, order_by="matchweek")
    events = db.select("match_events", {"league_id": lid}, order_by="minute")

    standings = compute_standings(league, teams, matches, events)
    player_stats = compute_player_stats(teams, players, events)
    enriched_events = _enrich_events(events, teams, players)

    # Group events by match_id for quick frontend consumption
    events_by_match: dict[int, list[dict[str, Any]]] = {}
    for ev in enriched_events:
        events_by_match.setdefault(int(ev["match_id"]), []).append(ev)

    matches_with_events = [
        {**m, "events": events_by_match.get(int(m["id"]), [])}
        for m in matches
    ]

    # Attach player stats & roster to each team
    pstat_map = {p["player_id"]: p for p in player_stats["players"]}
    standing_map = {s["team_id"]: s for s in standings}
    teams_full = []
    for t in teams:
        tid = int(t["id"])
        roster = [
            pstat_map.get(int(p["id"]), p)
            for p in players
            if int(p["team_id"]) == tid
        ]
        teams_full.append(
            {
                **t,
                "record": standing_map.get(tid),
                "roster": roster,
            }
        )

    return {
        "status": "success",
        "league": league,
        "standings": standings,
        "matches": matches_with_events,
        "teams": teams_full,
        "top_scorers": player_stats["top_scorers"],
        "discipline": player_stats["discipline"],
    }


@app.get("/api/leagues/{slug}/standings")
def get_league_standings(slug: str):
    league = _get_league_or_404(slug)
    lid = league["id"]
    teams = db.select("teams", {"league_id": lid}, order_by="id")
    matches = db.select("matches", {"league_id": lid}, order_by="id")
    events = db.select("match_events", {"league_id": lid})
    standings = compute_standings(league, teams, matches, events)
    return {"status": "success", "count": len(standings), "standings": standings}


@app.get("/api/leagues/{slug}/matches")
def get_league_matches(slug: str):
    league = _get_league_or_404(slug)
    lid = league["id"]
    teams = db.select("teams", {"league_id": lid})
    players = db.select("players", {"league_id": lid})
    matches = db.select("matches", {"league_id": lid}, order_by="matchweek")
    events = db.select("match_events", {"league_id": lid}, order_by="minute")
    enriched_events = _enrich_events(events, teams, players)
    events_by_match: dict[int, list[dict[str, Any]]] = {}
    for ev in enriched_events:
        events_by_match.setdefault(int(ev["match_id"]), []).append(ev)
    return {
        "status": "success",
        "count": len(matches),
        "matches": [{**m, "events": events_by_match.get(int(m["id"]), [])} for m in matches],
    }


@app.get("/api/leagues/{slug}/scorers")
def get_league_scorers(slug: str):
    league = _get_league_or_404(slug)
    lid = league["id"]
    teams = db.select("teams", {"league_id": lid})
    players = db.select("players", {"league_id": lid})
    events = db.select("match_events", {"league_id": lid})
    stats = compute_player_stats(teams, players, events)
    return {
        "status": "success",
        "top_scorers": stats["top_scorers"],
        "discipline": stats["discipline"],
    }


@app.post("/api/leagues/{slug}/register-team")
def submit_team_registration(slug: str, body: TeamRegistrationRequest):
    league = _get_league_or_404(slug)
    if not league.get("registration_open"):
        raise HTTPException(
            status_code=400,
            detail="Team registration is currently closed for this league.",
        )

    existing_teams = db.select("teams", {"league_id": league["id"]})
    if any(t["name"].strip().lower() == body.team_name.strip().lower() for t in existing_teams):
        raise HTTPException(
            status_code=409,
            detail="A team with this name is already registered in this league.",
        )

    short = (body.short_name.strip() or body.team_name.strip()[:3]).upper()
    reg = db.insert(
        "team_registrations",
        {
            "league_id": league["id"],
            "team_name": body.team_name.strip(),
            "short_name": short,
            "captain_name": body.captain_name.strip(),
            "captain_email": body.captain_email.strip().lower(),
            "captain_phone": body.captain_phone.strip(),
            "home_ground": body.home_ground.strip(),
            "players_json": json.dumps([p.model_dump() for p in body.players]),
            "notes": body.notes.strip(),
            "status": "pending",
        },
    )
    return {
        "status": "success",
        "message": "Registration submitted! Waiting for league organizer approval.",
        "registration": reg,
    }


@app.post("/api/inquiries")
def submit_saas_inquiry(body: InquiryRequest):
    inquiry = db.insert(
        "league_inquiries",
        {
            "league_name": body.league_name.strip(),
            "organizer_name": body.organizer_name.strip(),
            "email": body.email.strip().lower(),
            "phone": body.phone.strip(),
            "city": body.city.strip(),
            "plan": body.plan.strip() or "Pro League",
            "team_count": body.team_count,
            "message": body.message.strip(),
            "status": "new",
        },
    )
    return {
        "status": "success",
        "message": "Thanks! Your league setup inquiry has been received.",
        "inquiry": inquiry,
    }


# --------------------------------------------------
# 8. LEGACY COMPATIBILITY ENDPOINTS
# --------------------------------------------------


@app.get("/api/teams")
def legacy_get_teams():
    league = _get_default_league()
    teams = db.select("teams", {"league_id": league["id"]}, order_by="id")
    return {"status": "success", "count": len(teams), "teams": teams}


@app.get("/api/standings")
def legacy_get_standings():
    league = _get_default_league()
    return get_league_standings(league["slug"])


@app.get("/api/matches")
def legacy_get_matches():
    league = _get_default_league()
    return get_league_matches(league["slug"])


# --------------------------------------------------
# 9. PROTECTED LEAGUE ADMIN ENDPOINTS
# --------------------------------------------------


@app.get("/api/admin/leagues")
def admin_list_leagues(user: dict[str, Any] = Depends(get_current_user)):
    leagues = (
        db.select("leagues", order_by="id")
        if user["role"] == "superadmin"
        else db.select("leagues", {"owner_user_id": user["id"]}, order_by="id")
    )
    return {"status": "success", "leagues": leagues}


@app.post("/api/admin/leagues")
def admin_create_league(
    body: CreateLeagueRequest, user: dict[str, Any] = Depends(get_current_user)
):
    slug = _unique_league_slug(body.name)
    league = db.insert(
        "leagues",
        {
            "slug": slug,
            "name": body.name.strip(),
            "tagline": body.tagline.strip(),
            "season_name": body.season_name.strip(),
            "city": body.city.strip(),
            "format": body.format.strip(),
            "primary_color": body.primary_color.strip() or "#98f267",
            "points_win": body.points_win,
            "points_draw": body.points_draw,
            "points_loss": body.points_loss,
            "promotion_spots": body.promotion_spots,
            "relegation_spots": body.relegation_spots,
            "registration_open": body.registration_open,
            "entry_fee_text": body.entry_fee_text.strip(),
            "owner_user_id": user["id"],
            "status": "active",
        },
    )
    return {"status": "success", "league": league}


@app.patch("/api/admin/leagues/{slug}")
def admin_update_league(
    slug: str,
    body: UpdateLeagueRequest,
    user: dict[str, Any] = Depends(get_current_user),
):
    league = _require_league_owner(slug, user)
    updates = body.model_dump(exclude_none=True)
    if "name" in updates:
        updates["name"] = updates["name"].strip()
    updated = db.update("leagues", league["id"], updates)
    return {"status": "success", "league": updated}


@app.post("/api/admin/leagues/{slug}/teams")
def admin_create_team(
    slug: str,
    body: TeamRequest,
    user: dict[str, Any] = Depends(get_current_user),
):
    league = _require_league_owner(slug, user)
    existing = db.select("teams", {"league_id": league["id"]})
    if any(t["name"].strip().lower() == body.name.strip().lower() for t in existing):
        raise HTTPException(status_code=409, detail="Team name already exists in this league.")
    short = (body.short_name.strip() or body.name.strip()[:3]).upper()
    team = db.insert(
        "teams",
        {
            "league_id": league["id"],
            "name": body.name.strip(),
            "short_name": short,
            "badge_color": body.badge_color.strip() or league["primary_color"],
            "coach_name": body.coach_name.strip(),
            "home_ground": body.home_ground.strip(),
            "contact_email": body.contact_email.strip(),
        },
    )
    return {"status": "success", "team": team}


@app.patch("/api/admin/leagues/{slug}/teams/{team_id}")
def admin_update_team(
    slug: str,
    team_id: int,
    body: TeamRequest,
    user: dict[str, Any] = Depends(get_current_user),
):
    league = _require_league_owner(slug, user)
    teams = db.select("teams", {"id": team_id, "league_id": league["id"]}, limit=1)
    if not teams:
        raise HTTPException(status_code=404, detail="Team not found in this league.")
    short = (body.short_name.strip() or body.name.strip()[:3]).upper()
    updated = db.update(
        "teams",
        team_id,
        {
            "name": body.name.strip(),
            "short_name": short,
            "badge_color": body.badge_color.strip() or teams[0]["badge_color"],
            "coach_name": body.coach_name.strip(),
            "home_ground": body.home_ground.strip(),
            "contact_email": body.contact_email.strip(),
        },
    )
    # Keep denormalized team names on matches in sync
    for m in db.select("matches", {"league_id": league["id"], "home_team_id": team_id}):
        db.update("matches", m["id"], {"home_team": updated["name"]})
    for m in db.select("matches", {"league_id": league["id"], "away_team_id": team_id}):
        db.update("matches", m["id"], {"away_team": updated["name"]})
    return {"status": "success", "team": updated}


@app.delete("/api/admin/leagues/{slug}/teams/{team_id}")
def admin_delete_team(
    slug: str,
    team_id: int,
    user: dict[str, Any] = Depends(get_current_user),
):
    league = _require_league_owner(slug, user)
    teams = db.select("teams", {"id": team_id, "league_id": league["id"]}, limit=1)
    if not teams:
        raise HTTPException(status_code=404, detail="Team not found in this league.")
    db.delete("teams", {"id": team_id, "league_id": league["id"]})
    return {"status": "success"}


@app.post("/api/admin/leagues/{slug}/teams/{team_id}/players")
def admin_create_player(
    slug: str,
    team_id: int,
    body: PlayerRequest,
    user: dict[str, Any] = Depends(get_current_user),
):
    league = _require_league_owner(slug, user)
    teams = db.select("teams", {"id": team_id, "league_id": league["id"]}, limit=1)
    if not teams:
        raise HTTPException(status_code=404, detail="Team not found in this league.")
    player = db.insert(
        "players",
        {
            "league_id": league["id"],
            "team_id": team_id,
            "name": body.name.strip(),
            "jersey_number": body.jersey_number,
            "position": body.position,
        },
    )
    return {"status": "success", "player": player}


@app.delete("/api/admin/leagues/{slug}/players/{player_id}")
def admin_delete_player(
    slug: str,
    player_id: int,
    user: dict[str, Any] = Depends(get_current_user),
):
    league = _require_league_owner(slug, user)
    deleted = db.delete("players", {"id": player_id, "league_id": league["id"]})
    if not deleted:
        raise HTTPException(status_code=404, detail="Player not found.")
    return {"status": "success"}


@app.post("/api/admin/leagues/{slug}/matches")
def admin_create_match(
    slug: str,
    body: MatchCreateRequest,
    user: dict[str, Any] = Depends(get_current_user),
):
    league = _require_league_owner(slug, user)
    if body.home_team_id == body.away_team_id:
        raise HTTPException(status_code=400, detail="Home and away teams must be different.")
    home = db.select("teams", {"id": body.home_team_id, "league_id": league["id"]}, limit=1)
    away = db.select("teams", {"id": body.away_team_id, "league_id": league["id"]}, limit=1)
    if not home or not away:
        raise HTTPException(status_code=404, detail="Selected teams must belong to this league.")

    match = db.insert(
        "matches",
        {
            "league_id": league["id"],
            "matchweek": body.matchweek,
            "home_team_id": home[0]["id"],
            "away_team_id": away[0]["id"],
            "home_team": home[0]["name"],
            "away_team": away[0]["name"],
            "home_score": body.home_score,
            "away_score": body.away_score,
            "status": body.status,
            "match_date": body.match_date or datetime.now(timezone.utc).isoformat(),
            "venue": body.venue.strip() or home[0].get("home_ground") or "",
            "referee": body.referee.strip(),
            "notes": "",
        },
    )
    return {"status": "success", "match": match}


@app.patch("/api/admin/leagues/{slug}/matches/{match_id}")
def admin_update_match(
    slug: str,
    match_id: int,
    body: MatchUpdateRequest,
    user: dict[str, Any] = Depends(get_current_user),
):
    league = _require_league_owner(slug, user)
    matches = db.select("matches", {"id": match_id, "league_id": league["id"]}, limit=1)
    if not matches:
        raise HTTPException(status_code=404, detail="Match not found.")

    updates = body.model_dump(exclude_unset=True)
    # If transitioning to LIVE or FULL TIME without explicit scores, default None -> 0
    target_status = updates.get("status", matches[0]["status"])
    if target_status in ("LIVE", "FULL TIME"):
        if updates.get("home_score") is None and matches[0]["home_score"] is None:
            updates["home_score"] = 0
        if updates.get("away_score") is None and matches[0]["away_score"] is None:
            updates["away_score"] = 0

    updated = db.update("matches", match_id, updates)
    return {"status": "success", "match": updated}


@app.delete("/api/admin/leagues/{slug}/matches/{match_id}")
def admin_delete_match(
    slug: str,
    match_id: int,
    user: dict[str, Any] = Depends(get_current_user),
):
    league = _require_league_owner(slug, user)
    deleted = db.delete("matches", {"id": match_id, "league_id": league["id"]})
    if not deleted:
        raise HTTPException(status_code=404, detail="Match not found.")
    return {"status": "success"}


@app.post("/api/admin/leagues/{slug}/generate-fixtures")
def admin_generate_fixtures(
    slug: str,
    body: GenerateFixturesRequest,
    user: dict[str, Any] = Depends(get_current_user),
):
    league = _require_league_owner(slug, user)
    teams = db.select("teams", {"league_id": league["id"]}, order_by="id")
    if len(teams) < 2:
        raise HTTPException(
            status_code=400,
            detail="Add at least 2 teams to this league before generating fixtures.",
        )

    if body.clear_existing_scheduled:
        existing_matches = db.select("matches", {"league_id": league["id"]})
        for m in existing_matches:
            if str(m.get("status", "")).upper() == "SCHEDULED":
                db.delete("matches", {"id": m["id"], "league_id": league["id"]})

    fixtures = generate_round_robin_fixtures(
        teams=teams,
        double_round_robin=body.double_round_robin,
        start_date_str=body.start_date,
        days_between_rounds=body.days_between_rounds,
        default_venue=body.default_venue.strip(),
    )

    created = []
    for item in fixtures:
        created.append(db.insert("matches", {"league_id": league["id"], **item}))

    return {
        "status": "success",
        "generated_count": len(created),
        "matches": created,
    }


@app.post("/api/admin/leagues/{slug}/matches/{match_id}/events")
def admin_add_match_event(
    slug: str,
    match_id: int,
    body: MatchEventRequest,
    user: dict[str, Any] = Depends(get_current_user),
):
    league = _require_league_owner(slug, user)
    matches = db.select("matches", {"id": match_id, "league_id": league["id"]}, limit=1)
    if not matches:
        raise HTTPException(status_code=404, detail="Match not found.")
    match = matches[0]
    if body.team_id not in (match["home_team_id"], match["away_team_id"]):
        raise HTTPException(status_code=400, detail="Team does not belong to this match.")

    event = db.insert(
        "match_events",
        {
            "league_id": league["id"],
            "match_id": match_id,
            "team_id": body.team_id,
            "player_id": body.player_id,
            "assist_player_id": body.assist_player_id,
            "event_type": body.event_type,
            "minute": body.minute,
        },
    )

    updated_match = match
    if body.sync_score and body.event_type in ("GOAL", "PENALTY_GOAL", "OWN_GOAL"):
        all_events = db.select("match_events", {"match_id": match_id})
        hs, as_ = calculate_match_score_from_events(
            match["home_team_id"], match["away_team_id"], all_events
        )
        patch_data: dict[str, Any] = {"home_score": hs, "away_score": as_}
        if match["status"] == "SCHEDULED":
            patch_data["status"] = "LIVE"
        updated_match = db.update("matches", match_id, patch_data)

    return {"status": "success", "event": event, "match": updated_match}


@app.delete("/api/admin/leagues/{slug}/matches/{match_id}/events/{event_id}")
def admin_delete_match_event(
    slug: str,
    match_id: int,
    event_id: int,
    sync_score: bool = True,
    user: dict[str, Any] = Depends(get_current_user),
):
    league = _require_league_owner(slug, user)
    matches = db.select("matches", {"id": match_id, "league_id": league["id"]}, limit=1)
    if not matches:
        raise HTTPException(status_code=404, detail="Match not found.")
    match = matches[0]
    deleted = db.delete(
        "match_events",
        {"id": event_id, "match_id": match_id, "league_id": league["id"]},
    )
    if not deleted:
        raise HTTPException(status_code=404, detail="Match event not found.")

    updated_match = match
    if sync_score:
        remaining = db.select("match_events", {"match_id": match_id})
        if remaining or match["status"] in ("LIVE", "FULL TIME"):
            hs, as_ = calculate_match_score_from_events(
                match["home_team_id"], match["away_team_id"], remaining
            )
            updated_match = db.update("matches", match_id, {"home_score": hs, "away_score": as_})

    return {"status": "success", "match": updated_match}


@app.get("/api/admin/leagues/{slug}/registrations")
def admin_list_registrations(
    slug: str, user: dict[str, Any] = Depends(get_current_user)
):
    league = _require_league_owner(slug, user)
    regs = db.select("team_registrations", {"league_id": league["id"]}, order_by="id", desc=True)
    parsed = []
    for r in regs:
        try:
            players_list = json.loads(r.get("players_json") or "[]")
        except Exception:
            players_list = []
        parsed.append({**r, "players": players_list})
    return {"status": "success", "registrations": parsed}


@app.post("/api/admin/leagues/{slug}/registrations/{reg_id}/decision")
def admin_decide_registration(
    slug: str,
    reg_id: int,
    body: RegistrationDecisionRequest,
    user: dict[str, Any] = Depends(get_current_user),
):
    league = _require_league_owner(slug, user)
    regs = db.select(
        "team_registrations",
        {"id": reg_id, "league_id": league["id"]},
        limit=1,
    )
    if not regs:
        raise HTTPException(status_code=404, detail="Registration not found.")
    reg = regs[0]
    if reg["status"] != "pending":
        raise HTTPException(status_code=400, detail="Registration has already been processed.")

    created_team = None
    if body.decision == "approved":
        existing = db.select("teams", {"league_id": league["id"]})
        if any(t["name"].strip().lower() == reg["team_name"].strip().lower() for t in existing):
            raise HTTPException(
                status_code=409,
                detail="A team with this name already exists in the league.",
            )
        created_team = db.insert(
            "teams",
            {
                "league_id": league["id"],
                "name": reg["team_name"],
                "short_name": reg["short_name"] or reg["team_name"][:3].upper(),
                "badge_color": league["primary_color"],
                "coach_name": reg["captain_name"],
                "home_ground": reg["home_ground"],
                "contact_email": reg["captain_email"],
            },
        )
        try:
            players_list = json.loads(reg.get("players_json") or "[]")
        except Exception:
            players_list = []
        for p in players_list:
            if isinstance(p, dict) and p.get("name"):
                db.insert(
                    "players",
                    {
                        "league_id": league["id"],
                        "team_id": created_team["id"],
                        "name": str(p["name"]).strip(),
                        "jersey_number": int(p.get("jersey_number") or 0),
                        "position": p.get("position") if p.get("position") in ("GK", "DEF", "MID", "FWD") else "MID",
                    },
                )

    updated = db.update("team_registrations", reg_id, {"status": body.decision})
    return {
        "status": "success",
        "registration": updated,
        "created_team": created_team,
    }


@app.get("/api/admin/inquiries")
def admin_list_inquiries(user: dict[str, Any] = Depends(get_current_user)):
    if user["role"] != "superadmin":
        raise HTTPException(status_code=403, detail="Superadmin access required.")
    inquiries = db.select("league_inquiries", order_by="id", desc=True)
    return {"status": "success", "inquiries": inquiries}


@app.patch("/api/admin/inquiries/{inq_id}")
def admin_update_inquiry(
    inq_id: int,
    body: InquiryUpdateRequest,
    user: dict[str, Any] = Depends(get_current_user),
):
    if user["role"] != "superadmin":
        raise HTTPException(status_code=403, detail="Superadmin access required.")
    updated = db.update("league_inquiries", inq_id, {"status": body.status})
    if not updated:
        raise HTTPException(status_code=404, detail="Inquiry not found.")
    return {"status": "success", "inquiry": updated}
