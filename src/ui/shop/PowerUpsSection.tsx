import Ionicons from '@expo/vector-icons/Ionicons';
import { memo } from 'react';
import { useTranslation } from 'react-i18next';

import { ECONOMY, type PowerUpBundleId } from '@/config/economy';
import { formatNumber } from '@/i18n/format';
import type { ThemeUi } from '@/render/themes';
import { useProgressStore } from '@/state/progressStore';
import { Button } from '@/ui/Button';
import { CoinGlyph } from '@/ui/CoinBadge';
import { ListSection } from '@/ui/List';

import { ProductRow } from './ProductRow';

/** Display order of the bundles, with the same icons as the in-level action bar. */
export const POWER_UP_BUNDLES: readonly {
  readonly id: PowerUpBundleId;
  readonly icon: 'bulb-outline' | 'add-circle-outline' | 'arrow-undo-outline';
}[] = [
  { id: 'hints', icon: 'bulb-outline' },
  { id: 'extraTubes', icon: 'add-circle-outline' },
  { id: 'undos', icon: 'arrow-undo-outline' },
];

export interface PowerUpsSectionProps {
  ui: ThemeUi;
  /** A bundle's price was tapped: the screen confirms (or explains the coins are short). */
  onSelect: (id: PowerUpBundleId) => void;
}

/** Shop "Power-ups": bundles of hints, +Tubes and undos bought with coins (P12.13). */
const PowerUpsSectionComponent = ({ ui, onSelect }: PowerUpsSectionProps) => {
  const { t } = useTranslation();
  const hints = useProgressStore((state) => state.hints);
  const extraTubes = useProgressStore((state) => state.extraTubes);
  const undos = useProgressStore((state) => state.undos);
  const owned: Record<PowerUpBundleId, number> = { hints, extraTubes, undos };

  return (
    <ListSection ui={ui} title={t('shop.sections.powerUps')}>
      {POWER_UP_BUNDLES.map(({ id, icon }) => {
        const { count, coins } = ECONOMY.powerUpBundles[id];
        const value = formatNumber(count);
        return (
          <ProductRow
            key={id}
            ui={ui}
            leading={<Ionicons name={icon} size={20} color={ui.accent} />}
            title={t(`shop.powerUps.titles.${id}`, { count, value })}
            subtitle={t('shop.powerUps.owned', { value: formatNumber(owned[id]) })}
            trailing={
              <Button
                size="sm"
                label={formatNumber(coins)}
                accessibilityLabel={t('shop.buyA11y', {
                  name: t(`shop.powerUps.names.${id}`, { count, value }),
                  price: t('shop.coinsAmount', { count: coins, value: formatNumber(coins) }),
                })}
                onPress={() => onSelect(id)}
                leading={<CoinGlyph />}
                ui={ui}
                testID={`buy-power-up-${id}`}
              />
            }
            testID={`shop-power-up-${id}`}
          />
        );
      })}
    </ListSection>
  );
};

export const PowerUpsSection = memo(PowerUpsSectionComponent);
