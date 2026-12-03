import { type Card, type CardTotal, percentOf } from '@kaspilo/shared';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { Donut } from '@/components/Donut';
import { AppText } from '@/components/ui/AppText';
import { EmptyState } from '@/components/ui/States';
import { useMoney } from '@/data/hooks';
import { useRowAlign } from '@/i18n';
import { useTheme } from '@/theme/ThemeProvider';

/**
 * Stats → Cards (docs/spec.md "Credit cards"): expenses only, per card, in the period.
 * Expenses with no card are one slice, "No card". Income is never here.
 */
export function CardStats({ cards, totals }: { cards: Card[]; totals: CardTotal[] }) {
  const { t } = useTranslation();
  const money = useMoney();
  const align = useRowAlign();
  const { colors } = useTheme();
  const byId = new Map(cards.map((c) => [c.id, c]));

  const rows = totals
    .filter((x) => x.total > 0)
    .map((x) => {
      const card = x.card_id ? byId.get(x.card_id) : undefined;
      return {
        key: x.card_id ?? 'none',
        name: card?.name ?? t('cards.none'),
        color: card?.color ?? colors.border,
        total: x.total,
      };
    })
    .sort((a, b) => b.total - a.total);
  const total = rows.reduce((a, r) => a + r.total, 0);

  return (
    <>
      <View className="items-center">
        <Donut introKey="stats.cards" slices={rows.map((r) => ({ key: r.key, value: r.total, color: r.color }))}>
          <AppText weight="bold" className="text-[24px]">
            {money.format(total)}
          </AppText>
          <AppText tone="muted" className="text-[13px]">
            {t('stats.totalExpenses')}
          </AppText>
        </Donut>
      </View>
      {rows.length === 0 ? (
        <EmptyState text={t('cards.statsEmpty')} />
      ) : (
        <View className="mt-4 rounded-xl border border-border bg-surface px-4 py-1">
          {rows.map((row, index) => {
            const share = percentOf(row.total, total);
            return (
              <View
                key={row.key}
                accessible
                accessibilityLabel={`${row.name}, ${share}%, ${money.format(row.total)}`}
                className={`min-h-[48px] items-center gap-3 ${align.row} ${index > 0 ? 'border-t border-border' : ''}`}>
                <View style={{ width: 14, height: 10, borderRadius: 2, backgroundColor: row.color }} />
                <AppText className="flex-1 text-[15px]" numberOfLines={1}>
                  {row.name}
                </AppText>
                <AppText tone="muted" className="text-[14px]">
                  {share.toFixed(1)}%
                </AppText>
                <AppText weight="medium" className="min-w-[76px] text-end text-[15px]">
                  {money.format(row.total)}
                </AppText>
              </View>
            );
          })}
        </View>
      )}
    </>
  );
}
