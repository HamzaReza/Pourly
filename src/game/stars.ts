import type { StarCount } from '@/state/progressModel';

/**
 * Stars for finishing in `moves` pours: 3 if `moves ≤ ceil(par × 1.15)`, 2 if
 * `moves ≤ ceil(par × 1.3)`, else 1. Thresholds use integer math (`ceil(par × 23 / 20)`), so no float
 * rounding can move a boundary. `moves` counts every pour, plus one per undo and one per hint.
 */
export const computeStars = (moves: number, par: number): StarCount => {
  const threeStarMax = Math.ceil((par * 23) / 20);
  const twoStarMax = Math.ceil((par * 13) / 10);
  if (moves <= threeStarMax) return 3;
  if (moves <= twoStarMax) return 2;
  return 1;
};
