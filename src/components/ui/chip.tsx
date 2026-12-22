import React from 'react';
import { InfoTip } from './info-tip';
import { TONE_CHIP, type Tone } from './tones';
import { cn } from '../../lib/utils';

type ChipProps = {
  text: React.ReactNode;
  tone?: Tone;
  className?: string;
} & (
  /** With `children`, the sentence behind an ⓘ; `tip` is the ⓘ's accessible name. */
  | { tip: string; children: React.ReactNode }
  | { tip?: undefined; children?: undefined }
) & Omit<React.HTMLAttributes<HTMLSpanElement>, 'children'>;

/**
 * One to three words beside the thing they qualify, with the full sentence in an ⓘ when there is one
 * (CLAUDE.md, the text rule of 2026-12-15: a disclosure shrinks, never disappears). An estimate or a bound
 * is `info`, a number that means nothing yet is `bad` (tones.ts).
 */
export const Chip: React.FC<ChipProps> = ({ text, tip, tone = 'neutral', className, children, ...rest }) => (
  <span
    {...rest}
    className={cn(
      'inline-flex items-center gap-1 rounded border px-1.5 py-px text-xs font-normal normal-case tracking-normal tabular-nums whitespace-nowrap',
      TONE_CHIP[tone],
      className,
    )}
  >
    <span>{text}</span>
    {tip !== undefined && <InfoTip label={tip} className="-my-[5px]">{children}</InfoTip>}
  </span>
);

export default Chip;
