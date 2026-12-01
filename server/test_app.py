"""Tests for the shared archive API. Run with: python -m pytest server"""

import copy

import pytest

from app import create_app

GOOD = {
    "worldSeed": 7,
    "localId": 271,
    "family": "radial",
    "genome": {
        "seed": 123456,
        "symmetry": 0.75,
        "extension": 0.6,
        "fiberDensity": 0.25,
        "curiosity": 0.65,
        "resilience": 0.45,
        "sociality": 0.75,
        "metabolism": 0.35,
        "traceAffinity": 0.5,
    },
    "generation": 0,
    "lifespan": 2084,
    "cause": "old-age",
    "x": 64.5,
    "y": 120.25,
    "path": [60, 118, 62.5, 119, 64.5, 120.25],
    "descendants": 3,
    "influence": 5,
    "kinInfluence": 1,
}


@pytest.fixture
def client(tmp_path):
    app = create_app(f"sqlite:///{tmp_path / 'test.db'}", write_limit=1000)
    return app.test_client()


def file(client, **changes):
    body = copy.deepcopy(GOOD)
    body.update(changes)
    return client.post("/api/specimens", json=body)


def test_health(client):
    assert client.get("/api/health").get_json() == {"ok": True, "database": "sqlite"}


def test_file_and_read_back(client):
    created = file(client)
    assert created.status_code == 201
    specimen = created.get_json()["specimen"]
    assert specimen["id"] == 1
    assert specimen["genome"] == GOOD["genome"]
    assert specimen["path"] == GOOD["path"]
    assert specimen["influence"] == 5

    read = client.get("/api/specimens/1")
    assert read.status_code == 200
    assert read.get_json()["specimen"] == specimen


def test_edit_token_is_returned_once_and_never_again(client):
    created = file(client).get_json()
    assert len(created["editToken"]) >= 24
    assert "editToken" not in created["specimen"]
    assert "edit_token" not in str(client.get("/api/specimens/1").get_json())
    assert "edit_token" not in str(client.get("/api/specimens").get_json())


def test_missing_specimen_is_404(client):
    assert client.get("/api/specimens/99").status_code == 404


@pytest.mark.parametrize(
    "changes",
    [
        {"family": "dragon"},
        {"cause": "boredom"},
        {"genome": {**GOOD["genome"], "curiosity": 1.5}},
        {"genome": {k: v for k, v in GOOD["genome"].items() if k != "metabolism"}},
        {"genome": "not an object"},
        {"path": [1, 2, 3]},
        {"path": []},
        {"path": [0, 0] * 500},
        {"path": [0, "a"]},
        {"x": 999},
        {"lifespan": -1},
        {"lifespan": 12.5},
        {"descendants": True},
        {"worldSeed": None},
    ],
)
def test_rejects_bad_specimens(client, changes):
    response = file(client, **changes)
    assert response.status_code == 400
    assert response.get_json()["error"]
    assert client.get("/api/specimens").get_json()["specimens"] == []


def test_rejects_a_body_that_is_not_json(client):
    assert client.post("/api/specimens", data="hello", content_type="text/plain").status_code == 400


def test_rejects_an_oversized_body(client):
    response = client.post("/api/specimens", json={"junk": "x" * 40_000})
    assert response.status_code == 413


def test_update_needs_the_token(client):
    token = file(client).get_json()["editToken"]
    grow = {"descendants": 9, "influence": 20, "kinInfluence": 2}

    assert client.put("/api/specimens/1", json=grow).status_code == 403
    assert client.put("/api/specimens/1", json={**grow, "editToken": "wrong"}).status_code == 403
    assert client.get("/api/specimens/1").get_json()["specimen"]["influence"] == 5

    updated = client.put("/api/specimens/1", json={**grow, "editToken": token})
    assert updated.status_code == 200
    assert updated.get_json()["specimen"]["influence"] == 20
    assert updated.get_json()["specimen"]["descendants"] == 9


def test_what_a_death_left_behind_never_shrinks(client):
    token = file(client).get_json()["editToken"]
    client.put("/api/specimens/1", json={"descendants": 0, "influence": 0, "kinInfluence": 0, "editToken": token})
    specimen = client.get("/api/specimens/1").get_json()["specimen"]
    assert (specimen["descendants"], specimen["influence"], specimen["kinInfluence"]) == (3, 5, 1)


def test_update_of_a_missing_specimen_is_404(client):
    assert client.put("/api/specimens/5", json={"editToken": "x"}).status_code == 404


def test_recent_is_newest_first_and_limited(client):
    for local_id in range(1, 6):
        file(client, localId=local_id)
    listed = client.get("/api/specimens?limit=3").get_json()["specimens"]
    assert [s["localId"] for s in listed] == [5, 4, 3]
    assert len(client.get("/api/specimens?limit=abc").get_json()["specimens"]) == 5


def test_stats_add_up_across_worlds(client):
    assert client.get("/api/stats").get_json() == {
        "specimens": 0,
        "descendants": 0,
        "strangersRewritten": 0,
        "worlds": 0,
    }
    file(client, worldSeed=1, influence=5, descendants=3)
    file(client, worldSeed=1, influence=2, descendants=0)
    file(client, worldSeed=2, influence=10, descendants=1)
    assert client.get("/api/stats").get_json() == {
        "specimens": 3,
        "descendants": 4,
        "strangersRewritten": 17,
        "worlds": 2,
    }


def test_writes_are_rate_limited(tmp_path):
    client = create_app(f"sqlite:///{tmp_path / 'limit.db'}", write_limit=3).test_client()
    codes = [file(client).status_code for _ in range(5)]
    assert codes == [201, 201, 201, 429, 429]
    # Reading is never limited.
    assert client.get("/api/specimens").status_code == 200


def test_cors_allows_the_site_and_local_dev_only(tmp_path, monkeypatch):
    monkeypatch.setenv("ALLOWED_ORIGIN", "https://zhangyubooo.github.io")
    client = create_app(f"sqlite:///{tmp_path / 'cors.db'}").test_client()

    def allowed(origin):
        return client.get("/api/health", headers={"Origin": origin}).headers.get("Access-Control-Allow-Origin")

    assert allowed("https://zhangyubooo.github.io") == "https://zhangyubooo.github.io"
    assert allowed("http://localhost:5173") == "http://localhost:5173"
    assert allowed("https://example.com") is None
