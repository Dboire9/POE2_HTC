// Where the price bot's sheet comes from and where it goes (.github/workflows/refresh-prices.yml).
//
// The site reads its prices from `prices.json` on the `prices` branch, one commit that is replaced whenever a price
// moves. The copy in data/patches/ on `main` is the fallback built into the site, renewed once a day: an hourly
// commit there was 271 of 365 commits in twelve days, and a redeploy each (2026-12-23).
//
//   node tools/refresh/liveSheet.mjs start --live <file>
//       Put the live sheet in data/patches/ when it is newer than main's, so prices.mjs compares with the last hour.
//   node tools/refresh/liveSheet.mjs plan --live <file> --main <file> --start <file> [--open-pr]
//       Print `moved=`, `publish=` and `to_main=` for the workflow.

import { copyFileSync, existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const at = (sheet) => Date.parse(sheet?.updatedAt ?? sheet?.updated ?? '');

/** Is the live sheet the one to go on from? Same patch, and made after main's. */
export const liveIsNewer = (live, main) => live?.patch === main.patch && at(live) > at(main);

/**
 * What a run does with its sheet. All arguments but the last two are file texts; `live` is undefined without a branch.
 *
 *   moved    this run changed a price. When it did not, the sheet has already passed the checks once.
 *   publish  the branch does not hold this sheet yet.
 *   toMain   `main` gets it too: once a day, and whenever a held pull request is waiting to be closed by it.
 */
export function planFor({ sheet, start, main, live, openPr = false, today }) {
  return {
    moved: sheet !== start,
    publish: sheet !== live,
    toMain: sheet !== main && (openPr || JSON.parse(main).updated !== today),
  };
}

function cli() {
  const [command, ...argv] = process.argv.slice(2);
  const arg = (name) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : undefined; };
  const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
  const { patch } = JSON.parse(readFileSync(join(root, 'data/shipped-patch.json'), 'utf8'));
  const file = arg('sheet') ?? join(root, `data/patches/${patch}/prices.json`);
  const text = (path) => (path && existsSync(path) ? readFileSync(path, 'utf8') : undefined);

  if (command === 'start') {
    let live;
    try { live = JSON.parse(text(arg('live')) ?? 'null'); } catch { live = null; }
    const newer = liveIsNewer(live, JSON.parse(text(file)));
    if (newer) copyFileSync(arg('live'), file);
    console.log(newer ? `Going on from the live sheet, ${live.updatedAt}.` : 'Going on from the sheet on main.');
  } else if (command === 'plan') {
    const plan = planFor({
      sheet: text(file), start: text(arg('start')), main: text(arg('main')), live: text(arg('live')),
      openPr: argv.includes('--open-pr'), today: new Date().toISOString().slice(0, 10),
    });
    console.log(`moved=${plan.moved}\npublish=${plan.publish}\nto_main=${plan.toMain}`);
  } else {
    console.error('usage: liveSheet.mjs start|plan (see the top of the file)');
    process.exit(2);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) cli();
