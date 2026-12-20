import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/editor-kit';
import { FIELD_MAX, validateAddress, type AddressDraft, type AddressField } from '@/data/requests/address';
import type { AddressPayload } from '@/data/requests/types';
import { fontFamily, radii } from '@/theme';
import { useTheme } from '@/theme/theme-provider';

import { BackRow, SectionLabel } from './request-parts';

export interface AddressFormProps {
  initial: AddressDraft;
  /** "Enter address" or "Save address". */
  submitLabel: string;
  busy: boolean;
  /** Their latest reply, shown for reference while typing. */
  reply: string;
  onSubmit: (address: AddressPayload) => void;
  onBack: () => void;
  onClose: () => void;
}

/**
 * Where to post the sample, typed in by a teammate: when the prospect's reply did not give a clear address, or on their behalf. Name,
 * street, town and country have to be filled in; the rest is optional. Nothing is sent until they press the button, and the problems
 * are named under the fields only once they have tried.
 */
export function AddressForm({ initial, submitLabel, busy, reply, onSubmit, onBack, onClose }: AddressFormProps) {
  const theme = useTheme();
  const [draft, setDraft] = useState<AddressDraft>(initial);
  const [tried, setTried] = useState(false);
  const check = validateAddress(draft);

  const set = (field: AddressField) => (value: string) => setDraft((d) => ({ ...d, [field]: value }));
  const error = (field: AddressField) =>
    tried && check.errors[field] ? (
      <Text accessibilityLiveRegion="polite" style={[styles.error, { color: theme.dangerWashText }]}>
        {check.errors[field]}
      </Text>
    ) : null;

  const submit = () => {
    if (busy) return;
    setTried(true);
    if (check.ok && check.value) onSubmit(check.value);
  };

  return (
    <View style={styles.form}>
      <BackRow label="Request" onPress={onBack} onClose={onClose} />
      <View style={styles.heading}>
        <Text accessibilityRole="header" style={[styles.title, { color: theme.textPrimary }]}>
          Delivery address
        </Text>
        <Text style={[styles.sub, { color: theme.textSecondary }]}>Where the sample is posted. Fields marked * are needed.</Text>
      </View>

      {reply ? (
        <View style={styles.reference}>
          <SectionLabel>Their reply</SectionLabel>
          <View style={[styles.quote, { backgroundColor: theme.draftWash, borderLeftColor: theme.borderStrong }]}>
            <Text selectable numberOfLines={8} style={[styles.quoteText, { color: theme.textPrimary }]}>
              {reply}
            </Text>
          </View>
        </View>
      ) : null}

      <View style={styles.fields}>
        <View style={styles.cell}>
          <Field label="Name *" value={draft.name} onChange={set('name')} autoCapitalize="words" maxLength={FIELD_MAX.name} />
          {error('name')}
        </View>
        <View style={styles.cell}>
          <Field label="Street *" value={draft.line1} onChange={set('line1')} autoCapitalize="words" maxLength={FIELD_MAX.line1} />
          {error('line1')}
        </View>
        <View style={styles.cell}>
          <Field label="Street line 2" value={draft.line2} onChange={set('line2')} autoCapitalize="words" maxLength={FIELD_MAX.line2} />
          {error('line2')}
        </View>
        <View style={styles.pair}>
          <View style={[styles.cell, styles.half]}>
            <Field label="Town *" value={draft.city} onChange={set('city')} autoCapitalize="words" maxLength={FIELD_MAX.city} />
            {error('city')}
          </View>
          <View style={[styles.cell, styles.half]}>
            <Field label="Region" value={draft.region} onChange={set('region')} autoCapitalize="words" maxLength={FIELD_MAX.region} />
            {error('region')}
          </View>
        </View>
        <View style={styles.pair}>
          <View style={[styles.cell, styles.half]}>
            <Field label="Postcode" value={draft.postalCode} onChange={set('postalCode')} autoCapitalize="characters" maxLength={FIELD_MAX.postalCode} />
            {error('postalCode')}
          </View>
          <View style={[styles.cell, styles.half]}>
            <Field label="Country *" value={draft.country} onChange={set('country')} autoCapitalize="words" maxLength={FIELD_MAX.country} />
            {error('country')}
          </View>
        </View>
        <View style={styles.cell}>
          <Field label="Phone for the courier" value={draft.phone} onChange={set('phone')} keyboardType="phone-pad" maxLength={FIELD_MAX.phone} />
          {error('phone')}
        </View>
      </View>

      <Button label={submitLabel} onPress={submit} loading={busy} fullWidth />
    </View>
  );
}

const styles = StyleSheet.create({
  form: { gap: 16 },
  heading: { gap: 3 },
  title: { fontFamily: fontFamily.semibold, fontSize: 17 },
  sub: { fontFamily: fontFamily.regular, fontSize: 12.5, lineHeight: 12.5 * 1.4 },
  reference: { gap: 8 },
  quote: { borderLeftWidth: 3, borderRadius: radii.sm, borderTopLeftRadius: 2, borderBottomLeftRadius: 2, paddingHorizontal: 12, paddingVertical: 10 },
  quoteText: { fontFamily: fontFamily.regular, fontSize: 13, lineHeight: 13 * 1.45 },
  fields: { gap: 12 },
  cell: { gap: 4 },
  pair: { flexDirection: 'row', gap: 10 },
  half: { flex: 1, minWidth: 0 },
  error: { fontFamily: fontFamily.medium, fontSize: 11.5, lineHeight: 11.5 * 1.35 },
});
