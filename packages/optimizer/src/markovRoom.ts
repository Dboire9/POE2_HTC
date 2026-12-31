// How much memory a craft takes, counted as it is built, so that one too big for the browser stops with an answer (TODO 59, 2026-12-31).
//
// A page that runs out of memory is not a solve that fails: the browser closes the whole tab, and what the player had set up with it.
// Nothing can catch that, so the solver keeps count of what it stores and stops before (`MarkovOptions.room`). What it falls back on
// is what a solve out of time falls back on: the craft without locks (markovStages.ts), or smaller ones (markovNarrowed.ts).
//
// THE COUNT IS OF CHROMIUM'S SIZES, four bytes a reference, and rough on purpose. It covers what grows with the craft and stays: the
// states and their moves. What the solver needs beside them is left to the share of the page's limit a caller gives
// (`solverRoom`, src/lib/memoryRoom.ts); validation.md, "Crafts too big for the browser", has the runs both were set by.

/** A state: its name, its place in the table of names, and its list of moves. */
export const STATE_BYTES = 110;
/** A move, beside what it shares (`Move`, markovCompile.ts), with its place in the state's list. */
export const MOVE_BYTES = 36;
/** A list of `n` places a move can lead to. */
export const listBytes = (n: number): number => 24 + 4 * n;
/** A set of `n` odds, kept once however many moves share it. */
export const oddsBytes = (n: number): number => 200 + 8 * n;
/** A state of the Omen of Whittling's pass (markovWhittled.ts), with its moves and the items it is told apart by. */
export const BANDED_BYTES = 3_000;

/** How far the building may look to go over before it is stopped early: going by the part already built is rough. */
const PLAINLY = 1.4;

/** Whether `bytes` for `done` of `of` states is over the room, or plainly will be. The first tenth says too little to go by. */
export const overRoom = (room: number | undefined, bytes: number, done = 1, of = 1): boolean =>
  room !== undefined && (bytes > room || (done * 10 > of && bytes * (of / done) > room * PLAINLY));

/** What a craft that ran out of room says where it has no number at all. */
export const OUT_OF_ROOM = 'this craft needs more memory than the browser gives a page — take out a modifier, or one side of an “or”';
