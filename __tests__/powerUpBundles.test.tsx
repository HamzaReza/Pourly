import { act, fireEvent, render, screen } from '@testing-library/react-native';

import ShopScreen from '../app/shop';
import { ECONOMY } from '@/config/economy';
import { initI18n } from '@/i18n';
import { track } from '@/services/analytics';
import { setIapProvider } from '@/services/iap';
import { buyPowerUpBundle } from '@/state/metaFlow';
import { createDefaultProgress, type ProgressState } from '@/state/progressModel';
import { applyBuyItems } from '@/state/progressReducers';
import { useProgressStore } from '@/state/progressStore';
import { currentToast, dismissToast } from '@/ui/toastQueue';
import { logger } from '@/utils/logger';

import { createFakeIap } from '../test-utils/fakeIap';

jest.mock('react-native-reanimated', () => jest.requireActual('../test-utils/reanimatedStub'));
jest.mock('expo-router', () => jest.requireActual('../test-utils/gameScreenMocks').routerModule());
jest.mock('react-native-safe-area-context', () =>
  jest.requireActual('../test-utils/gameScreenMocks').safeAreaModule(),
);
jest.mock('@/services/audio', () =>
  jest.requireActual('../test-utils/gameScreenMocks').audioModule(),
);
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
const LATER = NOW + 1000;
const trackMock = track as jest.Mock;

const base = (overrides: Partial<ProgressState> = {}): ProgressState => ({
  ...createDefaultProgress(NOW),
  lastSeenAt: NOW,
  hints: 2,
  extraTubes: 1,
  undos: 0,
  ...overrides,
});

const setProgress = (overrides: Partial<ProgressState> = {}) =>
  useProgressStore.setState(base(overrides));

const balances = () => {
  const { coins, hints, extraTubes, undos } = useProgressStore.getState();
  return { coins, hints, extraTubes, undos };
};

const renderShop = async () => {
  await render(<ShopScreen />);
  await act(async () => {
    await Promise.resolve();
  });
};

beforeAll(async () => {
  await initI18n('en');
});

beforeEach(() => {
  jest.useFakeTimers({ now: NOW });
  jest.clearAllMocks();
  jest.spyOn(logger, 'warn').mockImplementation(() => undefined);
  for (let toast = currentToast(); toast !== null; toast = currentToast()) dismissToast(toast.id);
  setProgress();
  setIapProvider(createFakeIap());
});

afterEach(() => {
  jest.useRealTimers();
});

describe('power-up bundle config', () => {
  it('holds the owner-approved bundles', () => {
    expect(ECONOMY.powerUpBundles).toEqual({
      hints: { count: 3, coins: 60 },
      extraTubes: { count: 3, coins: 100 },
      undos: { count: 3, coins: 25 },
    });
  });
});

describe('applyBuyItems', () => {
  it('spends the exact coins, adds the items and stamps updatedAt', () => {
    const next = applyBuyItems(base({ coins: 100 }), 'hints', 3, 60, LATER);
    expect(next).not.toBeNull();
    expect(next?.coins).toBe(40);
    expect(next?.hints).toBe(5);
    expect(next?.extraTubes).toBe(1);
    expect(next?.undos).toBe(0);
    expect(next?.updatedAt).toBe(LATER);
  });

  it('refuses when coins are short or the numbers are invalid', () => {
    const state = base({ coins: 59 });
    expect(applyBuyItems(state, 'hints', 3, 60, LATER)).toBeNull();
    expect(applyBuyItems(state, 'hints', 0, 10, LATER)).toBeNull();
    expect(applyBuyItems(state, 'hints', 1.5, 10, LATER)).toBeNull();
    expect(applyBuyItems(state, 'hints', 3, -1, LATER)).toBeNull();
  });
});

describe('progress store buyItems', () => {
  it('buys in one update and changes nothing when short', () => {
    setProgress({ coins: 120 });
    const updates: number[] = [];
    const unsubscribe = useProgressStore.subscribe((state) => updates.push(state.coins));
    expect(useProgressStore.getState().buyItems('extraTubes', 3, 100, LATER)).toBe(true);
    expect(updates).toEqual([20]);
    expect(balances()).toEqual({ coins: 20, hints: 2, extraTubes: 4, undos: 0 });
    expect(useProgressStore.getState().updatedAt).toBe(LATER);

    expect(useProgressStore.getState().buyItems('extraTubes', 3, 100, LATER + 1)).toBe(false);
    expect(updates).toEqual([20]);
    expect(balances()).toEqual({ coins: 20, hints: 2, extraTubes: 4, undos: 0 });
    unsubscribe();
  });
});

describe('buyPowerUpBundle', () => {
  it('buys a bundle and tracks power_up_bundle_bought', () => {
    setProgress({ coins: 30 });
    expect(buyPowerUpBundle('undos', LATER)).toEqual({ kind: 'bought', count: 3 });
    expect(balances()).toEqual({ coins: 5, hints: 2, extraTubes: 1, undos: 3 });
    expect(trackMock).toHaveBeenCalledWith('power_up_bundle_bought', {
      item: 'undos',
      count: 3,
      coins: 25,
    });
  });

  it('reports notEnoughCoins with the price and tracks nothing', () => {
    setProgress({ coins: 99 });
    expect(buyPowerUpBundle('extraTubes', LATER)).toEqual({ kind: 'notEnoughCoins', price: 100 });
    expect(balances()).toEqual({ coins: 99, hints: 2, extraTubes: 1, undos: 0 });
    expect(trackMock).not.toHaveBeenCalledWith('power_up_bundle_bought', expect.anything());
  });
});

describe('Shop power-ups', () => {
  it('lists every bundle with its coin price and the owned count', async () => {
    await renderShop();
    expect(screen.getByText('Power-ups')).toBeTruthy();
    expect(screen.getByText('3 Hints')).toBeTruthy();
    expect(screen.getByText('3 +Tubes')).toBeTruthy();
    expect(screen.getByText('3 Undos')).toBeTruthy();
    expect(screen.getByLabelText('Buy 3 hints for 60 coins')).toBeTruthy();
    expect(screen.getByLabelText('Buy 3 +Tubes for 100 coins')).toBeTruthy();
    expect(screen.getByLabelText('Buy 3 undos for 25 coins')).toBeTruthy();
    expect(screen.getByText('You have 2')).toBeTruthy();
    expect(screen.getByText('You have 1')).toBeTruthy();
    expect(screen.getByText('You have 0')).toBeTruthy();
  });

  it('stays visible for VIP and Remove Ads owners', async () => {
    setProgress({ entitlements: { noAds: true, vip: true } });
    await renderShop();
    expect(screen.getByTestId('shop-power-up-hints')).toBeTruthy();
    expect(screen.getByTestId('shop-power-up-extraTubes')).toBeTruthy();
    expect(screen.getByTestId('shop-power-up-undos')).toBeTruthy();
  });

  it('confirms, buys, toasts and updates the owned count', async () => {
    await renderShop();
    await fireEvent.press(screen.getByLabelText('Buy 3 hints for 60 coins'));
    expect(screen.getByText('Buy 3 hints for 60 coins?')).toBeTruthy();
    expect(balances().coins).toBe(100);
    await fireEvent.press(screen.getByTestId('power-up-confirm-button'));
    expect(balances()).toEqual({ coins: 40, hints: 5, extraTubes: 1, undos: 0 });
    expect(screen.queryByTestId('power-up-confirm')).toBeNull();
    expect(currentToast()?.key).toBe('reward.hints');
    expect(currentToast()?.params).toEqual({ count: 3 });
    expect(screen.getByText('You have 5')).toBeTruthy();
    expect(trackMock).toHaveBeenCalledWith('power_up_bundle_bought', {
      item: 'hints',
      count: 3,
      coins: 60,
    });
  });

  it('changes nothing on Cancel', async () => {
    await renderShop();
    await fireEvent.press(screen.getByLabelText('Buy 3 undos for 25 coins'));
    await fireEvent.press(screen.getByText('Cancel'));
    expect(screen.queryByTestId('power-up-confirm')).toBeNull();
    expect(balances()).toEqual({ coins: 100, hints: 2, extraTubes: 1, undos: 0 });
    expect(currentToast()).toBeNull();
  });

  it('opens Not enough coins when the bundle costs more than the balance', async () => {
    setProgress({ coins: 50 });
    await renderShop();
    await fireEvent.press(screen.getByLabelText('Buy 3 +Tubes for 100 coins'));
    expect(screen.queryByTestId('power-up-confirm')).toBeNull();
    expect(screen.getByTestId('not-enough-overlay')).toBeTruthy();
    expect(screen.getByText('A pack of 3 +Tubes costs 100 coins. You have 50.')).toBeTruthy();
    // Already in the Shop: no "Shop" button, Close dismisses.
    expect(screen.queryByText('Shop')).toBeNull();
    await fireEvent.press(screen.getByText('Close'));
    expect(screen.queryByTestId('not-enough-overlay')).toBeNull();
    expect(balances()).toEqual({ coins: 50, hints: 2, extraTubes: 1, undos: 0 });
  });
});
