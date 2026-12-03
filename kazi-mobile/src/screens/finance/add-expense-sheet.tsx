import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { askConfirm } from '@/components/ui/ask-confirm';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { DateField } from '@/components/ui/date-field';
import { Icon } from '@/components/ui/icon';
import { TextField } from '@/components/ui/text-field';
import { useTheme } from '@/theme/theme-provider';
import { fontFamily, radii, tabularNums } from '@/theme';
import { CATEGORIES, expenseCategory } from '@/data/finance/mock';
import { fmt } from '@/data/finance/utils';
import type { ExpenseCategoryId, ExpenseSource } from '@/data/finance/types';

export interface ExpenseDraft {
  amount: string;
  categoryId: ExpenseCategoryId;
  note: string;
  source: ExpenseSource;
  /** The bank a Bank payment went through (the website's `bankName`). */
  bankName: string;
  /** Paid or not: the website's Status. Only a paid expense counts as money out of cash or the bank. */
  paid: boolean;
  /** AD ISO date the expense is posted against. */
  date: string;
  /** A VAT bill scan is attached (mock: a boolean flag). */
  hasReceipt: boolean;
}

export interface AddExpenseSheetProps {
  visible: boolean;
  draft: ExpenseDraft;
  onClose: () => void;
  onChange: (patch: Partial<ExpenseDraft>) => void;
  onSave: () => void;
  /** The banks the books know: the built-in two, and any others named on a record. */
  banks: string[];
}

const SOURCES: ExpenseSource[] = ['Cash', 'Bank', 'Payable'];
/** The website calls the on-account choice "Credit"; the value stays 'Payable' in the app. */
const SOURCE_LABEL: Record<ExpenseSource, string> = { Cash: 'Cash', Bank: 'Bank', Payable: 'Credit' };

export function AddExpenseSheet({ visible, draft, onClose, onChange, onSave, banks }: AddExpenseSheetProps) {
  const theme = useTheme();
  const amountValue = parseInt(draft.amount.replace(/[^0-9]/g, ''), 10) || 0;
  const amountReady = amountValue > 0;
  const category = expenseCategory(draft.categoryId);

  return (
    <BottomSheet visible={visible} onClose={onClose} title="Add expense">
      <Text style={[styles.subtitle, { color: theme.textSecondary }]}>Posts to FY 2082/83 · Bhadra</Text>

      <DateField label="Date" value={draft.date} onChange={(iso) => onChange({ date: iso })} pickerTitle="Expense date" />

      <View style={styles.group}>
        <Text style={[styles.label, { color: theme.textSecondary }]}>Amount · NPR</Text>
        <View style={[styles.amountRow, { borderColor: amountReady ? theme.accent : theme.border, backgroundColor: theme.surface }]}>
          <Text style={[styles.rupeeSign, { color: theme.textSecondary }]}>रु</Text>
          <TextInput
            value={draft.amount}
            onChangeText={(v) => onChange({ amount: v })}
            placeholder="0"
            keyboardType="numeric"
            placeholderTextColor={theme.textSecondary}
            style={[styles.amountInput, { color: theme.textPrimary }]}
          />
        </View>
      </View>

      <View style={styles.group}>
        <Text style={[styles.label, { color: theme.textSecondary }]}>Category</Text>
        <View style={styles.categoryGrid}>
          {CATEGORIES.map((c) => {
            const on = draft.categoryId === c.id;
            return (
              <Pressable
                key={c.id}
                onPress={() => onChange({ categoryId: c.id })}
                style={[styles.categoryButton, { backgroundColor: on ? c.bg : theme.surface, borderColor: on ? c.fg : theme.border }]}
              >
                <Text style={[styles.categoryTag, { color: on ? c.fg : theme.textSecondary }]}>{c.tag}</Text>
                <Text style={[styles.categoryLabel, { color: on ? c.fg : theme.textPrimary }]}>{c.label}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <TextField label="Description" value={draft.note} onChangeText={(v) => onChange({ note: v })} placeholder="e.g. Generator diesel · 200 L" />

      <View style={styles.group}>
        <Text style={[styles.label, { color: theme.textSecondary }]}>Paid from</Text>
        <View style={styles.sourceRow}>
          {SOURCES.map((s) => {
            const on = draft.source === s;
            return (
              <Pressable
                key={s}
                onPress={() => onChange({ source: s })}
                style={[styles.sourceButton, { backgroundColor: on ? theme.selectedSurface : theme.surface, borderColor: on ? theme.selectedBorder : theme.border }]}
              >
                <Text style={[styles.sourceLabel, { color: on ? theme.selectedText : theme.textPrimary }]}>{SOURCE_LABEL[s]}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {draft.source === 'Bank' ? (
        <View style={styles.group}>
          <Text style={[styles.label, { color: theme.textSecondary }]}>Bank</Text>
          <View style={styles.sourceRow}>
            {[...banks, 'Other'].map((b) => {
              const isOther = b === 'Other';
              const on = isOther ? !banks.includes(draft.bankName) : draft.bankName === b;
              return (
                <Pressable
                  key={b}
                  onPress={() => onChange({ bankName: isOther ? '' : b })}
                  style={[styles.sourceButton, { backgroundColor: on ? theme.selectedSurface : theme.surface, borderColor: on ? theme.selectedBorder : theme.border }]}
                >
                  <Text style={[styles.sourceLabel, { color: on ? theme.selectedText : theme.textPrimary }]}>{b}</Text>
                </Pressable>
              );
            })}
          </View>
          {!banks.includes(draft.bankName) ? (
            <TextField label="Bank's name" value={draft.bankName} onChangeText={(v) => onChange({ bankName: v })} placeholder="Type the bank's name" />
          ) : null}
        </View>
      ) : null}

      <View style={styles.group}>
        <Text style={[styles.label, { color: theme.textSecondary }]}>Status</Text>
        <View style={styles.sourceRow}>
          {(['Not paid', 'Paid'] as const).map((label) => {
            const isPaid = label === 'Paid';
            const on = draft.paid === isPaid;
            return (
              <Pressable
                key={label}
                onPress={() => onChange({ paid: isPaid })}
                style={[styles.sourceButton, { backgroundColor: on ? theme.selectedSurface : theme.surface, borderColor: on ? theme.selectedBorder : theme.border }]}
              >
                <Text style={[styles.sourceLabel, { color: on ? theme.selectedText : theme.textPrimary }]}>{label}</Text>
              </Pressable>
            );
          })}
        </View>
        <Text style={{ fontSize: 11.5, color: theme.textSecondary }}>Only a paid expense counts as money out of cash or the bank in the ledger.</Text>
      </View>

      <Pressable
        onPress={() =>
          draft.hasReceipt
            ? askConfirm({ title: 'Remove the VAT bill?', body: 'You can attach it again.', confirmLabel: 'Remove' }, () => onChange({ hasReceipt: false }))
            : onChange({ hasReceipt: true })
        }
        style={[styles.receiptRow, { backgroundColor: draft.hasReceipt ? theme.accentWash : theme.surfaceRaised, borderColor: draft.hasReceipt ? theme.accent : theme.border }]}
      >
        <View style={[styles.receiptIcon, { backgroundColor: theme.accentWash }]}>
          <Icon name="upload" size={18} color={theme.accentWashText} />
        </View>
        <View style={styles.receiptTextWrap}>
          <Text style={[styles.receiptTitle, { color: theme.textPrimary }]}>{draft.hasReceipt ? 'VAT bill attached' : 'Attach the VAT bill'}</Text>
          <Text style={[styles.receiptHint, { color: theme.textSecondary }]}>
            {draft.hasReceipt ? 'bill-scan.jpg · tap to remove' : 'Tap to attach · required to claim input VAT'}
          </Text>
        </View>
      </Pressable>

      <View style={styles.footer}>
        <View style={styles.summaryRow}>
          <Text style={[styles.summaryText, { color: theme.textSecondary }]}>
            {category.label} · paid from {draft.source.toLowerCase()}
          </Text>
        </View>
        <Pressable
          onPress={onSave}
          disabled={!amountReady}
          style={[styles.saveButton, { backgroundColor: amountReady ? theme.accent : theme.draftWash }]}
        >
          <Text style={[styles.saveLabel, tabularNums, { color: amountReady ? theme.accentText : theme.draftWashText }]}>
            {amountReady ? `Post रु ${fmt(amountValue)}` : 'Enter an amount'}
          </Text>
        </Pressable>
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  subtitle: { fontFamily: fontFamily.medium, fontSize: 11.5, marginTop: -12 },
  group: { gap: 8 },
  label: { fontFamily: fontFamily.medium, fontSize: 11.5 },
  amountRow: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 64, paddingHorizontal: 16, borderRadius: radii.lg - 2, borderWidth: 1 },
  dateRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', height: 52, paddingHorizontal: 16, borderRadius: radii.lg - 2, borderWidth: 1 },
  rupeeSign: { fontFamily: fontFamily.mono, fontSize: 15 },
  amountInput: { flex: 1, fontSize: 28, fontWeight: '600', letterSpacing: -0.02 * 28, padding: 0 },
  categoryGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  // 15 categories, several of them long ("Software & Subscriptions") — the
  // pills size to their label and wrap rather than sitting on a 2-column grid.
  categoryButton: { height: 40, paddingHorizontal: 12, borderRadius: 13, borderWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 7 },
  categoryTag: { fontFamily: fontFamily.medium, fontSize: 11.5 },
  categoryLabel: { fontFamily: fontFamily.semibold, fontSize: 13.5 },
  sourceRow: { flexDirection: 'row', gap: 8 },
  sourceButton: { flex: 1, height: 48, borderRadius: 13, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  sourceLabel: { fontFamily: fontFamily.semibold, fontSize: 13.5 },
  receiptRow: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 16, borderWidth: 1.5, padding: 18 },
  receiptIcon: { width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  receiptTextWrap: { flex: 1, gap: 3, minWidth: 0 },
  receiptTitle: { fontSize: 14, fontWeight: '600' },
  receiptHint: { fontSize: 12, lineHeight: 12 * 1.45 },
  footer: { gap: 10 },
  summaryRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  summaryText: { fontSize: 13.5 },
  saveButton: { height: 54, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  saveLabel: { fontSize: 16, fontWeight: '600' },
});
