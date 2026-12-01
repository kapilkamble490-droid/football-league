"""Database adapter supporting both local SQLite (dev/demo) and Supabase."""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import secrets
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Iterator

from supabase import Client, create_client

BASE_DIR = Path(__file__).resolve().parent
DEFAULT_SQLITE_PATH = BASE_DIR / "leaguepulse.db"

ALLOWED_TABLES = {
    "users",
    "leagues",
    "teams",
    "players",
    "matches",
    "match_events",
    "team_registrations",
    "league_inquiries",
}

BOOL_COLUMNS = {"registration_open"}


def hash_password(password: str, salt: str | None = None) -> str:
    """Hash a plaintext password using PBKDF2-HMAC-SHA256."""
    actual_salt = salt or secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac(
        "sha256", password.encode("utf-8"), actual_salt.encode("utf-8"), 120_000
    ).hex()
    return f"{actual_salt}${digest}"


def verify_password(password: str, stored_hash: str) -> bool:
    """Verify a plaintext password against a stored PBKDF2 hash."""
    if "$" not in stored_hash:
        return False
    salt, expected = stored_hash.split("$", 1)
    candidate = hash_password(password, salt).split("$", 1)[1]
    return hmac.compare_digest(candidate, expected)


def _normalize_row(row: dict[str, Any]) -> dict[str, Any]:
    """Normalize SQLite row types (e.g. 0/1 booleans) to match Postgres/JSON."""
    normalized = dict(row)
    for col in BOOL_COLUMNS:
        if col in normalized and normalized[col] is not None:
            normalized[col] = bool(normalized[col])
    return normalized


class SQLiteStore:
    """Thread-safe local SQLite store mirroring the Supabase schema."""

    def __init__(self, db_path: Path | str = DEFAULT_SQLITE_PATH) -> None:
        self.db_path = str(db_path)
        self._init_schema()
        self._seed_demo_data()

    @contextmanager
    def _connect(self) -> Iterator[sqlite3.Connection]:
        conn = sqlite3.connect(self.db_path, check_same_thread=False)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON")
        try:
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    def _init_schema(self) -> None:
        ddl = """
        CREATE TABLE IF NOT EXISTS users (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          email TEXT NOT NULL UNIQUE,
          password_hash TEXT NOT NULL,
          full_name TEXT NOT NULL,
          role TEXT NOT NULL DEFAULT 'league_admin',
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS leagues (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          slug TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          tagline TEXT NOT NULL DEFAULT 'Local Football League',
          season_name TEXT NOT NULL DEFAULT 'Season 2026',
          city TEXT NOT NULL DEFAULT '',
          format TEXT NOT NULL DEFAULT '11v11',
          primary_color TEXT NOT NULL DEFAULT '#98f267',
          points_win INTEGER NOT NULL DEFAULT 3,
          points_draw INTEGER NOT NULL DEFAULT 1,
          points_loss INTEGER NOT NULL DEFAULT 0,
          promotion_spots INTEGER NOT NULL DEFAULT 2,
          relegation_spots INTEGER NOT NULL DEFAULT 1,
          registration_open INTEGER NOT NULL DEFAULT 1,
          entry_fee_text TEXT NOT NULL DEFAULT 'Free Entry',
          owner_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
          status TEXT NOT NULL DEFAULT 'active',
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS teams (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          league_id INTEGER NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          short_name TEXT NOT NULL DEFAULT '',
          badge_color TEXT NOT NULL DEFAULT '#98f267',
          coach_name TEXT NOT NULL DEFAULT '',
          home_ground TEXT NOT NULL DEFAULT '',
          contact_email TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL,
          UNIQUE (league_id, name)
        );

        CREATE TABLE IF NOT EXISTS players (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          league_id INTEGER NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
          team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          jersey_number INTEGER NOT NULL DEFAULT 0,
          position TEXT NOT NULL DEFAULT 'MID',
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS matches (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          league_id INTEGER NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
          matchweek INTEGER NOT NULL DEFAULT 1,
          home_team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
          away_team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
          home_team TEXT NOT NULL,
          away_team TEXT NOT NULL,
          home_score INTEGER,
          away_score INTEGER,
          status TEXT NOT NULL DEFAULT 'SCHEDULED',
          match_date TEXT,
          venue TEXT NOT NULL DEFAULT '',
          referee TEXT NOT NULL DEFAULT '',
          notes TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS match_events (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          league_id INTEGER NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
          match_id INTEGER NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
          team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
          player_id INTEGER REFERENCES players(id) ON DELETE SET NULL,
          assist_player_id INTEGER REFERENCES players(id) ON DELETE SET NULL,
          event_type TEXT NOT NULL,
          minute INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS team_registrations (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          league_id INTEGER NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
          team_name TEXT NOT NULL,
          short_name TEXT NOT NULL DEFAULT '',
          captain_name TEXT NOT NULL,
          captain_email TEXT NOT NULL,
          captain_phone TEXT NOT NULL DEFAULT '',
          home_ground TEXT NOT NULL DEFAULT '',
          players_json TEXT NOT NULL DEFAULT '[]',
          notes TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'pending',
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS league_inquiries (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          league_name TEXT NOT NULL,
          organizer_name TEXT NOT NULL,
          email TEXT NOT NULL,
          phone TEXT NOT NULL DEFAULT '',
          city TEXT NOT NULL DEFAULT '',
          plan TEXT NOT NULL DEFAULT 'Pro League',
          team_count INTEGER NOT NULL DEFAULT 8,
          message TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'new',
          created_at TEXT NOT NULL
        );
        """
        with self._connect() as conn:
            conn.executescript(ddl)

    def _seed_demo_data(self) -> None:
        with self._connect() as conn:
            existing = conn.execute("SELECT COUNT(*) FROM leagues").fetchone()[0]
            if existing > 0:
                return

            now = datetime.now(timezone.utc)
            now_iso = now.isoformat()

            # Demo Superadmin / League Organizer
            cur = conn.execute(
                """
                INSERT INTO users (email, password_hash, full_name, role, created_at)
                VALUES (?, ?, ?, ?, ?)
                """,
                (
                    "admin@leaguepulse.app",
                    hash_password("demo1234"),
                    "Demo League Director",
                    "superadmin",
                    now_iso,
                ),
            )
            admin_id = cur.lastrowid

            # League 1: Mumbai Sunday Premier
            cur = conn.execute(
                """
                INSERT INTO leagues (
                  slug, name, tagline, season_name, city, format, primary_color,
                  points_win, points_draw, points_loss, promotion_spots, relegation_spots,
                  registration_open, entry_fee_text, owner_user_id, status, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, 3, 1, 0, 2, 1, 1, ?, ?, 'active', ?)
                """,
                (
                    "mumbai-sunday-premier",
                    "Mumbai Sunday Premier",
                    "Competitive weekend 11v11 football across South & Central Mumbai.",
                    "Season 2026",
                    "Mumbai",
                    "11v11",
                    "#98f267",
                    "₹18,000 / squad",
                    admin_id,
                    now_iso,
                ),
            )
            league1_id = cur.lastrowid

            l1_teams_spec = [
                ("Bandra United FC", "BUF", "#98f267", "Coach Vikram", "Bandra Gymkhana Ground"),
                ("Colaba Strikers", "COL", "#38bdf8", "Coach Rohan", "Cooperage Turf"),
                ("Powai Royals", "POW", "#f59e0b", "Coach Arjun", "IIT Powai Ground"),
                ("Andheri Rovers", "AND", "#f43f5e", "Coach Sameer", "Andheri Sports Complex"),
                ("Dadar Athletic", "DAD", "#a855f7", "Coach Nikhil", "Shivaji Park Arena"),
                ("Juhu Mariners", "JUH", "#14b8a6", "Coach Kabir", "Juhu Turf Park"),
            ]
            l1_team_ids: list[int] = []
            l1_players_by_team: dict[int, list[int]] = {}

            rosters_l1 = [
                [("Aarav Mehta", 9, "FWD"), ("Riyan Shaikh", 10, "MID"), ("Devansh Rao", 4, "DEF"), ("Karan Gill", 1, "GK")],
                [("Zayd Khan", 11, "FWD"), ("Siddharth Nair", 8, "MID"), ("Pranav Joshi", 5, "DEF"), ("Manav Verma", 1, "GK")],
                [("Ishaan Kulkarni", 9, "FWD"), ("Tanmay Desai", 7, "MID"), ("Neel Patil", 3, "DEF"), ("Omar Ali", 1, "GK")],
                [("Rohan Sawant", 10, "FWD"), ("Varun Bhatia", 6, "MID"), ("Kabir Menon", 2, "DEF"), ("Harsh Yadav", 1, "GK")],
                [("Yash Chauhan", 9, "FWD"), ("Nitin Kamble", 8, "MID"), ("Sagar More", 5, "DEF"), ("Aniket Bane", 1, "GK")],
                [("Vivaan Kapoor", 7, "FWD"), ("Sahil Malhotra", 10, "MID"), ("Aditya Bose", 4, "DEF"), ("Rehan Qureshi", 1, "GK")],
            ]

            for idx, (name, short_name, color, coach, ground) in enumerate(l1_teams_spec):
                c = conn.execute(
                    """
                    INSERT INTO teams (league_id, name, short_name, badge_color, coach_name, home_ground, contact_email, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (league1_id, name, short_name, color, coach, ground, f"{short_name.lower()}@example.com", now_iso),
                )
                tid = c.lastrowid
                l1_team_ids.append(tid)
                l1_players_by_team[tid] = []
                for p_name, jersey, pos in rosters_l1[idx]:
                    pc = conn.execute(
                        """
                        INSERT INTO players (league_id, team_id, name, jersey_number, position, created_at)
                        VALUES (?, ?, ?, ?, ?, ?)
                        """,
                        (league1_id, tid, p_name, jersey, pos, now_iso),
                    )
                    l1_players_by_team[tid].append(pc.lastrowid)

            # Seed matches for League 1 (3 completed matchweeks + 1 live/upcoming)
            l1_matches_spec = [
                # MW 1
                (1, 0, 1, 2, 1, "FULL TIME", -21, "Cooperage Turf", "Ref. A. D'Souza"),
                (1, 2, 3, 1, 1, "FULL TIME", -21, "IIT Powai Ground", "Ref. S. Iyer"),
                (1, 4, 5, 0, 2, "FULL TIME", -20, "Shivaji Park Arena", "Ref. M. Fernandes"),
                # MW 2
                (2, 1, 2, 3, 2, "FULL TIME", -14, "Cooperage Turf", "Ref. A. D'Souza"),
                (2, 3, 4, 2, 0, "FULL TIME", -14, "Andheri Sports Complex", "Ref. R. Shetty"),
                (2, 5, 0, 1, 3, "FULL TIME", -13, "Juhu Turf Park", "Ref. M. Fernandes"),
                # MW 3
                (3, 0, 3, 2, 0, "FULL TIME", -7, "Bandra Gymkhana Ground", "Ref. S. Iyer"),
                (3, 2, 4, 3, 1, "FULL TIME", -7, "IIT Powai Ground", "Ref. R. Shetty"),
                (3, 1, 5, 1, 1, "FULL TIME", -6, "Cooperage Turf", "Ref. A. D'Souza"),
                # MW 4 (Upcoming)
                (4, 0, 2, None, None, "SCHEDULED", 3, "Bandra Gymkhana Ground", "Ref. A. D'Souza"),
                (4, 3, 5, None, None, "SCHEDULED", 3, "Andheri Sports Complex", "Ref. S. Iyer"),
                (4, 4, 1, None, None, "SCHEDULED", 4, "Shivaji Park Arena", "Ref. M. Fernandes"),
            ]

            for mw, hi, ai, hs, as_, status, day_offset, venue, ref in l1_matches_spec:
                hid = l1_team_ids[hi]
                aid = l1_team_ids[ai]
                hname = l1_teams_spec[hi][0]
                aname = l1_teams_spec[ai][0]
                mdate = (now + timedelta(days=day_offset)).replace(hour=17, minute=0, second=0, microsecond=0).isoformat()
                mc = conn.execute(
                    """
                    INSERT INTO matches (
                      league_id, matchweek, home_team_id, away_team_id, home_team, away_team,
                      home_score, away_score, status, match_date, venue, referee, notes, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?)
                    """,
                    (league1_id, mw, hid, aid, hname, aname, hs, as_, status, mdate, venue, ref, now_iso),
                )
                mid = mc.lastrowid

                # Populate realistic events matching the scores
                if status == "FULL TIME" and hs is not None and as_ is not None:
                    h_players = l1_players_by_team[hid]
                    a_players = l1_players_by_team[aid]
                    for g in range(hs):
                        scorer = h_players[g % 2]
                        assister = h_players[(g + 1) % 3]
                        if assister == scorer:
                            assister = h_players[2]
                        conn.execute(
                            """
                            INSERT INTO match_events (league_id, match_id, team_id, player_id, assist_player_id, event_type, minute, created_at)
                            VALUES (?, ?, ?, ?, ?, 'GOAL', ?, ?)
                            """,
                            (league1_id, mid, hid, scorer, assister, 14 + g * 22, now_iso),
                        )
                    for g in range(as_):
                        scorer = a_players[g % 2]
                        assister = a_players[(g + 1) % 3]
                        if assister == scorer:
                            assister = a_players[2]
                        conn.execute(
                            """
                            INSERT INTO match_events (league_id, match_id, team_id, player_id, assist_player_id, event_type, minute, created_at)
                            VALUES (?, ?, ?, ?, ?, 'GOAL', ?, ?)
                            """,
                            (league1_id, mid, aid, scorer, assister, 27 + g * 21, now_iso),
                        )
                    # Add a card in select matches
                    if mw in (1, 3):
                        conn.execute(
                            """
                            INSERT INTO match_events (league_id, match_id, team_id, player_id, assist_player_id, event_type, minute, created_at)
                            VALUES (?, ?, ?, ?, NULL, 'YELLOW_CARD', ?, ?)
                            """,
                            (league1_id, mid, aid, a_players[2], 64, now_iso),
                        )

            # Seed one pending team registration for League 1
            conn.execute(
                """
                INSERT INTO team_registrations (
                  league_id, team_name, short_name, captain_name, captain_email, captain_phone,
                  home_ground, players_json, notes, status, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)
                """,
                (
                    league1_id,
                    "Worli Sea Hawks",
                    "WSH",
                    "Arjun Deshmukh",
                    "arjun@worlihawks.in",
                    "+91 98200 11223",
                    "Worli Sports Club",
                    json.dumps([
                        {"name": "Arjun Deshmukh", "jersey_number": 10, "position": "FWD"},
                        {"name": "Kunal Sawant", "jersey_number": 6, "position": "MID"},
                        {"name": "Ritesh Pawar", "jersey_number": 1, "position": "GK"},
                    ]),
                    "Ready for weekend slots!",
                    now_iso,
                ),
            )

            # League 2: Bengaluru 7s Turf Cup
            cur2 = conn.execute(
                """
                INSERT INTO leagues (
                  slug, name, tagline, season_name, city, format, primary_color,
                  points_win, points_draw, points_loss, promotion_spots, relegation_spots,
                  registration_open, entry_fee_text, owner_user_id, status, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, 3, 1, 0, 2, 0, 1, ?, ?, 'active', ?)
                """,
                (
                    "bengaluru-7s-cup",
                    "Bengaluru 7s Turf Cup",
                    "High-tempo floodlit 7-a-side league in Indiranagar & Koramangala.",
                    "Monsoon Edition 2026",
                    "Bengaluru",
                    "7v7",
                    "#38bdf8",
                    "₹9,500 / squad",
                    admin_id,
                    now_iso,
                ),
            )
            league2_id = cur2.lastrowid

            l2_teams_spec = [
                ("Indiranagar FC", "IFC", "#38bdf8", "Coach Karthik", "Tiento Arena"),
                ("Koramangala Knights", "KKN", "#f59e0b", "Coach Deepak", "PlayZone Turf"),
                ("HSR Hurricanes", "HSR", "#98f267", "Coach Vivek", "HSR Football Park"),
                ("Whitefield Wolves", "WFW", "#fb7185", "Coach Sanjay", "Phoenix Turf"),
            ]
            l2_team_ids: list[int] = []
            l2_players_by_team: dict[int, list[int]] = {}
            rosters_l2 = [
                [("Rohan Gowda", 9, "FWD"), ("Nikhil Hegde", 8, "MID"), ("Tejas Rao", 1, "GK")],
                [("Arvind Kumar", 10, "FWD"), ("Suresh Babu", 7, "MID"), ("Rahul Nair", 1, "GK")],
                [("Vikram Reddy", 11, "FWD"), ("Abhay Singh", 6, "MID"), ("Kiran Raj", 1, "GK")],
                [("Tarun Sharma", 9, "FWD"), ("Gaurav Jain", 5, "DEF"), ("Ashwin Das", 1, "GK")],
            ]
            for idx, (name, short_name, color, coach, ground) in enumerate(l2_teams_spec):
                c = conn.execute(
                    """
                    INSERT INTO teams (league_id, name, short_name, badge_color, coach_name, home_ground, contact_email, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (league2_id, name, short_name, color, coach, ground, f"{short_name.lower()}@example.com", now_iso),
                )
                tid = c.lastrowid
                l2_team_ids.append(tid)
                l2_players_by_team[tid] = []
                for p_name, jersey, pos in rosters_l2[idx]:
                    pc = conn.execute(
                        """
                        INSERT INTO players (league_id, team_id, name, jersey_number, position, created_at)
                        VALUES (?, ?, ?, ?, ?, ?)
                        """,
                        (league2_id, tid, p_name, jersey, pos, now_iso),
                    )
                    l2_players_by_team[tid].append(pc.lastrowid)

            l2_matches = [
                (1, 0, 1, 4, 2, "FULL TIME", -10, "Tiento Arena", "Ref. Ganesh"),
                (1, 2, 3, 2, 2, "FULL TIME", -10, "HSR Football Park", "Ref. Kiran"),
                (2, 0, 2, 2, 1, "LIVE", 0, "Tiento Arena", "Ref. Ganesh"),
                (2, 1, 3, None, None, "SCHEDULED", 5, "PlayZone Turf", "Ref. Kiran"),
            ]
            for mw, hi, ai, hs, as_, status, day_offset, venue, ref in l2_matches:
                hid = l2_team_ids[hi]
                aid = l2_team_ids[ai]
                mdate = (now + timedelta(days=day_offset)).replace(hour=20, minute=0, second=0, microsecond=0).isoformat()
                mc = conn.execute(
                    """
                    INSERT INTO matches (
                      league_id, matchweek, home_team_id, away_team_id, home_team, away_team,
                      home_score, away_score, status, match_date, venue, referee, notes, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?)
                    """,
                    (league2_id, mw, hid, aid, l2_teams_spec[hi][0], l2_teams_spec[ai][0], hs, as_, status, mdate, venue, ref, now_iso),
                )
                mid = mc.lastrowid
                if hs is not None and as_ is not None:
                    hp = l2_players_by_team[hid]
                    ap = l2_players_by_team[aid]
                    for g in range(hs):
                        conn.execute(
                            """
                            INSERT INTO match_events (league_id, match_id, team_id, player_id, assist_player_id, event_type, minute, created_at)
                            VALUES (?, ?, ?, ?, ?, 'GOAL', ?, ?)
                            """,
                            (league2_id, mid, hid, hp[0], hp[1], 8 + g * 11, now_iso),
                        )
                    for g in range(as_):
                        conn.execute(
                            """
                            INSERT INTO match_events (league_id, match_id, team_id, player_id, assist_player_id, event_type, minute, created_at)
                            VALUES (?, ?, ?, ?, ?, 'GOAL', ?, ?)
                            """,
                            (league2_id, mid, aid, ap[0], ap[1], 14 + g * 13, now_iso),
                        )

            conn.commit()

    def select(
        self,
        table: str,
        filters: dict[str, Any] | None = None,
        order_by: str | None = None,
        desc: bool = False,
        limit: int | None = None,
    ) -> list[dict[str, Any]]:
        if table not in ALLOWED_TABLES:
            raise ValueError(f"Invalid table: {table}")
        sql = f"SELECT * FROM {table}"
        params: list[Any] = []
        if filters:
            clauses = []
            for key, val in filters.items():
                if not key.isidentifier():
                    raise ValueError(f"Invalid column: {key}")
                if val is None:
                    clauses.append(f"{key} IS NULL")
                else:
                    clauses.append(f"{key} = ?")
                    params.append(int(val) if isinstance(val, bool) else val)
            sql += " WHERE " + " AND ".join(clauses)
        if order_by:
            if not order_by.isidentifier():
                raise ValueError(f"Invalid order_by: {order_by}")
            sql += f" ORDER BY {order_by} {'DESC' if desc else 'ASC'}"
        if limit is not None:
            sql += f" LIMIT {int(limit)}"

        with self._connect() as conn:
            rows = conn.execute(sql, params).fetchall()
        return [_normalize_row(dict(r)) for r in rows]

    def insert(self, table: str, data: dict[str, Any]) -> dict[str, Any]:
        if table not in ALLOWED_TABLES:
            raise ValueError(f"Invalid table: {table}")
        payload = dict(data)
        payload.setdefault("created_at", datetime.now(timezone.utc).isoformat())
        cols = []
        vals = []
        for k, v in payload.items():
            if not k.isidentifier():
                raise ValueError(f"Invalid column: {k}")
            cols.append(k)
            vals.append(int(v) if isinstance(v, bool) else v)
        placeholders = ", ".join(["?"] * len(cols))
        col_list = ", ".join(cols)
        with self._connect() as conn:
            cur = conn.execute(f"INSERT INTO {table} ({col_list}) VALUES ({placeholders})", vals)
            new_id = cur.lastrowid
            row = conn.execute(f"SELECT * FROM {table} WHERE id = ?", (new_id,)).fetchone()
            conn.commit()
        return _normalize_row(dict(row))

    def update(self, table: str, row_id: int, data: dict[str, Any]) -> dict[str, Any] | None:
        if table not in ALLOWED_TABLES:
            raise ValueError(f"Invalid table: {table}")
        if not data:
            rows = self.select(table, {"id": row_id}, limit=1)
            return rows[0] if rows else None
        sets = []
        vals = []
        for k, v in data.items():
            if not k.isidentifier():
                raise ValueError(f"Invalid column: {k}")
            sets.append(f"{k} = ?")
            vals.append(int(v) if isinstance(v, bool) else v)
        vals.append(row_id)
        with self._connect() as conn:
            conn.execute(f"UPDATE {table} SET {', '.join(sets)} WHERE id = ?", vals)
            row = conn.execute(f"SELECT * FROM {table} WHERE id = ?", (row_id,)).fetchone()
            conn.commit()
        return _normalize_row(dict(row)) if row else None

    def delete(self, table: str, filters: dict[str, Any]) -> int:
        if table not in ALLOWED_TABLES:
            raise ValueError(f"Invalid table: {table}")
        if not filters:
            raise ValueError("Refusing unfiltered delete")
        clauses = []
        vals = []
        for k, v in filters.items():
            if not k.isidentifier():
                raise ValueError(f"Invalid column: {k}")
            clauses.append(f"{k} = ?")
            vals.append(int(v) if isinstance(v, bool) else v)
        with self._connect() as conn:
            cur = conn.execute(f"DELETE FROM {table} WHERE {' AND '.join(clauses)}", vals)
            conn.commit()
            return cur.rowcount


class SupabaseStore:
    """Supabase PostgREST store implementing the same interface as SQLiteStore."""

    def __init__(self, client: Client) -> None:
        self.client = client

    def select(
        self,
        table: str,
        filters: dict[str, Any] | None = None,
        order_by: str | None = None,
        desc: bool = False,
        limit: int | None = None,
    ) -> list[dict[str, Any]]:
        if table not in ALLOWED_TABLES:
            raise ValueError(f"Invalid table: {table}")
        query = self.client.table(table).select("*")
        if filters:
            for k, v in filters.items():
                if v is None:
                    query = query.is_(k, "null")
                else:
                    query = query.eq(k, v)
        if order_by:
            query = query.order(order_by, desc=desc)
        if limit is not None:
            query = query.limit(limit)
        res = query.execute()
        return [_normalize_row(r) for r in (res.data or [])]

    def insert(self, table: str, data: dict[str, Any]) -> dict[str, Any]:
        if table not in ALLOWED_TABLES:
            raise ValueError(f"Invalid table: {table}")
        res = self.client.table(table).insert(data).execute()
        if not res.data:
            raise RuntimeError(f"Insert into {table} returned no data")
        return _normalize_row(res.data[0])

    def update(self, table: str, row_id: int, data: dict[str, Any]) -> dict[str, Any] | None:
        if table not in ALLOWED_TABLES:
            raise ValueError(f"Invalid table: {table}")
        res = self.client.table(table).update(data).eq("id", row_id).execute()
        return _normalize_row(res.data[0]) if res.data else None

    def delete(self, table: str, filters: dict[str, Any]) -> int:
        if table not in ALLOWED_TABLES:
            raise ValueError(f"Invalid table: {table}")
        query = self.client.table(table).delete()
        for k, v in filters.items():
            query = query.eq(k, v)
        res = query.execute()
        return len(res.data or [])


def create_database() -> tuple[SQLiteStore | SupabaseStore, str]:
    """Initialize the configured database backend with automatic SQLite fallback."""
    mode = os.getenv("DB_MODE", "auto").strip().lower()
    supa_url = os.getenv("SUPABASE_URL", "").strip()
    supa_key = os.getenv("SUPABASE_KEY", "").strip()

    if mode in ("supabase", "auto") and supa_url and supa_key:
        try:
            client = create_client(supa_url, supa_key)
            # Quick connectivity + schema probe
            client.table("leagues").select("id").limit(1).execute()
            return SupabaseStore(client), "supabase"
        except Exception:
            if mode == "supabase":
                raise

    sqlite_path = os.getenv("SQLITE_PATH", str(DEFAULT_SQLITE_PATH))
    return SQLiteStore(sqlite_path), "sqlite"
