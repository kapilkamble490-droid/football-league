"""End-to-end API and domain logic tests for LeaguePulse backend."""

from __future__ import annotations

import os
import tempfile
from pathlib import Path

from fastapi.testclient import TestClient

# Force isolated temporary SQLite DB for testing
_tmp_dir = tempfile.TemporaryDirectory()
os.environ["DB_MODE"] = "sqlite"
os.environ["SQLITE_PATH"] = str(Path(_tmp_dir.name) / "test_leaguepulse.db")

from main import app  # noqa: E402

client = TestClient(app)


def run_tests() -> None:
    # 1. Health & seeded leagues
    r = client.get("/api/health")
    assert r.status_code == 200, r.text
    assert r.json()["db_mode"] == "sqlite"
    assert r.json()["leagues_count"] >= 2

    r = client.get("/api/leagues")
    assert r.status_code == 200
    leagues = r.json()["leagues"]
    assert any(l["slug"] == "mumbai-sunday-premier" for l in leagues)

    # 2. Public league portal + standings + golden boot
    r = client.get("/api/leagues/mumbai-sunday-premier")
    assert r.status_code == 200
    portal = r.json()
    assert len(portal["standings"]) == 6
    assert len(portal["top_scorers"]) > 0
    # Verify standings sorting (points descending)
    pts = [row["points"] for row in portal["standings"]]
    assert pts == sorted(pts, reverse=True)

    # 3. Legacy compatibility routes
    assert client.get("/api/teams").status_code == 200
    assert client.get("/api/standings").status_code == 200
    assert client.get("/api/matches").status_code == 200

    # 4. Self-serve SaaS organizer registration + league creation
    r = client.post(
        "/api/auth/register",
        json={
            "full_name": "Karan Organizer",
            "email": "karan@punefootball.in",
            "password": "password123",
            "league_name": "Pune Weekend 5s",
            "city": "Pune",
            "format": "5v5",
            "season_name": "Winter 2026",
        },
    )
    assert r.status_code == 200, r.text
    reg_data = r.json()
    token = reg_data["token"]
    slug = reg_data["created_league"]["slug"]
    assert slug == "pune-weekend-5s"
    headers = {"Authorization": f"Bearer {token}"}

    # 5. Add 4 teams and players
    team_ids = []
    player_ids = {}
    for idx, tname in enumerate(["Kothrud FC", "Viman Nagar United", "Baner Blasters", "FC Deccan"]):
        tr = client.post(
            f"/api/admin/leagues/{slug}/teams",
            headers=headers,
            json={"name": tname, "short_name": tname[:3].upper(), "home_ground": "Pune Turf"},
        )
        assert tr.status_code == 200, tr.text
        tid = tr.json()["team"]["id"]
        team_ids.append(tid)

        pr = client.post(
            f"/api/admin/leagues/{slug}/teams/{tid}/players",
            headers=headers,
            json={"name": f"Striker {idx + 1}", "jersey_number": 9, "position": "FWD"},
        )
        assert pr.status_code == 200, pr.text
        player_ids[tid] = pr.json()["player"]["id"]

    # 6. Auto-generate double round-robin schedule (4 teams * 3 rounds * 2 legs = 12 matches)
    gr = client.post(
        f"/api/admin/leagues/{slug}/generate-fixtures",
        headers=headers,
        json={"double_round_robin": True, "days_between_rounds": 7, "default_venue": "Pune Arena"},
    )
    assert gr.status_code == 200, gr.text
    generated = gr.json()["matches"]
    assert len(generated) == 12

    # 7. Log goals & mark match FULL TIME -> verify standings & top scorers update automatically
    m0 = generated[0]
    mid = m0["id"]
    hid = m0["home_team_id"]
    aid = m0["away_team_id"]

    ev1 = client.post(
        f"/api/admin/leagues/{slug}/matches/{mid}/events",
        headers=headers,
        json={"team_id": hid, "player_id": player_ids[hid], "event_type": "GOAL", "minute": 12, "sync_score": True},
    )
    assert ev1.status_code == 200, ev1.text
    assert ev1.json()["match"]["home_score"] == 1
    assert ev1.json()["match"]["away_score"] == 0

    ev2 = client.post(
        f"/api/admin/leagues/{slug}/matches/{mid}/events",
        headers=headers,
        json={"team_id": hid, "player_id": player_ids[hid], "event_type": "PENALTY_GOAL", "minute": 44, "sync_score": True},
    )
    assert ev2.status_code == 200
    assert ev2.json()["match"]["home_score"] == 2

    upd = client.patch(
        f"/api/admin/leagues/{slug}/matches/{mid}",
        headers=headers,
        json={"status": "FULL TIME"},
    )
    assert upd.status_code == 200

    portal_after = client.get(f"/api/leagues/{slug}").json()
    top_team = portal_after["standings"][0]
    assert top_team["team_id"] == hid
    assert top_team["points"] == 3
    assert top_team["goals_for"] == 2
    assert portal_after["top_scorers"][0]["goals"] == 2

    # 8. Public team registration + admin approval creates team & players
    pub_reg = client.post(
        f"/api/leagues/{slug}/register-team",
        json={
            "team_name": "Hinjewadi Hawks",
            "captain_name": "Amit Joshi",
            "captain_email": "amit@hawks.in",
            "players": [{"name": "Amit Joshi", "jersey_number": 10, "position": "FWD"}],
        },
    )
    assert pub_reg.status_code == 200, pub_reg.text
    reg_id = pub_reg.json()["registration"]["id"]

    dec = client.post(
        f"/api/admin/leagues/{slug}/registrations/{reg_id}/decision",
        headers=headers,
        json={"decision": "approved"},
    )
    assert dec.status_code == 200, dec.text
    assert dec.json()["created_team"]["name"] == "Hinjewadi Hawks"

    # 9. Public SaaS inquiry + demo superadmin login
    inq = client.post(
        "/api/inquiries",
        json={
            "league_name": "Delhi Corporate League",
            "organizer_name": "Rohit",
            "email": "rohit@dcl.in",
            "city": "Delhi",
            "plan": "Pro League",
            "team_count": 12,
        },
    )
    assert inq.status_code == 200

    login_r = client.post(
        "/api/auth/login",
        json={"email": "admin@leaguepulse.app", "password": "demo1234"},
    )
    assert login_r.status_code == 200
    super_headers = {"Authorization": f"Bearer {login_r.json()['token']}"}
    inqs = client.get("/api/admin/inquiries", headers=super_headers)
    assert inqs.status_code == 200
    assert len(inqs.json()["inquiries"]) >= 1

    print("ALL BACKEND TESTS PASSED!")


if __name__ == "__main__":
    run_tests()
