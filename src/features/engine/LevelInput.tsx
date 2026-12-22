import React, { useState } from 'react';
import { selectCls } from './ui';

const valid = (text: string): number | undefined => {
  const v = Number(text);
  return text.trim() !== '' && Number.isInteger(v) && v >= 1 && v <= 100 ? v : undefined;
};

/**
 * An item level, 1 to 100. What is typed stays as typed: a box that corrected each keystroke turned an
 * emptied "82" into 1, and "75" typed after it into 100 (2026-12-22). A level that reads is used at once;
 * leaving the box with one that does not puts back the level in use.
 */
const LevelInput: React.FC<{ level: number; onLevel: (level: number) => void }> = ({ level, onLevel }) => {
  const [typed, setTyped] = useState<string | null>(null);
  // The level can move without this box (a pasted item, a link, a recipe): then the typed text is stale.
  const shown = typed !== null && (valid(typed) === undefined || valid(typed) === level) ? typed : String(level);
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Item level</span>
      <input
        type="number" inputMode="numeric" min={1} max={100} value={shown}
        onChange={(e) => {
          setTyped(e.target.value);
          const v = valid(e.target.value);
          if (v !== undefined) onLevel(v);
        }}
        onBlur={() => setTyped(null)}
        className={`${selectCls} w-24`}
      />
    </label>
  );
};

export default LevelInput;
