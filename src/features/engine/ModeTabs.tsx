import React from 'react';
import { Segmented } from '../../components/ui/segmented';
import { closeGuide, useIsGuide } from '../../lib/guideRoute';
import { useMode, type Mode } from '../../lib/workspace';

const TABS: readonly { readonly value: Mode; readonly label: string }[] = [
  { value: 'plan', label: 'Plan from scratch' },
  { value: 'item', label: 'I have an item' },
  { value: 'tablets', label: 'Tablets' },
];

/** The app's three jobs, in the header. With the guide open none is on, and picking one closes the guide. */
const ModeTabs: React.FC<{ className?: string }> = ({ className }) => {
  const [mode, setMode] = useMode();
  const guide = useIsGuide();
  return (
    <Segmented<Mode | 'guide'>
      label="What you want to do"
      value={guide ? 'guide' : mode}
      options={TABS}
      onChange={(m) => { if (m === 'guide') return; if (guide) closeGuide(); setMode(m); }}
      {...(className ? { className } : {})}
    />
  );
};

export default ModeTabs;
