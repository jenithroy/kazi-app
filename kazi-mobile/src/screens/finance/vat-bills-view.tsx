import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, { FadeInUp } from 'react-native-reanimated';

import { DualDate } from '@/components/ui/dual-date';
import { EmptyState } from '@/components/ui/empty-state';
import { Icon } from '@/components/ui/icon';
import { Money } from '@/components/ui/money';
import { useTheme } from '@/theme/theme-provider';
import { fontFamily, tabularNums } from '@/theme';
import type { PurchaseEntry } from '@/data/purchases/types';
import type { VatBill } from '@/data/finance/types';

import { AmountRange, BookChips, ChipScroll } from './book-filters';

export interface VatBillsViewProps {
  /** This region's filed bills. */
  bills: VatBill[];
  /** Purchases that say they have a VAT bill and have none filed (the website's "Needs a bill"). */
  needs: PurchaseEntry[];
  canEdit: boolean;
  focusExpenseId?: string | null;
  onOpen: (bill: VatBill) => void;
  onDelete: (bill: VatBill) => void;
  onUpload: () => void;
}

const ANY = '__any__';
const NONE = '__none__';
const VIEW_ITEMS = [
  { value: 'bills', label: 'Filed' },
  { value: 'needs', label: 'Needs a bill' },
] as const;

const has = (hay: unknown, q: string): boolean => String(hay ?? '').toLowerCase().includes(q);
const trimmed = (v: string | null | undefined): string => (v ?? '').trim();
const uniqueSorted = (values: string[]): string[] => [...new Set(values)].sort((a, b) => a.localeCompare(b));

/**
 * VAT bills, as the website has them: the bills that are filed, and the purchases that say they have a VAT bill and have none. Each list
 * has its own search and filters: uploaded by for the filed bills; bought from, category and amount for the purchases that need one.
 */
export function VatBillsView({ bills, needs, canEdit, focusExpenseId, onOpen, onDelete, onUpload }: VatBillsViewProps) {
  const theme = useTheme();
  const [view, setView] = useState<'bills' | 'needs'>('bills');
  const [query, setQuery] = useState('');
  const [uploader, setUploader] = useState(ANY);
  const [supplier, setSupplier] = useState(ANY);
  const [category, setCategory] = useState(ANY);
  const [min, setMin] = useState('');
  const [max, setMax] = useState('');

  const q = query.trim().toLowerCase();
  const lo = min.trim() === '' ? null : Number(min);
  const hi = max.trim() === '' ? null : Number(max);

  const uploaders = useMemo(() => uniqueSorted(bills.map((b) => trimmed(b.uploadedBy)).filter(Boolean)), [bills]);
  const someNoUploader = bills.some((b) => !trimmed(b.uploadedBy));
  const suppliers = useMemo(() => uniqueSorted(needs.map((p) => trimmed(p.expenseItem)).filter(Boolean)), [needs]);
  const categories = useMemo(() => uniqueSorted(needs.map((p) => trimmed(p.category)).filter(Boolean)), [needs]);
  const someNoSupplier = needs.some((p) => !trimmed(p.expenseItem));
  const someNoCategory = needs.some((p) => !trimmed(p.category));

  const shownBills = useMemo(
    () =>
      bills
        .filter((b) => {
          if (q && !has(b.expenseId, q) && !has(b.item, q) && !has(b.fileName, q) && !has(b.uploadedBy, q)) return false;
          if (uploader !== ANY && (uploader === NONE ? trimmed(b.uploadedBy) !== '' : trimmed(b.uploadedBy) !== uploader)) return false;
          return true;
        })
        .sort((a, b) => b.date.localeCompare(a.date)),
    [bills, q, uploader],
  );

  const shownNeeds = useMemo(
    () =>
      needs.filter((p) => {
        if (q && !has(p.expenseId, q) && !has(p.expenseItem, q) && !has(p.category, q)) return false;
        if (supplier !== ANY && (supplier === NONE ? trimmed(p.expenseItem) !== '' : trimmed(p.expenseItem) !== supplier)) return false;
        if (category !== ANY && (category === NONE ? trimmed(p.category) !== '' : trimmed(p.category) !== category)) return false;
        if (lo !== null && Number(p.amountNPR) < lo) return false;
        if (hi !== null && Number(p.amountNPR) > hi) return false;
        return true;
      }),
    [needs, q, supplier, category, lo, hi],
  );

  const viewItems = [
    { value: 'bills' as const, label: `Filed · ${bills.length}` },
    { value: 'needs' as const, label: `Needs a bill · ${needs.length}` },
  ];

  return (
    <View style={styles.wrap}>
      <View style={styles.headerRow}>
        <BookChips items={viewItems.map((i) => ({ value: i.value, label: i.label }))} value={view} onChange={setView} />
        {canEdit ? (
          <Pressable onPress={onUpload} style={[styles.uploadButton, { backgroundColor: theme.accent }]}>
            <Icon name="upload" size={14} color={theme.accentText} />
            <Text style={[styles.uploadLabel, { color: theme.accentText }]}>Upload</Text>
          </Pressable>
        ) : null}
      </View>

      <View style={[styles.search, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        <TextInput
          accessibilityLabel="Search the VAT bills"
          value={query}
          onChangeText={setQuery}
          placeholder={view === 'bills' ? 'Search bills' : 'Search purchases'}
          placeholderTextColor={theme.textSecondary}
          style={[styles.searchInput, { color: theme.textPrimary }]}
        />
      </View>

      {view === 'bills' ? (
        <View style={[styles.filters, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Label text="Uploaded by" />
          <ChipScroll
            items={[
              { value: ANY, label: 'Anyone' },
              ...(someNoUploader ? [{ value: NONE, label: 'Not recorded' }] : []),
              ...uploaders.map((name) => ({ value: name, label: name })),
            ]}
            value={uploader}
            onChange={setUploader}
          />
        </View>
      ) : (
        <View style={[styles.filters, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Label text="Bought from" />
          <ChipScroll
            items={[
              { value: ANY, label: 'Any supplier' },
              ...(someNoSupplier ? [{ value: NONE, label: 'Not recorded' }] : []),
              ...suppliers.map((name) => ({ value: name, label: name })),
            ]}
            value={supplier}
            onChange={setSupplier}
          />
          <Label text="Category" />
          <ChipScroll
            items={[
              { value: ANY, label: 'Any category' },
              ...(someNoCategory ? [{ value: NONE, label: 'No category' }] : []),
              ...categories.map((name) => ({ value: name, label: name })),
            ]}
            value={category}
            onChange={setCategory}
          />
          <AmountRange min={min} max={max} onMin={setMin} onMax={setMax} />
        </View>
      )}

      {view === 'bills' ? (
        bills.length === 0 ? (
          <EmptyState icon="file-text" title="No VAT bills yet" message="Attach a bill scan from an expense, or upload one here." />
        ) : shownBills.length === 0 ? (
          <Text style={[styles.none, { color: theme.textSecondary }]}>Nothing matches that.</Text>
        ) : (
          shownBills.map((b, i) => {
            const focused = b.expenseId === focusExpenseId;
            return (
              <Animated.View key={b.id} entering={FadeInUp.delay(Math.min(i, 6) * 25).duration(200)}>
                <Pressable
                  onPress={() => onOpen(b)}
                  onLongPress={canEdit ? () => onDelete(b) : undefined}
                  style={[
                    styles.row,
                    { backgroundColor: theme.surface, boxShadow: theme.shadows.card, borderColor: focused ? theme.accent : 'transparent', borderWidth: focused ? 1.5 : 0 },
                  ]}
                >
                  <View style={[styles.fileIcon, { backgroundColor: theme.draftWash }]}>
                    <Icon name={b.kind === 'pdf' ? 'file-text' : 'image'} size={16} color={theme.textSecondary} />
                  </View>
                  <View style={styles.textWrap}>
                    <Text style={[styles.item, { color: theme.textPrimary }]} numberOfLines={1}>
                      {b.item}
                    </Text>
                    <Text style={[styles.file, tabularNums, { color: theme.textSecondary }]} numberOfLines={1}>
                      {b.fileName} · {b.expenseId.toUpperCase()}
                    </Text>
                    <View style={styles.metaRow}>
                      <Text style={[styles.uploadedBy, tabularNums, { color: theme.textSecondary }]} numberOfLines={1}>
                        {b.uploadedBy}
                      </Text>
                      <DualDate iso={b.date} inline size={10} bsStyle="numeric" secondary={false} />
                    </View>
                  </View>
                  <Icon name="chevron-right" size={16} color={theme.textSecondary} />
                </Pressable>
              </Animated.View>
            );
          })
        )
      ) : needs.length === 0 ? (
        <EmptyState icon="file-text" title="Nothing needs a bill" message="Every purchase marked as having a VAT bill has one filed." />
      ) : shownNeeds.length === 0 ? (
        <Text style={[styles.none, { color: theme.textSecondary }]}>Nothing matches that.</Text>
      ) : (
        shownNeeds.map((p, i) => (
          <Animated.View key={p.id} entering={FadeInUp.delay(Math.min(i, 6) * 25).duration(200)}>
            <View style={[styles.row, { backgroundColor: theme.surface, boxShadow: theme.shadows.card }]}>
              <View style={[styles.fileIcon, { backgroundColor: theme.draftWash }]}>
                <Icon name="file-text" size={16} color={theme.textSecondary} />
              </View>
              <View style={styles.textWrap}>
                <Text style={[styles.item, { color: theme.textPrimary }]} numberOfLines={1}>
                  {trimmed(p.expenseItem) || '—'}
                </Text>
                <Text style={[styles.file, tabularNums, { color: theme.textSecondary }]} numberOfLines={1}>
                  {p.expenseId} · {trimmed(p.category) || 'No category'}
                </Text>
                <View style={styles.metaRow}>
                  <DualDate iso={p.date} inline size={10} bsStyle="numeric" secondary={false} />
                </View>
              </View>
              <Money npr={Number(p.amountNPR) || 0} size={13} align="right" />
            </View>
          </Animated.View>
        ))
      )}

      {canEdit && view === 'bills' && bills.length > 0 ? (
        <Text style={[styles.hint, { color: theme.textSecondary }]}>Long-press a bill to delete</Text>
      ) : null}
    </View>
  );
}

function Label({ text }: { text: string }) {
  const theme = useTheme();
  return <Text style={[styles.label, { color: theme.textSecondary }]}>{text}</Text>;
}

const styles = StyleSheet.create({
  wrap: { gap: 12 },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  uploadButton: { flexDirection: 'row', alignItems: 'center', gap: 7, height: 32, paddingHorizontal: 13, borderRadius: 999 },
  uploadLabel: { fontFamily: fontFamily.semibold, fontSize: 12.5 },
  search: { borderRadius: 14, borderWidth: 1, paddingHorizontal: 13, height: 42, justifyContent: 'center' },
  searchInput: { fontSize: 13.5, padding: 0 },
  filters: { borderRadius: 16, borderWidth: 1, padding: 13, gap: 8 },
  label: { fontFamily: fontFamily.medium, fontSize: 11.5, marginTop: 4 },
  none: { fontSize: 12.5, textAlign: 'center', paddingVertical: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 16, padding: 13 },
  fileIcon: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  textWrap: { flex: 1, gap: 3, minWidth: 0 },
  item: { fontSize: 14, fontWeight: '600' },
  file: { fontFamily: fontFamily.medium, fontSize: 11.5 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  uploadedBy: { fontFamily: fontFamily.medium, fontSize: 11.5, flexShrink: 1 },
  hint: { fontSize: 11, textAlign: 'center', paddingTop: 2 },
});
