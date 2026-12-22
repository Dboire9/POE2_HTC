import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import LevelInput from './LevelInput';

const Held = () => {
  const [level, setLevel] = useState(82);
  return <><LevelInput level={level} onLevel={setLevel} /><output>{level}</output></>;
};
const box = () => screen.getByRole('spinbutton', { name: 'Item level' });

describe('LevelInput', () => {
  it('can be emptied and retyped, one key at a time', async () => {
    const user = userEvent.setup();
    render(<Held />);
    await user.click(box());
    await user.keyboard('{End}{Backspace}{Backspace}');
    expect(box()).toHaveValue(null);
    await user.keyboard('75');
    expect(box()).toHaveValue(75);
    expect(screen.getByRole('status')).toHaveTextContent(/^75$/);
  });

  it('puts the level in use back when it is left on one that does not read', async () => {
    const user = userEvent.setup();
    render(<Held />);
    await user.clear(box());
    await user.type(box(), '140');
    await user.tab();
    expect(box()).toHaveValue(14); // "14" was the last level that read
    await user.clear(box());
    await user.tab();
    expect(box()).toHaveValue(14);
  });
});
