import { type Card, type CardTotal, distinctColors, percentOf } from '@kaspilo/shared';
import { neutralChartColor } from '@kaspilo/tokens';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { Donut } from '@/components/Donut';
import { AppText } from '@/components/ui/AppText';
import { PressScale } from '@/components/ui/PressScale';
import { EmptyState } from '@/components/ui/States';
import { useMoney } from '@/data/hooks';
import { useRowAlign } from '@/i18n';

/**
 * Stats → Cards (docs/spec.md "Credit cards"): expenses only, per card, in the period.
 * Expenses with no card are one slice, "No card". Income is never here.
 */
export function CardStats({ cards, totals }: { cards: Card[]; totals: CardTotal[] }) {
  const { t } = useTranslation();
  const money = useMoney();
  const align = useRowAlign();
  const byId = new Map(cards.map((c) => [c.id, c]));

  const [picked, setPicked] = useState<string | null>(null);

  const sorted = totals
    .filter((x) => x.total > 0)
    .map((x) => {
      const card = x.card_id ? byId.get(x.card_id) : undefined;
      return {
        key: x.card_id ?? 'none',
        name: card?.name ?? t('cards.none'),
        color: card?.color ?? neutralChartColor,
        total: x.total,
      };
    })
    .sort((a, b) => b.total - a.total);
  const shades = distinctColors(sorted.map((r) => r.color));
  const rows = sorted.map((r, i) => ({ ...r, color: shades[i] }));
  const selected = rows.find((r) => r.key === picked);
  const total = rows.reduce((a, r) => a + r.total, 0);

  return (
    <>
      <View className="items-center">
        <Donut
          introKey="stats.cards"
          selectedKey={selected?.key}
          slices={rows.map((r) => ({ key: r.key, value: r.total, color: r.color }))}>
          <AppText weight="bold" className="text-[24px]">
            {money.format(selected ? selected.total : total)}
          </AppText>
          <AppText tone="muted" className="max-w-[130px] text-center text-[13px]" numberOfLines={1}>
            {selected ? selected.name : t('stats.totalExpenses')}
          </AppText>
        </Donut>
      </View>
      {rows.length === 0 ? (
        <EmptyState text={t('cards.statsEmpty')} />
      ) : (
        <View className="mt-4 overflow-hidden rounded-xl border border-border bg-surface">
          {rows.map((row, index) => {
            const share = percentOf(row.total, total);
            const isSelected = selected?.key === row.key;
            return (
              <View key={row.key}>
                {index > 0 && <View className="mx-4 h-px bg-border" />}
                <PressScale
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected }}
                  accessibilityLabel={`${row.name}, ${share}%, ${money.format(row.total)}`}
                  onPress={() => setPicked(isSelected ? null : row.key)}
                  className={`min-h-[52px] items-center gap-3 px-4 ${align.row} ${isSelected ? 'bg-leaf-light' : ''}`}>
                  <View style={{ width: 14, height: 10, borderRadius: 2, backgroundColor: row.color }} />
                  {/* A card named only with digits still sits beside its color in Hebrew. */}
                  <AppText className="flex-1 text-[15px]" style={align.text} numberOfLines={1}>
                    {row.name}
                  </AppText>
                  <AppText tone="muted" className="text-[14px]">
                    {share.toFixed(1)}%
                  </AppText>
                  <AppText weight="medium" className="min-w-[76px] text-end text-[15px]">
                    {money.format(row.total)}
                  </AppText>
                </PressScale>
              </View>
            );
          })}
        </View>
      )}
    </>
  );
}
