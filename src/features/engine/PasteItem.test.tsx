import { describe, it, expect, afterEach, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const mocks = vi.hoisted(() => ({ initBotId: vi.fn() }));
vi.mock('botid/client/core', () => ({ initBotId: mocks.initBotId }));

import PasteItem from './PasteItem';
import { FEEDBACK_PATH, MAX_ITEM } from './feedbackForm';
import { MAX_ITEM as SERVER_KEEPS } from '../../../api/feedback';
import { loadPatch } from '../../../packages/engine/src/index.ts';
import { SHIPPED_PATCH_DIR } from '../../../packages/engine/src/loadPatch.ts';

const data = loadPatch(SHIPPED_PATCH_DIR);

/** The pasted text is itself in the DOM, inside the textarea, so every text query has to look past
 *  it — otherwise "Corrupted" matches the paste as well as the warning about it. */
const shown = (re: RegExp) => screen.getByText(re, { ignore: 'textarea' });

const HELMET = `Item Class: Helmets
Rarity: Rare
Kraken Crest
Masked Greathelm
--------
Item Level: 81
--------
+219 to Armour
16% increased Rarity of Items found`;

afterEach(cleanup);

/** Open the panel and type an item into it. `paste` rather than `type` — this is a paste box, and
 *  typing 200 characters through userEvent is slow enough to matter in a suite. */
async function paste(text: string, onApply = vi.fn()) {
  const user = userEvent.setup();
  render(<PasteItem data={data} onApply={onApply} />);
  await user.click(screen.getByRole('button', { name: /Paste your item/i }));
  const box = screen.getByLabelText(/Paste your item’s text/i);
  await user.click(box);
  await user.paste(text);
  return { user, onApply };
}

describe('the paste panel', () => {
  it('can be the box itself, with no line to open it', () => {
    render(<PasteItem data={data} onApply={vi.fn()} bare />);
    expect(screen.getByLabelText(/Paste your item’s text/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Paste your item/i })).toBeNull();
  });

  it('empties the open box once the item is used, which it would otherwise go on showing', async () => {
    const user = userEvent.setup();
    const onApply = vi.fn();
    render(<PasteItem data={data} onApply={onApply} bare />);
    const box = screen.getByRole('textbox');
    await user.click(box);
    await user.paste(['Item Class: Rings', 'Rarity: Rare', 'Storm Loop', 'Sapphire Ring', '--------', 'Item Level: 82', '--------', '+129 to maximum Life'].join('\n'));
    await user.click(screen.getByRole('button', { name: 'Use this item' }));
    expect(onApply).toHaveBeenCalledTimes(1);
    expect(box).toHaveValue('');
  });

  it('is collapsed on arrival, so it costs the tab one line', () => {
    render(<PasteItem data={data} onApply={vi.fn()} />);
    expect(screen.getByRole('button', { name: /Paste your item/i })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByLabelText(/Paste your item’s text/i)).toBeNull();
  });

  it('shows what it read: the base, the level, and each modifier', async () => {
    await paste(HELMET);
    expect(shown(/Masked Greathelm/)).toBeInTheDocument();
    expect(shown(/item level 81/)).toBeInTheDocument();
    // No internal ids: a base or a modifier is said in words.
    expect(document.body.textContent).not.toMatch(/Helmets_str|LocalPhysicalDamage|ItemFoundRarity/);
    expect(shown(/^\+219 to Armour$/)).toBeInTheDocument();
  });

  /** The one instruction on screen; why Ctrl+Alt+C is better is behind its ⓘ (2026-12-15). */
  it('says how to copy the item, and why Ctrl+Alt+C, behind an ⓘ', async () => {
    const { user } = await paste('');
    expect(screen.getByText(/hover your item/)).toHaveTextContent('In game, hover your item, press Ctrl+Alt+C, then paste here.');
    await user.click(screen.getByRole('button', { name: 'Why Ctrl+Alt+C' }));
    expect(screen.getByRole('note', { name: 'Why Ctrl+Alt+C' })).toHaveTextContent(/each modifier’s tier and whether it’s a prefix or a suffix/);
  });

  it('says what applying does to the tab', async () => {
    const { user } = await paste(HELMET);
    await user.selectOptions(screen.getByRole('combobox', { name: /Which modifier/i }), 'Helmets_str/ItemFoundRarityIncreasePrefix');
    expect(shown(/replaces what’s on the tab/)).toHaveTextContent('2 prefixes, 0 suffixes · replaces what’s on the tab');
  });

  it('says so, kindly, when the text is not an item', async () => {
    await paste('some notes I had on the clipboard');
    expect(shown(/doesn’t look like an item/i)).toBeInTheDocument();
  });

  /** Nothing reaches the tab until the button is pressed — reading is free, overwriting a craft the
   *  player already set up is not. */
  it('applies nothing until "Use this item" is pressed', async () => {
    const { user, onApply } = await paste(HELMET);
    expect(onApply).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: /Use this item/i }));
    expect(onApply).toHaveBeenCalledTimes(1);
    expect(onApply.mock.calls[0]![0]).toMatchObject({
      baseId: 'Helmets_str', level: 81, rarity: 'rare',
    });
  });

  /**
   * Craft along cannot take an item with a line left off: a mod the item holds that the plan does not
   * see is the wrong place in the plan. So there the button waits until every line is settled.
   */
  it('with requireSettled, refuses an item that still has a question open', async () => {
    const user = userEvent.setup();
    const onApply = vi.fn();
    render(<PasteItem data={data} onApply={onApply} inputId="paste-along" applyLabel="This is my item now" requireSettled />);
    await user.click(screen.getByRole('button', { name: /Paste your item/i }));
    await user.click(screen.getByLabelText(/Paste your item’s text/i));
    await user.paste(HELMET);
    expect(screen.getByRole('button', { name: 'This is my item now' })).toBeDisabled();
    expect(shown(/Answer the questions above first/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Why answer first' }));
    expect(screen.getByRole('note', { name: 'Why answer first' }))
      .toHaveTextContent('A line left off would put the item in the wrong place.');
    expect(onApply).not.toHaveBeenCalled();
  });

  /**
   * The mod with three candidates is left OFF rather than guessed, and the panel says how many still
   * need an answer. A guess would put a mod on the item the player does not hold.
   */
  it('leaves an undecidable modifier off, and says one still needs an answer', async () => {
    const { user, onApply } = await paste(HELMET);
    expect(shown(/1 unanswered, left off/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Use this item/i }));
    expect(onApply.mock.calls[0]![0].prefixes).toEqual([
      { modId: 'Helmets_str/LocalPhysicalDamageReductionRating', tierDisplay: 1 },
    ]);
    expect(onApply.mock.calls[0]![0].suffixes).toEqual([]);
  });

  it('asks which modifier in words, not by the data’s ids', async () => {
    await paste(HELMET);
    const options = [...screen.getByRole('combobox', { name: /Which modifier/i }).querySelectorAll('option')].map((o) => o.textContent);
    expect(options.length).toBeGreaterThan(2);
    for (const o of options.slice(1)) expect(o).toMatch(/^(Prefix|Suffix) · \S.* /);
    expect(new Set(options).size).toBe(options.length);
  });

  it('takes the answer and puts the mod on the item', async () => {
    const { user, onApply } = await paste(HELMET);
    await user.selectOptions(
      screen.getByRole('combobox', { name: /Which modifier/i }),
      'Helmets_str/ItemFoundRarityIncreasePrefix',
    );
    await user.click(screen.getByRole('button', { name: /Use this item/i }));
    expect(onApply.mock.calls[0]![0].prefixes).toEqual([
      { modId: 'Helmets_str/LocalPhysicalDamageReductionRating', tierDisplay: 1 },
      { modId: 'Helmets_str/ItemFoundRarityIncreasePrefix', tierDisplay: 1 },
    ]);
  });

  it('refuses to apply a corrupted item, and says why', async () => {
    const { onApply } = await paste(`${HELMET}\n--------\nCorrupted`);
    expect(shown(/Corrupted, so no currency/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Use this item/i })).toBeDisabled();
    expect(onApply).not.toHaveBeenCalled();
  });

  it('offers the split reading where the grouping is a real question', async () => {
    await paste(`Item Class: Bows
Rarity: Rare
X Y
Heavy Bow
--------
Item Level: 81
--------
188% increased Physical Damage
+113 to Accuracy Rating`);
    expect(screen.getByRole('button', { name: /two separate modifiers/i })).toBeInTheDocument();
  });
});

describe('a modifier from a rune’s pool', () => {
  const GLOVES = `Item Class: Gloves
Rarity: Rare
Grim Grip
Suede Bracers
--------
Item Level: 81
--------
+2 to Level of all Projectile Skills`;

  it('says which rune it is from, and hands the rune on with the item', async () => {
    const { user, onApply } = await paste(GLOVES);
    expect(screen.getByText('from Kolr’s Hunt')).toBeInTheDocument();
    expect(screen.queryByText('with Kolr’s Hunt')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Use this item' }));
    expect(onApply.mock.calls[0]![0].runes).toEqual(['kolrs-hunt']);
  });

  it('says a rune no line shows, and hands on none when the item has none', async () => {
    await paste(GLOVES.replace('+2 to Level of all Projectile Skills', '+1 Suffix Modifier allowed (rune)\n--------\n+20 to Dexterity'));
    expect(screen.getByText('with Serle’s Triumph')).toBeInTheDocument();
    cleanup();
    const { user, onApply } = await paste(HELMET);
    await user.click(screen.getByRole('button', { name: 'Use this item' }));
    expect(onApply.mock.calls[0]![0].runes).toEqual([]);
  });
});

describe('an item the app read wrong', () => {
  const report = () => screen.queryByRole('button', { name: 'Report this item' });
  const strange = `${HELMET}\n12% more Frogs`;
  afterEach(() => { vi.unstubAllGlobals(); });
  const server = (status = 200) => {
    const f = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(() => Promise.resolve(new Response('{}', { status })));
    vi.stubGlobal('fetch', f);
    return f;
  };

  it('reads an item in another language, and asks for English where it has no file for it', async () => {
    const { user, onApply } = await paste('Classe do Item: Varinhas\nRaridade: Raro\nX\nVarinha Galvânica\n--------\nNível do Item: 80\n--------\n+27 à Inteligência');
    await user.click(await screen.findByRole('button', { name: 'Use this item' }));
    expect(onApply.mock.calls[0]![0]).toMatchObject({ level: 80, rarity: 'rare', suffixes: [{ modId: expect.stringMatching(/^Wands.*\/Intelligence$/) as string }] });
    cleanup();
    await paste('物品类别: 弓\n稀有度类: 稀有\nX\n--------\n物品等级: 80');
    expect(shown(/can’t read items in this language\. Set the game’s language to English/)).toBeInTheDocument();
    expect(report()).toBeNull();
  });

  it('can be reported where a line is not understood, or none is; not where every line is', async () => {
    await paste(HELMET);
    expect(report()).toBeNull();
    cleanup();
    await paste(strange);
    expect(report()).toBeInTheDocument();
    cleanup();
    await paste('Gegenstandsklasse: Ringe');
    expect(await screen.findByRole('button', { name: 'Report this item' })).toBeInTheDocument();
  });

  it('shows the text first, and sends it only on Send', async () => {
    const f = server();
    const { user } = await paste(strange);
    await user.click(report()!);
    expect(screen.getByRole('region', { name: 'What will be sent' }).textContent).toBe(strange);
    expect(f).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Thank you!');
    const [url, init] = f.mock.calls[0]!;
    expect(url).toBe(FEEDBACK_PATH);
    expect(JSON.parse(init.body as string)).toEqual({ topic: 'item', message: strange, version: expect.any(String) as string, website: '' });
  });

  it('sends nothing on Cancel, and says why when the server refuses', async () => {
    const f = server(429);
    const { user } = await paste(strange);
    await user.click(report()!);
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(f).not.toHaveBeenCalled();
    await user.click(report()!);
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Lots of messages/);
  });

  it('starts over for another item: what is shown is never the last one’s', async () => {
    const { user } = await paste(strange);
    await user.click(report()!);
    await user.type(screen.getByLabelText(/Paste your item’s text/i), '!');
    expect(screen.queryByRole('region', { name: 'What will be sent' })).toBeNull();
    expect(report()).toBeInTheDocument();
  });

  it('shows no more than the server keeps', () => { expect(MAX_ITEM).toBe(SERVER_KEEPS); });
});
