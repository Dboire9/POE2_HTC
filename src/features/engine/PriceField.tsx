import React from 'react';
import { InfoTip } from '../../components/ui/info-tip';
import { unreadPrice } from '../../lib/startingItem';
import { selectCls } from './ui';

/** A price field in exalts, with its ⓘ outside the <label> so the field's name stays its words. */
export const PriceField: React.FC<{
  id: string; label: string; tip: React.ReactNode; value: string; placeholder: string; onChange: (v: string) => void;
}> = ({ id, label, tip, value, placeholder, onChange }) => (
  <div className="flex flex-col gap-1">
    <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
      <label htmlFor={id}>{label} <span className="font-normal">(ex, optional)</span></label>
      <InfoTip label={`About ${label}`}>{tip}</InfoTip>
    </span>
    <input
      id={id} type="text" inputMode="decimal" value={value} placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)} aria-invalid={unreadPrice(value)}
      className={`${selectCls} h-10 w-32 sm:h-9 ${unreadPrice(value) ? 'border-bad' : ''}`}
    />
  </div>
);
