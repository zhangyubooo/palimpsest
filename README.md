# PALIMPSEST

**An Ecology of Memory.** A persistent artificial-life world, shown in three
dimensions with bodies made of particles. A visitor makes a lifeform and stays
with it: it swims, breeds and dies, its particles fall to the bed, and from the
grave the visitor watches what it goes on to change in lives that were never
its own.

The simulation is flat. The third dimension is given to death: the living are
in the upper water, the dead fall, and the bed is raised over time by
everything that has fallen on it.

15-113 Project 3, Fall 2026. Yubo Zhang.

> If life disappears, does its existence still shape the world?

## Status

| Step | What | State |
| --- | --- | --- |
| 1 | Engine skeleton: organisms, food field, energy, death, seeded determinism | done |
| 2 | Reproduction and mutation, population tuned to stay stable | done |
| 3 | Trail field (deposit, diffuse, decay) drawn with a shader | done |
| 4 | Remains: death records, gene pull, fertile ground | done |
| 5 | Genesis: create a lifeform and choose where it lands | done |
| 6 | Archive: specimen pages, lineage, remains-influence count, save and return | done |
| 7 | Line-drawn morphology and the death animation | done |
| 7b | Camera with zoom, follow and an auto director; four body plans; far and near levels of detail; colour by lineage | done |
| 7c | Observatory (four charts), touch input and phone layout, shared archive (API + database) | done |
| 9 | Full 3D: particle bodies, the fall, the bed, a camera in three acts (Three.js) | done |
| 8 | CI and deploy | workflows written; needs the Render and Pages settings below |

## Run it

```bash
npm install
npm run dev      # open the printed URL; add ?seed=7 to pick a world
npm test         # engine tests
npm run sweep    # headless parameter sweep
npm run control  # experiment: remains pull on vs off
npm run stranger # experiment: does it matter where a lifeform lands?
```

The piece is told in three acts. **Life**: the camera stays behind one body,
yours or one you click, and time runs slowly. **The fall**: when it dies the
camera goes down with its particles to the bed. **After**: the camera waits at
the grave while time runs fast, and counts what the dead go on to change;
from there you can follow a descendant, follow a stranger it rewrote, or leave.

Drag to look around, scroll or pinch to move closer, click or tap a body to
stay with it, click a mound to open its archive page. Left alone, the piece
finds the eldest body and shows its ending. Keys: `Esc` or `0` leave to the
overview, `A` let it run by itself, `M` memory view (bed only), `G` genesis,
`D` observatory, `space` pause, `←` / `→` pace, `R` new world. A new world is
run for 6,000 ticks before it is shown, so it already has a past. The world is
saved in the browser; `?seed=7` starts a fresh one.

## How it is built

- `src/sim/` is the engine. It is plain TypeScript with no DOM or renderer
  imports, so the same code runs in the browser, in tests and in the sweep
  script. Same seed and same config always give the same world.
- `src/render3d/` shows the world with Three.js and hand-written GLSL. It
  only reads the world.
  - `bodies.ts` grows a body of 320 particles from a genome. There are no
    fixed body plans: every body is some amount of arms, shells, cells and
    dust, and all eight genes set how much, how long, how curled and what
    colour. The four named families are the corners of a continuous space.
  - `glsl.ts` holds the shaders. Every particle of every body is one draw
    call; each body is one row of a small float texture (position, heading,
    energy, alive or dying), and the vertex shader does all the animation,
    including birth (particles gather), turning (the body bends along its
    length) and death (they let go and fall).
  - `scene.ts` owns the scene and the camera. It keeps the sediment field
    that raises the bed under each death, starts a thread of gold from the
    bed to a newborn whenever remains rewrite its genes, and wraps everything
    around the camera's focus so the world has no edge.
- `src/main.ts` is the three acts as a small state machine (overview, follow,
  fall, after, studio), and sets the pace of time for each.
- `src/render/morphology.ts` draws a lifeform as a line figure, used for the
  plates in the archive, and names the body plans.
- `src/ui/genesis.ts` is the Genesis panel: five traits, the body re-forming in the world as they change,
  then a click on the ground to choose where the lifeform begins.
- `src/ui/plate.ts` is how a visit ends and what is taken away: some time after a
  visitor's lifeform has gone into the ground they are handed its plate, a
  4:5 image with its portrait, its number and the one sentence, which can be
  saved or shared. `src/ui/portrait.ts` draws the still body from the same
  particles the world uses.
- `src/ui/specimen.ts` is the archive page of one lifeform: body, lifespan,
  cause of death, descendants, strangers rewritten, range and lineage. Each
  page has its own address (`#/specimen/271`).
- `src/ui/storage.ts` saves the world in IndexedDB. On return, the engine
  fast-forwards without drawing to catch up on the time away (capped).
- `src/ui/history.ts` samples the world's statistics over time and
  `src/ui/observatory.ts` draws them as four charts: species, gene drift,
  blood against ground, and the control experiment.
- `src/ui/cloud.ts` talks to the shared archive with `fetch`. The piece works
  without it: every call fails soft.
- `server/` is the shared archive: a Flask API over Postgres (SQLite in tests).
- `scripts/sweep.ts` runs the engine over a grid of settings and reports which
  ones keep a population alive without pinning it at the cap.
- `tests/` checks determinism, invariants (energy, position and gene ranges,
  the dead stay dead), the trail field (bounded, conserves mass without decay,
  wraps, fades), remains (one per death, exact pull, influence bookkeeping,
  no effect at zero pull) and that the default world survives 10 000 ticks.

## A note on the food model

The first version stored a lot of food in the ground and regrew it slowly.
Every setting either filled the world to the cap or swung between 3 and 300
organisms. The fix was to make food a fast-turnover resource: little is stored,
it regrows quickly, and an organism eats most of what its cell holds. With that,
the default world settles between roughly 80 and 200 organisms and average
efficiency rises over generations, because genes affect survival.

## A note on the trail field

Living organisms write a trail that diffuses and fades:
`M' = (1 - decay) * M + diffusion * laplacian(M) + deposits`. This is the same
mechanism as Physarum (slime-mould) simulations and is used here as a known
building block, not as the project's idea. Each organism senses the trail at
three points ahead of it and, depending on its `traceAffinity` gene, steers
towards or away from it.

Adding trails made foraging so much more efficient that the population hit the
cap, and it exposed that `resilience` was a free advantage: every lineage
evolved towards maximum resilience. Resilient bodies now also eat more slowly,
and different runs settle on different strategies.

## A note on movement

At first a body's velocity simply relaxed towards whatever it wanted that
tick. Since what it wants changes every tick (the nearest food is eaten, a
neighbour moves), bodies turned about 16 radians in every 120 ticks: two and
a half full circles. On screen that reads as spinning on the spot.

Now a body has a course. Once in 40 ticks it weighs everything it wants and
chooses where to go, leaning towards carrying on forward; it comes round to
that course by at most 0.06 radians a tick, and a choice within 0.14 radians
of where it is already going changes nothing. Turning fell to about 2.7
radians per 120 ticks, and the share of a path that is net travel rose from
0.45 to 0.70.

Travelling straighter finds more food, so the population ran to its cap;
food energy was lowered from 0.4 to 0.35 to bring it back to about the same
size as before. The experiments below were all run again after this change.

## Remains, and what the control experiment says

When an organism dies it does three things: its body feeds the cell it died
on, the ground around it becomes fertile, and its genome stays there as
remains. Any organism later born within reach of those remains has its genes
pulled towards the dead one's, whether or not it is a descendant:

`child = clamp(parent + mutation + kappa * strength * (remains - parent))`

Each remains record counts the births it changed that were not its own
descendants. That number is the project's answer to its question.

Two experiments test whether this mechanism does anything.

### 1. Control: pull on vs pull off

`npm run control` runs every seed twice, identical except that the pull is on
(kappa = 0.15) or off (kappa = 0), and measures the living population after
30 000 ticks.

- **Diversity** falls from about 0.22 to about 0.17 (mean standard deviation
  of the genes). The dead make the living more alike.
- At kappa = 0.35 diversity fell much further and populations shrank, so the
  default is 0.15.

### 2. Making place matter

The first version of this experiment found no regions at all: neighbours were
no more alike than random pairs (ratio 0.98, where 1 means place says nothing
about genes). The cause was not the pull but mobility. Organisms crossed the
whole world several times in a lifetime.

Slowing them down killed the population, because they could no longer find
food. What worked was giving every organism a home: a pull back towards its
birthplace that grows with distance. With that, the neighbour ratio dropped to
about 0.7 and the world had regions with their own character.

That number has since been traded for something else. When bodies were given
a course to keep (see the note on movement below) they began to travel
further, and the ratio rose again. The pull home was doubled to answer it,
and at the current settings the ratio is about 0.87: neighbours are more
alike than strangers, but less sharply than before. A stronger pull home
(2.6) brings it back to 0.72, but then a newcomer released at one point
starves beside its own copies, and the stranger experiment has no lines left
to measure. The setting kept is the one where both experiments still work.

### 3. The stranger: does it matter where you land?

`npm run stranger` settles a world for 20 000 ticks, then takes a healthy
genome from the far side of the world and releases eight copies at one point.
After 5 000 more ticks it measures how far the living descendants' genes are
from the local dead (the mean genome of the remains around the landing point).

| | pull on | pull off |
| --- | --- | --- |
| distance to the local dead, at landing | 0.756 | 0.847 |
| the same, 5 000 ticks later | 0.642 | 0.855 |
| change | -15.1% | +0.9% |

With the pull on, every line moved towards the local dead (5 of 5). With it
off, the lines did not move as a group, and one of the five died out, which
is the normal fate of a newcomer in a settled world. The effect is real but
modest: two or three generations close about 15% of the gap. These are five
seeds, not a statistic.

If the population falls below a floor, the world restarts one genome from its
remains, so a world with a history never stays dead.

## The shared archive

Each visitor's world lives in their own browser. The shared archive is what
they have in common: when a lifeform a visitor created dies, the browser files
it with a small server, and from then on it has an address anyone can open
(`#/shared/42`). What it goes on to leave behind, descendants and strangers
rewritten, is sent again as it grows. The observatory shows the totals across
every world.

```
browser  --fetch-->  Flask API (server/app.py, on Render)  -->  Postgres (Neon)
```

| Route | What it does |
| --- | --- |
| `POST /api/specimens` | File a specimen. Returns it with an edit token, once. |
| `PUT /api/specimens/<id>` | Update its legacy. Needs the token; numbers can only grow. |
| `GET /api/specimens/<id>` | One specimen. |
| `GET /api/specimens?limit=30` | The most recent. |
| `GET /api/stats` | Totals across every world. |

Every field of a filed specimen is validated, bodies are capped at 32 KB,
writes are rate-limited per address, and the browser may only call the API
from the site's own origin. There are no API keys in the browser: the only
secret, the database address, is an environment variable on the server.

### Running and deploying it

```bash
pip install -r server/requirements.txt pytest
python -m pytest server           # 27 tests, on SQLite
cd server && flask --app app run  # local API on SQLite; set VITE_API_URL=http://127.0.0.1:5000 in .env.local
```

Render: Web Service, root directory `server`, build
`pip install -r requirements.txt`, start `gunicorn app:app`, environment
`DATABASE_URL` (the Neon connection string) and `ALLOWED_ORIGIN`
(`https://zhangyubooo.github.io`). Tables are created on first start.

GitHub Pages: Settings → Pages → Source: GitHub Actions. Settings → Secrets and
variables → Actions → Variables → `VITE_API_URL` = the Render address. Every
push to `main` then tests, builds and deploys.
