"""Core football league calculations: standings, Golden Boot, and round-robin scheduling."""

from __future__ import annotations

import re
from datetime import datetime, timedelta, timezone
from typing import Any

FINISHED_STATUSES = {"COMPLETED", "FINISHED", "FULL TIME", "FT"}


def slugify(text: str) -> str:
    """Convert an arbitrary league name into a URL-safe slug."""
    cleaned = re.sub(r"[^a-z0-9]+", "-", text.strip().lower()).strip("-")
    return cleaned or "local-league"


def is_finished(status: str | None) -> bool:
    return str(status or "").strip().upper() in FINISHED_STATUSES


def compute_standings(
    league: dict[str, Any],
    teams: list[dict[str, Any]],
    matches: list[dict[str, Any]],
    events: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Compute full league table from approved teams, completed matches, and card events."""
    pts_win = int(league.get("points_win", 3))
    pts_draw = int(league.get("points_draw", 1))
    pts_loss = int(league.get("points_loss", 0))

    table: dict[int, dict[str, Any]] = {}
    for team in teams:
        tid = int(team["id"])
        table[tid] = {
            "team_id": tid,
            "team_name": team["name"],
            "short_name": team.get("short_name") or team["name"][:3].upper(),
            "badge_color": team.get("badge_color") or league.get("primary_color") or "#98f267",
            "coach_name": team.get("coach_name") or "",
            "home_ground": team.get("home_ground") or "",
            "played": 0,
            "wins": 0,
            "draws": 0,
            "losses": 0,
            "goals_for": 0,
            "goals_against": 0,
            "goal_difference": 0,
            "points": 0,
            "clean_sheets": 0,
            "yellow_cards": 0,
            "red_cards": 0,
            "form": [],
        }

    # Sort completed matches chronologically so recent form reflects match order
    finished_matches = [
        m
        for m in matches
        if is_finished(m.get("status"))
        and m.get("home_score") is not None
        and m.get("away_score") is not None
    ]
    finished_matches.sort(
        key=lambda m: (
            int(m.get("matchweek") or 0),
            str(m.get("match_date") or ""),
            int(m.get("id") or 0),
        )
    )

    for match in finished_matches:
        hid = int(match["home_team_id"])
        aid = int(match["away_team_id"])
        hs = int(match["home_score"])
        as_ = int(match["away_score"])

        if hid in table:
            h = table[hid]
            h["played"] += 1
            h["goals_for"] += hs
            h["goals_against"] += as_
            if as_ == 0:
                h["clean_sheets"] += 1
            if hs > as_:
                h["wins"] += 1
                h["points"] += pts_win
                h["form"].append("W")
            elif hs == as_:
                h["draws"] += 1
                h["points"] += pts_draw
                h["form"].append("D")
            else:
                h["losses"] += 1
                h["points"] += pts_loss
                h["form"].append("L")

        if aid in table:
            a = table[aid]
            a["played"] += 1
            a["goals_for"] += as_
            a["goals_against"] += hs
            if hs == 0:
                a["clean_sheets"] += 1
            if as_ > hs:
                a["wins"] += 1
                a["points"] += pts_win
                a["form"].append("W")
            elif as_ == hs:
                a["draws"] += 1
                a["points"] += pts_draw
                a["form"].append("D")
            else:
                a["losses"] += 1
                a["points"] += pts_loss
                a["form"].append("L")

    for ev in events:
        tid = ev.get("team_id")
        if tid is None or int(tid) not in table:
            continue
        etype = str(ev.get("event_type") or "").upper()
        if etype == "YELLOW_CARD":
            table[int(tid)]["yellow_cards"] += 1
        elif etype == "RED_CARD":
            table[int(tid)]["red_cards"] += 1

    rows = list(table.values())
    for row in rows:
        row["goal_difference"] = row["goals_for"] - row["goals_against"]
        row["form"] = row["form"][-5:]

    rows.sort(
        key=lambda r: (
            -r["points"],
            -r["goal_difference"],
            -r["goals_for"],
            -r["wins"],
            r["team_name"].lower(),
        )
    )

    promo = max(0, int(league.get("promotion_spots", 0) or 0))
    releg = max(0, int(league.get("relegation_spots", 0) or 0))
    total = len(rows)
    for idx, row in enumerate(rows):
        rank = idx + 1
        row["position"] = rank
        if promo > 0 and rank <= promo:
            row["zone"] = "promotion"
        elif releg > 0 and total > promo and rank > total - releg:
            row["zone"] = "relegation"
        else:
            row["zone"] = "mid"

    return rows


def compute_player_stats(
    teams: list[dict[str, Any]],
    players: list[dict[str, Any]],
    events: list[dict[str, Any]],
) -> dict[str, Any]:
    """Compute Golden Boot, assist leaders, and discipline stats for a league."""
    team_map = {int(t["id"]): t for t in teams}
    stats: dict[int, dict[str, Any]] = {}

    for p in players:
        pid = int(p["id"])
        tid = int(p["team_id"])
        team = team_map.get(tid, {})
        stats[pid] = {
            "player_id": pid,
            "player_name": p["name"],
            "jersey_number": int(p.get("jersey_number") or 0),
            "position": p.get("position") or "MID",
            "team_id": tid,
            "team_name": team.get("name", "Unknown"),
            "team_short_name": team.get("short_name") or team.get("name", "")[:3].upper(),
            "badge_color": team.get("badge_color") or "#98f267",
            "goals": 0,
            "penalty_goals": 0,
            "own_goals": 0,
            "assists": 0,
            "yellow_cards": 0,
            "red_cards": 0,
        }

    for ev in events:
        etype = str(ev.get("event_type") or "").upper()
        pid = ev.get("player_id")
        aid = ev.get("assist_player_id")

        if pid is not None and int(pid) in stats:
            ps = stats[int(pid)]
            if etype == "GOAL":
                ps["goals"] += 1
            elif etype == "PENALTY_GOAL":
                ps["goals"] += 1
                ps["penalty_goals"] += 1
            elif etype == "OWN_GOAL":
                ps["own_goals"] += 1
            elif etype == "YELLOW_CARD":
                ps["yellow_cards"] += 1
            elif etype == "RED_CARD":
                ps["red_cards"] += 1

        if aid is not None and int(aid) in stats and etype in ("GOAL", "PENALTY_GOAL"):
            stats[int(aid)]["assists"] += 1

    all_players = list(stats.values())

    top_scorers = sorted(
        [p for p in all_players if p["goals"] > 0 or p["assists"] > 0],
        key=lambda p: (-p["goals"], -p["assists"], p["player_name"].lower()),
    )

    discipline = sorted(
        [p for p in all_players if p["yellow_cards"] > 0 or p["red_cards"] > 0],
        key=lambda p: (-p["red_cards"], -p["yellow_cards"], p["player_name"].lower()),
    )

    return {
        "players": all_players,
        "top_scorers": top_scorers,
        "discipline": discipline,
    }


def calculate_match_score_from_events(
    home_team_id: int,
    away_team_id: int,
    events: list[dict[str, Any]],
) -> tuple[int, int]:
    """Derive home_score and away_score from a match's goal/own-goal events."""
    home_score = 0
    away_score = 0
    for ev in events:
        etype = str(ev.get("event_type") or "").upper()
        tid = int(ev.get("team_id") or 0)
        if etype in ("GOAL", "PENALTY_GOAL"):
            if tid == home_team_id:
                home_score += 1
            elif tid == away_team_id:
                away_score += 1
        elif etype == "OWN_GOAL":
            if tid == home_team_id:
                away_score += 1
            elif tid == away_team_id:
                home_score += 1
    return home_score, away_score


def generate_round_robin_fixtures(
    teams: list[dict[str, Any]],
    double_round_robin: bool = False,
    start_date_str: str | None = None,
    days_between_rounds: int = 7,
    default_venue: str = "",
) -> list[dict[str, Any]]:
    """Generate balanced round-robin fixtures using the circle (Berger) method."""
    if len(teams) < 2:
        raise ValueError("At least 2 teams are required to generate a schedule.")

    if start_date_str:
        try:
            start_dt = datetime.fromisoformat(start_date_str.replace("Z", "+00:00"))
        except ValueError:
            start_dt = datetime.now(timezone.utc) + timedelta(days=3)
    else:
        start_dt = datetime.now(timezone.utc) + timedelta(days=3)

    if start_dt.tzinfo is None:
        start_dt = start_dt.replace(tzinfo=timezone.utc)
    start_dt = start_dt.replace(hour=16, minute=0, second=0, microsecond=0)

    pool: list[dict[str, Any] | None] = list(teams)
    if len(pool) % 2 == 1:
        pool.append(None)  # Bye slot

    num_teams = len(pool)
    rounds_per_leg = num_teams - 1
    matches_per_round = num_teams // 2

    first_leg: list[dict[str, Any]] = []
    rotating = pool[1:]
    fixed = pool[0]

    for round_idx in range(rounds_per_leg):
        current = [fixed] + rotating
        matchweek = round_idx + 1
        slot_idx = 0
        for i in range(matches_per_round):
            t1 = current[i]
            t2 = current[num_teams - 1 - i]
            if t1 is None or t2 is None:
                continue

            # Alternate home/away fairness across rounds
            if (round_idx + i) % 2 == 0:
                home, away = t1, t2
            else:
                home, away = t2, t1

            kickoff = start_dt + timedelta(
                days=round_idx * max(1, days_between_rounds),
                hours=slot_idx * 2,
            )
            slot_idx += 1

            first_leg.append(
                {
                    "matchweek": matchweek,
                    "home_team_id": int(home["id"]),
                    "away_team_id": int(away["id"]),
                    "home_team": home["name"],
                    "away_team": away["name"],
                    "home_score": None,
                    "away_score": None,
                    "status": "SCHEDULED",
                    "match_date": kickoff.isoformat(),
                    "venue": default_venue or home.get("home_ground") or "",
                    "referee": "",
                    "notes": "",
                }
            )

        # Rotate clockwise: move last element to front of rotating list
        rotating = [rotating[-1]] + rotating[:-1]

    if not double_round_robin:
        return first_leg

    second_leg: list[dict[str, Any]] = []
    for item in first_leg:
        mw = item["matchweek"] + rounds_per_leg
        orig_dt = datetime.fromisoformat(item["match_date"])
        return_dt = orig_dt + timedelta(days=rounds_per_leg * max(1, days_between_rounds))
        second_leg.append(
            {
                "matchweek": mw,
                "home_team_id": item["away_team_id"],
                "away_team_id": item["home_team_id"],
                "home_team": item["away_team"],
                "away_team": item["home_team"],
                "home_score": None,
                "away_score": None,
                "status": "SCHEDULED",
                "match_date": return_dt.isoformat(),
                "venue": default_venue or "",
                "referee": "",
                "notes": "",
            }
        )

    return first_leg + second_leg
