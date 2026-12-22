// How a test reaches the Plan tab's controls that open in place: the picker, a row's ⋯, Options, Change.
// Synchronous on purpose (fireEvent), so `addButton('…')` still reads as "that row of the picker".
import { fireEvent, screen } from '@testing-library/react';

type Side = 'prefix' | 'suffix';

/** "Prefix 1 of 3": the button that opens a side's picker, whose words carry the slot count. */
export const sideToggle = (side: Side): HTMLElement =>
  screen.getByRole('button', { name: new RegExp(`^${side} \\d+ of \\d+$`, 'i') });

/** The slots used and held on a side, as the toggle says them: "2 of 3". */
export const slotsOn = (side: Side): string => /\d+ of \d+/.exec(sideToggle(side).textContent ?? '')![0];

const open = (button: HTMLElement): void => {
  if (button.getAttribute('aria-expanded') !== 'true') fireEvent.click(button);
};
export const openPicker = (side: Side): void => open(sideToggle(side));

const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The picker's row for a modifier, opening whichever side holds it. */
export const addButton = (text: string): HTMLElement => {
  const name = new RegExp(`^Add ${escape(text)}($|,)`);
  for (const side of ['prefix', 'suffix'] as const) {
    if (screen.queryByRole('button', { name })) break;
    openPicker(side);
  }
  return screen.getByRole('button', { name });
};

/** Open a chosen modifier's ⋯. */
export const openChoices = (text: string): void => open(screen.getByRole('button', { name: `More choices for ${text}` }));

/** The row's "Already fractured on my base" box. */
export const fractureBox = (text: string): HTMLElement => {
  openChoices(text);
  return screen.getByRole('checkbox', { name: `Already fractured on my base: ${text}` });
};

export const openOptions = (): void => open(screen.getByRole('button', { name: /^Options/ }));
export const openBase = (): void => open(screen.getByRole('button', { name: 'Change the base or item level' }));
