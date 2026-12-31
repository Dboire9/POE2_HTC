#!/usr/bin/env bash
# Full data refresh pipeline for ONE patch (tools/refresh/patch.mjs; select with POE_PATCH, default the
# newest, e.g. `POE_PATCH=0.5.0 tools/refresh/run.sh`; output goes to data/patches/<patch>/):
#   1. download RePoE-fork PoE2 dump (structure) if not cached
#   2. refresh.mjs      -> regenerate our-schema mods/base_items from RePoE (normal pools)
#   2a. apply_slots.mjs -> the Amulets and Rings whose own text changes how many modifiers they hold (Dusk,
#                          Tenebrous…), from the game's files, as `slotBases` on the row they belong to
#   2b. fetch_poe2db.mjs-> download each poe2db class page the roster needs, once, politely (cached)
#   3. apply_weights.mjs-> overlay poe2db community spawn weights (DropChance) onto them
#   4. apply_pools.mjs  -> build the essence + desecrated pools from poe2db (+ essences.json)
#   4b. infer_weights.mjs -> infer the weights poe2db has not published yet (placeholder tiers only; a real
#                          poe2db weight always wins), marked weightSource / weightsAssumed. After
#                          apply_pools (it builds the pools a class's page lacks), before apply_codes
#   5. apply_codes.mjs  -> record the game's own modifier ids on crafted tiers, so the streamer gear
#                          job can resolve a crafted line (it MUST follow apply_pools, which rebuilds
#                          those pools and would otherwise leave the codes pointing at nothing)
#   6. apply_tablets.mjs-> the eight Precursor Tablets, weighted from Morce Faster's
#                          rolling data (data/tablets/morce-faster.json; trade-counts.json for the rest) — refresh.mjs rebuilds both files
#                          from the gear roster, so without this step a refresh would drop every tablet
#   6b. apply_runes.mjs -> the six rune pools (via tsx: the rune table lives in packages/engine/src/runes.ts)
#   6c. paste_languages.mjs -> data/languages/, the same modifiers and bases in the game's nine other languages (its own
#                          downloads, under cache/languages/)
#   7. diff.mjs         -> docs/refresh-<patch>-diff.md (vs the previous patch when there is one, else vs
#                          the 0.5 Java baseline)
#
# poe2db class/base pages are cached under tools/refresh/cache/poe2db/ (fetched once; re-fetch by deleting
# them). Run from repo root: ./tools/refresh/run.sh
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
CACHE="$ROOT/tools/refresh/cache"
mkdir -p "$CACHE"

for f in mods base_items mods_by_base tags; do
  if [ ! -s "$CACHE/repoe_$f.json" ]; then
    echo "downloading RePoE $f.json ..."
    curl -sSL --max-time 180 -o "$CACHE/repoe_$f.json" "https://repoe-fork.github.io/poe2/$f.json"
  fi
done

PATCH="${POE_PATCH:-$(node -e "import('$ROOT/tools/refresh/patch.mjs').then((m) => console.log(m.PATCH))")}"
export POE_PATCH="$PATCH"
echo "refreshing patch $PATCH -> data/patches/$PATCH/"

node "$ROOT/tools/refresh/refresh.mjs"
node "$ROOT/tools/refresh/apply_slots.mjs" "$CACHE"
node "$ROOT/tools/refresh/fetch_poe2db.mjs"
node "$ROOT/tools/refresh/apply_weights.mjs"
node "$ROOT/tools/refresh/apply_pools.mjs"
# Options of the inference (defaults decided 2026-12-13; 0 turns one off): see infer_weights.mjs.
POE_UNMATCHED="${POE_UNMATCHED:-keep}" POE_BRIDGE_SIDE="${POE_BRIDGE_SIDE:-1}" POE_CHAIN_INFERRED="${POE_CHAIN_INFERRED:-1}" \
  node "$ROOT/tools/refresh/infer_weights.mjs"
node "$ROOT/tools/refresh/apply_codes.mjs"
node "$ROOT/tools/refresh/apply_tablets.mjs" "$CACHE"
npx tsx "$ROOT/tools/refresh/apply_runes.mjs"
npx tsx "$ROOT/tools/refresh/paste_languages.mjs"
node "$ROOT/tools/refresh/diff.mjs" > "$ROOT/docs/refresh-$PATCH-diff.md"
echo "wrote docs/refresh-$PATCH-diff.md"
