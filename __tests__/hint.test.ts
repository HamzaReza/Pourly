import { act, renderHook } from '@testing-library/react-native';

import { getLevel } from '@/game/generator';
import { canPour } from '@/game/rules';
import type { HintResult } from '@/game/solver';
import type { Board, Move, Tube } from '@/game/types';
import { findHintChunked, findHintResultChunked, useHintSearch } from '@/render/useHint';

const tube = (...colors: number[]): Tube => colors.map((color) => ({ color, hidden: false }));

const solvable: Board = { capacity: 4, tubes: [tube(0, 0, 0, 1), tube(1, 1, 1, 0), []] };
const won: Board = { capacity: 4, tubes: [tube(0, 0, 0, 0), tube(1, 1, 1, 1), []] };

describe('findHintChunked', () => {
  it('returns a legal first move on a solvable board', async () => {
    const move = await findHintChunked(solvable);
    expect(move).not.toBeNull();
    if (move !== null) expect(canPour(solvable, move.from, move.to)).toBe(true);
  });

  it('returns null on a won board', async () => {
    await expect(findHintChunked(won)).resolves.toBeNull();
  });

  it('returns null when cancelled', async () => {
    await expect(findHintChunked(solvable, { isCancelled: () => true })).resolves.toBeNull();
  });
});

describe('findHintResultChunked', () => {
  it('returns the move on a solvable board', async () => {
    const result = await findHintResultChunked(solvable);
    expect(result.kind).toBe('move');
  });

  it('calls a board with no way to finish dead', async () => {
    const stuck: Board = { capacity: 3, tubes: [tube(0, 1, 2), tube(1, 2, 0), tube(2, 0, 1)] };
    await expect(findHintResultChunked(stuck)).resolves.toEqual({ kind: 'dead' });
  });

  it('says nothing for a won board or a cancelled search', async () => {
    await expect(findHintResultChunked(won)).resolves.toEqual({ kind: 'none' });
    await expect(findHintResultChunked(solvable, { isCancelled: () => true })).resolves.toEqual({
      kind: 'none',
    });
  });
});

describe('useHintSearch', () => {
  it('resolves a hint for the current board', async () => {
    const { result } = await renderHook(() => useHintSearch(solvable));
    let found: HintResult = { kind: 'none' };
    await act(async () => {
      found = await result.current();
    });
    expect(found.kind).toBe('move');
  });

  it('cancels an older request when a newer one starts', async () => {
    const { result } = await renderHook(() => useHintSearch(solvable));
    let first: HintResult = { kind: 'dead' };
    let second: HintResult = { kind: 'none' };
    await act(async () => {
      const older = result.current();
      const newer = result.current();
      [first, second] = await Promise.all([older, newer]);
    });
    expect(first.kind).toBe('none');
    expect(second.kind).toBe('move');
  });

  it('cancels a running search when the board changes', async () => {
    // A clock that jumps 10 ms per read makes every slice one unit, so the search is still
    // running when the board changes.
    let clock = 0;
    const now = jest.spyOn(performance, 'now').mockImplementation(() => (clock += 10));
    const hard = getLevel(250).board;
    const { result, rerender } = await renderHook(
      ({ board }: { board: Board }) => useHintSearch(board),
      {
        initialProps: { board: hard },
      },
    );
    let pending: Promise<HintResult> = Promise.resolve({ kind: 'dead' });
    await act(() => {
      pending = result.current();
    });
    await rerender({ board: { ...hard } });
    const outcome = await pending;
    now.mockRestore();
    expect(outcome).toEqual({ kind: 'none' });
  });
});
