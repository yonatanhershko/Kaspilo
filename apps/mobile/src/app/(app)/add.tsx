import {
  amountToInput,
  parseAmount,
  purchasePrefill,
  type RepeatFrequency,
  splitInstallments,
  todayISO,
} from '@kaspilo/shared';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Keyboard, KeyboardAvoidingView, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CardPicker } from '@/components/CardPicker';
import { CategoryGrid } from '@/components/CategoryGrid';
import { AmountField } from '@/components/ui/AmountField';
import { AppText } from '@/components/ui/AppText';
import { Shake } from '@/components/ui/Shake';
import { Button } from '@/components/ui/Button';
import { DatePicker } from '@/components/ui/DatePicker';
import { Icon } from '@/components/ui/Icon';
import { Loading } from '@/components/ui/States';
import { TextField } from '@/components/ui/TextField';
import { useDateFormat, useMoney, useWalletName } from '@/data/hooks';
import { useWallet } from '@/data/walletContext';
import { useAuth } from '@/auth/AuthProvider';
import { useRowAlign } from '@/i18n';
import { useKeyboardVisible } from '@/lib/keyboard';
import { OfflineError, saveErrorKey } from '@/lib/network';
import { loadLastCard, saveLastCard } from '@/lib/preferences';
import { noteTransactionSaved } from '@/lib/review';
import {
  type Repeat,
  useAddTransaction,
  useCards,
  useCategories,
  useSettings,
  useTransaction,
  useUpdateTransaction,
} from '@/data/queries';
import { PressScale } from '@/components/ui/PressScale';

type RepeatChoice = 'none' | RepeatFrequency | 'installments';
const repeatChoices: RepeatChoice[] = ['none', 'weekly', 'monthly', 'yearly', 'installments'];

/**
 * Add (or edit) one income or expense. Bottom sheet over the current screen.
 * Fast path: amount -> category -> save. Description, date and repeat are optional.
 */
/** Close the sheet. Opened by a direct link there is nothing to go back to. */
function closeSheet() {
  if (router.canGoBack()) router.back();
  else router.replace('/today');
}

export default function AddTransactionSheet() {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  // With the keyboard open it already covers the home-indicator area: only a small gap above the keys.
  const keyboardOpen = useKeyboardVisible();
  // `purchase=1` (+ amountMinor, currency, merchant): opened from a "purchase detected" notification.
  const params = useLocalSearchParams<{
    type?: string;
    id?: string;
    /** Opened from a category screen: that category is already chosen. */
    categoryId?: string;
    purchase?: string;
    amountMinor?: string;
    currency?: string;
    merchant?: string;
  }>();
  const settings = useSettings();
  const editing = useTransaction(params.id);
  const categories = useCategories();
  const add = useAddTransaction();
  const update = useUpdateTransaction();
  const money = useMoney();
  const { short } = useDateFormat();
  const align = useRowAlign();
  const { wallet } = useWallet();
  const userId = useAuth().session?.user.id;
  const walletName = useWalletName()(wallet);
  // Credit cards (docs/spec.md "Credit cards"): only when the wallet has them switched on.
  const cardsOn = wallet.cards_enabled;
  const cards = useCards(cardsOn);

  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [date, setDate] = useState(todayISO());
  const [categoryId, setCategoryId] = useState<string | null>(params.categoryId ?? null);
  const [cardId, setCardId] = useState<string | null>(null);
  const [repeat, setRepeat] = useState<RepeatChoice>('none');
  const [count, setCount] = useState('3');
  const [pickingDate, setPickingDate] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Counts failed saves, so the message shakes again even when the text is the same.
  const [failures, setFailures] = useState(0);
  const fail = (message: string) => {
    setError(message);
    setFailures((n) => n + 1);
  };
  const [loadedId, setLoadedId] = useState<string | null>(null);

  // Fill the form once when the transaction being edited arrives.
  const loaded = editing.data;
  if (loaded && loadedId !== loaded.id) {
    setLoadedId(loaded.id);
    setAmount(amountToInput(loaded.amount));
    setDescription(loaded.description);
    setDate(loaded.date);
    setCategoryId(loaded.category_id);
    setCardId(loaded.card_id ?? null);
  }

  // A new one starts with the card used last in this wallet on this phone (if still there).
  const cardList = cards.data;
  useEffect(() => {
    if (params.id || !cardsOn || !cardList) return;
    let live = true;
    void loadLastCard(wallet.id).then((last) => {
      if (live && last && cardList.some((c) => c.id === last && !c.archived)) setCardId((now) => now ?? last);
    });
    return () => {
      live = false;
    };
  }, [params.id, cardsOn, cardList, wallet.id]);

  // A tapped purchase notification (docs/spec.md "Purchase detected"): fill amount and merchant
  // once, after the user's currency is known (no conversion). Never a category.
  const [prefilled, setPrefilled] = useState(false);
  if (!params.id && params.purchase === '1' && !prefilled && settings.data) {
    setPrefilled(true);
    const fill = purchasePrefill(
      { amountMinor: params.amountMinor, currency: params.currency, merchant: params.merchant },
      settings.data.currency,
    );
    if (fill.amountMinor !== null) setAmount(amountToInput(fill.amountMinor));
    setDescription(fill.description);
  }

  const isEdit = !!params.id;
  const type = editing.data?.type ?? (params.type === 'income' ? 'income' : 'expense');
  const busy = add.isPending || update.isPending;

  const minor = parseAmount(amount);
  const installments = Number(count);
  const installmentsValid = Number.isInteger(installments) && installments >= 2 && installments <= 120;
  const preview =
    repeat === 'installments' && minor !== null && installmentsValid && minor >= installments
      ? splitInstallments(minor, installments)
      : null;

  const save = async () => {
    if (minor === null) return fail(t('add.errors.amount'));
    if (!categoryId) return fail(t('add.errors.category'));
    if (repeat === 'installments' && (!installmentsValid || minor < installments)) {
      return fail(t('add.errors.installments'));
    }
    setError(null);
    try {
      if (isEdit && params.id) {
        await update.mutateAsync({
          id: params.id,
          amount: minor,
          description,
          date,
          category_id: categoryId,
          // Cards switched off: the field is hidden, so leave the stored card as it is.
          ...(cardsOn ? { card_id: cardId } : {}),
        });
      } else {
        const repeatInput: Repeat =
          repeat === 'none'
            ? { kind: 'none' }
            : repeat === 'installments'
              ? { kind: 'installments', count: installments }
              : { kind: 'recurring', frequency: repeat };
        const outcome = await add.mutateAsync({
          type,
          amount: minor,
          description,
          date,
          category_id: categoryId,
          card_id: cardsOn ? cardId : null,
          repeat: repeatInput,
        });
        if (cardsOn) void saveLastCard(wallet.id, cardId);
        // Offline adds count once the server has them, not on the phone.
        if (userId && outcome === 'saved') void noteTransactionSaved(userId);
      }
      closeSheet();
    } catch (e) {
      // Offline only a plain income or expense can be added (docs/spec.md "Offline").
      fail(t(e instanceof OfflineError ? (isEdit ? 'offline.needsInternet' : 'offline.repeatNeedsInternet') : saveErrorKey(e)));
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
      <Pressable
        className="flex-1 justify-end bg-black/40"
        onPress={closeSheet}
        accessibilityLabel={t('common.close')}>
        <Pressable
          // A tap anywhere on the sheet outside a field closes the keyboard.
          onPress={(e) => {
            e.stopPropagation();
            Keyboard.dismiss();
          }}
          className="max-h-[92%] rounded-t-xl bg-background"
          style={{ paddingBottom: keyboardOpen ? 12 : insets.bottom + 12 }}
          accessibilityViewIsModal>
          <View className="flex-row items-center justify-between px-5 pb-2 pt-4">
            <View
              className={`h-10 w-10 items-center justify-center rounded-full ${
                type === 'expense' ? 'bg-accent' : 'bg-primary'
              }`}>
              <Icon
                name={type === 'expense' ? 'arrow-down' : 'arrow-up'}
                tone={type === 'expense' ? 'onAccent' : 'onPrimary'}
              />
            </View>
            <AppText weight="bold" className="text-[19px]" accessibilityRole="header">
              {t(isEdit ? `add.editTitle.${type}` : `add.title.${type}`)}
            </AppText>
            <PressScale
              accessibilityRole="button"
              accessibilityLabel={t('common.close')}
              className="h-11 w-11 items-center justify-center"
              onPress={closeSheet}>
              <Icon name="close" size={24} />
            </PressScale>
          </View>
          {/* Which wallet this goes into, so nothing lands in the wrong book. */}
          <View
            accessible
            accessibilityLabel={t('wallets.inWallet', { name: walletName })}
            className={`-mt-1 mb-1 items-center justify-center gap-1.5 px-5 ${align.row}`}>
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: wallet.color }} />
            <AppText tone="muted" className="shrink text-[13px]" numberOfLines={1}>
              {t('wallets.inWallet', { name: walletName })}
            </AppText>
          </View>

          {isEdit && editing.isLoading ? (
            <Loading />
          ) : (
            <>
            <ScrollView
              // Shrinks first, so the Save row below always stays on screen.
              style={{ flexGrow: 0, flexShrink: 1 }}
              contentContainerClassName="gap-4 px-5 pb-2"
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              showsVerticalScrollIndicator={false}>
              <AmountField value={amount} onChangeText={setAmount} label={t('add.amount')} autoFocus={!isEdit} />

              <View>
                <AppText tone="muted" className="mb-1 text-[13px]">
                  {t('add.category')}
                </AppText>
                {categories.isLoading ? (
                  <Loading />
                ) : (
                  <CategoryGrid
                    type={type}
                    categories={categories.data ?? []}
                    selectedId={categoryId}
                    onSelect={(id) => {
                      Keyboard.dismiss();
                      setCategoryId(id);
                    }}
                  />
                )}
              </View>

              {cardsOn && (
                <CardPicker
                  cards={cards.data ?? []}
                  selectedId={cardId}
                  onSelect={(id) => {
                    Keyboard.dismiss();
                    setCardId(id);
                  }}
                />
              )}

              <TextField
                label={t('add.description')}
                value={description}
                onChangeText={setDescription}
                maxLength={200}
                returnKeyType="done"
              />

              <View>
                <AppText tone="muted" className="mb-1 text-[13px]">
                  {t('add.date')}
                </AppText>
                <PressScale
                  accessibilityRole="button"
                  accessibilityLabel={`${t('add.date')}: ${short(date)}`}
                  onPress={() => {
                    Keyboard.dismiss();
                    setPickingDate(true);
                  }}
                  className="min-h-[52px] flex-row items-center gap-3 rounded-lg border border-border bg-surface px-4">
                  <Icon name="calendar" tone="primary" />
                  <AppText className="text-[16px]">{short(date)}</AppText>
                </PressScale>
              </View>

              {!isEdit && (
                <View>
                  <AppText tone="muted" className="mb-1 text-[13px]">
                    {t('add.repeat')}
                  </AppText>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2">
                    {repeatChoices.map((choice) => {
                      const selected = repeat === choice;
                      return (
                        <PressScale
                          key={choice}
                          accessibilityRole="button"
                          accessibilityState={{ selected }}
                          onPress={() => setRepeat(choice)}
                          className={`min-h-[44px] justify-center rounded-full border px-4 ${
                            selected ? 'border-primary bg-primary' : 'border-border bg-surface'
                          }`}>
                          <AppText tone={selected ? 'onPrimary' : 'text'} className="text-[14px]">
                            {t(`add.repeatOptions.${choice}`)}
                          </AppText>
                        </PressScale>
                      );
                    })}
                  </ScrollView>
                  {repeat === 'installments' && (
                    <View className="mt-3 gap-2">
                      <TextField
                        label={t('add.installmentsCount')}
                        value={count}
                        onChangeText={(text) => setCount(text.replace(/\D/g, '').slice(0, 3))}
                        keyboardType="number-pad"
                        inputMode="numeric"
                      />
                      {preview && (
                        <AppText tone="muted" className="text-[13px]">
                          {preview[0] === preview[preview.length - 1]
                            ? t('add.installmentsEven', {
                                count: preview.length,
                                each: money.format(preview[0]),
                              })
                            : t('add.installmentsUneven', {
                                count: preview.length,
                                first: money.format(preview[0]),
                                each: money.format(preview[1]),
                              })}
                        </AppText>
                      )}
                    </View>
                  )}
                  {(repeat === 'weekly' || repeat === 'monthly' || repeat === 'yearly') && (
                    <AppText tone="muted" className="mt-2 text-[13px]">
                      {t('add.recurringNote', { date: short(date) })}
                    </AppText>
                  )}
                </View>
              )}
            </ScrollView>
            {/* Save stays under the form, outside the scroll, so it sits right above an open keyboard. */}
            <View className="gap-2 px-5 pt-3">
              {error && (
                <Shake trigger={failures}>
                  <AppText tone="danger" className="text-[14px]" accessibilityLiveRegion="polite">
                    {error}
                  </AppText>
                </Shake>
              )}
              <Button label={t('common.save')} onPress={save} loading={busy} />
            </View>
            </>
          )}
        </Pressable>
      </Pressable>
      <DatePicker visible={pickingDate} value={date} onPick={setDate} onClose={() => setPickingDate(false)} />
    </KeyboardAvoidingView>
  );
}
