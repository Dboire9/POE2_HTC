import React from 'react';

/**
 * Said in place of "Raise Search effort" where it was the browser's memory that ran out, not the time (`outOfRoom`,
 * src/lib/memoryRoom.ts): looking for longer stops at the same place.
 */
export const OutOfRoom: React.FC = () => (
  <>This craft needs more memory than the browser gives a page. With <strong>one modifier less</strong> it may settle.</>
);
