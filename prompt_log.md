# Prompt log

Tool: Claude.

## 2026-11-24 — concept and plan

1. (With a written proposal attached: "PALIMPSEST — An Ecology of Memory".)
   "We're starting Project 3 now. This is my current idea, evaluate it."
2. "No spec needed. First explain in detail how you'd suggest doing it — write
   the proposal you would recommend and show me."
3. "What is the difference between 2D and 3D, and what do you mean by the
   submission version having to cut the archive or Genesis?"
4. "Let's do 2D first."

Outcome: revised proposal (2D first, remains and archive as the core, eight
build steps), then steps 1 and 2 of the engine: organisms, food, energy, death,
reproduction, mutation, a seeded PRNG, tests and a parameter sweep.

## 2026-11-24 — step 3

5. "Where is the picture?"
6. "I see it, no problems, continue."

Outcome: trail field in the engine (deposit, diffusion, decay, forward
sensing), a WebGL2 renderer with hand-written shaders replacing the Canvas
debug view, a memory view toggle, and five new tests.

## 2026-11-24 — step 4

7. "Continue to the next step."

Outcome: remains (one record per death), gene pull towards nearby remains with
an influence count that separates kin from strangers, fertile ground, revival
from remains, remains drawn in the ground, eight new tests and the control
experiment script.

## 2026-11-25 — step 5

8. "Continue to step 5."

Outcome: step 4 written to disk and checked in the browser; Genesis panel
(five traits with trade-offs, live line-drawn body preview), placement on the
ground with a readout of who lies beneath, and markers that follow the
visitor's own lifeforms through life and death.

## 2026-11-25 — making place matter

9. "Run that round of experiments."

Outcome: first commit. Then the experiment: found that mobility, not the pull,
was why the world had no regions; added a home pull so organisms range around
their birthplace; added the stranger experiment showing that descendants of a
transplanted genome move towards the local dead only when the pull is on.

## 2026-11-25 — step 6

10. "Continue to step 6."

Outcome: every organism records its path; remains keep parent, birth, cause
and path; archive specimen page with its own address, lineage links and a
range map; the world is saved in the browser and catches up on return.

## 2026-11-26 — step 7

11. "Continue to step 7."

Outcome: step 6 written to disk and checked. Then the bodies: every organism
in the world is drawn as its own line figure; a death is a slow break-up from
bone to rust to gold; each body leaves its outline pressed into the ground,
and old imprints fade into a texture.

## 2026-12-01 — raising the quality

12. "The problem now is that it is too monotonous. It is not striking enough
    for a portfolio: every creature is a snowflake, you cannot tell them
    apart, the viewpoint is single, and from far away it is just a dense
    mass. What ways are there to raise the overall quality?"
13. "Do 1, 2 and 3 as you said. Start."

Outcome: a camera (zoom, pan, follow, lock-on) and a director that cuts between
shots on its own; the view fills the window; four body plans whose limbs,
tails and cells move with the body; far away bodies are marks with wakes and
close up they are full figures; bodies are tinted by a gene so kin look alike.

## 2026-12-01 — course checklist: data, phones, shared archive

14. "Do: 1. Data panel — build it as an expandable 'observatory' with four
    charts: population rise and fall, genetic drift, kinship and ground, and
    the control experiment; 2. Touch support for phones: pinch-to-zoom, drag,
    tap, and panels adapted for narrow screens; 3. Shared archive: backend plus
    database."

Outcome: an observatory with four hand-drawn charts fed by sampled history and
a precomputed control series; pointer-event input (drag, pinch, tap) and a
phone layout; a Flask + Postgres shared archive with validation, edit tokens,
rate limiting and 27 tests, and a fetch client that fails soft; CI and Pages
deploy workflows. Declined to add a third-party API or computer vision, as
neither served the piece.

## 2026-12-01 — full 3D, particle bodies, a protagonist

15. "I feel it is still not striking enough visually. How does the README
    currently describe the goal and the form of the whole project?"
16. "Don't start yet, discuss first: I want it more organic, more ceremonial,
    or with more impact. I think it needs 3D to get there; it could be
    particles. I have seen a project that generates jellyfish swimming on
    screen, with an algorithm deciding how each looks, but I don't want to
    make the same thing. What ideas do you have?"
17. "No 2D form at all, fully 3D. I would rather the bodies be made of
    gathered particles. Three.js can be brought in. Don't start yet, I want
    to discuss: the protagonist feels weak now. How can people follow the
    creature they made, with a 3D camera?"
18. "Build the 3D version; the rest can be done the way you said."

Outcome: the 2D renderer, camera and director were removed. The engine is
unchanged and still flat; depth is given to death. Bodies are 200 particles
each, animated in the vertex shader from one float texture. Death is a fall
to a bed that every death raises, and remains send a thread of gold up into
the newborns they rewrite. The camera tells three acts (life, the fall,
after), with time slowed while a life is followed and sped up at the grave.
A tagged copy of the 2D version (`2d-final`) was kept.

19. "The particles of each creature are too stiff now; from far away it is
    just the earlier creatures made into particles. Particle motion should be
    smooth, especially when a creature turns. And the creatures look too
    alike: I know there are a few forms, but only those few. Is there a way
    to make the forms more visually appealing?"

Outcome: positions glide between simulation ticks and bodies bend along their
length while turning; light runs outward along each limb. The four fixed body
plans were replaced by one generator that grows every body from arms, shells,
cells and dust in amounts set by the genome, with a heritable palette.

20. "Turning is still stiff. If the head turns first, the body needs a delay
    to be smooth. There is a lot of twitching. And when many have died below
    and the bodies pile up, it becomes a ball of light."
21. (With a reference image of a creature drawn in fine dotted lines.) "Make
    life like this. Right now it just feels like small points of light."
22. "It could have more structure, like the picture I sent."
23. "Describe the interaction as it is now: what a person does, what they
    see, what they take away."
24. "Add a plate that ends a visit and can be saved as an image."

Outcome: a lagging spine (head, middle, tail) and headings taken from drawn
motion; bed height and bed light separated so only recent graves glow; bodies
grown as tube-like arms with hairs set in feathers, whorls or spirals, and the
followed body drawn from 5,600 fine points; a plate that ends a visit and can
be saved as an image.

25. "Why do creatures sometimes keep circling on the spot? It does not look
    good, and everything stutters. Can an algorithm limit the angle they turn,
    and also stop them making many small turns in a row, so that they appear
    to be heading roughly forward? Also the whole world is a bit fast now;
    slow it all down. I know the speed can be changed, but even the slowest
    setting is fast."

Outcome: this was the simulation, not the picture, so the engine was changed:
bodies now choose a course every 40 ticks, turn towards it at a limited rate,
and ignore small corrections. Turning fell about sixfold. Food energy and the
pull home were retuned, all three experiments re-run and the README figures
replaced (regions are weaker than before; the stranger effect is stronger).
Every pace was roughly halved and a slower setting added.

## 2026-12-01 — deploying the 3D version (asked between 18 and 19, logged late)

26. "How do I run it: 'run npm install once in the project directory'?"
27. "Does someone else have to run that too, to see it?"
28. "After I pushed, the web page is still the old version." (Followed by two
    screenshots of the failed deploy and its annotations: "I re-ran it, it
    still fails.")

Outcome: `npm install` is only for development; visitors use the deployed
site. The deploy failed with "No artifacts named github-pages were found"
while CI passed on the same commit, so the workflow was split into a build
job and a deploy job and `upload-pages-artifact` moved to v4. The next push
deployed.

## 2026-12-01 — tests, CI, phones

29. "Make a small test suite covering the project's core logic (3 to 5
    meaningful tests is enough), plus a GitHub Actions workflow like the one
    built in HW9, so tests run automatically on every push. The latest commit
    must have a run that shows whether it passed (green)."
30. "Walk me through the whole project's code in detail, part by part. If I
    went to an in-person technical interview with no notes, I should be able
    to talk about this project with confidence."
31. "The phone interface has two problems. The four buttons at the top are
    not on one row. And when creating a lifeform the panel covers the
    creature; make the panel narrower and scrollable."

Outcome: the suite and the workflow already existed (27 engine tests, 14 API
tests, `ci.yml` on every push), so nothing was rebuilt; two tests were added
for the movement rule that had just changed and had none (a body never turns
more than its limit in a tick; mean turning over 120 ticks stays well under a
full circle). On phones the toolbar is one row of four equal buttons, Genesis
is a low drawer that scrolls with its two actions pinned, and the camera
frames the body above it.

## 2026-12-02 — reading the code

32. "Explain the implementation of the engine, `src/sim/`, in detail."
33. "Explain the implementation of the presentation: `src/render3d/`,
    `src/ui/` and `src/main.ts`."
34. "Explain the implementation of the shared archive, `server/`, in detail."
35. "Update the prompt log."

Outcome: no code changed. Three written walkthroughs, each ending with the
part's known weaknesses. Re-reading the engine corrected one thing said the
day before: food is sensed as a gradient (a difference between two samples on
each axis), not as a search for the nearest food cell.