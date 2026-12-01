"""
PALIMPSEST shared archive.

A small API that keeps the lifeforms visitors created, after they have died,
so that a specimen has an address anyone can open and so that every visitor's
world adds to one common record.

  POST /api/specimens            file a specimen that has just died
  PUT  /api/specimens/<id>       update what it has left behind since
  GET  /api/specimens/<id>       one specimen
  GET  /api/specimens?limit=30   the most recent
  GET  /api/stats                totals across every world
  GET  /api/health

Storage is Postgres in production (DATABASE_URL) and SQLite when that is not
set, which is what the tests and local development use.
"""

from __future__ import annotations

import os
import secrets
import time
from collections import defaultdict, deque

from flask import Flask, jsonify, request
from flask_cors import CORS
from sqlalchemy import (
    JSON,
    Column,
    DateTime,
    Float,
    Integer,
    MetaData,
    String,
    Table,
    create_engine,
    func,
    select,
)

GENES = (
    "symmetry",
    "extension",
    "fiberDensity",
    "curiosity",
    "resilience",
    "sociality",
    "metabolism",
    "traceAffinity",
)
FAMILIES = ("radial", "filament", "orbiform", "colonial")
CAUSES = ("starvation", "old-age")
MAX_PATH_VALUES = 400  # 200 points
WORLD_SIZE = 256

metadata = MetaData()
specimens = Table(
    "specimens",
    metadata,
    Column("id", Integer, primary_key=True, autoincrement=True),
    Column("created_at", DateTime(timezone=True), server_default=func.now(), nullable=False),
    Column("world_seed", Integer, nullable=False),
    Column("local_id", Integer, nullable=False),
    Column("family", String(16), nullable=False),
    Column("genome", JSON, nullable=False),
    Column("generation", Integer, nullable=False),
    Column("lifespan", Integer, nullable=False),
    Column("cause", String(16), nullable=False),
    Column("x", Float, nullable=False),
    Column("y", Float, nullable=False),
    Column("path", JSON, nullable=False),
    Column("descendants", Integer, nullable=False, default=0),
    Column("influence", Integer, nullable=False, default=0),
    Column("kin_influence", Integer, nullable=False, default=0),
    # Only whoever filed a specimen may update it. Never sent back out after creation.
    Column("edit_token", String(64), nullable=False),
)


def database_url() -> str:
    url = os.environ.get("DATABASE_URL", "").strip()
    if not url:
        return "sqlite:///palimpsest.db"
    # Hosts hand out postgres:// or postgresql://; SQLAlchemy needs the driver named.
    for prefix in ("postgres://", "postgresql://"):
        if url.startswith(prefix):
            return "postgresql+psycopg://" + url[len(prefix):]
    return url


class Invalid(ValueError):
    """The request body is not a specimen we will store."""


def _number(value, name, low, high, integer=False):
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise Invalid(f"{name} must be a number")
    if value != value or value < low or value > high:  # the first test catches NaN
        raise Invalid(f"{name} must be between {low} and {high}")
    if integer and int(value) != value:
        raise Invalid(f"{name} must be a whole number")
    return int(value) if integer else float(value)


def clean_specimen(body) -> dict:
    """Checks every field of a new specimen. Raises Invalid with a plain reason."""
    if not isinstance(body, dict):
        raise Invalid("expected a JSON object")

    genome_in = body.get("genome")
    if not isinstance(genome_in, dict):
        raise Invalid("genome must be an object")
    genome = {gene: _number(genome_in.get(gene), f"genome.{gene}", 0, 1) for gene in GENES}
    genome["seed"] = _number(genome_in.get("seed"), "genome.seed", 0, 2**32, integer=True)

    if body.get("family") not in FAMILIES:
        raise Invalid("family must be one of " + ", ".join(FAMILIES))
    if body.get("cause") not in CAUSES:
        raise Invalid("cause must be one of " + ", ".join(CAUSES))

    path = body.get("path")
    if not isinstance(path, list) or len(path) < 2 or len(path) % 2 or len(path) > MAX_PATH_VALUES:
        raise Invalid(f"path must be a list of x, y pairs, at most {MAX_PATH_VALUES // 2} points")
    path = [round(_number(v, "path value", 0, WORLD_SIZE), 2) for v in path]

    return {
        "world_seed": _number(body.get("worldSeed"), "worldSeed", -(2**31), 2**31, integer=True),
        "local_id": _number(body.get("localId"), "localId", 1, 10**9, integer=True),
        "family": body["family"],
        "genome": genome,
        "generation": _number(body.get("generation"), "generation", 0, 10**6, integer=True),
        "lifespan": _number(body.get("lifespan"), "lifespan", 0, 10**7, integer=True),
        "cause": body["cause"],
        "x": _number(body.get("x"), "x", 0, WORLD_SIZE),
        "y": _number(body.get("y"), "y", 0, WORLD_SIZE),
        "path": path,
        **clean_legacy(body),
    }


def clean_legacy(body) -> dict:
    """The three numbers that keep growing after a death."""
    if not isinstance(body, dict):
        raise Invalid("expected a JSON object")
    return {
        "descendants": _number(body.get("descendants", 0), "descendants", 0, 10**7, integer=True),
        "influence": _number(body.get("influence", 0), "influence", 0, 10**7, integer=True),
        "kin_influence": _number(body.get("kinInfluence", 0), "kinInfluence", 0, 10**7, integer=True),
    }


def public(row) -> dict:
    """A specimen as it is sent to a browser: everything except the edit token."""
    return {
        "id": row.id,
        "createdAt": row.created_at.isoformat() if row.created_at else None,
        "worldSeed": row.world_seed,
        "localId": row.local_id,
        "family": row.family,
        "genome": row.genome,
        "generation": row.generation,
        "lifespan": row.lifespan,
        "cause": row.cause,
        "x": row.x,
        "y": row.y,
        "path": row.path,
        "descendants": row.descendants,
        "influence": row.influence,
        "kinInfluence": row.kin_influence,
    }


class RateLimit:
    """At most `limit` writes per address per minute. In memory: enough for one small server."""

    def __init__(self, limit: int):
        self.limit = limit
        self.hits: dict[str, deque] = defaultdict(deque)

    def allow(self, key: str) -> bool:
        now = time.monotonic()
        hits = self.hits[key]
        while hits and now - hits[0] > 60:
            hits.popleft()
        if len(hits) >= self.limit:
            return False
        hits.append(now)
        return True


def create_app(url: str | None = None, write_limit: int = 30) -> Flask:
    app = Flask(__name__)
    app.config["MAX_CONTENT_LENGTH"] = 32 * 1024  # a specimen is a few kilobytes

    engine = create_engine(url or database_url(), pool_pre_ping=True)
    metadata.create_all(engine)
    limiter = RateLimit(write_limit)

    # The browser may only call this API from the site itself, or from local development.
    origins = [o.strip() for o in os.environ.get("ALLOWED_ORIGIN", "").split(",") if o.strip()]
    origins += ["http://localhost:5173", "http://127.0.0.1:5173"]
    CORS(app, resources={r"/api/*": {"origins": origins}})

    def caller() -> str:
        forwarded = request.headers.get("X-Forwarded-For", "")
        return forwarded.split(",")[0].strip() or request.remote_addr or "unknown"

    @app.errorhandler(Invalid)
    def invalid(error):
        return jsonify(error=str(error)), 400

    @app.errorhandler(413)
    def too_large(_error):
        return jsonify(error="request body too large"), 413

    @app.get("/api/health")
    def health():
        # Names the database in use, so a missing DATABASE_URL (which would
        # silently fall back to a throwaway SQLite file) is easy to spot.
        return jsonify(ok=True, database=engine.dialect.name)

    @app.post("/api/specimens")
    def create():
        if not limiter.allow(caller()):
            return jsonify(error="too many requests, try again in a minute"), 429
        values = clean_specimen(request.get_json(silent=True))
        token = secrets.token_urlsafe(24)
        with engine.begin() as db:
            result = db.execute(specimens.insert().values(**values, edit_token=token))
            new_id = result.inserted_primary_key[0]
            row = db.execute(select(specimens).where(specimens.c.id == new_id)).one()
        # The token is returned exactly once, to the browser that filed the specimen.
        return jsonify(specimen=public(row), editToken=token), 201

    @app.put("/api/specimens/<int:specimen_id>")
    def update(specimen_id: int):
        if not limiter.allow(caller()):
            return jsonify(error="too many requests, try again in a minute"), 429
        body = request.get_json(silent=True)
        values = clean_legacy(body)
        token = body.get("editToken") if isinstance(body, dict) else None
        with engine.begin() as db:
            row = db.execute(select(specimens).where(specimens.c.id == specimen_id)).one_or_none()
            if row is None:
                return jsonify(error="no such specimen"), 404
            if not isinstance(token, str) or not secrets.compare_digest(token, row.edit_token):
                return jsonify(error="this specimen is not yours to update"), 403
            # What a death has left behind can only grow.
            values = {key: max(value, getattr(row, key)) for key, value in values.items()}
            db.execute(specimens.update().where(specimens.c.id == specimen_id).values(**values))
            row = db.execute(select(specimens).where(specimens.c.id == specimen_id)).one()
        return jsonify(specimen=public(row))

    @app.get("/api/specimens/<int:specimen_id>")
    def read(specimen_id: int):
        with engine.connect() as db:
            row = db.execute(select(specimens).where(specimens.c.id == specimen_id)).one_or_none()
        if row is None:
            return jsonify(error="no such specimen"), 404
        return jsonify(specimen=public(row))

    @app.get("/api/specimens")
    def recent():
        try:
            limit = max(1, min(100, int(request.args.get("limit", 30))))
        except ValueError:
            limit = 30
        with engine.connect() as db:
            rows = db.execute(select(specimens).order_by(specimens.c.id.desc()).limit(limit)).all()
        return jsonify(specimens=[public(row) for row in rows])

    @app.get("/api/stats")
    def stats():
        with engine.connect() as db:
            row = db.execute(
                select(
                    func.count(specimens.c.id),
                    func.coalesce(func.sum(specimens.c.descendants), 0),
                    func.coalesce(func.sum(specimens.c.influence), 0),
                    func.count(func.distinct(specimens.c.world_seed)),
                )
            ).one()
        return jsonify(specimens=row[0], descendants=int(row[1]), strangersRewritten=int(row[2]), worlds=row[3])

    return app


# gunicorn app:app
app = create_app()
