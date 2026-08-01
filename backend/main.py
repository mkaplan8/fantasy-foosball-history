from __future__ import annotations

import json
import os
import sqlite3
from collections import Counter
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import date, datetime
from functools import lru_cache
from typing import Any, Optional

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from espn_api.football import League
from espn_api.football.constant import POSITION_MAP, PRO_TEAM_MAP

FRONTEND_DIR = os.path.dirname(os.path.dirname(__file__))
load_dotenv(os.path.join(FRONTEND_DIR, ".env"))

DB_PATH = os.path.join(os.path.dirname(__file__), "league_history.db")
OWNER_MAP_PATH = os.path.join(FRONTEND_DIR, "data", "owner-map.json")
PLAYER_POINTS_PATH = os.path.join(FRONTEND_DIR, "data", "2022-2025_player_data_v2.json")
FALLBACK_PLAYER_POINTS_PATH = os.path.join(FRONTEND_DIR, "data", "2022-2025_player_data.json")
TRADE_HISTORY_PATH = os.path.join(FRONTEND_DIR, "data", "2022_2025_trades.json")
API_PORT = int(os.getenv("PORT", "8001"))
DEFAULT_START_YEAR = int(os.getenv("LEAGUE_START_YEAR", "2013"))
DEFAULT_END_YEAR = int(os.getenv("LEAGUE_END_YEAR", "2025"))
DEFAULT_CACHE_WORKERS = int(os.getenv("LEAGUE_CACHE_WORKERS", "4"))
WARM_CACHE_ON_STARTUP = os.getenv("LEAGUE_WARM_CACHE_ON_STARTUP", "false").lower() in {"1", "true", "yes", "on"}
DRAFT_SPEND_START_YEAR = 2022
DRAFT_SPEND_END_YEAR = 2025
HIDDEN_MANAGER_PROFILES = {"James", "Mike", "Stuhl", "Tommy"}
SOLO_ONLY_MANAGER_PROFILES = {"Flannan"}
COLLECTIVE_MANAGER_PROFILES = {
    frozenset({"Danny", "Pots"}): "Dan Pots Collective",
}
LEGACY_COLLECTIVE_MANAGER_LABELS = {
    "Connoer/Deez": "Connor/Deez",
    "Danny/Pots": "Dan Pots Collective",
    "Danny / Pots": "Dan Pots Collective",
    "ETN": "Rouhin",
    "GW17": "Matt",
}
MANUAL_TRADE_PLAYER_IDS = {
    (2022, "lamarjackson"): "3916387",
    (2022, "ajgreen"): "13983",
}
NFL_WEEK_1_START_DATES = {
    2022: date(2022, 9, 8),
    2023: date(2023, 9, 7),
    2024: date(2024, 9, 5),
    2025: date(2025, 9, 4),
}
PLAYER_POSITION_MAP = {
    1: "QB",
    2: "RB",
    3: "WR",
    4: "TE",
    5: "K",
    16: "D/ST",
}

app = FastAPI(title="League History API")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def get_db_connection() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA busy_timeout = 5000")
    return conn


def get_cached_snapshot(year: int) -> dict[str, Any] | None:
    with get_db_connection() as conn:
        row = conn.execute(
            "SELECT payload FROM league_snapshot WHERE season_id = ? ORDER BY id DESC LIMIT 1",
            (year,),
        ).fetchone()

    if row is None:
        return None

    return json.loads(row["payload"])


def get_cached_matchup_snapshot(year: int) -> dict[str, Any] | None:
    with get_db_connection() as conn:
        row = conn.execute(
            "SELECT payload FROM league_matchup_snapshot WHERE season_id = ? ORDER BY id DESC LIMIT 1",
            (year,),
        ).fetchone()

    if row is None:
        return None

    return json.loads(row["payload"])


def get_cached_draft_snapshot(year: int) -> dict[str, Any] | None:
    with get_db_connection() as conn:
        row = conn.execute(
            "SELECT payload FROM league_draft_snapshot WHERE season_id = ? ORDER BY id DESC LIMIT 1",
            (year,),
        ).fetchone()

    if row is None:
        return None

    return json.loads(row["payload"])


def get_cached_lineup_snapshot(year: int) -> dict[str, Any] | None:
    with get_db_connection() as conn:
        row = conn.execute(
            "SELECT payload FROM league_lineup_snapshot WHERE season_id = ? ORDER BY id DESC LIMIT 1",
            (year,),
        ).fetchone()

    if row is None:
        return None

    return json.loads(row["payload"])


def get_cached_years(start_year: int, end_year: int) -> list[int]:
    with get_db_connection() as conn:
        rows = conn.execute(
            """
            SELECT DISTINCT season_id
            FROM league_snapshot
            WHERE season_id BETWEEN ? AND ?
            ORDER BY season_id
            """,
            (start_year, end_year),
        ).fetchall()

    return [int(row["season_id"]) for row in rows]


def get_cache_status(start_year: int, end_year: int) -> dict[str, Any]:
    cached = get_cached_years(start_year, end_year)
    expected = list(range(start_year, end_year + 1))
    missing = [year for year in expected if year not in cached]

    return {
        "range": [start_year, end_year],
        "expected": expected,
        "cached": cached,
        "missing": missing,
        "complete": len(missing) == 0,
    }


def get_cached_history_snapshots(start_year: int, end_year: int) -> list[dict[str, Any]]:
    with get_db_connection() as conn:
        rows = conn.execute(
            """
            SELECT snapshot.payload
            FROM league_snapshot snapshot
            INNER JOIN (
                SELECT season_id, MAX(id) AS latest_id
                FROM league_snapshot
                WHERE season_id BETWEEN ? AND ?
                GROUP BY season_id
            ) latest ON snapshot.id = latest.latest_id
            ORDER BY snapshot.season_id
            """,
            (start_year, end_year),
        ).fetchall()

    return [json.loads(row["payload"]) for row in rows]


def get_cached_matchup_history_snapshots(start_year: int, end_year: int) -> list[dict[str, Any]]:
    with get_db_connection() as conn:
        rows = conn.execute(
            """
            SELECT snapshot.payload
            FROM league_matchup_snapshot snapshot
            INNER JOIN (
                SELECT season_id, MAX(id) AS latest_id
                FROM league_matchup_snapshot
                WHERE season_id BETWEEN ? AND ?
                GROUP BY season_id
            ) latest ON snapshot.id = latest.latest_id
            ORDER BY snapshot.season_id
            """,
            (start_year, end_year),
        ).fetchall()

    return [json.loads(row["payload"]) for row in rows]


def get_cached_draft_history_snapshots(start_year: int, end_year: int) -> list[dict[str, Any]]:
    with get_db_connection() as conn:
        rows = conn.execute(
            """
            SELECT snapshot.payload
            FROM league_draft_snapshot snapshot
            INNER JOIN (
                SELECT season_id, MAX(id) AS latest_id
                FROM league_draft_snapshot
                WHERE season_id BETWEEN ? AND ?
                GROUP BY season_id
            ) latest ON snapshot.id = latest.latest_id
            ORDER BY snapshot.season_id
            """,
            (start_year, end_year),
        ).fetchall()

    return [json.loads(row["payload"]) for row in rows]


def get_cached_lineup_history_snapshots(start_year: int, end_year: int) -> list[dict[str, Any]]:
    with get_db_connection() as conn:
        rows = conn.execute(
            """
            SELECT snapshot.payload
            FROM league_lineup_snapshot snapshot
            INNER JOIN (
                SELECT season_id, MAX(id) AS latest_id
                FROM league_lineup_snapshot
                WHERE season_id BETWEEN ? AND ?
                GROUP BY season_id
            ) latest ON snapshot.id = latest.latest_id
            ORDER BY snapshot.season_id
            """,
            (start_year, end_year),
        ).fetchall()

    return [json.loads(row["payload"]) for row in rows]


def init_db() -> None:
    with get_db_connection() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS league_snapshot (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                season_id INTEGER NOT NULL,
                league_id INTEGER NOT NULL,
                fetched_at TEXT NOT NULL,
                payload TEXT NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS league_matchup_snapshot (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                season_id INTEGER NOT NULL,
                league_id INTEGER NOT NULL,
                fetched_at TEXT NOT NULL,
                payload TEXT NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS league_draft_snapshot (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                season_id INTEGER NOT NULL,
                league_id INTEGER NOT NULL,
                fetched_at TEXT NOT NULL,
                payload TEXT NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS league_lineup_snapshot (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                season_id INTEGER NOT NULL,
                league_id INTEGER NOT NULL,
                fetched_at TEXT NOT NULL,
                payload TEXT NOT NULL
            )
            """
        )
        conn.commit()


def to_jsonable(value: Any) -> Any:
    if isinstance(value, (str, int, float, bool)) or value is None:
        return value
    if isinstance(value, dict):
        return {key: to_jsonable(val) for key, val in value.items()}
    if isinstance(value, (list, tuple, set)):
        return [to_jsonable(item) for item in value]
    if hasattr(value, "__dict__"):
        return {key: to_jsonable(val) for key, val in vars(value).items() if not key.startswith("_")}
    return str(value)


def normalize_name(value: Any) -> str:
    return " ".join(str(value or "").split()).casefold()


@lru_cache(maxsize=1)
def get_owner_lookup() -> dict[tuple[int, str], str]:
    if not os.path.exists(OWNER_MAP_PATH):
        return {}

    with open(OWNER_MAP_PATH, encoding="utf-8") as owner_map_file:
        owner_map = json.load(owner_map_file)

    lookup: dict[tuple[int, str], str] = {}
    for owner_name, owner_data in owner_map.get("owners", {}).items():
        for year, team_name in owner_data.get("seasons", {}).items():
            lookup[(int(year), normalize_name(team_name))] = owner_name

    return lookup


@lru_cache(maxsize=1)
def get_owner_id_lookup() -> dict[str, str]:
    if not os.path.exists(OWNER_MAP_PATH):
        return {}

    with open(OWNER_MAP_PATH, encoding="utf-8") as owner_map_file:
        owner_map = json.load(owner_map_file)

    explicit_aliases = owner_map.get("owner_id_aliases", {})
    owner_candidates: dict[str, list[tuple[int, int, str]]] = {}
    for owner_name, owner_data in owner_map.get("owners", {}).items():
        seasons = owner_data.get("seasons", {})
        latest_year = max((int(year) for year in seasons), default=0)
        owner_count = len(owner_data.get("owner_ids", []))

        for owner_id in owner_data.get("owner_ids", []):
            owner_candidates.setdefault(owner_id, []).append((latest_year, owner_count, owner_name))

    return {
        owner_id: explicit_aliases.get(
            owner_id,
            sorted(
                candidates,
                key=lambda candidate: (candidate[1] == 1, candidate[0]),
                reverse=True,
            )[0][2],
        )
        for owner_id, candidates in owner_candidates.items()
    }


@lru_cache(maxsize=1)
def get_owner_names() -> set[str]:
    if not os.path.exists(OWNER_MAP_PATH):
        return set()

    with open(OWNER_MAP_PATH, encoding="utf-8") as owner_map_file:
        owner_map = json.load(owner_map_file)

    return set(owner_map.get("owners", {}).keys())


def resolve_owner(year: int | None, team_name: str | None) -> str | None:
    if year is None or not team_name:
        return None

    return get_owner_lookup().get((int(year), normalize_name(team_name)))


def resolve_owner_from_team(team: dict[str, Any] | None, year: int | None, team_name: str | None) -> str | None:
    owner_id_lookup = get_owner_id_lookup()
    owner_ids = [
        owner.get("id")
        for owner in (team or {}).get("owners", [])
        if owner.get("id")
    ]
    owner_names = sorted(
        {
            owner_id_lookup[owner_id]
            for owner_id in owner_ids
            if owner_id in owner_id_lookup
        }
    )

    collective_owner = COLLECTIVE_MANAGER_PROFILES.get(frozenset(owner_names))
    if collective_owner:
        return collective_owner

    if len(owner_names) == 1:
        return owner_names[0]
    if len(owner_names) > 1:
        return " / ".join(owner_names)

    return resolve_owner(year, team_name)


def resolve_owners_from_team(team: dict[str, Any] | None, year: int | None, team_name: str | None) -> list[str]:
    owner_id_lookup = get_owner_id_lookup()
    owner_names = sorted(
        {
            owner_id_lookup[owner.get("id")]
            for owner in (team or {}).get("owners", [])
            if owner.get("id") in owner_id_lookup
        }
    )

    collective_owner = COLLECTIVE_MANAGER_PROFILES.get(frozenset(owner_names))
    if collective_owner:
        return [collective_owner]

    if owner_names:
        return owner_names

    fallback_owner = resolve_owner(year, team_name)
    return [fallback_owner] if fallback_owner else []


def get_team_owner_count(team: dict[str, Any] | None) -> int:
    return len(
        {
            owner.get("id")
            for owner in (team or {}).get("owners", [])
            if owner.get("id")
        }
    )


def resolve_profile_owners_from_team(team: dict[str, Any] | None, year: int | None, team_name: str | None) -> list[str]:
    owner_count = get_team_owner_count(team)
    profile_owners: list[str] = []
    for owner in resolve_owners_from_team(team, year, team_name):
        normalized_owners = normalize_profile_manager_labels(owner)
        profile_owners.extend(normalized_owners or [owner])

    return [
        owner
        for owner in profile_owners
        if owner not in HIDDEN_MANAGER_PROFILES
        and not (owner in SOLO_ONLY_MANAGER_PROFILES and owner_count > 1)
    ]


def normalize_profile_manager_labels(manager: str | None) -> list[str]:
    if not manager:
        return []

    collective_label = LEGACY_COLLECTIVE_MANAGER_LABELS.get(manager)
    if collective_label:
        return [collective_label]

    if manager in get_owner_names():
        return [manager]

    manager_names = [name.strip() for name in manager.split("/") if name.strip()]
    collective_owner = COLLECTIVE_MANAGER_PROFILES.get(frozenset(manager_names))
    if collective_owner:
        return [collective_owner]

    return [
        name
        for name in manager_names
        if name not in HIDDEN_MANAGER_PROFILES
        and not (name in SOLO_ONLY_MANAGER_PROFILES and len(manager_names) != 1)
    ]


@lru_cache(maxsize=1)
def get_owner_latest_years() -> dict[str, int]:
    if not os.path.exists(OWNER_MAP_PATH):
        return {}

    with open(OWNER_MAP_PATH, encoding="utf-8") as owner_map_file:
        owner_map = json.load(owner_map_file)

    latest_years: dict[str, int] = {}
    for owner_name, owner_data in owner_map.get("owners", {}).items():
        seasons = owner_data.get("seasons", {})
        if not seasons:
            continue

        latest_year = max(int(year) for year in seasons)
        latest_years[owner_name] = latest_year

    return latest_years


def build_payload(league: League, season_year: int) -> dict[str, Any]:
    teams = []
    for team in league.teams:
        teams.append(
            {
                "team_id": getattr(team, "team_id", None),
                "team_name": getattr(team, "team_name", None),
                "team_abbrev": getattr(team, "team_abbrev", None),
                "wins": getattr(team, "wins", None),
                "losses": getattr(team, "losses", None),
                "ties": getattr(team, "ties", None),
                "points_for": getattr(team, "points_for", None),
                "points_against": getattr(team, "points_against", None),
                "streak_type": getattr(team, "streak_type", None),
                "streak_length": getattr(team, "streak_length", None),
                "playoff_seed": getattr(team, "standing", None),
                "final_standing": getattr(team, "final_standing", None),
                "owners": getattr(team, "owners", None),
            }
        )

    standings = sorted(
        teams,
        key=lambda item: (
            item["final_standing"] is None,
            item["final_standing"] or 999,
            -(item["wins"] or 0),
            -(item["points_for"] or 0),
        ),
    )
    ranked_teams = sorted(teams, key=lambda item: (item["wins"] or 0, item["points_for"] or 0), reverse=True)
    champion = next((team for team in standings if team["final_standing"] == 1), None)
    runner_up = next((team for team in standings if team["final_standing"] == 2), None)
    champion_name = (champion or ranked_teams[0])["team_name"] if teams else "N/A"
    runner_up_name = (
        (runner_up or ranked_teams[1])["team_name"]
        if len(ranked_teams) > 1
        else "N/A"
    )

    return {
        "summary": {
            "seasons": 13,
            "tagline": f"Live ESPN-backed league archive for {season_year}",
            "championCount": 1 if champion_name != "N/A" else 0,
            "mostDecorated": champion_name,
            "rivalry": "League history powered by ESPN",
        },
        "seasons": [
            {
                "year": season_year,
                "champion": champion_name,
                "runnerUp": runner_up_name,
                "note": "Live data from the ESPN backend snapshot.",
                "highlight": "Record stored in the local database for frontend rendering.",
            }
        ],
        "rivalries": [
            {
                "category": "Current season snapshot",
                "teams": "League snapshot",
                "note": "The frontend is reading from the backend database instead of a static JSON file.",
                "streak": f"Teams loaded: {len(teams)}",
            }
        ],
        "funFacts": [
            {
                "title": "Refreshable history",
                "description": "This site can now pull from the backend and refresh the league snapshot on demand.",
            }
        ],
        "teams": teams,
    }


def extract_season(snapshot: dict[str, Any]) -> dict[str, Any] | None:
    teams = snapshot.get("teams", [])
    if not teams:
        seasons = snapshot.get("seasons") or []
        if not seasons:
            return None

        season = seasons[0]
        year = season.get("year")
        champion = season.get("champion") or "N/A"
        runner_up = season.get("runnerUp") or "N/A"

        return {
            "year": year,
            "champion": champion,
            "championOwner": resolve_owner(year, champion),
            "runnerUp": runner_up,
            "runnerUpOwner": resolve_owner(year, runner_up),
            "note": season.get("note") or "ESPN season result cached locally.",
            "highlight": season.get("highlight") or "",
        }

    season_years = snapshot.get("seasons") or []
    if not season_years:
        return None

    season = season_years[0]
    year = season.get("year")
    standings = sorted(
        teams,
        key=lambda team: (
            team.get("final_standing") is None,
            team.get("final_standing") or 999,
            -(team.get("wins") or 0),
            -(team.get("points_for") or 0),
        ),
    )
    champion_team = next((team for team in standings if team.get("final_standing") == 1), None)
    runner_up_team = next((team for team in standings if team.get("final_standing") == 2), None)
    champion_team = champion_team or (standings[0] if standings else None)
    runner_up_team = runner_up_team or (standings[1] if len(standings) > 1 else None)
    champion = (champion_team or {}).get("team_name") or "N/A"
    runner_up = (runner_up_team or {}).get("team_name") or "N/A"

    return {
        "year": year,
        "champion": champion,
        "championOwner": resolve_owner_from_team(champion_team, year, champion),
        "runnerUp": runner_up,
        "runnerUpOwner": resolve_owner_from_team(runner_up_team, year, runner_up),
        "note": season.get("note") or "ESPN season result cached locally.",
        "highlight": season.get("highlight") or "",
    }


def get_snapshot_year(snapshot: dict[str, Any]) -> int | None:
    seasons = snapshot.get("seasons") or []
    if not seasons:
        return None

    year = seasons[0].get("year")
    return int(year) if year else None


def build_owner_profiles(snapshots: list[dict[str, Any]]) -> list[dict[str, Any]]:
    profiles: dict[str, dict[str, Any]] = {}

    for snapshot in snapshots:
        year = get_snapshot_year(snapshot)
        if year is None:
            continue

        for team in snapshot.get("teams", []):
            team_name = team.get("team_name") or "N/A"
            owners = resolve_profile_owners_from_team(team, year, team_name)
            if not owners:
                continue

            final_standing = team.get("final_standing")
            points_for = float(team.get("points_for") or 0)
            for owner in owners:
                profile = profiles.setdefault(
                    owner,
                    {
                        "owner": owner,
                        "seasons": [],
                        "titles": 0,
                        "runnerUpFinishes": 0,
                        "totalPointsFor": 0.0,
                        "bestFinish": None,
                        "worstFinish": None,
                        "latestYear": None,
                    },
                )
                profile["seasons"].append(
                    {
                        "year": year,
                        "team": team_name,
                        "abbrev": team.get("team_abbrev"),
                        "wins": team.get("wins"),
                        "losses": team.get("losses"),
                        "ties": team.get("ties"),
                        "pointsFor": round(points_for, 2),
                        "pointsAgainst": round(float(team.get("points_against") or 0), 2),
                        "finalStanding": final_standing,
                    }
                )
                profile["totalPointsFor"] += points_for
                profile["latestYear"] = max(profile["latestYear"] or year, year)

                if final_standing == 1:
                    profile["titles"] += 1
                if final_standing == 2:
                    profile["runnerUpFinishes"] += 1
                if final_standing is not None:
                    profile["bestFinish"] = min(profile["bestFinish"] or final_standing, final_standing)
                    profile["worstFinish"] = max(profile["worstFinish"] or final_standing, final_standing)

    for profile in profiles.values():
        profile["seasons"].sort(key=lambda season: season["year"], reverse=True)
        finishes = [
            season["finalStanding"]
            for season in profile["seasons"]
            if season["finalStanding"] is not None
        ]
        profile["seasonCount"] = len(profile["seasons"])
        profile["averageFinish"] = round(sum(finishes) / len(finishes), 1) if finishes else None
        profile["totalPointsFor"] = round(profile["totalPointsFor"], 2)

    return sorted(
        [
            profile
            for profile in profiles.values()
            if profile["owner"] not in HIDDEN_MANAGER_PROFILES
        ],
        key=lambda profile: (
            -profile["titles"],
            -(profile["latestYear"] or 0),
            profile["owner"],
        ),
    )


def build_season_details(snapshots: list[dict[str, Any]]) -> list[dict[str, Any]]:
    details: list[dict[str, Any]] = []

    for snapshot in snapshots:
        year = get_snapshot_year(snapshot)
        if year is None:
            continue

        standings = sorted(
            snapshot.get("teams", []),
            key=lambda team: (
                team.get("final_standing") is None,
                team.get("final_standing") or 999,
                -(team.get("wins") or 0),
                -(team.get("points_for") or 0),
            ),
        )
        teams = []
        for team in standings:
            team_name = team.get("team_name") or "N/A"
            teams.append(
                {
                    "manager": resolve_owner_from_team(team, year, team_name),
                    "team": team_name,
                    "abbrev": team.get("team_abbrev"),
                    "wins": team.get("wins"),
                    "losses": team.get("losses"),
                    "ties": team.get("ties"),
                    "pointsFor": round(float(team.get("points_for") or 0), 2),
                    "pointsAgainst": round(float(team.get("points_against") or 0), 2),
                    "finalStanding": team.get("final_standing"),
                }
            )

        if not teams:
            continue

        highest_points = max(teams, key=lambda team: team["pointsFor"])
        lowest_points = min(teams, key=lambda team: team["pointsFor"])
        most_points_against = max(teams, key=lambda team: team["pointsAgainst"])
        best_record = max(
            teams,
            key=lambda team: (
                team["wins"] or 0,
                -team["losses"] if team["losses"] is not None else 0,
                team["pointsFor"],
            ),
        )

        details.append(
            {
                "year": year,
                "champion": teams[0],
                "runnerUp": teams[1] if len(teams) > 1 else None,
                "teams": teams,
                "stats": {
                    "highestPoints": highest_points,
                    "lowestPoints": lowest_points,
                    "mostPointsAgainst": most_points_against,
                    "bestRecord": best_record,
                },
            }
        )

    return sorted(details, key=lambda detail: detail["year"], reverse=True)


def format_record(team: dict[str, Any]) -> str:
    wins = team.get("wins") or 0
    losses = team.get("losses") or 0
    ties = team.get("ties") or 0
    return f"{wins}-{losses}-{ties}" if ties else f"{wins}-{losses}"


def record_card(title: str, team: dict[str, Any] | None, value: str, note: str) -> dict[str, Any] | None:
    if not team:
        return None

    return {
        "title": title,
        "manager": team.get("manager"),
        "team": team.get("team"),
        "year": team.get("year"),
        "value": value,
        "note": note,
    }


def with_year(team: dict[str, Any], year: int) -> dict[str, Any]:
    return {**team, "year": year}


def build_league_records(
    season_details: list[dict[str, Any]],
    snapshots: list[dict[str, Any]],
    matchup_snapshots: list[dict[str, Any]] | None = None,
) -> list[dict[str, Any]]:
    teams = [
        with_year(team, detail["year"])
        for detail in season_details
        for team in detail.get("teams", [])
    ]
    if not teams:
        return []

    champions = [with_year(detail["champion"], detail["year"]) for detail in season_details if detail.get("champion")]
    non_champions = [team for team in teams if team.get("finalStanding") != 1]

    most_points = max(teams, key=lambda team: team["pointsFor"])
    fewest_points = min(teams, key=lambda team: team["pointsFor"])
    most_points_against = max(teams, key=lambda team: team["pointsAgainst"])
    best_record = max(teams, key=lambda team: (team["wins"] or 0, -(team["losses"] or 0), team["pointsFor"]))
    worst_record = min(teams, key=lambda team: (team["wins"] or 0, -(team["losses"] or 0), team["pointsFor"]))
    best_champion = max(champions, key=lambda team: team["pointsFor"]) if champions else None
    worst_champion = min(champions, key=lambda team: team["pointsFor"]) if champions else None
    best_non_champion = min(
        non_champions,
        key=lambda team: (team.get("finalStanding") or 999, -team["pointsFor"]),
    ) if non_champions else None
    heartbreak = max(
        non_champions,
        key=lambda team: (team["pointsFor"], -(team.get("finalStanding") or 999)),
    ) if non_champions else None
    luckiest = min(
        non_champions,
        key=lambda team: ((team.get("finalStanding") or 999), team["pointsFor"]),
    ) if non_champions else None
    weekly_scores = build_weekly_scores(snapshots, matchup_snapshots or [])
    highest_weekly_score = max(weekly_scores, key=lambda score: score["score"], default=None)

    records = [
        record_card(
            "Highest weekly score",
            highest_weekly_score,
            f"{highest_weekly_score['score']} points",
            f"Week {highest_weekly_score['week']} single-week high",
        ) if highest_weekly_score else None,
        record_card("Most points", most_points, f"{most_points['pointsFor']} PF", "Highest single-season points for"),
        record_card("Fewest points", fewest_points, f"{fewest_points['pointsFor']} PF", "Lowest single-season points for"),
        record_card("Most points against", most_points_against, f"{most_points_against['pointsAgainst']} PA", "Most points allowed in a season"),
        record_card("Best record", best_record, format_record(best_record), "Best regular-season record"),
        record_card("Worst record", worst_record, format_record(worst_record), "Worst regular-season record"),
        record_card("Best champion", best_champion, f"{best_champion['pointsFor']} PF", "Highest-scoring champion"),
        record_card("Lowest-scoring champion", worst_champion, f"{worst_champion['pointsFor']} PF", "Champion with the fewest points for"),
        record_card("Best non-champion", best_non_champion, f"Finished #{best_non_champion['finalStanding']}", "Closest finish without a title"),
        record_card("Biggest heartbreak", heartbreak, f"{heartbreak['pointsFor']} PF", "Most points by a non-champion"),
        record_card("Luckiest high finish", luckiest, f"{luckiest['pointsFor']} PF", "Best finish among lower-scoring non-champions"),
    ]

    return [record for record in records if record is not None]


def build_weekly_scores(
    snapshots: list[dict[str, Any]],
    matchup_snapshots: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    teams_by_year_name = {
        (year, normalize_name(team.get("team_name"))): team
        for snapshot in snapshots
        if (year := get_snapshot_year(snapshot)) is not None
        for team in snapshot.get("teams", [])
    }
    weekly_scores: list[dict[str, Any]] = []

    for snapshot in matchup_snapshots:
        year = int(snapshot.get("year") or 0)
        if not year:
            continue

        for matchup in snapshot.get("matchups", []):
            for side in ("home", "away"):
                team_name = matchup.get(f"{side}TeamName")
                team = teams_by_year_name.get((year, normalize_name(team_name)))
                manager = resolve_owner_from_team(team, year, team_name)
                weekly_scores.append(
                    {
                        "manager": manager,
                        "team": team_name,
                        "year": year,
                        "week": matchup.get("week"),
                        "score": round(float(matchup.get(f"{side}Score") or 0), 2),
                    }
                )

    return weekly_scores


def build_championship_history(season_details: list[dict[str, Any]]) -> dict[str, Any]:
    matchups = []
    appearances: Counter[str] = Counter()
    runner_up_counts: Counter[str] = Counter()

    for detail in season_details:
        champion = detail.get("champion")
        runner_up = detail.get("runnerUp")
        if not champion:
            continue

        champion_manager = champion.get("manager")
        runner_up_manager = runner_up.get("manager") if runner_up else None
        if champion_manager:
            appearances[champion_manager] += 1
        if runner_up_manager:
            appearances[runner_up_manager] += 1
            runner_up_counts[runner_up_manager] += 1

        matchups.append(
            {
                "year": detail["year"],
                "champion": champion,
                "runnerUp": runner_up,
            }
        )

    best_champion = max(
        (matchup["champion"] | {"year": matchup["year"]} for matchup in matchups),
        key=lambda team: team["pointsFor"],
        default=None,
    )

    return {
        "matchups": matchups,
        "summary": {
            "mostFinalsAppearances": [
                {"manager": manager, "appearances": appearances_count}
                for manager, appearances_count in appearances.most_common(3)
            ],
            "mostRunnerUpFinishes": [
                {"manager": manager, "runnerUpFinishes": runner_up_count}
                for manager, runner_up_count in runner_up_counts.most_common(3)
            ],
            "bestChampion": best_champion,
            "mostRecentChampion": matchups[0]["champion"] | {"year": matchups[0]["year"]} if matchups else None,
        },
    }


def build_sacko_history(season_details: list[dict[str, Any]]) -> dict[str, Any]:
    entries = []
    last_place_counts: Counter[str] = Counter()

    for detail in season_details:
        teams = [team for team in detail.get("teams", []) if team.get("finalStanding") is not None]
        if not teams:
            continue

        last_place = max(teams, key=lambda team: team["finalStanding"])
        manager = last_place.get("manager")
        if manager:
            last_place_counts[manager] += 1

        entries.append({"year": detail["year"], "team": last_place})

    worst_record = min(
        (entry["team"] | {"year": entry["year"]} for entry in entries),
        key=lambda team: (team.get("wins") or 0, -(team.get("losses") or 0), team["pointsFor"]),
        default=None,
    )
    lowest_points = min(
        (entry["team"] | {"year": entry["year"]} for entry in entries),
        key=lambda team: team["pointsFor"],
        default=None,
    )

    return {
        "entries": entries,
        "summary": {
            "mostLastPlaceFinishes": [
                {"manager": manager, "lastPlaceFinishes": count}
                for manager, count in last_place_counts.most_common(3)
            ],
            "mostRecentLastPlace": entries[0]["team"] | {"year": entries[0]["year"]} if entries else None,
            "worstRecord": worst_record,
            "lowestPoints": lowest_points,
        },
    }


def build_head_to_head(snapshots: list[dict[str, Any]], matchup_snapshots: list[dict[str, Any]]) -> list[dict[str, Any]]:
    teams_by_year_name = {
        (year, normalize_name(team.get("team_name"))): team
        for snapshot in snapshots
        if (year := get_snapshot_year(snapshot)) is not None
        for team in snapshot.get("teams", [])
    }
    pairs: dict[tuple[str, str], dict[str, Any]] = {}

    for snapshot in matchup_snapshots:
        year = int(snapshot.get("year") or 0)
        if not year:
            continue

        for matchup in snapshot.get("matchups", []):
            home_name = matchup.get("homeTeamName")
            away_name = matchup.get("awayTeamName")
            home_team = teams_by_year_name.get((year, normalize_name(home_name)))
            away_team = teams_by_year_name.get((year, normalize_name(away_name)))
            home_manager = resolve_owner_from_team(home_team, year, home_name)
            away_manager = resolve_owner_from_team(away_team, year, away_name)

            if not home_manager or not away_manager or home_manager == away_manager:
                continue

            managers = tuple(sorted([home_manager, away_manager]))
            pair = pairs.setdefault(
                managers,
                {
                    "managers": list(managers),
                    "wins": {managers[0]: 0, managers[1]: 0},
                    "pointsFor": {managers[0]: 0.0, managers[1]: 0.0},
                    "ties": 0,
                    "matchups": [],
                },
            )
            home_score = float(matchup.get("homeScore") or 0)
            away_score = float(matchup.get("awayScore") or 0)
            pair["pointsFor"][home_manager] = round(pair["pointsFor"].get(home_manager, 0) + home_score, 2)
            pair["pointsFor"][away_manager] = round(pair["pointsFor"].get(away_manager, 0) + away_score, 2)

            if home_score > away_score:
                winner = home_manager
                pair["wins"][home_manager] = pair["wins"].get(home_manager, 0) + 1
            elif away_score > home_score:
                winner = away_manager
                pair["wins"][away_manager] = pair["wins"].get(away_manager, 0) + 1
            else:
                winner = "Tie"
                pair["ties"] += 1

            pair["matchups"].append(
                {
                    "year": year,
                    "week": matchup.get("week"),
                    "isPlayoff": matchup.get("isPlayoff"),
                    "winner": winner,
                    "home": {"manager": home_manager, "team": home_name, "score": home_score},
                    "away": {"manager": away_manager, "team": away_name, "score": away_score},
                }
            )

    head_to_head = list(pairs.values())
    for pair in head_to_head:
        pair["totalMatchups"] = sum(pair["wins"].values()) + pair["ties"]
        pair["matchups"].sort(key=lambda item: (item["year"], item["week"] or 0), reverse=True)

    return sorted(head_to_head, key=lambda pair: pair["totalMatchups"], reverse=True)


def build_playoff_victories(
    snapshots: list[dict[str, Any]],
    matchup_snapshots: list[dict[str, Any]],
    owner_profiles: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    visible_owners = {profile["owner"] for profile in owner_profiles}
    totals: dict[str, dict[str, Any]] = {
        profile["owner"]: {
            "owner": profile["owner"],
            "playoffWins": 0,
            "byeWins": 0,
            "total": 0,
            "latestYear": None,
        }
        for profile in owner_profiles
    }
    teams_by_year_id: dict[tuple[int, int], dict[str, Any]] = {}
    teams_by_year_name: dict[tuple[int, str], dict[str, Any]] = {}
    playoff_teams_by_year: dict[int, set[str]] = {}

    for snapshot in snapshots:
        year = get_snapshot_year(snapshot)
        if year is None:
            continue

        teams = snapshot.get("teams", [])
        for team in teams:
            team_id = team.get("team_id")
            team_name = team.get("team_name")
            if team_id is not None:
                teams_by_year_id[(year, int(team_id))] = team
            if team_name:
                teams_by_year_name[(year, normalize_name(team_name))] = team

        seeded_teams = [
            team
            for team in teams
            if resolve_profile_owners_from_team(team, year, team.get("team_name") or "N/A")
        ]
        has_playoff_seed = any(
            team.get("playoff_seed") is not None or team.get("standing") is not None
            for team in seeded_teams
        )
        if has_playoff_seed:
            seeded_teams.sort(
                key=lambda team: (
                    team.get("playoff_seed") or team.get("standing") or 999,
                    team.get("final_standing") or 999,
                    -(team.get("points_for") or 0),
                )
            )
        else:
            seeded_teams.sort(
                key=lambda team: (
                    -(team.get("wins") or 0),
                    -(team.get("points_for") or 0),
                    team.get("final_standing") or 999,
                )
            )

        playoff_teams = seeded_teams[:6]
        playoff_teams_by_year[year] = {
            normalize_name(team.get("team_name"))
            for team in playoff_teams
            if team.get("team_name")
        }

        for team in playoff_teams[:2]:
            team_name = team.get("team_name") or "N/A"
            for owner in resolve_profile_owners_from_team(team, year, team_name):
                if owner not in visible_owners:
                    continue

                owner_total = totals[owner]
                owner_total["byeWins"] += 1
                owner_total["total"] += 1
                owner_total["latestYear"] = max(owner_total["latestYear"] or year, year)

    for snapshot in matchup_snapshots:
        year = int(snapshot.get("year") or 0)
        if not year:
            continue

        playoff_team_names = playoff_teams_by_year.get(year, set())
        for matchup in snapshot.get("matchups", []):
            if not matchup.get("isPlayoff"):
                continue

            home_name = matchup.get("homeTeamName")
            away_name = matchup.get("awayTeamName")
            if normalize_name(home_name) not in playoff_team_names or normalize_name(away_name) not in playoff_team_names:
                continue

            home_score = float(matchup.get("homeScore") or 0)
            away_score = float(matchup.get("awayScore") or 0)
            if home_score == away_score:
                continue

            winner_side = "home" if home_score > away_score else "away"
            winner_id = matchup.get(f"{winner_side}TeamId")
            winner_name = matchup.get(f"{winner_side}TeamName")
            winner_team = None
            if winner_id is not None:
                winner_team = teams_by_year_id.get((year, int(winner_id)))
            winner_team = winner_team or teams_by_year_name.get((year, normalize_name(winner_name)))

            for owner in resolve_profile_owners_from_team(winner_team, year, winner_name):
                if owner not in visible_owners:
                    continue

                owner_total = totals[owner]
                owner_total["playoffWins"] += 1
                owner_total["total"] += 1
                owner_total["latestYear"] = max(owner_total["latestYear"] or year, year)

    return sorted(
        totals.values(),
        key=lambda item: (-item["total"], -item["playoffWins"], -(item["latestYear"] or 0), item["owner"]),
    )


def build_draft_history(
    draft_snapshots: list[dict[str, Any]],
    season_details: list[dict[str, Any]] | None = None,
    lineup_snapshots: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    seasons = []
    for snapshot in draft_snapshots:
        year = snapshot.get("year")
        if year is None:
            continue

        picks = []
        for pick in snapshot.get("picks", []):
            profile_managers = (
                pick.get("profileManagers")
                or resolve_profile_owners_from_team(None, int(year), pick.get("team"))
                or normalize_profile_manager_labels(pick.get("manager"))
            )
            picks.append(
                enrich_draft_pick_with_player_points(
                    {
                        **pick,
                        "profileManagers": profile_managers,
                    },
                    int(year),
                )
            )
        teams = {pick.get("manager") for pick in picks if pick.get("manager")}
        auction_picks = [
            pick
            for pick in picks
            if pick.get("bidAmount") is not None and float(pick.get("bidAmount") or 0) > 0
        ]
        keeper_picks = [pick for pick in picks if pick.get("keeper")]
        draft_settings = snapshot.get("draftSettings") or {}
        draft_type = str(draft_settings.get("type") or "UNKNOWN").lower()
        roster_slots = snapshot.get("rosterSlots") or []
        roster_size = sum(
            int(slot.get("count") or 0)
            for slot in roster_slots
            if slot.get("slot") not in {"IR", "ER"}
        )

        seasons.append(
            {
                "year": int(year),
                "draftType": draft_type,
                "draftTypeLabel": format_draft_type(draft_type),
                "pickCount": len(picks),
                "managerCount": len(teams),
                "auctionPickCount": len(auction_picks),
                "keeperPickCount": len(keeper_picks),
                "auctionBudget": draft_settings.get("auctionBudget"),
                "rosterSize": roster_size,
                "rosterSlots": roster_slots,
                "rosterSummary": format_roster_summary(roster_slots),
                "picks": picks,
            }
        )

    seasons.sort(key=lambda season: season["year"], reverse=True)
    tendencies = build_draft_tendencies(seasons)
    roi_analytics = build_draft_roi_analytics(seasons, season_details or [])
    trade_impact = build_trade_impact(seasons, lineup_snapshots or [])
    captured_value = build_captured_draft_value(seasons, lineup_snapshots or [], season_details or [], trade_impact.get("trades", []))
    return {
        "seasons": seasons,
        "tendencies": tendencies,
        "roi": roi_analytics,
        "capturedValue": captured_value,
        "tradeImpact": trade_impact,
        "summary": {
            "seasonCount": len(seasons),
            "pickCount": sum(season["pickCount"] for season in seasons),
            "auctionSeasonCount": sum(1 for season in seasons if season["draftType"] == "auction"),
        },
    }


def format_draft_type(draft_type: str) -> str:
    if draft_type == "auction":
        return "Auction"
    if draft_type == "offline":
        return "Offline"
    if draft_type in {"snake", "traditional"}:
        return "Snake"
    return draft_type.replace("_", " ").title() if draft_type else "Unknown"


def format_roster_summary(roster_slots: list[dict[str, Any]]) -> str:
    included_slots = [
        f"{slot['count']} {slot['slot']}"
        for slot in roster_slots
        if slot.get("count")
        and slot.get("slot")
        and slot.get("slot") not in {"BE", "IR", "ER"}
    ]
    bench = next((slot.get("count") for slot in roster_slots if slot.get("slot") == "BE"), None)
    if bench:
        included_slots.append(f"{bench} bench")

    return " · ".join(included_slots)


@lru_cache(maxsize=1)
def get_player_points_lookup() -> dict[tuple[int, str], dict[str, Any]]:
    player_points_path = PLAYER_POINTS_PATH if os.path.exists(PLAYER_POINTS_PATH) else FALLBACK_PLAYER_POINTS_PATH
    if not os.path.exists(player_points_path):
        return {}

    with open(player_points_path, encoding="utf-8") as player_points_file:
        player_rows = json.load(player_points_file)

    lookup: dict[tuple[int, str], dict[str, Any]] = {}
    for row in player_rows:
        season = row.get("season")
        espn_id = row.get("espn_id")
        if season is None or espn_id is None:
            continue

        lookup[(int(season), str(espn_id))] = row

    return lookup


def enrich_draft_pick_with_player_points(pick: dict[str, Any], year: int) -> dict[str, Any]:
    player_id = pick.get("playerId")
    player_points = get_player_points_lookup().get((year, str(player_id))) if player_id is not None else None
    if not player_points:
        return {
            **pick,
            "fantasyPoints": None,
            "averageFantasyPoints": None,
            "receptions": None,
            "pointsPerDollar": None,
        }

    fantasy_points = float(player_points.get("total_fantasy_points_half_ppr") or 0)
    bid_amount = pick.get("bidAmount")
    bid = float(bid_amount or 0)
    return {
        **pick,
        "fantasyPoints": round(fantasy_points, 2),
        "averageFantasyPoints": round(float(player_points.get("average_fantasy_points_half_ppr_per_game") or 0), 2),
        "receptions": int(player_points.get("total_receptions") or 0),
        "pointsPerDollar": round(fantasy_points / bid, 2) if bid > 0 else None,
    }


def build_draft_tendencies(seasons: list[dict[str, Any]]) -> list[dict[str, Any]]:
    profiles: dict[str, dict[str, Any]] = {}

    for season in seasons:
        year = int(season.get("year") or 0)
        if not DRAFT_SPEND_START_YEAR <= year <= DRAFT_SPEND_END_YEAR:
            continue

        picks_by_manager: dict[str, list[dict[str, Any]]] = {}
        for pick in season.get("picks", []):
            managers = pick.get("profileManagers") or normalize_profile_manager_labels(pick.get("manager"))
            if not managers:
                continue

            for manager in managers:
                profile = profiles.setdefault(
                    manager,
                    {
                        "manager": manager,
                        "totalPicks": 0,
                        "draftYears": set(),
                        "positionCounts": Counter(),
                        "starterSpendByPosition": Counter(),
                        "starterSlotsByPosition": Counter(),
                        "benchSpend": 0.0,
                        "benchPicks": 0,
                        "spendYears": set(),
                        "topBid": None,
                    },
                )
                position = pick.get("position") or "Unknown"
                profile["totalPicks"] += 1
                profile["draftYears"].add(year)
                profile["positionCounts"][position] += 1
                picks_by_manager.setdefault(manager, []).append(pick)

                bid_amount = pick.get("bidAmount")
                if bid_amount is not None:
                    bid = float(bid_amount or 0)
                    if position == "QB":
                        profile["spendYears"].add(year)
                    if bid > 0 and (
                        profile["topBid"] is None
                        or bid > profile["topBid"]["bidAmount"]
                    ):
                        profile["topBid"] = {
                            "year": year,
                            "playerName": pick.get("playerName"),
                            "position": position,
                            "bidAmount": bid,
                        }

        slot_counts = get_starter_slot_counts(season.get("rosterSlots") or [])
        for manager, picks in picks_by_manager.items():
            profile = profiles[manager]
            starter_picks, bench_picks = split_starter_and_bench_picks(picks, slot_counts)
            if starter_picks or bench_picks:
                profile["spendYears"].add(year)

            for position, position_picks in starter_picks.items():
                profile["starterSpendByPosition"][position] += sum(float(pick.get("bidAmount") or 0) for pick in position_picks)
                profile["starterSlotsByPosition"][position] += len(position_picks)

            profile["benchSpend"] += sum(float(pick.get("bidAmount") or 0) for pick in bench_picks)
            profile["benchPicks"] += len(bench_picks)

    tendencies = []
    for profile in profiles.values():
        position_counts = [
            {"position": position, "count": count}
            for position, count in profile["positionCounts"].most_common()
        ]
        top_position = position_counts[0] if position_counts else None
        starter_averages = {
            position: round(profile["starterSpendByPosition"][position] / profile["starterSlotsByPosition"][position], 1)
            for position in ["QB", "RB", "WR", "TE", "FLEX"]
            if profile["starterSlotsByPosition"][position]
        }
        bench_picks = profile["benchPicks"]
        tendencies.append(
            {
                "manager": profile["manager"],
                "totalPicks": profile["totalPicks"],
                "draftCount": len(profile["draftYears"]),
                "draftYears": sorted(profile["draftYears"], reverse=True),
                "topPosition": top_position,
                "positionCounts": position_counts,
                "starterSpendAverages": starter_averages,
                "benchSpend": round(profile["benchSpend"], 2),
                "benchPicks": bench_picks,
                "averageBenchSpend": round(profile["benchSpend"] / bench_picks, 1) if bench_picks else None,
                "spendYears": sorted(profile["spendYears"]),
                "topBid": profile["topBid"],
            }
        )

    return sorted(
        tendencies,
        key=lambda profile: (
            -(profile["starterSpendAverages"].get("QB") or 0),
            -(profile["draftCount"] or 0),
            -(profile["totalPicks"] or 0),
            profile["manager"],
        ),
    )


def build_draft_roi_analytics(
    seasons: list[dict[str, Any]],
    season_details: list[dict[str, Any]],
) -> dict[str, Any]:
    aggregate = build_draft_roi_view(seasons, season_details)
    by_season = {
        str(year): build_draft_roi_view(seasons, season_details, year)
        for year in range(DRAFT_SPEND_END_YEAR, DRAFT_SPEND_START_YEAR - 1, -1)
    }

    return {
        **aggregate,
        "bySeason": by_season,
    }


def build_draft_roi_view(
    seasons: list[dict[str, Any]],
    season_details: list[dict[str, Any]],
    year: int | None = None,
) -> dict[str, Any]:
    roi_picks = get_roi_eligible_picks(seasons, year)
    manager_roi = build_manager_draft_roi(roi_picks, season_details)
    position_roi = build_position_draft_roi(roi_picks)
    champion_builds = build_champion_draft_builds(seasons, season_details, year)

    return {
        "range": [year, year] if year else [DRAFT_SPEND_START_YEAR, DRAFT_SPEND_END_YEAR],
        "summary": {
            "matchedPicks": len([pick for pick in roi_picks if pick.get("fantasyPoints") is not None]),
            "totalPicks": len(roi_picks),
        },
        "managerRoi": manager_roi,
        "positionRoi": position_roi,
        "steals": sorted(
            [
                format_roi_pick(pick)
                for pick in roi_picks
                if pick.get("pointsPerDollar") is not None
                and float(pick.get("bidAmount") or 0) <= 10
                and float(pick.get("fantasyPoints") or 0) >= 80
            ],
            key=lambda pick: (-pick["pointsPerDollar"], -pick["fantasyPoints"], pick["bidAmount"]),
        )[:12],
        "busts": sorted(
            [
                format_roi_pick(pick)
                for pick in roi_picks
                if pick.get("fantasyPoints") is not None
                and float(pick.get("bidAmount") or 0) >= 25
            ],
            key=lambda pick: (pick["fantasyPoints"], -pick["bidAmount"], pick["year"]),
        )[:12],
        "championBuilds": champion_builds,
    }


def get_roi_eligible_picks(seasons: list[dict[str, Any]], year_filter: int | None = None) -> list[dict[str, Any]]:
    picks: list[dict[str, Any]] = []
    for season in seasons:
        year = int(season.get("year") or 0)
        if not DRAFT_SPEND_START_YEAR <= year <= DRAFT_SPEND_END_YEAR:
            continue
        if year_filter is not None and year != year_filter:
            continue

        for pick in season.get("picks", []):
            bid_amount = pick.get("bidAmount")
            if bid_amount is None or float(bid_amount or 0) <= 0:
                continue

            picks.append({**pick, "year": year})

    return picks


def build_manager_draft_roi(
    picks: list[dict[str, Any]],
    season_details: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    final_standings = {
        (int(detail["year"]), team.get("manager")): team.get("finalStanding")
        for detail in season_details
        for team in detail.get("teams", [])
        if team.get("manager")
    }
    profiles: dict[str, dict[str, Any]] = {}

    for pick in picks:
        if pick.get("fantasyPoints") is None:
            continue

        managers = pick.get("profileManagers") or normalize_profile_manager_labels(pick.get("manager"))
        if not managers:
            continue

        year = int(pick.get("year") or 0)
        bid = float(pick.get("bidAmount") or 0)
        points = float(pick.get("fantasyPoints") or 0)
        for manager in managers:
            profile = profiles.setdefault(
                manager,
                {
                    "manager": manager,
                    "draftYears": set(),
                    "matchedPicks": 0,
                    "totalSpend": 0.0,
                    "draftedPoints": 0.0,
                    "finishes": [],
                },
            )
            profile["draftYears"].add(year)
            profile["matchedPicks"] += 1
            profile["totalSpend"] += bid
            profile["draftedPoints"] += points
            final_standing = final_standings.get((year, manager))
            if final_standing is not None:
                profile["finishes"].append(int(final_standing))

    manager_roi = []
    for profile in profiles.values():
        total_spend = profile["totalSpend"]
        finishes = profile["finishes"]
        manager_roi.append(
            {
                "manager": profile["manager"],
                "draftCount": len(profile["draftYears"]),
                "draftYears": sorted(profile["draftYears"], reverse=True),
                "matchedPicks": profile["matchedPicks"],
                "totalSpend": round(total_spend, 2),
                "draftedPoints": round(profile["draftedPoints"], 2),
                "pointsPerDollar": round(profile["draftedPoints"] / total_spend, 2) if total_spend else None,
                "averageFinish": round(sum(finishes) / len(finishes), 1) if finishes else None,
            }
        )

    return sorted(
        manager_roi,
        key=lambda profile: (-(profile["pointsPerDollar"] or 0), -profile["draftedPoints"], profile["manager"]),
    )


def build_position_draft_roi(picks: list[dict[str, Any]]) -> list[dict[str, Any]]:
    positions: dict[str, dict[str, Any]] = {}
    for pick in picks:
        if pick.get("fantasyPoints") is None:
            continue

        position = pick.get("position") or "Unknown"
        bid = float(pick.get("bidAmount") or 0)
        points = float(pick.get("fantasyPoints") or 0)
        total = positions.setdefault(
            position,
            {
                "position": position,
                "pickCount": 0,
                "totalSpend": 0.0,
                "fantasyPoints": 0.0,
            },
        )
        total["pickCount"] += 1
        total["totalSpend"] += bid
        total["fantasyPoints"] += points

    return sorted(
        [
            {
                "position": total["position"],
                "pickCount": total["pickCount"],
                "totalSpend": round(total["totalSpend"], 2),
                "fantasyPoints": round(total["fantasyPoints"], 2),
                "pointsPerDollar": round(total["fantasyPoints"] / total["totalSpend"], 2) if total["totalSpend"] else None,
            }
            for total in positions.values()
        ],
        key=lambda total: (-(total["pointsPerDollar"] or 0), total["position"]),
    )


def build_champion_draft_builds(
    seasons: list[dict[str, Any]],
    season_details: list[dict[str, Any]],
    year_filter: int | None = None,
) -> list[dict[str, Any]]:
    champions = {
        int(detail["year"]): detail.get("champion")
        for detail in season_details
        if DRAFT_SPEND_START_YEAR <= int(detail.get("year") or 0) <= DRAFT_SPEND_END_YEAR
    }
    builds = []

    for season in seasons:
        year = int(season.get("year") or 0)
        if year_filter is not None and year != year_filter:
            continue
        champion = champions.get(year)
        champion_manager = (champion or {}).get("manager")
        if not champion_manager:
            continue

        picks = [
            pick
            for pick in season.get("picks", [])
            if champion_manager in (pick.get("profileManagers") or normalize_profile_manager_labels(pick.get("manager")))
            and pick.get("bidAmount") is not None
            and float(pick.get("bidAmount") or 0) > 0
        ]
        matched_picks = [pick for pick in picks if pick.get("fantasyPoints") is not None]
        total_spend = sum(float(pick.get("bidAmount") or 0) for pick in picks)
        drafted_points = sum(float(pick.get("fantasyPoints") or 0) for pick in matched_picks)
        top_pick = max(picks, key=lambda pick: float(pick.get("bidAmount") or 0), default=None)
        best_value = max(
            (pick for pick in matched_picks if pick.get("pointsPerDollar") is not None),
            key=lambda pick: pick["pointsPerDollar"],
            default=None,
        )

        builds.append(
            {
                "year": year,
                "manager": champion_manager,
                "team": (champion or {}).get("team"),
                "draftedPoints": round(drafted_points, 2),
                "totalSpend": round(total_spend, 2),
                "pointsPerDollar": round(drafted_points / total_spend, 2) if total_spend else None,
                "matchedPicks": len(matched_picks),
                "topPick": format_roi_pick(top_pick) if top_pick else None,
                "bestValue": format_roi_pick(best_value) if best_value else None,
            }
        )

    return sorted(builds, key=lambda build: build["year"], reverse=True)


def format_roi_pick(pick: dict[str, Any]) -> dict[str, Any]:
    return {
        "year": int(pick.get("year") or 0),
        "playerName": pick.get("playerName"),
        "position": pick.get("position") or "Unknown",
        "manager": pick.get("manager"),
        "profileManagers": pick.get("profileManagers") or normalize_profile_manager_labels(pick.get("manager")),
        "team": pick.get("team"),
        "bidAmount": round(float(pick.get("bidAmount") or 0), 2),
        "fantasyPoints": round(float(pick.get("fantasyPoints") or 0), 2) if pick.get("fantasyPoints") is not None else None,
        "averageFantasyPoints": pick.get("averageFantasyPoints"),
        "pointsPerDollar": pick.get("pointsPerDollar"),
    }


def build_captured_draft_value(
    seasons: list[dict[str, Any]],
    lineup_snapshots: list[dict[str, Any]],
    season_details: list[dict[str, Any]],
    trade_events: list[dict[str, Any]] | None = None,
    year_filter: int | None = None,
    include_by_season: bool = True,
) -> dict[str, Any]:
    if not lineup_snapshots:
        return {
            "range": [year_filter, year_filter] if year_filter else [DRAFT_SPEND_START_YEAR, DRAFT_SPEND_END_YEAR],
            "summary": {"lineupSeasons": 0, "lineupEntries": 0},
            "managerCaptured": [],
            "postDraftAdds": [],
            "tradedForPlayers": [],
            "tradedAway": [],
            "bySeason": {},
        }

    draft_by_year_player: dict[tuple[int, str], list[dict[str, Any]]] = {}
    for season in seasons:
        year = int(season.get("year") or 0)
        if not DRAFT_SPEND_START_YEAR <= year <= DRAFT_SPEND_END_YEAR:
            continue
        if year_filter is not None and year != year_filter:
            continue
        for pick in season.get("picks", []):
            player_id = pick.get("playerId")
            if player_id is None:
                continue
            draft_by_year_player.setdefault((year, str(player_id)), []).append({**pick, "year": year})

    final_standings = {
        (int(detail["year"]), team.get("manager")): team.get("finalStanding")
        for detail in season_details
        for team in detail.get("teams", [])
        if team.get("manager")
    }
    manager_totals: dict[str, dict[str, Any]] = {}
    post_draft_players: dict[tuple[str, int, str], dict[str, Any]] = {}
    traded_for_players: dict[tuple[str, int, str], dict[str, Any]] = {}
    lost_players: dict[tuple[str, int, str], dict[str, Any]] = {}
    lineup_entry_count = 0
    lineup_seasons = set()
    trade_events = trade_events or []

    for snapshot in lineup_snapshots:
        year = int(snapshot.get("year") or 0)
        if not DRAFT_SPEND_START_YEAR <= year <= DRAFT_SPEND_END_YEAR:
            continue
        if year_filter is not None and year != year_filter:
            continue
        lineup_seasons.add(year)

        for lineup in snapshot.get("lineups", []):
            current_managers = lineup.get("profileManagers") or normalize_profile_manager_labels(lineup.get("manager"))
            if not current_managers:
                continue

            for player in lineup.get("players", []):
                player_id = player.get("playerId")
                if player_id is None:
                    continue
                points = float(player.get("points") or 0)
                if points == 0:
                    continue

                lineup_entry_count += 1
                is_starter = bool(player.get("isStarter"))
                drafted_picks = draft_by_year_player.get((year, str(player_id)), [])
                draft_managers = sorted({
                    manager
                    for pick in drafted_picks
                    for manager in (pick.get("profileManagers") or normalize_profile_manager_labels(pick.get("manager")))
                })

                for manager in current_managers:
                    total = get_captured_manager_total(manager_totals, manager)
                    total["lineupYears"].add(year)
                    final_standing = final_standings.get((year, manager))
                    if final_standing is not None:
                        total["finishes"].add((year, int(final_standing)))

                    if manager in draft_managers:
                        total["draftedRosterPoints"] += points
                        if is_starter:
                            total["draftedStarterPoints"] += points
                        else:
                            total["draftedBenchPoints"] += points
                    else:
                        total["postDraftPoints"] += points
                        if is_starter:
                            total["postDraftStarterPoints"] += points
                        acquired_by_trade = is_trade_acquisition(manager, year, player_id, int(lineup.get("week") or 0), trade_events)
                        if acquired_by_trade:
                            total["tradedForPoints"] += points
                            if is_starter:
                                total["tradedForStarterPoints"] += points
                        else:
                            total["waiverPoints"] += points
                            if is_starter:
                                total["waiverStarterPoints"] += points
                        player_totals = traded_for_players if acquired_by_trade else post_draft_players
                        add_key = (manager, year, str(player_id))
                        add_total = player_totals.setdefault(
                            add_key,
                            {
                                "manager": manager,
                                "year": year,
                                "playerName": player.get("playerName"),
                                "position": player.get("position"),
                                "points": 0.0,
                                "starterPoints": 0.0,
                                "weeks": set(),
                                "acquisitionTypes": set(),
                                "draftedBy": draft_managers,
                            },
                        )
                        add_total["points"] += points
                        if is_starter:
                            add_total["starterPoints"] += points
                        add_total["weeks"].add(int(lineup.get("week") or 0))
                        if player.get("acquisitionType"):
                            add_total["acquisitionTypes"].add(str(player.get("acquisitionType")))

                for draft_manager in draft_managers:
                    if draft_manager in current_managers:
                        continue
                    total = get_captured_manager_total(manager_totals, draft_manager)
                    total["lineupYears"].add(year)
                    total["tradedAwayPoints"] += points
                    lost_key = (draft_manager, year, str(player_id))
                    lost_total = lost_players.setdefault(
                        lost_key,
                        {
                            "manager": draft_manager,
                            "year": year,
                            "playerName": player.get("playerName"),
                            "position": player.get("position"),
                            "points": 0.0,
                            "starterPoints": 0.0,
                            "weeks": set(),
                            "scoredFor": set(),
                        },
                    )
                    lost_total["points"] += points
                    if is_starter:
                        lost_total["starterPoints"] += points
                    lost_total["weeks"].add(int(lineup.get("week") or 0))
                    for manager in current_managers:
                        lost_total["scoredFor"].add(manager)

    manager_captured = []
    for total in manager_totals.values():
        finishes = [finish for _, finish in total["finishes"]]
        manager_captured.append(
            {
                "manager": total["manager"],
                "lineupYears": sorted(total["lineupYears"], reverse=True),
                "draftedRosterPoints": round(total["draftedRosterPoints"], 2),
                "draftedStarterPoints": round(total["draftedStarterPoints"], 2),
                "draftedBenchPoints": round(total["draftedBenchPoints"], 2),
                "postDraftPoints": round(total["postDraftPoints"], 2),
                "postDraftStarterPoints": round(total["postDraftStarterPoints"], 2),
                "tradedForPoints": round(total["tradedForPoints"], 2),
                "tradedForStarterPoints": round(total["tradedForStarterPoints"], 2),
                "waiverPoints": round(total["waiverPoints"], 2),
                "waiverStarterPoints": round(total["waiverStarterPoints"], 2),
                "tradedAwayPoints": round(total["tradedAwayPoints"], 2),
                "capturedShare": round(
                    total["draftedStarterPoints"] / (total["draftedStarterPoints"] + total["postDraftStarterPoints"]),
                    3,
                ) if (total["draftedStarterPoints"] + total["postDraftStarterPoints"]) else None,
                "averageFinish": round(sum(finishes) / len(finishes), 1) if finishes else None,
            }
        )

    captured_value = {
        "range": [year_filter, year_filter] if year_filter else [DRAFT_SPEND_START_YEAR, DRAFT_SPEND_END_YEAR],
        "summary": {
            "lineupSeasons": len(lineup_seasons),
            "lineupEntries": lineup_entry_count,
        },
        "managerCaptured": sorted(
            manager_captured,
            key=lambda total: (-total["draftedStarterPoints"], -total["postDraftStarterPoints"], total["manager"]),
        ),
        "postDraftAdds": sorted(
            [format_captured_player(total) for total in post_draft_players.values()],
            key=lambda total: (-total["starterPoints"], -total["points"], total["manager"]),
        )[:12],
        "tradedForPlayers": sorted(
            [format_captured_player(total) for total in traded_for_players.values()],
            key=lambda total: (-total["starterPoints"], -total["points"], total["manager"]),
        )[:12],
        "tradedAway": sorted(
            [format_captured_player(total) for total in lost_players.values()],
            key=lambda total: (-total["starterPoints"], -total["points"], total["manager"]),
        )[:12],
    }
    if include_by_season:
        captured_value["bySeason"] = {
            str(year): build_captured_draft_value(seasons, lineup_snapshots, season_details, trade_events, year, False)
            for year in range(DRAFT_SPEND_END_YEAR, DRAFT_SPEND_START_YEAR - 1, -1)
        }
    return captured_value


def get_captured_manager_total(totals: dict[str, dict[str, Any]], manager: str) -> dict[str, Any]:
    return totals.setdefault(
        manager,
        {
            "manager": manager,
            "lineupYears": set(),
            "finishes": set(),
            "draftedRosterPoints": 0.0,
            "draftedStarterPoints": 0.0,
            "draftedBenchPoints": 0.0,
            "postDraftPoints": 0.0,
            "postDraftStarterPoints": 0.0,
            "tradedForPoints": 0.0,
            "tradedForStarterPoints": 0.0,
            "waiverPoints": 0.0,
            "waiverStarterPoints": 0.0,
            "tradedAwayPoints": 0.0,
        },
    )


def format_captured_player(total: dict[str, Any]) -> dict[str, Any]:
    return {
        "manager": total.get("manager"),
        "year": total.get("year"),
        "playerName": total.get("playerName"),
        "position": total.get("position") or "Unknown",
        "points": round(float(total.get("points") or 0), 2),
        "starterPoints": round(float(total.get("starterPoints") or 0), 2),
        "weeks": sorted(week for week in total.get("weeks", set()) if week),
        "acquisitionTypes": sorted(total.get("acquisitionTypes", set())),
        "draftedBy": sorted(total.get("draftedBy", [])),
        "scoredFor": sorted(total.get("scoredFor", set())),
    }


@lru_cache(maxsize=1)
def get_trade_history() -> list[dict[str, Any]]:
    if not os.path.exists(TRADE_HISTORY_PATH):
        return []

    with open(TRADE_HISTORY_PATH, encoding="utf-8") as trade_file:
        trade_rows = json.load(trade_file)

    return trade_rows if isinstance(trade_rows, list) else [trade_rows]


def normalize_manager_label(manager: str | None) -> str | None:
    if not manager:
        return None

    normalized = LEGACY_COLLECTIVE_MANAGER_LABELS.get(manager, manager)
    owners = normalize_profile_manager_labels(normalized)
    return owners[0] if len(owners) == 1 else normalized


def normalize_trade_player_name(name: str | None) -> str:
    cleaned = str(name or "")
    cleaned = cleaned.split("(", 1)[0]
    cleaned = cleaned.split(",", 1)[0]
    for label in ["QB", "RB", "WR", "TE", "K", "D/ST", "DST"]:
        cleaned = cleaned.replace(f" {label}", "")
    return "".join(character for character in cleaned.casefold() if character.isalnum())


def normalize_trade_player_name_without_suffix(name: str | None) -> str:
    parts = str(name or "").strip().split()
    if parts and parts[-1].replace(".", "").casefold() in {"jr", "sr", "ii", "iii", "iv", "v"}:
        parts = parts[:-1]
    return normalize_trade_player_name(" ".join(parts))


def initial_last_trade_alias(name: str | None) -> str:
    cleaned = str(name or "").split("(", 1)[0].split(",", 1)[0].strip()
    parts = cleaned.split()
    if parts and parts[-1].replace(".", "").casefold() in {"jr", "sr", "ii", "iii", "iv", "v"}:
        parts = parts[:-1]
    if len(parts) < 2:
        return normalize_trade_player_name(cleaned)
    return normalize_trade_player_name(parts[0][0] + "".join(parts[1:]))


def add_trade_name_index_entry(
    index: dict[tuple[int, str], dict[str, dict[str, Any]]],
    year: int,
    name: str | None,
    player_id: Any,
    source: str,
) -> None:
    if not name or player_id is None:
        return

    for key in {
        normalize_trade_player_name(name),
        normalize_trade_player_name_without_suffix(name),
        initial_last_trade_alias(name),
    }:
        if not key:
            continue
        index.setdefault((int(year), key), {})[str(player_id)] = {
            "playerId": str(player_id),
            "playerName": name,
            "source": source,
        }


def build_trade_name_index(seasons: list[dict[str, Any]]) -> dict[tuple[int, str], dict[str, dict[str, Any]]]:
    index: dict[tuple[int, str], dict[str, dict[str, Any]]] = {}
    for season in seasons:
        year = int(season.get("year") or 0)
        if not DRAFT_SPEND_START_YEAR <= year <= DRAFT_SPEND_END_YEAR:
            continue
        for pick in season.get("picks", []):
            add_trade_name_index_entry(index, year, pick.get("playerName"), pick.get("playerId"), "draft")

    player_points_path = PLAYER_POINTS_PATH if os.path.exists(PLAYER_POINTS_PATH) else FALLBACK_PLAYER_POINTS_PATH
    if os.path.exists(player_points_path):
        with open(player_points_path, encoding="utf-8") as player_points_file:
            for row in json.load(player_points_file):
                add_trade_name_index_entry(index, int(row.get("season") or 0), row.get("final_name"), row.get("espn_id"), "player_points")

    return index


def resolve_trade_player_id(
    year: int,
    player_name: str,
    name_index: dict[tuple[int, str], dict[str, dict[str, Any]]],
) -> tuple[str | None, str, list[dict[str, Any]]]:
    manual_id = MANUAL_TRADE_PLAYER_IDS.get((int(year), normalize_trade_player_name(player_name)))
    if manual_id:
        return manual_id, "manual", []

    for stage, key in [
        ("exact", normalize_trade_player_name(player_name)),
        ("suffixless", normalize_trade_player_name_without_suffix(player_name)),
        ("alias", initial_last_trade_alias(player_name)),
    ]:
        candidates = list(name_index.get((int(year), key), {}).values())
        if len(candidates) == 1:
            return candidates[0]["playerId"], stage, []
        if len(candidates) > 1:
            return None, "ambiguous", candidates

    return None, "unmatched", []


def trade_effective_week(year: int, trade_date: str | None) -> int:
    week_one = NFL_WEEK_1_START_DATES.get(int(year))
    if not week_one or not trade_date:
        return 1

    parsed_date = datetime.strptime(trade_date, "%Y-%m-%d").date()
    delta_days = (parsed_date - week_one).days
    if delta_days <= 0:
        return 1

    return (delta_days // 7) + 2


def build_trade_events(seasons: list[dict[str, Any]]) -> list[dict[str, Any]]:
    name_index = build_trade_name_index(seasons)
    events = []
    for index, trade in enumerate(get_trade_history(), start=1):
        year = int(trade.get("year") or 0)
        if not DRAFT_SPEND_START_YEAR <= year <= DRAFT_SPEND_END_YEAR:
            continue

        manager_1 = normalize_manager_label(trade.get("manager_1"))
        manager_2 = normalize_manager_label(trade.get("manager_2"))
        players = []
        for from_manager, to_manager, names in [
            (manager_1, manager_2, trade.get("manager_1_sent") or []),
            (manager_2, manager_1, trade.get("manager_2_sent") or []),
        ]:
            for player_name in names:
                player_id, match_stage, candidates = resolve_trade_player_id(year, player_name, name_index)
                players.append(
                    {
                        "playerName": player_name,
                        "playerId": player_id,
                        "fromManager": from_manager,
                        "toManager": to_manager,
                        "matchStage": match_stage,
                        "candidates": candidates,
                    }
                )

        events.append(
            {
                "tradeId": index,
                "year": year,
                "date": trade.get("date"),
                "effectiveWeek": trade_effective_week(year, trade.get("date")),
                "manager1": manager_1,
                "manager2": manager_2,
                "players": players,
            }
        )

    return events


def build_lineup_point_index(lineup_snapshots: list[dict[str, Any]]) -> dict[tuple[int, str], list[dict[str, Any]]]:
    point_index: dict[tuple[int, str], list[dict[str, Any]]] = {}
    for snapshot in lineup_snapshots:
        year = int(snapshot.get("year") or 0)
        for lineup in snapshot.get("lineups", []):
            managers = lineup.get("profileManagers") or normalize_profile_manager_labels(lineup.get("manager"))
            week = int(lineup.get("week") or 0)
            for player in lineup.get("players", []):
                player_id = player.get("playerId")
                if player_id is None:
                    continue
                points = float(player.get("points") or 0)
                if points == 0:
                    continue
                for manager in managers:
                    point_index.setdefault((year, str(player_id)), []).append(
                        {
                            "manager": manager,
                            "week": week,
                            "points": points,
                            "starterPoints": points if player.get("isStarter") else 0.0,
                            "playerName": player.get("playerName"),
                            "position": player.get("position"),
                        }
                    )
    return point_index


def is_trade_acquisition(
    manager: str,
    year: int,
    player_id: Any,
    week: int,
    trade_events: list[dict[str, Any]],
) -> bool:
    if player_id is None:
        return False
    for trade in trade_events:
        if int(trade.get("year") or 0) != int(year) or int(trade.get("effectiveWeek") or 0) > int(week):
            continue
        for player in trade.get("players", []):
            if player.get("playerId") == str(player_id) and player.get("toManager") == manager:
                return True
    return False


def build_trade_impact(
    seasons: list[dict[str, Any]],
    lineup_snapshots: list[dict[str, Any]],
    year_filter: int | None = None,
    include_by_season: bool = True,
) -> dict[str, Any]:
    trade_events = [
        trade
        for trade in build_trade_events(seasons)
        if year_filter is None or int(trade.get("year") or 0) == int(year_filter)
    ]
    point_index = build_lineup_point_index(lineup_snapshots)
    manager_totals: dict[str, dict[str, Any]] = {}
    trade_results = []
    resolver_counts = Counter()

    for trade in trade_events:
        manager_values = {
            trade["manager1"]: {"receivedPoints": 0.0, "receivedStarterPoints": 0.0, "sentPoints": 0.0, "sentStarterPoints": 0.0},
            trade["manager2"]: {"receivedPoints": 0.0, "receivedStarterPoints": 0.0, "sentPoints": 0.0, "sentStarterPoints": 0.0},
        }
        for player in trade.get("players", []):
            resolver_counts[player.get("matchStage") or "unknown"] += 1
            player_id = player.get("playerId")
            if not player_id:
                continue
            rest_points = [
                point
                for point in point_index.get((int(trade["year"]), str(player_id)), [])
                if int(point["week"]) >= int(trade["effectiveWeek"])
            ]
            received_points = sum(point["points"] for point in rest_points if point["manager"] == player.get("toManager"))
            received_starter = sum(point["starterPoints"] for point in rest_points if point["manager"] == player.get("toManager"))
            sent_points = sum(point["points"] for point in rest_points if point["manager"] == player.get("fromManager"))
            sent_starter = sum(point["starterPoints"] for point in rest_points if point["manager"] == player.get("fromManager"))
            manager_values[player["toManager"]]["receivedPoints"] += received_points
            manager_values[player["toManager"]]["receivedStarterPoints"] += received_starter
            manager_values[player["fromManager"]]["sentPoints"] += received_points
            manager_values[player["fromManager"]]["sentStarterPoints"] += received_starter
            manager_values[player["fromManager"]]["receivedPoints"] += sent_points
            manager_values[player["fromManager"]]["receivedStarterPoints"] += sent_starter
            manager_values[player["toManager"]]["sentPoints"] += sent_points
            manager_values[player["toManager"]]["sentStarterPoints"] += sent_starter

        trade_manager_results = []
        for manager, values in manager_values.items():
            net_starter = values["receivedStarterPoints"] - values["sentStarterPoints"]
            net_points = values["receivedPoints"] - values["sentPoints"]
            trade_manager_results.append(
                {
                    "manager": manager,
                    "receivedPoints": round(values["receivedPoints"], 2),
                    "receivedStarterPoints": round(values["receivedStarterPoints"], 2),
                    "sentPoints": round(values["sentPoints"], 2),
                    "sentStarterPoints": round(values["sentStarterPoints"], 2),
                    "netPoints": round(net_points, 2),
                    "netStarterPoints": round(net_starter, 2),
                }
            )
            total = manager_totals.setdefault(
                manager,
                {
                    "manager": manager,
                    "tradeCount": 0,
                    "receivedPoints": 0.0,
                    "receivedStarterPoints": 0.0,
                    "sentPoints": 0.0,
                    "sentStarterPoints": 0.0,
                    "netPoints": 0.0,
                    "netStarterPoints": 0.0,
                    "partners": Counter(),
                },
            )
            total["tradeCount"] += 1
            total["receivedPoints"] += values["receivedPoints"]
            total["receivedStarterPoints"] += values["receivedStarterPoints"]
            total["sentPoints"] += values["sentPoints"]
            total["sentStarterPoints"] += values["sentStarterPoints"]
            total["netPoints"] += net_points
            total["netStarterPoints"] += net_starter
            partner = trade["manager2"] if manager == trade["manager1"] else trade["manager1"]
            if partner:
                total["partners"][partner] += 1

        trade_results.append(
            {
                "tradeId": trade["tradeId"],
                "year": trade["year"],
                "date": trade["date"],
                "effectiveWeek": trade["effectiveWeek"],
                "managers": [trade["manager1"], trade["manager2"]],
                "players": trade["players"],
                "managerResults": sorted(trade_manager_results, key=lambda result: -result["netStarterPoints"]),
                "bestManager": max(trade_manager_results, key=lambda result: result["netStarterPoints"]),
                "worstManager": min(trade_manager_results, key=lambda result: result["netStarterPoints"]),
            }
        )

    manager_ledger = []
    for total in manager_totals.values():
        top_partner = total["partners"].most_common(1)
        manager_ledger.append(
            {
                "manager": total["manager"],
                "tradeCount": total["tradeCount"],
                "receivedPoints": round(total["receivedPoints"], 2),
                "receivedStarterPoints": round(total["receivedStarterPoints"], 2),
                "sentPoints": round(total["sentPoints"], 2),
                "sentStarterPoints": round(total["sentStarterPoints"], 2),
                "netPoints": round(total["netPoints"], 2),
                "netStarterPoints": round(total["netStarterPoints"], 2),
                "favoritePartner": top_partner[0][0] if top_partner else None,
                "favoritePartnerTrades": top_partner[0][1] if top_partner else 0,
            }
        )

    trade_impact = {
        "range": [year_filter, year_filter] if year_filter else [DRAFT_SPEND_START_YEAR, DRAFT_SPEND_END_YEAR],
        "summary": {
            "tradeCount": len(trade_results),
            "resolvedPlayers": sum(1 for trade in trade_events for player in trade.get("players", []) if player.get("playerId")),
            "totalPlayers": sum(len(trade.get("players", [])) for trade in trade_events),
            "resolverCounts": dict(resolver_counts),
        },
        "managerLedger": sorted(manager_ledger, key=lambda total: (-total["netStarterPoints"], total["manager"])),
        "bestTrades": sorted(trade_results, key=lambda trade: -trade["bestManager"]["netStarterPoints"])[:12],
        "worstTrades": sorted(trade_results, key=lambda trade: trade["worstManager"]["netStarterPoints"])[:12],
        "trades": trade_results,
    }
    if include_by_season:
        trade_impact["bySeason"] = {
            str(year): build_trade_impact(seasons, lineup_snapshots, year, False)
            for year in range(DRAFT_SPEND_END_YEAR, DRAFT_SPEND_START_YEAR - 1, -1)
        }
    return trade_impact


def get_starter_slot_counts(roster_slots: list[dict[str, Any]]) -> dict[str, int]:
    counts = {slot.get("slot"): int(slot.get("count") or 0) for slot in roster_slots}
    return {
        "QB": counts.get("QB", 0) + counts.get("OP", 0),
        "RB": counts.get("RB", 0),
        "WR": counts.get("WR", 0),
        "TE": counts.get("TE", 0),
        "FLEX": counts.get("RB/WR/TE", 0),
    }


def split_starter_and_bench_picks(
    picks: list[dict[str, Any]],
    slot_counts: dict[str, int],
) -> tuple[dict[str, list[dict[str, Any]]], list[dict[str, Any]]]:
    remaining = sorted(
        picks,
        key=lambda pick: float(pick.get("bidAmount") or 0),
        reverse=True,
    )
    starters = {position: [] for position in ["QB", "RB", "WR", "TE", "FLEX"]}

    for position in ["QB", "RB", "WR", "TE"]:
        position_picks = [pick for pick in remaining if pick.get("position") == position]
        selected = position_picks[:slot_counts.get(position, 0)]
        starters[position].extend(selected)
        selected_ids = {id(pick) for pick in selected}
        remaining = [pick for pick in remaining if id(pick) not in selected_ids]

    flex_count = slot_counts.get("FLEX", 0)
    if flex_count:
        flex_picks = [
            pick
            for pick in remaining
            if pick.get("position") in {"RB", "WR", "TE"}
        ][:flex_count]
        starters["FLEX"].extend(flex_picks)
        flex_ids = {id(pick) for pick in flex_picks}
        remaining = [pick for pick in remaining if id(pick) not in flex_ids]

    return starters, remaining


def build_history_payload(
    snapshots: list[dict[str, Any]],
    start_year: int,
    end_year: int,
    matchup_snapshots: list[dict[str, Any]] | None = None,
    draft_snapshots: list[dict[str, Any]] | None = None,
    lineup_snapshots: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    seasons = [season for snapshot in snapshots if (season := extract_season(snapshot)) is not None]
    seasons.sort(key=lambda season: season["year"] or 0, reverse=True)
    owner_profiles = build_owner_profiles(snapshots)
    season_details = build_season_details(snapshots)
    league_records = build_league_records(season_details, snapshots, matchup_snapshots or [])
    championship_history = build_championship_history(season_details)
    sacko_history = build_sacko_history(season_details)
    head_to_head = build_head_to_head(snapshots, matchup_snapshots or [])
    playoff_victories = build_playoff_victories(snapshots, matchup_snapshots or [], owner_profiles)
    draft_history = build_draft_history(draft_snapshots or [], season_details, lineup_snapshots or [])

    champion_counts = Counter(
        season.get("championOwner") or season["champion"]
        for season in seasons
        if season.get("champion") and season["champion"] != "N/A"
    )
    most_titles = champion_counts.most_common(1)
    latest_title_years: dict[str, int] = {}
    for season in seasons:
        owner = season.get("championOwner") or season["champion"]
        year = season.get("year")
        if owner and year:
            latest_title_years[owner] = max(latest_title_years.get(owner, 0), int(year))
    most_decorated = (
        f"{most_titles[0][0]} ({most_titles[0][1]} titles)"
        if most_titles
        else "N/A"
    )

    return {
        "summary": {
            "seasons": len(seasons),
            "tagline": f"Cached ESPN history from {start_year} through {end_year}.",
            "championCount": len(champion_counts),
            "mostDecorated": most_decorated,
            "rivalry": "Season drilldowns coming next",
        },
        "seasons": seasons,
        "rivalries": [
            {
                "category": "All-time champions",
                "teams": "Unique title winners",
                "note": "The landing page is now built from every cached season snapshot.",
                "streak": f"{len(champion_counts)} unique champions",
            }
        ],
        "funFacts": [
            {
                "title": "Local first",
                "description": "Season snapshots are cached in SQLite so all-time calculations can run quickly.",
            }
        ],
        "champions": [
            {"owner": owner, "titles": titles, "latestYear": latest_title_years.get(owner)}
            for owner, titles in champion_counts.most_common()
        ],
        "ownerProfiles": owner_profiles,
        "seasonDetails": season_details,
        "leagueRecords": league_records,
        "championshipHistory": championship_history,
        "sackoHistory": sacko_history,
        "headToHead": head_to_head,
        "playoffVictories": playoff_victories,
        "draftHistory": draft_history,
    }


def fetch_league_snapshot(year: int) -> dict[str, Any]:
    espn_s2 = os.getenv("ESPN_S2")
    swid = os.getenv("SWID")
    league_id = os.getenv("LEAGUE_ID")

    if not all([espn_s2, swid, league_id]):
        raise RuntimeError("Missing ESPN configuration. Set ESPN_S2, SWID, and LEAGUE_ID.")

    league = League(
        league_id=int(league_id),
        year=int(year),
        espn_s2=espn_s2,
        swid=swid,
        fetch_league=True,
        debug=False,
    )
    payload = build_payload(league, int(year))

    with get_db_connection() as conn:
        conn.execute(
            "INSERT INTO league_snapshot (season_id, league_id, fetched_at, payload) VALUES (?, ?, datetime('now'), ?)",
            (int(year), int(league_id), json.dumps(payload)),
        )
        conn.commit()

    return payload


def get_league_credentials() -> tuple[str, str, int]:
    espn_s2 = os.getenv("ESPN_S2")
    swid = os.getenv("SWID")
    league_id = os.getenv("LEAGUE_ID")

    if not all([espn_s2, swid, league_id]):
        raise RuntimeError("Missing ESPN configuration. Set ESPN_S2, SWID, and LEAGUE_ID.")

    return espn_s2, swid, int(league_id)


def get_scoreboard_week_count(league: League) -> int:
    matchup_periods = getattr(league.settings, "matchup_periods", {}) or {}
    weeks = [
        week
        for period_weeks in matchup_periods.values()
        for week in period_weeks
    ]
    return max(weeks or [getattr(league, "current_week", 17) or 17])


def fetch_league_matchup_snapshot(year: int) -> dict[str, Any]:
    espn_s2, swid, league_id = get_league_credentials()
    league = League(
        league_id=league_id,
        year=int(year),
        espn_s2=espn_s2,
        swid=swid,
        fetch_league=True,
        debug=False,
    )

    matchups = []
    for week in range(1, get_scoreboard_week_count(league) + 1):
        for matchup in league.scoreboard(week):
            if not hasattr(matchup, "home_team") or not hasattr(matchup, "away_team"):
                continue

            matchups.append(
                {
                    "week": week,
                    "isPlayoff": bool(matchup.is_playoff),
                    "matchupType": matchup.matchup_type,
                    "homeTeamId": getattr(matchup.home_team, "team_id", None),
                    "homeTeamName": getattr(matchup.home_team, "team_name", None),
                    "homeTeamAbbrev": getattr(matchup.home_team, "team_abbrev", None),
                    "homeScore": round(float(matchup.home_score or 0), 2),
                    "awayTeamId": getattr(matchup.away_team, "team_id", None),
                    "awayTeamName": getattr(matchup.away_team, "team_name", None),
                    "awayTeamAbbrev": getattr(matchup.away_team, "team_abbrev", None),
                    "awayScore": round(float(matchup.away_score or 0), 2),
                }
            )

    payload = {"year": int(year), "matchups": matchups}

    with get_db_connection() as conn:
        conn.execute(
            "INSERT INTO league_matchup_snapshot (season_id, league_id, fetched_at, payload) VALUES (?, ?, datetime('now'), ?)",
            (int(year), league_id, json.dumps(payload)),
        )
        conn.commit()

    return payload


def fetch_league_lineup_snapshot(year: int) -> dict[str, Any]:
    espn_s2, swid, league_id = get_league_credentials()
    league = League(
        league_id=league_id,
        year=int(year),
        espn_s2=espn_s2,
        swid=swid,
        fetch_league=True,
        debug=False,
    )

    weekly_lineups = []
    for week in range(1, get_scoreboard_week_count(league) + 1):
        for matchup in league.box_scores(week):
            for side in ["home", "away"]:
                team = getattr(matchup, f"{side}_team", None)
                if not team:
                    continue

                team_name = getattr(team, "team_name", None)
                team_payload = {"owners": getattr(team, "owners", [])}
                manager = resolve_owner_from_team(team_payload, int(year), team_name)
                profile_managers = resolve_profile_owners_from_team(team_payload, int(year), team_name)
                players = []
                for player in getattr(matchup, f"{side}_lineup", []) or []:
                    player_id = getattr(player, "playerId", None)
                    slot_position = getattr(player, "slot_position", None)
                    points = round(float(getattr(player, "points", 0) or 0), 2)
                    players.append(
                        {
                            "playerId": player_id,
                            "playerName": getattr(player, "name", None),
                            "position": getattr(player, "position", None),
                            "slotPosition": slot_position,
                            "isStarter": slot_position not in {"BE", "IR"},
                            "points": points,
                            "projectedPoints": round(float(getattr(player, "projected_points", 0) or 0), 2),
                            "acquisitionType": getattr(player, "acquisitionType", None),
                            "proTeam": getattr(player, "proTeam", None),
                        }
                    )

                weekly_lineups.append(
                    {
                        "week": week,
                        "side": side,
                        "isPlayoff": bool(getattr(matchup, "is_playoff", False)),
                        "matchupType": getattr(matchup, "matchup_type", None),
                        "teamId": getattr(team, "team_id", None),
                        "teamName": team_name,
                        "teamAbbrev": getattr(team, "team_abbrev", None),
                        "manager": manager,
                        "profileManagers": profile_managers,
                        "score": round(float(getattr(matchup, f"{side}_score", 0) or 0), 2),
                        "players": players,
                    }
                )

    payload = {"year": int(year), "lineups": weekly_lineups}

    with get_db_connection() as conn:
        conn.execute(
            "INSERT INTO league_lineup_snapshot (season_id, league_id, fetched_at, payload) VALUES (?, ?, datetime('now'), ?)",
            (int(year), league_id, json.dumps(payload)),
        )
        conn.commit()

    return payload


def team_snapshot(team: Any | None) -> dict[str, Any] | None:
    if team is None:
        return None

    return {
        "teamId": getattr(team, "team_id", None),
        "team": getattr(team, "team_name", None),
        "abbrev": getattr(team, "team_abbrev", None),
    }


def extract_roster_slots(raw_settings: dict[str, Any]) -> list[dict[str, Any]]:
    lineup_slot_counts = raw_settings.get("rosterSettings", {}).get("lineupSlotCounts", {})
    slots = []
    for slot_id, count in lineup_slot_counts.items():
        slot_label = POSITION_MAP.get(int(slot_id), str(slot_id))
        slots.append({"slot": slot_label, "count": int(count or 0)})

    return slots


def get_player_metadata(league: League) -> dict[int, dict[str, Any]]:
    metadata = {}
    for player in league.espn_request.get_pro_players():
        player_id = player.get("id")
        if player_id is None:
            continue

        position_id = player.get("defaultPositionId")
        pro_team_id = player.get("proTeamId")
        metadata[int(player_id)] = {
            "position": PLAYER_POSITION_MAP.get(position_id, "Unknown"),
            "proTeam": PRO_TEAM_MAP.get(pro_team_id, "FA"),
        }

    return metadata


def infer_pick_position(player_name: str | None, player_info: dict[str, Any]) -> str:
    position = player_info.get("position")
    if position:
        return position

    if str(player_name or "").endswith("D/ST"):
        return "D/ST"

    return "Unknown"


def fetch_league_draft_snapshot(year: int) -> dict[str, Any]:
    espn_s2, swid, league_id = get_league_credentials()
    league = League(
        league_id=league_id,
        year=int(year),
        espn_s2=espn_s2,
        swid=swid,
        fetch_league=True,
        debug=False,
    )
    raw_league = league.espn_request.get_league()
    raw_settings = raw_league.get("settings", {})
    player_metadata = get_player_metadata(league)

    picks = []
    for index, pick in enumerate(getattr(league, "draft", []) or [], start=1):
        team_data = team_snapshot(getattr(pick, "team", None))
        nominating_team_data = team_snapshot(getattr(pick, "nominatingTeam", None))
        team_name = (team_data or {}).get("team")
        team = next(
            (
                league_team
                for league_team in league.teams
                if getattr(league_team, "team_id", None) == (team_data or {}).get("teamId")
            ),
            None,
        )
        team_payload = {
            "owners": getattr(team, "owners", []),
        } if team else None
        manager = resolve_owner_from_team(team_payload, int(year), team_name)
        profile_managers = resolve_profile_owners_from_team(team_payload, int(year), team_name)
        player_id = getattr(pick, "playerId", None)
        player_info = player_metadata.get(int(player_id), {}) if player_id is not None else {}

        picks.append(
            {
                "overallPick": index,
                "round": getattr(pick, "round_num", None),
                "roundPick": getattr(pick, "round_pick", None),
                "teamId": (team_data or {}).get("teamId"),
                "team": team_name,
                "teamAbbrev": (team_data or {}).get("abbrev"),
                "manager": manager,
                "profileManagers": profile_managers,
                "playerId": player_id,
                "playerName": getattr(pick, "playerName", None),
                "position": infer_pick_position(getattr(pick, "playerName", None), player_info),
                "proTeam": player_info.get("proTeam"),
                "bidAmount": getattr(pick, "bid_amount", None),
                "keeper": bool(getattr(pick, "keeper_status", False)),
                "nominatingTeamId": (nominating_team_data or {}).get("teamId"),
                "nominatingTeam": (nominating_team_data or {}).get("team"),
            }
        )

    payload = {
        "year": int(year),
        "draftSettings": raw_settings.get("draftSettings", {}),
        "rosterSlots": extract_roster_slots(raw_settings),
        "picks": picks,
    }

    with get_db_connection() as conn:
        conn.execute(
            "INSERT INTO league_draft_snapshot (season_id, league_id, fetched_at, payload) VALUES (?, ?, datetime('now'), ?)",
            (int(year), league_id, json.dumps(payload)),
        )
        conn.commit()

    return payload


def cache_missing_history(
    start_year: int = DEFAULT_START_YEAR,
    end_year: int = DEFAULT_END_YEAR,
    max_workers: int = DEFAULT_CACHE_WORKERS,
) -> dict[str, Any]:
    status_before = get_cache_status(start_year, end_year)
    missing_years = status_before["missing"]
    results: dict[str, Any] = {
        "range": [start_year, end_year],
        "cached": status_before["cached"],
        "fetched": [],
        "failed": [],
    }

    if not missing_years:
        results["status"] = get_cache_status(start_year, end_year)
        return results

    worker_count = max(1, min(max_workers, len(missing_years)))
    with ThreadPoolExecutor(max_workers=worker_count) as executor:
        futures = {executor.submit(fetch_league_snapshot, year): year for year in missing_years}
        for future in as_completed(futures):
            year = futures[future]
            try:
                future.result()
                results["fetched"].append(year)
            except Exception as exc:
                results["failed"].append({"year": year, "error": str(exc)})

    results["fetched"].sort()
    results["failed"].sort(key=lambda item: item["year"])
    results["status"] = get_cache_status(start_year, end_year)
    return results


def cache_missing_matchup_history(
    start_year: int = DEFAULT_START_YEAR,
    end_year: int = DEFAULT_END_YEAR,
    max_workers: int = DEFAULT_CACHE_WORKERS,
) -> dict[str, Any]:
    years = list(range(start_year, end_year + 1))
    missing_years = [year for year in years if get_cached_matchup_snapshot(year) is None]
    results: dict[str, Any] = {
        "range": [start_year, end_year],
        "cached": [year for year in years if year not in missing_years],
        "fetched": [],
        "failed": [],
    }

    if not missing_years:
        return results

    worker_count = max(1, min(max_workers, len(missing_years)))
    with ThreadPoolExecutor(max_workers=worker_count) as executor:
        futures = {executor.submit(fetch_league_matchup_snapshot, year): year for year in missing_years}
        for future in as_completed(futures):
            year = futures[future]
            try:
                future.result()
                results["fetched"].append(year)
            except Exception as exc:
                results["failed"].append({"year": year, "error": str(exc)})

    results["fetched"].sort()
    results["failed"].sort(key=lambda item: item["year"])
    return results


def cache_missing_draft_history(
    start_year: int = DEFAULT_START_YEAR,
    end_year: int = DEFAULT_END_YEAR,
    max_workers: int = DEFAULT_CACHE_WORKERS,
) -> dict[str, Any]:
    years = list(range(start_year, end_year + 1))
    missing_years = [year for year in years if get_cached_draft_snapshot(year) is None]
    results: dict[str, Any] = {
        "range": [start_year, end_year],
        "cached": [year for year in years if year not in missing_years],
        "fetched": [],
        "failed": [],
    }

    if not missing_years:
        return results

    worker_count = max(1, min(max_workers, len(missing_years)))
    with ThreadPoolExecutor(max_workers=worker_count) as executor:
        futures = {executor.submit(fetch_league_draft_snapshot, year): year for year in missing_years}
        for future in as_completed(futures):
            year = futures[future]
            try:
                future.result()
                results["fetched"].append(year)
            except Exception as exc:
                results["failed"].append({"year": year, "error": str(exc)})

    results["fetched"].sort()
    results["failed"].sort(key=lambda item: item["year"])
    return results


def cache_missing_lineup_history(
    start_year: int = DRAFT_SPEND_START_YEAR,
    end_year: int = DRAFT_SPEND_END_YEAR,
    max_workers: int = 2,
) -> dict[str, Any]:
    years = list(range(start_year, end_year + 1))
    missing_years = [year for year in years if get_cached_lineup_snapshot(year) is None]
    results: dict[str, Any] = {
        "range": [start_year, end_year],
        "cached": [year for year in years if year not in missing_years],
        "fetched": [],
        "failed": [],
    }

    if not missing_years:
        return results

    worker_count = max(1, min(max_workers, len(missing_years)))
    with ThreadPoolExecutor(max_workers=worker_count) as executor:
        futures = {executor.submit(fetch_league_lineup_snapshot, year): year for year in missing_years}
        for future in as_completed(futures):
            year = futures[future]
            try:
                future.result()
                results["fetched"].append(year)
            except Exception as exc:
                results["failed"].append({"year": year, "error": str(exc)})

    results["fetched"].sort()
    results["failed"].sort(key=lambda item: item["year"])
    return results


@app.on_event("startup")
def startup() -> None:
    init_db()
    if WARM_CACHE_ON_STARTUP:
        app.state.cache_status = cache_missing_history()
        app.state.matchup_cache_status = cache_missing_matchup_history()
        app.state.draft_cache_status = cache_missing_draft_history()


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


def serve_static_file(path: str) -> FileResponse:
    static_path = os.path.abspath(os.path.join(FRONTEND_DIR, path))
    frontend_root = os.path.abspath(FRONTEND_DIR)
    if not static_path.startswith(frontend_root) or not os.path.exists(static_path):
        raise HTTPException(status_code=404, detail="Not Found")

    return FileResponse(static_path, headers={"Cache-Control": "no-store"})


@app.get("/")
def serve_index() -> FileResponse:
    return serve_static_file("index.html")


@app.get("/index.html")
def serve_index_html() -> FileResponse:
    return serve_static_file("index.html")


@app.get("/managers.html")
def serve_managers() -> FileResponse:
    return serve_static_file("managers.html")


@app.get("/seasons.html")
def serve_seasons() -> FileResponse:
    return serve_static_file("seasons.html")


@app.get("/history.html")
def serve_history() -> FileResponse:
    return serve_static_file("history.html")


@app.get("/drafts.html")
def serve_drafts() -> FileResponse:
    return serve_static_file("drafts.html")


@app.get("/draft-analytics.html")
def serve_draft_analytics() -> FileResponse:
    return serve_static_file("draft-analytics.html")


@app.get("/records.html")
def serve_records() -> FileResponse:
    return serve_static_file("records.html")


@app.get("/app.js")
def serve_app_js() -> FileResponse:
    return serve_static_file("app.js")


@app.get("/styles.css")
def serve_styles() -> FileResponse:
    return serve_static_file("styles.css")


@app.get("/data/league-history.json")
def serve_fallback_data() -> FileResponse:
    return serve_static_file(os.path.join("data", "league-history.json"))


def get_static_history_payload() -> dict[str, Any] | None:
    static_payload_path = os.path.join(FRONTEND_DIR, "data", "league-history.json")
    if not os.path.exists(static_payload_path):
        return None

    with open(static_payload_path, encoding="utf-8") as payload_file:
        return json.load(payload_file)


@app.get("/api/league-history")
def get_league_history(
    start_year: int = Query(default=DEFAULT_START_YEAR, description="First ESPN season year to include"),
    end_year: int = Query(default=DEFAULT_END_YEAR, description="Last ESPN season year to include"),
) -> JSONResponse:
    try:
        snapshots = get_cached_history_snapshots(start_year, end_year)
        matchup_snapshots = get_cached_matchup_history_snapshots(start_year, end_year)
        draft_snapshots = get_cached_draft_history_snapshots(start_year, end_year)
        lineup_snapshots = get_cached_lineup_history_snapshots(start_year, end_year)
        if not snapshots:
            static_payload = get_static_history_payload()
            if static_payload is not None:
                static_payload["cache"] = {"source": "static-json", **get_cache_status(start_year, end_year)}
                return JSONResponse(content=static_payload)

        payload = build_history_payload(snapshots, start_year, end_year, matchup_snapshots, draft_snapshots, lineup_snapshots)
        payload["cache"] = {"source": "database", **get_cache_status(start_year, end_year)}
        return JSONResponse(content=payload)
    except Exception as exc:
        return JSONResponse(status_code=500, content={"error": str(exc)})


@app.post("/api/league-history/cache")
def warm_league_history_cache(
    start_year: int = Query(default=DEFAULT_START_YEAR, description="First ESPN season year to cache"),
    end_year: int = Query(default=DEFAULT_END_YEAR, description="Last ESPN season year to cache"),
    max_workers: int = Query(default=DEFAULT_CACHE_WORKERS, ge=1, le=8, description="Parallel ESPN season fetches"),
) -> JSONResponse:
    return JSONResponse(content=cache_missing_history(start_year, end_year, max_workers))


@app.post("/api/league-history/matchups/cache")
def warm_matchup_history_cache(
    start_year: int = Query(default=DEFAULT_START_YEAR, description="First ESPN season year to cache matchups"),
    end_year: int = Query(default=DEFAULT_END_YEAR, description="Last ESPN season year to cache matchups"),
    max_workers: int = Query(default=DEFAULT_CACHE_WORKERS, ge=1, le=8, description="Parallel ESPN matchup fetches"),
) -> JSONResponse:
    return JSONResponse(content=cache_missing_matchup_history(start_year, end_year, max_workers))


@app.post("/api/league-history/drafts/cache")
def warm_draft_history_cache(
    start_year: int = Query(default=DEFAULT_START_YEAR, description="First ESPN season year to cache drafts"),
    end_year: int = Query(default=DEFAULT_END_YEAR, description="Last ESPN season year to cache drafts"),
    max_workers: int = Query(default=DEFAULT_CACHE_WORKERS, ge=1, le=8, description="Parallel ESPN draft fetches"),
) -> JSONResponse:
    return JSONResponse(content=cache_missing_draft_history(start_year, end_year, max_workers))


@app.post("/api/league-history/lineups/cache")
def warm_lineup_history_cache(
    start_year: int = Query(default=DRAFT_SPEND_START_YEAR, description="First ESPN season year to cache lineups"),
    end_year: int = Query(default=DRAFT_SPEND_END_YEAR, description="Last ESPN season year to cache lineups"),
    max_workers: int = Query(default=2, ge=1, le=4, description="Parallel ESPN lineup fetches"),
) -> JSONResponse:
    return JSONResponse(content=cache_missing_lineup_history(start_year, end_year, max_workers))


@app.get("/api/league-history/cache/status")
def league_history_cache_status(
    start_year: int = Query(default=DEFAULT_START_YEAR, description="First ESPN season year to inspect"),
    end_year: int = Query(default=DEFAULT_END_YEAR, description="Last ESPN season year to inspect"),
) -> JSONResponse:
    return JSONResponse(content={
        "seasons": get_cache_status(start_year, end_year),
        "matchups": {
            "range": [start_year, end_year],
            "cached": [
                year
                for year in range(start_year, end_year + 1)
                if get_cached_matchup_snapshot(year) is not None
            ],
            "missing": [
                year
                for year in range(start_year, end_year + 1)
                if get_cached_matchup_snapshot(year) is None
            ],
        },
        "drafts": {
            "range": [start_year, end_year],
            "cached": [
                year
                for year in range(start_year, end_year + 1)
                if get_cached_draft_snapshot(year) is not None
            ],
            "missing": [
                year
                for year in range(start_year, end_year + 1)
                if get_cached_draft_snapshot(year) is None
            ],
        },
        "lineups": {
            "range": [start_year, end_year],
            "cached": [
                year
                for year in range(start_year, end_year + 1)
                if get_cached_lineup_snapshot(year) is not None
            ],
            "missing": [
                year
                for year in range(start_year, end_year + 1)
                if get_cached_lineup_snapshot(year) is None
            ],
        },
    })


@app.get("/api/league-history/latest")
def get_latest_snapshot(year: Optional[int] = Query(default=None, description="Season year to retrieve")) -> JSONResponse:
    with get_db_connection() as conn:
        if year is None:
            row = conn.execute(
                "SELECT payload FROM league_snapshot ORDER BY id DESC LIMIT 1"
            ).fetchone()
        else:
            row = conn.execute(
                "SELECT payload FROM league_snapshot WHERE season_id = ? ORDER BY id DESC LIMIT 1",
                (year,),
            ).fetchone()

    if row is None:
        return JSONResponse(status_code=404, content={"error": "No snapshot in the database yet"})

    payload = json.loads(row["payload"])
    payload["cache"] = {"source": "database", "year": year or payload.get("seasons", [{}])[0].get("year")}
    return JSONResponse(content=payload)


@app.get("/{path:path}", include_in_schema=False)
def serve_frontend_fallback(path: str) -> FileResponse:
    if path.startswith("api/"):
        raise HTTPException(status_code=404, detail="Not Found")

    requested_path = path or "index.html"
    requested_file = os.path.join(FRONTEND_DIR, requested_path)
    if os.path.isfile(requested_file):
        return serve_static_file(requested_path)

    if "." in os.path.basename(requested_path):
        raise HTTPException(status_code=404, detail="Not Found")

    return serve_static_file("index.html")
