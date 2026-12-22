# A living world: where the game is going

Status: direction, set by the author on 2026-12-21. Only step 1 is being built. The rest is written
down so that work done now does not close the door on it; nothing here is a task yet, and each step
needs a design of its own before anyone starts.

## Goal

An impressive world that is full of life: settlements that grow by themselves and get prettier as
they do, people who matter to the game, and one day a world the player can step into.

## Steps

### 1. Settlements that develop by themselves (being built)

- The look: yards, gardens, walls, lanes and paving that get richer with a house's level and its
  neighbourhood; rocks and reeds along the rivers; stone viaducts and real trestles. The loading
  pictures (`public/assets/loading-1.png` to `loading-3.png`) are the reference.
- The rules: a town with plenty in its store upgrades and builds on its own once the player has
  unlocked town governance at the town hall. Upgrading by hand stays, and governance can be
  switched off.

### 2. People with a part to play

People are walkers today (`src/sim/people.ts`): they live somewhere, have a profession and walk
about. They should come to matter to the game. Open questions: do they have names and homes that
last, what do they need, what do they do for a town or a line that a number cannot, and how many can
the simulation carry.

### 3. Going inside

The player steps into the world and into buildings, sees how people live there, and designs houses
of their own. The nearest reference the author named is The Sims.

This is the largest step by far, and the one most likely to be a mode of its own rather than a
closer zoom. What it needs that the game does not have:

- interiors: a room grid finer than a tile, furniture, walls that open towards the viewer;
- people drawn large enough to watch, which today's figures are not;
- a house as data (rooms, doors, contents) that the outside picture is made from, where today a
  house is one painted picture per level;
- its own controls and its own place in the save.

A small first piece would show whether it is worth it: click a house, its roof comes off, and the
people who live there are seen at home. Nothing to build, no new rules.

## What to keep in mind until then

- Give a house, a person and a town a lasting identity in the save instead of deriving them anew.
- Keep the look derived from the simulation, never the other way round.
- Let nothing depend on a house being exactly one tile or exactly one picture.
