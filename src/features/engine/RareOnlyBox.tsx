import React, { useId } from 'react';
import { InfoTip } from '../../components/ui/info-tip';

/**
 * "Must end as a Rare": shown only where every modifier fits on a Magic item, the one case where the plan would
 * otherwise stop on one (`magicCounts` in solve.ts).
 */
const RareOnlyBox: React.FC<{ checked: boolean; onChange: (on: boolean) => void }> = ({ checked, onChange }) => {
  const id = useId();
  return (
    <div className="flex items-center gap-2 text-sm">
      <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="h-4 w-4 accent-primary" />
      <label htmlFor={id}>Must end as a Rare</label>
      <InfoTip label="About ending as a Rare">
        A <strong>Magic</strong> item holds one prefix and one suffix, so it can hold everything you asked for, and the
        plan may stop there. Tick this to be left with a <strong>Rare</strong>.
      </InfoTip>
    </div>
  );
};

export default RareOnlyBox;
