import { type Currency, formatMoney, type SavingsPreview, type SavingsTier } from '@kaspilo/shared';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import Animated, {
  Easing,
  FadeInDown,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
  ZoomIn,
} from 'react-native-reanimated';

import { AppText } from '@/components/ui/AppText';
import { Icon } from '@/components/ui/Icon';
import type { PenIconName } from '@/components/ui/penIcons';
import { useRowAlign } from '@/i18n';

/** The hand-drawn icon beside each tier's line: bag, mountains, plane, house, shield. */
const TIER_ICON: Record<SavingsTier, PenIconName> = {
  1: 'shopping',
  2: 'mountains',
  3: 'flight',
  4: 'home',
  5: 'shield',
};

/**
 * Onboarding budget step (docs/spec.md "Onboarding", screen 3): setting aside 10% a month, after
 * one month, half a year and a year, and what the year's sum is like. The line fills and the
 * points pop in one after the other; with "reduce motion" everything just shows.
 */
export function SavingsTimeline({ preview, currency }: { preview: SavingsPreview; currency: Currency }) {
  const { t } = useTranslation();
  const align = useRowAlign();
  const reduceMotion = useReducedMotion();
  const fill = useSharedValue(reduceMotion ? 1 : 0);
  useEffect(() => {
    fill.value = reduceMotion ? 1 : withTiming(1, { duration: 1300, easing: Easing.inOut(Easing.cubic) });
  }, [fill, reduceMotion]);
  const fillStyle = useAnimatedStyle(() => ({ width: `${fill.value * 100}%` }));

  const points = [
    { key: 'month', value: preview.month },
    { key: 'halfYear', value: preview.halfYear },
    { key: 'year', value: preview.year },
  ] as const;
  const like = t(`onboarding.budget.savings.like${preview.tier}`);
  const spoken = [
    t('onboarding.budget.savings.title'),
    ...points.map((p) => `${t(`onboarding.budget.savings.${p.key}`)}: ${formatMoney(p.value, currency)}`),
    like,
  ].join('. ');

  return (
    <View accessible accessibilityLabel={spoken}>
      <AppText weight="medium" className="text-center text-[15px]">
        {t('onboarding.budget.savings.title')}
      </AppText>
      <View className="mt-3">
        {/* From the first point's middle to the last one's; fills from where reading starts. */}
        <View
          className={`absolute h-[3px] overflow-hidden rounded-full bg-border ${align.he ? 'items-end' : 'items-start'}`}
          style={{ top: 9, left: '16.7%', right: '16.7%' }}>
          <Animated.View className="h-[3px] bg-primary" style={fillStyle} />
        </View>
        <View className={align.row}>
          {points.map((point, index) => {
            const last = point.key === 'year';
            return (
              <Animated.View
                key={point.key}
                entering={ZoomIn.delay(index * 500).duration(350)}
                className="flex-1 items-center">
                <View className="h-[21px] items-center justify-center">
                  <View
                    className={`rounded-full ${last ? 'h-[21px] w-[21px] bg-accent' : 'h-[14px] w-[14px] bg-primary'}`}
                  />
                </View>
                <AppText tone="muted" className="mt-1 text-center text-[13px]">
                  {t(`onboarding.budget.savings.${point.key}`)}
                </AppText>
                <AppText
                  weight={last ? 'bold' : 'medium'}
                  className={`text-center ${last ? 'text-[19px]' : 'text-[15px]'}`}
                  numberOfLines={1}
                  adjustsFontSizeToFit>
                  {formatMoney(point.value, currency)}
                </AppText>
              </Animated.View>
            );
          })}
        </View>
      </View>
      <Animated.View
        entering={FadeInDown.delay(1300).duration(400)}
        className={`mt-2 items-center justify-center gap-2 ${align.row}`}>
        <Icon name={TIER_ICON[preview.tier]} set="pen" tone="primary" size={24} />
        <AppText tone="primary" weight="medium" className="shrink text-[15px]">
          {like}
        </AppText>
      </Animated.View>
    </View>
  );
}
