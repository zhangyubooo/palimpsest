# Prompt log

Prompts are the author's, translated from Chinese. Tool: Claude.

## 2026-11-24 — concept and plan

1. (With a written proposal attached: "PALIMPSEST — An Ecology of Memory".)
   "We're starting Project 3 now. This is my current idea, evaluate it."
2. "No spec needed. First explain in detail how you'd suggest doing it — write
   the proposal you would recommend and show me."
3. "The course has no hard requirements, Project 3 is fully open. What is the
   difference between 2D and 3D, and what do you mean by the submission version
   having to cut the archive or Genesis?"
4. "Submission is next Wednesday 12/2 in the evening. Let's do 2D first, as you
   said."
5. "Just create it the way we normally set up a 114 project. At the end it also
   needs a project card on my website."

Outcome: revised proposal (2D first, remains and archive as the core, eight
build steps), then steps 1 and 2 of the engine: organisms, food, energy, death,
reproduction, mutation, a seeded PRNG, tests and a parameter sweep.

## 2026-11-24 — step 3

6. "Write it straight onto my computer."
7. "Where is the picture?"
8. "I see it, no problems, continue."

Outcome: trail field in the engine (deposit, diffusion, decay, forward
sensing), a WebGL2 renderer with hand-written shaders replacing the Canvas
debug view, a memory view toggle, and five new tests.

## 2026-11-24 — step 4

9. "Continue."

Outcome: remains (one record per death), gene pull towards nearby remains with
an influence count that separates kin from strangers, fertile ground, revival
from remains, remains drawn in the ground, eight new tests and the control
experiment script.

## 2026-11-25 — step 5

10. "It should connect now, go ahead."

Outcome: step 4 written to disk and checked in the browser; Genesis panel
(five traits with trade-offs, live line-drawn body preview), placement on the
ground with a readout of who lies beneath, and markers that follow the
visitor's own lifeforms through life and death.

## 2026-11-25 — making place matter

11. "Create it." (the git repository)
12. "And that round of experiments can be done."

Outcome: first commit. Then the experiment: found that mobility, not the pull,
was why the world had no regions; added a home pull so organisms range around
their birthplace; added the stranger experiment showing that descendants of a
transplanted genome move towards the local dead only when the pull is on.

## 2026-11-25 — step 6

13. "Continue."

Outcome: every organism records its path; remains keep parent, birth, cause
and path; archive specimen page with its own address, lineage links and a
range map; the world is saved in the browser and catches up on return.

## 2026-11-26 — step 7

14. "Connected this time." 15. "Continue."

Outcome: step 6 written to disk and checked. Then the bodies: every organism
in the world is drawn as its own line figure; a death is a slow break-up from
bone to rust to gold; each body leaves its outline pressed into the ground,
and old imprints fade into a texture.

## 2026-12-01 — raising the quality

16. "The problem now is that it is too monotonous. It is not striking enough
    for a portfolio: every creature is a snowflake, you cannot tell them
    apart, the viewpoint is single, and from far away it is just a dense
    mass. What ways are there to raise the overall quality?"
17. "Do 1, 2 and 3 together. Start."

Outcome: a camera (zoom, pan, follow, lock-on) and a director that cuts between
shots on its own; the view fills the window; four body plans whose limbs,
tails and cells move with the body; far away bodies are marks with wakes and
close up they are full figures; bodies are tinted by a gene so kin look alike.

## 2026-12-01 — course checklist: data, phones, shared archive

18. (Pasting the course's list of seven technical criteria.) "How many of
    these does it meet now?"
19. "What is the most it could meet?"
20. "Leaving out anything that is just padding, what is the most solid thing
    to add that best shows portfolio ability?"
21. "Do 1, 2 and 3. First tell me what you need for Render and Neon; after I
    give it to you, do it all together."
22. "No problem."

Outcome: an observatory with four hand-drawn charts fed by sampled history and
a precomputed control series; pointer-event input (drag, pinch, tap) and a
phone layout; a Flask + Postgres shared archive with validation, edit tokens,
rate limiting and 27 tests, and a fetch client that fails soft; CI and Pages
deploy workflows. Declined to add a third-party API or computer vision, as
neither served the piece.

## 2026-12-01 — full 3D, particle bodies, a protagonist

23. "I feel it is still not striking enough visually. How does the README
    currently describe the goal and the form of the whole project?"
24. "Don't start yet, discuss first: I want it more organic, more ceremonial,
    or with more impact. I think it needs 3D to get there; it could be
    particles. I have seen a project that generates jellyfish swimming on
    screen, with an algorithm deciding how each looks, but I don't want to
    make the same thing. What ideas do you have?"
25. "No 2D form at all, fully 3D. I would rather the bodies be made of
    gathered particles. Three.js can be brought in. Don't start yet, I want
    to discuss: the protagonist feels weak now. How can people follow the
    creature they made, with a 3D camera?"
26. "Build the 3D version; the rest can be done the way you said. Start."

Outcome: the 2D renderer, camera and director were removed. The engine is
unchanged and still flat; depth is given to death. Bodies are 200 particles
each, animated in the vertex shader from one float texture. Death is a fall
to a bed that every death raises, and remains send a thread of gold up into
the newborns they rewrite. The camera tells three acts (life, the fall,
after), with time slowed while a life is followed and sped up at the grave.
A tagged copy of the 2D version (`2d-final`) was kept.

27. "The particles of each creature are too stiff now; from far away it is
    just the earlier creatures made into particles. Particle motion should be
    smooth, especially when a creature turns. And the creatures look too
    alike: I know there are a few forms, but only those few. Is there a way
    to make the forms more visually appealing?"

Outcome: positions glide between simulation ticks and bodies bend along their
length while turning; light runs outward along each limb. The four fixed body
plans were replaced by one generator that grows every body from arms, shells,
cells and dust in amounts set by the genome, with a heritable palette.

28. "Turning is still stiff. If the head turns first, the body needs a delay
    to be smooth. There is a lot of twitching. And when many have died below
    and the bodies pile up, it becomes a ball of light."
29. (With a reference image of a creature drawn in fine dotted lines.) "Can
    life be made like this? Right now it just feels like small points of
    light."
30. "It could have more structure, like the picture I sent."
31. "Describe the interaction as it is now: what a person does, what they
    see, what they take away."
32. "Do it. Add the ending the way you said."

Outcome: a lagging spine (head, middle, tail) and headings taken from drawn
motion; bed height and bed light separated so only recent graves glow; bodies
grown as tube-like arms with hairs set in feathers, whorls or spirals, and the
followed body drawn from 5,600 fine points; a plate that ends a visit and can
be saved as an image.

33. "Why do creatures sometimes keep circling on the spot? It does not look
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
