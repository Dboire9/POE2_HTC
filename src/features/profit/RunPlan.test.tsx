import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { RunPlanView } from './RunPlan';
import { planRuns } from '../../lib/profit';

afterEach(cleanup);

describe('RunPlanView', () => {
  it('calls a loss a loss, however often a run comes out ahead', () => {
    // 93 crafts in 100 cost 1 and the rest 100, sold for 5: ahead 93% of the time, and -3 a craft.
    const pct = Array.from({ length: 101 }, (_, p) => (p < 93 ? 1 : 100));
    const { container } = render(<RunPlanView plan={planRuns(pct, 8, 5)} perCraft={-3} fmt={(e) => `${e} ex`} />);
    expect(container.textContent).toContain('No number of crafts turns this into a profit: each loses about 3 ex on average.');
    expect(container.textContent).not.toContain('best');
  });
});
