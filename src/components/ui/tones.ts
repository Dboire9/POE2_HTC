// What each colour means, in one place. The whole app follows it (docs/ui-design.md):
//
//   gold     an action, what is selected, and the one main cost of a screen
//   good     good news, or already on your item
//   bad      a miss, a problem, something that has to come off
//   info     information, and any number the app cannot know exactly (an estimate, a bound)
//   neutral  everything else; numbers are plain foreground
//
// A colour never says something alone: the words beside it do. The values are in index.css, and
// src/test/design.test.ts holds every one of them to 4.5:1 on every surface.

export type Tone = 'neutral' | 'good' | 'bad' | 'info' | 'gold';

/** Coloured text on the page or a card. */
export const TONE_TEXT: Record<Tone, string> = {
  neutral: 'text-muted-foreground',
  good: 'text-good',
  bad: 'text-bad',
  info: 'text-info',
  gold: 'text-primary',
};

/** A small bordered label. */
export const TONE_CHIP: Record<Tone, string> = {
  neutral: 'border-border text-muted-foreground',
  good: 'border-good/50 bg-good/10 text-good',
  bad: 'border-bad/50 bg-bad/10 text-bad',
  info: 'border-info/50 bg-info/10 text-info',
  gold: 'border-primary/50 bg-primary/10 text-primary',
};

/** A box that holds a message. The text inside stays foreground; the border and tint carry the tone. */
export const TONE_PANEL: Record<Tone, string> = {
  neutral: 'border-border bg-muted/30',
  good: 'border-good/40 bg-good/5',
  bad: 'border-bad/40 bg-bad/5',
  info: 'border-info/40 bg-info/5',
  gold: 'border-primary/50 bg-primary/5',
};
