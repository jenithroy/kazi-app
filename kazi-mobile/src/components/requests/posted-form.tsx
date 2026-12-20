import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/editor-kit';
import { fontFamily } from '@/theme';
import { useTheme } from '@/theme/theme-provider';

import { BackRow, SwitchRow } from './request-parts';

/** The longest tracking note the form takes. */
const TRACKING_MAX = 300;

export interface PostedFormProps {
  /** Who the "on its way" email would go to: their name or their company. */
  who: string;
  busy: boolean;
  onSubmit: (value: { tracking: string; tellThem: boolean }) => void;
  onBack: () => void;
  onClose: () => void;
}

/**
 * The sample has gone in the post: an optional note for the courier and tracking number, and whether to email them that it is on its
 * way (on unless switched off).
 */
export function PostedForm({ who, busy, onSubmit, onBack, onClose }: PostedFormProps) {
  const theme = useTheme();
  const [tracking, setTracking] = useState('');
  const [tellThem, setTellThem] = useState(true);

  return (
    <View style={styles.form}>
      <BackRow label="Request" onPress={onBack} onClose={onClose} />
      <View style={styles.heading}>
        <Text accessibilityRole="header" style={[styles.title, { color: theme.textPrimary }]}>
          Mark as posted
        </Text>
        <Text style={[styles.sub, { color: theme.textSecondary }]}>The sample has been handed to the courier or the post office.</Text>
      </View>

      <Field
        label="Tracking note"
        value={tracking}
        onChange={setTracking}
        placeholder="Courier and tracking number, if there is one"
        multiline
        lines={3}
        maxLength={TRACKING_MAX}
      />

      <SwitchRow
        label="Email them that it's on the way"
        hint={`Sends ${who} a short note, with the tracking note if you added one.`}
        value={tellThem}
        onToggle={() => setTellThem((v) => !v)}
        disabled={busy}
      />

      <Button label="Mark as posted" onPress={() => !busy && onSubmit({ tracking: tracking.trim(), tellThem })} loading={busy} fullWidth />
    </View>
  );
}

const styles = StyleSheet.create({
  form: { gap: 16 },
  heading: { gap: 3 },
  title: { fontFamily: fontFamily.semibold, fontSize: 17 },
  sub: { fontFamily: fontFamily.regular, fontSize: 12.5, lineHeight: 12.5 * 1.4 },
});
