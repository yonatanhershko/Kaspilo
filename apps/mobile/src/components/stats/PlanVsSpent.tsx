import { budgetRemaining, type Category, type CategoryTotal, percentOf } from '@kaspilo/shared';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { Donut } from '@/components/Donut';
import { AppText } from '@/components/ui/AppText';
import { BudgetBar } from '@/components/ui/BudgetBar';
import { Button } from '@/components/ui/Button';
import { useCategoryName, useMoney } from '@/data/hooks';
import { useRowAlign } from '@/i18n';
import { useTheme } from '@/theme/ThemeProvider';

/**
 * Stats → "Planned vs spent" (docs/spec.md "Screens", owner 2026-12-03). Monthly only.
 * Planned = the sum of the category budgets (not the overall budget); spent = all expenses
 * of the month, the same number as the Expenses tab. Budgets keep no history, so an older
 * month is measured against today's budgets.
 */
export function PlanVsSpent({ categories, totals }: { categories: Category[]; totals: CategoryTotal[] }) {
  const { t } = useTranslation();
  const money = useMoney();
  const nameOf = useCategoryName();
  const align = useRowAlign();
  const { colors } = useTheme();

  const spentBy = new Map(totals.filter((x) => x.type === 'expense').map((x) => [x.category_id, x.total]));
  const spent = [...spentBy.values()].reduce((a, b) => a + b, 0);
  const budgeted = categories.filter((c) => c.type === 'expense' && !c.archived && c.monthly_budget !== null);
  const plan = budgeted.reduce((a, c) => a + (c.monthly_budget ?? 0), 0);
  const unbudgeted = categories
    .filter((c) => c.type === 'expense' && !budgeted.includes(c) && (spentBy.get(c.id) ?? 0) > 0)
    .sort((a, b) => (spentBy.get(b.id) ?? 0) - (spentBy.get(a.id) ?? 0));

  if (budgeted.length === 0) {
    return (
      <View className="items-center gap-4 py-10">
        <AppText tone="muted" className="text-center text-[15px]">
          {t('stats.planEmpty')}
        </AppText>
        <Button variant="line" size="small" label={t('stats.planEmptyButton')} onPress={() => router.push('/categories')} />
      </View>
    );
  }

  const left = budgetRemaining(plan, spent);
  const over = left < 0;
  const percent = percentOf(spent, plan);
  const slices = over
    ? [{ key: 'over', value: 1, color: colors.dangerBar }]
    : [
        { key: 'spent', value: spent, color: colors.accent },
        { key: 'left', value: left, color: colors.secondary },
      ].filter((s) => s.value > 0);

  return (
    <>
      <View className="items-center">
        <Donut introKey="stats.plan" slices={slices}>
          <AppText weight="bold" tone={over ? 'danger' : 'text'} className="text-[24px]">
            {money.format(over ? -left : spent)}
          </AppText>
          <AppText tone="muted" className="text-[13px]">
            {over ? t('stats.planOver') : t('stats.planOf', { plan: money.format(plan) })}
          </AppText>
        </Donut>
      </View>
      <AppText className="mt-3 text-center text-[15px]">
        {t('stats.planSummary', { spent: money.format(spent), plan: money.format(plan), percent: percent.toFixed(1) })}
      </AppText>

      <View className="mt-4 rounded-xl border border-border bg-surface px-4 py-1">
        {budgeted.map((category, index) => {
          const used = spentBy.get(category.id) ?? 0;
          const budget = category.monthly_budget ?? 0;
          const isOver = used > budget;
          return (
            <View
              key={category.id}
              accessible
              accessibilityLabel={`${nameOf(category)}, ${money.format(used)} / ${money.format(budget)}`}
              className={`gap-2 py-3 ${index > 0 ? 'border-t border-border' : ''}`}>
              <View className={`items-center gap-3 ${align.row}`}>
                <AppText className="flex-1 text-[15px]" numberOfLines={1}>
                  {nameOf(category)}
                </AppText>
                <AppText tone={isOver ? 'danger' : 'text'} weight={isOver ? 'bold' : 'medium'} className="text-[14px]">
                  {`${money.format(used)} / ${money.format(budget)}`}
                </AppText>
              </View>
              <BudgetBar spent={used} budget={budget} introKey={`stats.plan.${category.id}`} />
            </View>
          );
        })}
      </View>

      {unbudgeted.length > 0 && (
        <>
          <AppText weight="medium" className="mb-2 mt-5 text-[16px]">
            {t('stats.noBudget')}
          </AppText>
          <View className="rounded-xl border border-border bg-surface px-4 py-1">
            {unbudgeted.map((category, index) => (
              <View
                key={category.id}
                className={`min-h-[48px] items-center gap-3 ${align.row} ${index > 0 ? 'border-t border-border' : ''}`}>
                <AppText className="flex-1 text-[15px]" numberOfLines={1}>
                  {nameOf(category)}
                </AppText>
                <AppText weight="medium" className="text-[15px]">
                  {money.format(spentBy.get(category.id) ?? 0)}
                </AppText>
              </View>
            ))}
          </View>
        </>
      )}
    </>
  );
}
