import { type Card, CARD_LIMIT } from '@kaspilo/shared';
import { categoryPalette } from '@kaspilo/tokens';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { ScreenHeader } from '@/components/ScreenHeader';
import { AppText } from '@/components/ui/AppText';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { Icon } from '@/components/ui/Icon';
import { PressScale } from '@/components/ui/PressScale';
import { Screen } from '@/components/ui/Screen';
import { ErrorState, Loading } from '@/components/ui/States';
import { Switch } from '@/components/ui/Switch';
import { TextField } from '@/components/ui/TextField';
import { useWalletName } from '@/data/hooks';
import { useCards, useRemoveCard, useSaveCard, useUpdateWallet } from '@/data/queries';
import { useWallet } from '@/data/walletContext';
import { useRowAlign } from '@/i18n';
import { saveErrorKey } from '@/lib/network';

type Draft = { id?: string; name: string; color: string };

/**
 * More → Credit cards (docs/spec.md "Credit cards"): the wallet's switch, then its cards.
 * A card is a name and a color only, never card numbers.
 */
export default function CardsScreen() {
  const { t } = useTranslation();
  const align = useRowAlign();
  const { wallet } = useWallet();
  const walletName = useWalletName()(wallet);
  const updateWallet = useUpdateWallet();
  const enabled = wallet.cards_enabled;
  const cards = useCards();
  const save = useSaveCard();
  const remove = useRemoveCard();

  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<Card | null>(null);
  const [switchError, setSwitchError] = useState(false);

  const list = (cards.data ?? []).filter((c) => !c.archived);
  const full = list.length >= CARD_LIMIT;

  const toggle = async (next: boolean) => {
    setSwitchError(false);
    try {
      await updateWallet.mutateAsync({ id: wallet.id, cards_enabled: next });
    } catch {
      setSwitchError(true);
    }
  };

  const openNew = () => {
    setError(null);
    setDraft({ name: '', color: categoryPalette[list.length % categoryPalette.length] });
  };

  const submit = async () => {
    if (!draft) return;
    const name = draft.name.trim();
    if (name.length === 0) return setError(t('cards.nameRequired'));
    try {
      await save.mutateAsync({
        id: draft.id,
        name,
        color: draft.color,
        ...(draft.id ? {} : { sort_order: (list[list.length - 1]?.sort_order ?? 0) + 1 }),
      });
      setDraft(null);
    } catch (e) {
      setError(t(saveErrorKey(e)));
    }
  };

  const move = async (index: number, direction: -1 | 1) => {
    const a = list[index];
    const b = list[index + direction];
    if (!a || !b) return;
    await Promise.all([
      save.mutateAsync({ id: a.id, sort_order: index + direction + 1 }),
      save.mutateAsync({ id: b.id, sort_order: index + 1 }),
    ]).catch(() => undefined);
  };

  return (
    <Screen leaves="low" scroll className="px-5 pb-8 pt-2">
      <ScreenHeader title={t('cards.title')} />

      <View className={`min-h-[64px] items-center gap-3 rounded-xl border border-border bg-surface px-4 ${align.row}`}>
        <Icon name="credit-card-outline" tone="primary" set="classic" />
        <View className="flex-1 py-2">
          <AppText className="text-[16px]">{t('cards.switch')}</AppText>
          <AppText tone="muted" className="text-[13px]">
            {t('cards.switchHint', { name: walletName })}
          </AppText>
        </View>
        <Switch value={enabled} onValueChange={(next) => void toggle(next)} label={t('cards.switch')} />
      </View>
      {switchError && (
        <AppText tone="danger" className="mt-2 text-[14px]">
          {t('common.errorGeneric')}
        </AppText>
      )}

      {enabled && (
        <>
          <View className="mt-4 gap-2">
            {cards.isLoading ? (
              <Loading />
            ) : cards.isError ? (
              <ErrorState onRetry={() => void cards.refetch()} />
            ) : list.length === 0 ? (
              <AppText tone="muted" className="py-6 text-center text-[15px]">
                {t('cards.empty')}
              </AppText>
            ) : (
              list.map((card, index) => (
                <View
                  key={card.id}
                  className={`items-center rounded-lg border border-border bg-surface ${align.row} ${align.he ? 'pr-3' : 'pl-3'}`}>
                  <PressScale
                    accessibilityRole="button"
                    accessibilityLabel={`${card.name}. ${t('common.edit')}`}
                    onPress={() => {
                      setError(null);
                      setDraft({ id: card.id, name: card.name, color: card.color });
                    }}
                    className={`min-h-[56px] flex-1 items-center gap-3 py-2 ${align.row}`}>
                    <View style={{ width: 28, height: 20, borderRadius: 4, backgroundColor: card.color }} />
                    <AppText className="flex-1 text-[16px]" numberOfLines={1}>
                      {card.name}
                    </AppText>
                  </PressScale>
                  <PressScale
                    accessibilityRole="button"
                    accessibilityLabel={t('categories.moveUp', { name: card.name })}
                    disabled={index === 0}
                    onPress={() => void move(index, -1)}
                    className={`h-11 w-10 items-center justify-center ${index === 0 ? 'opacity-25' : ''}`}>
                    <Icon name="arrow-up" size={18} tone="muted" />
                  </PressScale>
                  <PressScale
                    accessibilityRole="button"
                    accessibilityLabel={t('categories.moveDown', { name: card.name })}
                    disabled={index === list.length - 1}
                    onPress={() => void move(index, 1)}
                    className={`h-11 w-10 items-center justify-center ${index === list.length - 1 ? 'opacity-25' : ''}`}>
                    <Icon name="arrow-down" size={18} tone="muted" />
                  </PressScale>
                  <PressScale
                    accessibilityRole="button"
                    accessibilityLabel={`${t('common.delete')}: ${card.name}`}
                    onPress={() => setRemoving(card)}
                    className="h-11 w-11 items-center justify-center">
                    <Icon name="trash-can-outline" size={20} tone="muted" />
                  </PressScale>
                </View>
              ))
            )}
          </View>

          {full ? (
            <AppText tone="muted" className="mt-4 text-center text-[14px]">
              {t('cards.limit', { count: CARD_LIMIT })}
            </AppText>
          ) : (
            <Button label={`${t('cards.add')} (${list.length}/${CARD_LIMIT})`} onPress={openNew} className="mt-4" />
          )}
        </>
      )}

      <Dialog
        visible={!!draft}
        title={draft?.id ? t('cards.edit') : t('cards.add')}
        onClose={() => setDraft(null)}
        actions={[
          { label: t('common.save'), onPress: submit, loading: save.isPending },
          { label: t('common.cancel'), variant: 'outline', onPress: () => setDraft(null) },
        ]}>
        {draft && (
          <View className="gap-3">
            <TextField
              label={t('cards.name')}
              value={draft.name}
              onChangeText={(name) => setDraft({ ...draft, name })}
              error={error}
              maxLength={30}
            />
            <View className="flex-row flex-wrap gap-2">
              {categoryPalette.map((item) => (
                <PressScale
                  key={item}
                  accessibilityRole="button"
                  accessibilityLabel={item}
                  accessibilityState={{ selected: item === draft.color }}
                  onPress={() => setDraft({ ...draft, color: item })}
                  className={`h-11 w-11 items-center justify-center rounded-full border-2 ${
                    item === draft.color ? 'border-text' : 'border-transparent'
                  }`}>
                  <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: item }} />
                </PressScale>
              ))}
            </View>
            <AppText tone="muted" className="text-[13px]">
              {t('cards.privacy')}
            </AppText>
          </View>
        )}
      </Dialog>

      <Dialog
        visible={!!removing}
        title={t('categories.removeTitle', { name: removing?.name ?? '' })}
        onClose={() => setRemoving(null)}
        actions={[
          {
            label: t('common.delete'),
            variant: 'accent',
            loading: remove.isPending,
            onPress: async () => {
              if (removing) await remove.mutateAsync(removing.id).catch(() => undefined);
              setRemoving(null);
            },
          },
          { label: t('common.cancel'), variant: 'outline', onPress: () => setRemoving(null) },
        ]}>
        <AppText className="text-[15px]">{t('cards.removeBody')}</AppText>
      </Dialog>
    </Screen>
  );
}
