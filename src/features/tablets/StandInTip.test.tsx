import { describe, it, expect, afterEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { StandInTip } from './StandInTip';

afterEach(cleanup);
const fmt = (ex: number): string => `${ex} ex`;

describe('StandInTip', () => {
  it('says each worth against a plain tablet, with a link only when there is one', () => {
    const { container } = render(<StandInTip
      standIns={[{ side: 'prefix', worth: 15 }, { side: 'suffix', worth: 0 }]} plainCost={10} fmt={fmt}
      urlFor={(f) => (f[0]!.id.includes('suffix_mods') ? 'https://example.test/x' : '')}
    />);
    expect(container.textContent).toMatch(/15 ex · more than a plain one/);
    expect(container.textContent).toMatch(/0 ex · less than a plain one/);
    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(container.textContent).not.toMatch(/NaN|Infinity|undefined/);
  });

  it('draws nothing against a free plain tablet or with nothing to say', () => {
    for (const [standIns, plainCost] of [[[{ side: 'prefix', worth: 1 }], 0], [[], 10]] as const) {
      const { container } = render(<StandInTip standIns={standIns} plainCost={plainCost} fmt={fmt} urlFor={() => ''} />);
      expect(container).toBeEmptyDOMElement();
      cleanup();
    }
  });
});
