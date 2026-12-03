import type { Card } from '@kaspilo/shared';
import { useTranslation } from 'react-i18next';
import { ScrollView, View } from 'react-native';

import { AppText } from '@/components/ui/AppText';
import { PressScale } from '@/components/ui/PressScale';

/**
 * Which credit card paid (docs/spec.md "Credit cards"). Optional: tapping the chosen card
 * again clears it. Archived cards are not offered, except the one a transaction already has.
 */
export function CardPicker({
  cards,
  selectedId,
  onSelect,
}: {
  cards: Card[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
}) {
  const { t } = useTranslation();
  const shown = cards.filter((c) => !c.archived || c.id === selectedId);
  if (shown.length === 0) return null;
  return (
    <View>
      <AppText tone="muted" className="mb-1 text-[13px]">
        {t('cards.pick')}
      </AppText>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerClassName="gap-2">
        {shown.map((card) => {
          const selected = card.id === selectedId;
          return (
            <PressScale
              key={card.id}
              accessibilityRole="button"
              accessibilityLabel={card.name}
              accessibilityState={{ selected }}
              onPress={() => onSelect(selected ? null : card.id)}
              className={`min-h-[44px] flex-row items-center gap-2 rounded-full border px-4 ${
                selected ? 'border-primary bg-leaf-light' : 'border-border bg-surface'
              }`}>
              <View style={{ width: 14, height: 10, borderRadius: 2, backgroundColor: card.color }} />
              <AppText weight={selected ? 'medium' : 'regular'} className="text-[14px]" numberOfLines={1}>
                {card.name}
              </AppText>
            </PressScale>
          );
        })}
      </ScrollView>
    </View>
  );
}
