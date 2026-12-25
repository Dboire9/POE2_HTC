import { afterEach, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { TooManyChip } from './TooManyChip';

afterEach(cleanup);

it('speaks from the first modifier the solver refuses, and says how many to take out', () => {
  const { container, rerender } = render(<TooManyChip named={9} />);
  expect(container).toBeEmptyDOMElement();
  rerender(<TooManyChip named={11} />);
  expect(screen.getByText('11 modifiers: 9 at most for an average cost')).toBeInTheDocument();
  screen.getByRole('button', { name: 'About the most modifiers' }).click();
});
