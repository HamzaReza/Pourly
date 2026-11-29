/**
 * +Tube rules (DECISIONS P12.3): a cap of 2 per level, inventory → VIP's free tube → coins →
 * Shop (no rewarded-ad tube), per-level scope (restart and parking keep it), restart keeps the
 * tubes, and the v2 resume snapshot.
 */
import { ECONOMY } from '@/config/economy';
import { dailyLevelId } from '@/game/daily';
import { extraTubesLeft } from '@/game/economy';
import type { Board, Level } from '@/game/types';
import { ads } from '@/services/ads';
import { track } from '@/services/analytics';
import { activatePowerUp, costOf, restartLevel } from '@/state/gameFlow';
import {
  createSession,
  decodeSession,
  encodeSession,
  migrateGamePersisted,
  reduceAddTube,
  reducePour,
  reduceRestart,
  type GameSession,
  type WireSession,
} from '@/state/gameModel';
import { useGameStore } from '@/state/gameStore';
import { createDefaultProgress, type ProgressState } from '@/state/progressModel';
import { useProgressStore } from '@/state/progressStore';

import { levelOf, revealBoard, stuckBoard } from '../test-utils/boards';

jest.mock('@/services/audio', () => ({
  pauseAll: jest.fn(),
  resumeAll: jest.fn(),
  play: jest.fn(),
}));
jest.mock('@/services/analytics', () => ({ track: jest.fn() }));
jest.mock('@/services/ads', () => ({
  ads: {
    showRewarded: jest.fn(),
    isRewardedReady: jest.fn(),
    showInterstitial: jest.fn(),
    preload: jest.fn(),
  },
}));

const NOW = new Date(2026, 10, 24, 12, 0, 0).getTime();
const T0 = 1_000_000;
const showRewarded = ads.showRewarded as jest.MockedFunction<typeof ads.showRewarded>;

/** Default progress with an empty +Tube inventory and no coins unless overridden. */
const setProgress = (overrides: Partial<ProgressState> = {}) =>
  useProgressStore.setState({
    ...createDefaultProgress(NOW),
    extraTubes: 0,
    coins: 0,
    ...overrides,
  });
const session = () => useGameStore.getState().session!;
const tubeCount = () => session().history.current.tubes.length;
const load = (n: number, value: Board = revealBoard()) =>
  useGameStore.getState().loadLevel(levelOf(n, value), 'level', NOW);
const dailyLevel = (date: string): Level => ({
  ...levelOf(1, revealBoard()),
  id: dailyLevelId(date),
});
const loadDaily = (date: string) =>
  useGameStore.getState().loadLevel(dailyLevel(date), 'daily', NOW);

const fresh = (value: Board = revealBoard()): GameSession =>
  createSession(levelOf(5, value), 'level', T0);
const played = (): GameSession =>
  reduceAddTube(reducePour(fresh(), { from: 0, to: 2 }, T0 + 1000)!.session)!;

beforeEach(() => {
  jest.clearAllMocks();
  useGameStore.setState({ session: null, parked: null, hint: null });
  setProgress();
});

describe('extraTubesLeft', () => {
  it('counts down from the cap, never below 0, and treats bad input as 0 added', () => {
    expect(extraTubesLeft(0)).toBe(ECONOMY.maxExtraTubesPerLevel);
    expect(extraTubesLeft(1)).toBe(1);
    expect(extraTubesLeft(2)).toBe(0);
    expect(extraTubesLeft(7)).toBe(0);
    expect(extraTubesLeft(-3)).toBe(2);
    expect(extraTubesLeft(Number.NaN)).toBe(2);
    expect(extraTubesLeft(1.9)).toBe(1);
  });
});

describe('session reducers', () => {
  it('a free (VIP) tube sets the free-tube flag; a paid one does not', () => {
    const free = reduceAddTube(fresh(), true)!;
    expect(free).toMatchObject({ extraTubesAdded: 1, adTubeUsed: true });
    expect(reduceAddTube(free)).toMatchObject({ extraTubesAdded: 2, adTubeUsed: true });
    expect(reduceAddTube(fresh(), false)).toMatchObject({ extraTubesAdded: 1, adTubeUsed: false });
  });

  it('restart after two tubes keeps both, live again, and the cap still holds', () => {
    let stuck = createSession(levelOf(5, stuckBoard()), 'level', T0);
    expect(stuck.status).toBe('stuck');
    stuck = reduceAddTube(reduceAddTube(stuck)!)!;
    const restarted = reduceRestart(stuck, T0 + 1000)!;
    expect(restarted.history.current.tubes).toEqual([...stuck.initialBoard.tubes, [], []]);
    expect(restarted.history.past).toEqual([]);
    expect(restarted).toMatchObject({ extraTubesAdded: 2, status: 'playing' });
    expect(reduceAddTube(restarted)).toBeNull();
  });
});

describe('resume snapshot v2', () => {
  const v1Of = (value: GameSession, used: boolean) => {
    const { extraTubesAdded: _count, adTubeUsed: _ad, ...rest } = encodeSession(value, T0)!;
    return { ...rest, extraTubeUsed: used };
  };

  it('migrates v1 for both slots: true → 1, false → 0, ad unused', () => {
    const daily = { ...v1Of(fresh(), false), mode: 'daily', levelId: 'daily-2026-11-24' };
    const out = migrateGamePersisted({ snapshot: v1Of(played(), true), parked: daily }, 1);
    expect(out.snapshot).toMatchObject({ extraTubesAdded: 1, adTubeUsed: false });
    expect(out.snapshot?.current).toHaveLength(5);
    expect(out.parked).toMatchObject({ extraTubesAdded: 0, adTubeUsed: false });
  });

  it('round-trips the count and the ad flag', () => {
    const session = reduceAddTube(played(), true)!;
    expect(decodeSession(encodeSession(session, T0 + 2000))).toMatchObject({
      extraTubesAdded: 2,
      adTubeUsed: true,
    });
  });

  it.each<[string, (value: WireSession) => unknown]>([
    ['a tube count that does not match', (v) => ({ ...v, extraTubesAdded: 2 })],
    ['a count above the cap', (v) => ({ ...v, extraTubesAdded: 3 })],
    ['a negative count', (v) => ({ ...v, extraTubesAdded: -1 })],
    ['a non-boolean ad flag', (v) => ({ ...v, adTubeUsed: 'yes' })],
    ['a missing ad flag', ({ adTubeUsed: _ad, ...v }) => v],
  ])('rejects %s', (_name, mutate) => {
    expect(decodeSession(mutate(encodeSession(played(), T0)!))).toBeNull();
  });
});

describe('payment order', () => {
  it('inventory, then coins, then the Shop only, then the cap; never an ad', () => {
    setProgress({ extraTubes: 1, coins: ECONOMY.extraTubeCost + 10 });
    load(4);
    const start = tubeCount();
    expect(activatePowerUp('extraTube')).toEqual({ kind: 'applied', source: 'inventory' });
    expect(costOf('extraTube')).toEqual({ kind: 'coins', cost: ECONOMY.extraTubeCost });
    expect(activatePowerUp('extraTube')).toEqual({ kind: 'applied', source: 'coins' });
    expect(useProgressStore.getState().coins).toBe(10);
    expect(track).toHaveBeenCalledWith('extra_tube_used', { level: 4, source: 'coins' });
    expect(session()).toMatchObject({ extraTubesAdded: 2, adTubeUsed: false });
    expect(tubeCount()).toBe(start + 2);
    expect(costOf('extraTube')).toEqual({ kind: 'unavailable' });
    expect(activatePowerUp('extraTube')).toEqual({ kind: 'unavailable' });
    expect(showRewarded).not.toHaveBeenCalled();
  });

  it('a non-VIP with no stock goes straight to coins (no ad)', () => {
    setProgress({ coins: ECONOMY.extraTubeCost });
    load(4);
    expect(costOf('extraTube')).toEqual({ kind: 'coins', cost: ECONOMY.extraTubeCost });
    expect(activatePowerUp('extraTube')).toEqual({ kind: 'applied', source: 'coins' });
    expect(useProgressStore.getState().coins).toBe(0);
    expect(showRewarded).not.toHaveBeenCalled();
  });

  it('without enough coins it offers the Shop only', () => {
    setProgress({ coins: ECONOMY.extraTubeCost - 1 });
    load(4);
    expect(activatePowerUp('extraTube')).toEqual({
      kind: 'needsShop',
      powerUp: 'extraTube',
      cost: ECONOMY.extraTubeCost,
    });
    expect(session()).toMatchObject({ extraTubesAdded: 0, adTubeUsed: false });
    expect(useProgressStore.getState().coins).toBe(ECONOMY.extraTubeCost - 1);
    expect(showRewarded).not.toHaveBeenCalled();
  });
});

describe('per-level scope', () => {
  it('count and VIP free-tube flag survive restart and parking for a daily; reset on the next level', () => {
    setProgress({ entitlements: { noAds: false, vip: true } });
    load(4);
    expect(activatePowerUp('extraTube')).toEqual({ kind: 'applied', source: 'vip' });
    expect(restartLevel(NOW)).toBe(true);
    expect(session()).toMatchObject({ extraTubesAdded: 1, adTubeUsed: true });
    loadDaily('2026-11-24');
    expect(session()).toMatchObject({ mode: 'daily', extraTubesAdded: 0, adTubeUsed: false });
    expect(useGameStore.getState().switchTo('level', NOW)).toBe(true);
    expect(session()).toMatchObject({ levelId: 'level-4', extraTubesAdded: 1, adTubeUsed: true });
    load(5);
    expect(session()).toMatchObject({ extraTubesAdded: 0, adTubeUsed: false });
  });

  it('a daily keeps its count until another date starts', () => {
    setProgress({ extraTubes: 5 });
    loadDaily('2026-11-24');
    activatePowerUp('extraTube');
    activatePowerUp('extraTube');
    expect(activatePowerUp('extraTube')).toEqual({ kind: 'unavailable' });
    expect(restartLevel(NOW)).toBe(true);
    expect(session().extraTubesAdded).toBe(2);
    loadDaily('2026-11-25');
    expect(session()).toMatchObject({ extraTubesAdded: 0, adTubeUsed: false });
  });
});
