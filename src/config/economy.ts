export const ECONOMY = {
  startCoins: 100,
  startHints: 3,
  startExtraTubes: 1,
  freeUndosPerLevel: 3,
  undoCost: 10,
  hintCoinCost: 25,
  extraTubeCost: 40,
  /** Extra tubes one level (or daily board) can get in total: inventory, ad and coins together. */
  maxExtraTubesPerLevel: 2,
  winBase: 10,
  winBonus2Star: 3,
  winBonus3Star: 6,
  hardLevelMultiplier: 2,
  dailyChallengeCoins: 40,
  streakBonusPerDay: 2,
  streakBonusCap: 20,
  dailyGiftCycle: [
    { coins: 20 },
    { hints: 1 },
    { coins: 30 },
    { undos: 2 },
    { coins: 50 },
    { hints: 2 },
    { coins: 150, hints: 3, extraTubes: 3 }, // day 7 chest
  ],
  vipMultiplier: 2,
  vipDailyCoins: 50,
  vipDailyHints: 2,
  freeCoinsAdReward: 50,
  freeCoinsAdCooldownSec: 300,
  freeCoinsAdDailyMax: 5,
  doubleCoinsOnWin: true,
  themePrices: { ember: 300, sunset: 400, forest: 500, candy: 700, neon: 1000 },
  /** Shop power-up bundles bought with coins (P12.13). */
  powerUpBundles: {
    hints: { count: 3, coins: 60 },
    extraTubes: { count: 3, coins: 100 },
    undos: { count: 3, coins: 25 },
  },
  /** Levels per chapter (P12.7). */
  chapterSize: 20,
  /** Best stars needed in chapter k (max 60) to open chapter k + 1. */
  chapterStarTarget: 40,
  /** Coin unlock price per missing star, clamped to `chapterUnlockMin`…`chapterUnlockMax`. */
  chapterUnlockCoinsPerStar: 10,
  chapterUnlockMin: 50,
  chapterUnlockMax: 300,
  /** VIP pays this much less for a chapter unlock (P12.8): price × 0.75, rounded. */
  vipChapterUnlockDiscount: 0.25,
} as const;

export type Economy = typeof ECONOMY;

/** A reward bundle. Every field is optional so gift entries can grant any mix. */
export interface RewardBundle {
  coins?: number;
  hints?: number;
  undos?: number;
  extraTubes?: number;
}

export type DailyGift = Economy['dailyGiftCycle'][number];

/** An inventory item sold in a Shop power-up bundle. */
export type PowerUpBundleId = keyof Economy['powerUpBundles'];

export type PurchasableThemeId = keyof Economy['themePrices'];

export const DAILY_GIFT_CYCLE_LENGTH: number = ECONOMY.dailyGiftCycle.length;
