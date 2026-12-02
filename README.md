# PALIMPSEST

An Ecology of Memory.

Live: https://zhangyubooo.github.io/palimpsest/

PALIMPSEST is a persistent artificial-life world that runs in the browser. A visitor makes a lifeform, releases it, and stays with it for its whole life. When it dies its body falls to the bed of the world and its genome stays in the ground. From then on, anything born near that spot has its genes pulled a little towards the dead one's, whether or not it is a descendant. The piece asks one question: if life disappears, does its existence still shape the world? Its answer is a number the visitor can watch grow, the count of newborns a death went on to change that were never its own.

The simulation is flat. The third dimension is given to death. The living swim in the upper water, the dead fall, and the bed is raised over time by everything that has fallen on it.

## The experience, from start to finish

A visitor arrives to a world that is already old. A new world is run for 6,000 ticks before it is shown, so the first thing they see is an overview of bodies made of light moving over a dark bed with low mounds on it. Each mound is a place where something died. If the visitor does nothing for fourteen seconds, the piece starts to show itself: the camera finds the oldest living body, goes down to it, and stays with it until it dies.

The visitor presses CREATE. The camera closes in on an empty point of water and a body appears there, drawn in fine points. Five sliders set what kind of life it will be: Curiosity, Resilience, Sociality, Metabolism and Memory. Each one shows what it gives and what it costs, and the body re-forms as they move. ANOTHER BODY keeps the traits and grows a different form from them.

The visitor presses CHOOSE WHERE IT BEGINS. The living disappear and only the bed is left. Moving over it, the panel says who lies beneath each place and how many strangers that death has rewritten. The visitor clicks, and the lifeform is released there.

Now the first act, life. The camera sits behind the visitor's lifeform and follows it. Time runs slowly. It is the one body on screen drawn in full detail, it carries a warmer light, and a label above it gives its number and its energy. The visitor cannot steer it. They can drag to look around it and scroll or pinch to move closer or further. They watch it feed, turn, and sometimes divide.

Then the second act, the fall. When it dies, a line of text says so and the camera does not cut away. What held the particles together lets go; they spread, turn from their own colour to rust and then to gold, and sink. The camera goes down with them for about thirteen seconds and ends low, looking up. Where they land, the bed rises a little and glows.

Then the third act, after. The camera waits at the grave and time runs fast. A sentence under the picture keeps updating: how long it lived, how many living descendants it has by blood, and how many it has changed through the ground that were never its own. Whenever its remains rewrite a newborn nearby, a thread of gold rises from the grave into that newborn. From here the visitor can follow one of the strangers it rewrote, follow a descendant, open its archive page, create another, or leave.

After twenty-eight seconds at the grave of their own lifeform, the visitor is handed its plate: a portrait of the body, its number, and the sentence about blood and ground, as an image they can save or share. That is where a visit ends. If they come back later, the world has gone on without them, and the numbers have grown.

## Features

The world. The world is a square of 256 by 256 units whose edges meet, so there is no border. It holds three fields, food, trail and fertility, and a few hundred organisms. It advances in ticks. Each tick every organism senses its surroundings, chooses a direction, moves, eats and pays for it in energy, may divide, and may die of starvation or old age. The same seed always produces the same world.

Genes. Every organism carries eight genes between 0 and 1. Four set behaviour and each has a price. Curiosity senses food from further away but sensing costs energy. Resilience burns less and lives longer but moves and eats slowly. Sociality keeps a body near others, who share the same ground. Metabolism eats, moves and breeds fast, and starves fast. A fifth, shown to visitors as Memory, decides whether a body follows the trails other bodies leave or avoids them. The remaining three shape the body and have no effect on survival. A child inherits its parent's genes with a small random drift.

Remains and the pull. A death does three things. The body returns to the ground as food, the ground around it becomes fertile so that food regrows to a higher level there, and the genome stays where it fell as remains. When any organism is born within ten units of remains, each of its genes is moved towards the dead one's by up to fifteen percent of the difference, more for remains that are close and recent. Only the strongest remains at that spot act on a birth. Each remains record keeps two counts: births it changed that descend from it, and births it changed that do not. The second count is the heart of the piece.

Bodies. A body is 480 particles, grown from its genome. There are no fixed body plans. Every body is some amount of four parts: arms, shells, cells and a faint dust. One gene turns the arms from a bundle of tails streaming behind into limbs reaching every way; others set how many arms, how long, how curled and whether they fork. An arm is a close-set line of points, and along it grow hairs at even steps, set as a feather, in whorls, or in a spiral, each curving back and ending in a brighter tip. Shells are drawn as rings of points and may be whole, petalled, or a spinning band. Colour comes from the genome too, along a range from blue through teal, pale yellow and amber to rose, so relatives look alike. The four family names used in the interface, radial, filament, orbiform and colonial, are the corners of this continuous space. The body the camera is with is grown again from 5,600 particles so that its structure reads as drawn lines.

Movement. A body does not change direction every tick. Once in forty ticks it weighs everything it wants and chooses a course, then comes round to that course by a limited angle each tick and holds it, ignoring small corrections. So bodies travel in lines and long curves. On screen, the head turns first and the rest of the body follows a moment later, so a turn passes down the body as a bend. Limbs sweep back with speed, a wave runs along them, light pulses outward from the core, and a hungry body loosens, its particles drifting from their places.

Birth. A newborn gathers out of scattered points over its first ninety ticks. If remains rewrote its genes, a thread of gold particles rises from the grave on the bed and spirals up into it.

The fall and the bed. A dying body's particles spread, sink at slightly different times, sway as they go, and settle on the bed. The bed is a surface whose height at every point is the sum of what has fallen there. Old ground is dark earth and does not shine. Ground that was fallen on recently glows gold and fades over about a minute. Fine matter drifts down through the water all the time, and the trails of the living show as a faint light in the plane they swim in.

The camera and the three acts. The piece has five views: the overview, following a body, the fall, the grave afterwards, and the studio where a lifeform is made. Each has its own distance, angle and pace of time. Life is watched slowly, about a third of a tick per frame; the grave is watched at four ticks per frame, so that consequences arrive while the visitor is still there. The camera moves between views by itself when the body it is with dies.

Genesis. The panel for making a lifeform. Five sliders, each with its gain and its cost written beside it, a one-line summary of the kind of life they describe, and the body shown in the world behind the panel, changing as the sliders move. The strongest of the four behavioural traits decides the broad kind of body. A lifeform made by a visitor starts with more energy than one born in the world, so that it has a life worth watching.

Choosing a place. Before release the view changes to the bed alone. The panel reports what is under the pointer: which specimen died there, its generation, and how many strangers and how many of its own line it has rewritten, or that no one has died there yet. Where a lifeform begins decides whose remains will act on its children.

Following and selecting. Clicking or tapping any living body moves the camera to it. Clicking a mound on the bed opens the archive page of whoever lies there. The visitor's own lifeforms keep a label wherever they are, alive or dead.

The archive. Every organism that has lived has a page with its own address. It shows a portrait drawn from the same particles as the world, its family, generation, lifespan and cause of death, the path it travelled, the number of its descendants, and the two counts of births its remains changed. Opening the page of a living body follows it; opening the page of a dead one takes the camera to its grave.

The plate. A 1080 by 1350 image with the portrait, the number, family, generation and lifespan, the sentence about blood and ground, the tick at which the numbers were read, and the address of its page. It can be saved as a PNG, and on a phone it goes to the system share sheet. It is offered once, by itself, for each of the visitor's own lifeforms, and can be asked for at any grave.

The shared archive. Each visitor's world lives in their own browser. When a lifeform a visitor created dies, the browser files it with a small server, and from then on it has an address anyone can open. As its descendants and the strangers it has rewritten increase, the browser sends the new numbers, which can only grow. Only the browser that filed a specimen can update it. If the server is asleep or unreachable the piece carries on without it.

The observatory. Four charts of what the world has been doing: how many bodies of each family are alive over time, how the average of each behavioural gene has drifted, descendants by blood against strangers rewritten through the ground, and the diversity of this world's genes beside the curve from the control experiment. When the shared archive is reachable it also shows the totals across every visitor's world and the most recent specimens filed.

Memory view. One button hides the living and leaves the bed, the falling, and the trails, so the world can be read as a record of where lives ended.

Running unattended. Left alone for fourteen seconds, the piece finds the body nearest the end of its life, follows it through its death, waits at the grave, and then moves on to the next. Any input hands the camera back.

Saving and returning. The world is saved in the browser every ten seconds and when the page is hidden. On return it is run forward without drawing to cover the time away, up to 30,000 ticks. Adding ?seed=7 to the address starts a fresh world from that seed instead.

Pace. The left and right arrow keys halve and double the pace, from one eighth to sixteen times, and the space bar pauses.

Phones. All input is through pointer events, so one finger looks around, two fingers pinch to move closer, and a tap selects. On narrow screens the four buttons share one row, panels become drawers at the bottom of the screen, Genesis is a low drawer that scrolls with its two actions pinned, and the camera stands further back and frames the body above the drawer.

Keys. Esc or 0 returns to the overview, A lets the piece run by itself, M toggles the memory view, G opens Genesis, D opens the observatory, R starts a new world.

## How it is built

There are three layers and each depends only on the one before it.

The engine, in src/sim, is plain TypeScript with no access to the page or the renderer. It holds the world as data and advances it one tick at a time, returning the births and deaths of that tick. Its random numbers come from a small generator whose state is stored on the world itself, so a world that is saved and loaded continues exactly as it would have. Because of this the same code runs in the browser, in the tests, and in the experiment scripts.

The presentation, in src/render3d, src/ui and src/main.ts, only reads the world. It uses Three.js with hand-written shaders. Every particle of every body is drawn in a single call. Each body has one row in a small texture holding where it is, which way its head, middle and tail point, how fed it is, and whether it is alive or how long it has been dead; the shader reads that row and works out where each particle belongs, including the gathering at birth, the bend in a turn, and the fall. The processor updates a few hundred rows per frame and the graphics card moves about two hundred thousand points. Everything is drawn relative to the point the camera is over and wrapped around it, so the world has no visible edge. The interface outside the picture is plain DOM with no framework.

The shared archive, in server, is a Flask application over one table, on Postgres in production and SQLite in tests. Every field of a submitted specimen is checked for type and range, requests are capped at 32 KB, writes are limited per address, the browser may only call it from the site itself, and an update needs the token that was returned once when the specimen was filed. The only secret, the database address, is an environment variable on the server and never reaches the browser.

## What the experiments show

Two experiments test whether the pull of the dead does anything. Both were run again after the last change to how bodies move.

The control experiment, npm run control, runs each of four seeds twice, identical except that the pull is on or off, and measures the living after 30,000 ticks. With the pull on, the diversity of genes is about 0.17; with it off, about 0.22. The dead make the living more alike.

The stranger experiment, npm run stranger, lets a world settle for 20,000 ticks, takes a healthy genome from the far side of the world, and releases eight copies at one point. After 5,000 more ticks it measures how far the descendants' genes are from the genes of the dead around the landing point. With the pull on, that distance fell from 0.756 to 0.642, about fifteen percent, in all five seeds. With it off it went from 0.847 to 0.855, and one of the five lines died out. Where a lifeform lands changes what its descendants become.

These are four and five seeds, not statistics, and one earlier finding has weakened. The world used to have clear regions, with neighbours much more alike than strangers (a ratio of about 0.7, where 1 means place says nothing about genes). Once bodies were given a course to keep they travelled further and that ratio is now about 0.87. A stronger pull towards the birthplace restores it, but then a newcomer starves beside its own copies and the stranger experiment has nothing left to measure. The settings kept are the ones where both experiments still work.

Three things were learned while tuning. Storing a lot of food and regrowing it slowly made every setting either fill the world or swing between a handful and the cap; making food a fast-turnover resource fixed it. Resilience was at first a free advantage and every line evolved towards it, until resilient bodies were also made to eat slowly. And bodies that re-decided their direction every tick turned about two and a half full circles in every 120 ticks, which on screen read as spinning on the spot; giving them a course cut that sixfold.

## Tests and continuous integration

There are 29 engine tests, run with npm test. They check that a seed always gives the same world and that a copied world continues identically; that energy, position and genes stay in range and births minus deaths equals the living; that the trail field stays bounded, conserves its total when decay is off, and wraps at the edges; that each death leaves exactly one record, that a child's gene is pulled towards remains by exactly the configured amount, that every pulled birth is counted once, and that nothing changes when the pull is zero; that no body turns by more than its limit in a tick; and that the default world survives 10,000 ticks, dies without food, and restarts from its remains.

There are 27 tests of the server, run with python -m pytest server. They cover filing and reading back, the edit token being returned only once, rejection of malformed and oversized requests, updates needing the token, numbers never shrinking, the rate limit, and which origins may call the API.

Two GitHub Actions workflows run on every push. One runs the type check, both test suites and the build. The other builds the site and publishes it to GitHub Pages.

## Running it

Install with npm install and start with npm run dev, then open the address it prints. npm test runs the engine tests. npm run control, npm run stranger and npm run sweep run the experiments and a parameter sweep without a browser.

To run the server locally, install it with pip install -r server/requirements.txt pytest, then in the server directory run flask --app app run. It uses a local SQLite file. Put VITE_API_URL=http://127.0.0.1:5000 in a file named .env.local so the site talks to it.

In production the site is on GitHub Pages and the server is a Render web service whose root directory is server and whose start command is gunicorn app:app. Render holds two environment variables, DATABASE_URL for the Neon Postgres database and ALLOWED_ORIGIN for the site's address. The site learns the server's address from a repository variable named VITE_API_URL at build time.

## Known limits

Frame rate on phones has not been measured on real devices. The experiments use few seeds. The remains list is never pruned, so a world that runs for a very long time keeps growing in memory and in its saved size. The server's rate limit lives in memory and resets when the server restarts. Nothing stops someone from filing a well-formed but invented specimen, since the server cannot check that it came from a real run. An earlier version of the piece was drawn in two dimensions; its last commit is 8d29d53.

## Working with AI

This project was built in conversation with Claude. The concept, each change of direction, and every judgement about what was good enough were mine; prompt_log.md records the prompts in order and what came of each.
