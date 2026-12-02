import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Constants from 'expo-constants';

import { useAuth } from '@/auth/auth-context';
import { closePerson } from '@/components/person/person-sheet-store';
import { Button } from '@/components/ui/button';
import { Icon, type IconName } from '@/components/ui/icon';
import { useToast } from '@/components/toast/toast-provider';
import { isSupabaseConfigured } from '@/lib/supabase';
import { useTheme } from '@/theme/theme-provider';
import { fontFamily } from '@/theme';

interface RowProps {
  icon: IconName;
  label: string;
  onPress: () => void;
  disabled?: boolean;
}

/** An icon, a label and an arrow. The icon and the arrow sit in 20px boxes and the label on a 20px line, so they share one centre. */
function Row({ icon, label, onPress, disabled }: RowProps) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={disabled ? undefined : onPress}
      style={({ pressed }) => [styles.row, { opacity: disabled ? 0.5 : pressed ? 0.6 : 1 }]}
    >
      <View style={styles.rowSlot}>
        <Icon name={icon} size={17} color={theme.textPrimary} />
      </View>
      <Text style={[styles.rowLabel, { color: theme.textPrimary }]}>{label}</Text>
      <View style={styles.rowSlot}>
        <Icon name="chevron-right" size={17} color={theme.textSecondary} />
      </View>
    </Pressable>
  );
}

export function AccountActions({ email, onReportBug }: { email: string; onReportBug: () => void }) {
  const theme = useTheme();
  const toast = useToast();
  const { requestPasswordReset, signOut } = useAuth();
  const [sendingReset, setSendingReset] = useState(false);
  const appVersion = Constants.expoConfig?.version ?? '2.0.0';

  async function handleResetPassword() {
    if (sendingReset) return;
    if (!isSupabaseConfigured) {
      toast.show({ message: 'Password reset needs the live backend', tone: 'warn' });
      return;
    }
    setSendingReset(true);
    try {
      await requestPasswordReset(email);
      toast.show({ message: `Reset link sent to ${email}`, tone: 'ok' });
    } catch {
      toast.show({ message: "Couldn't send the reset link — try again", tone: 'bad' });
    } finally {
      setSendingReset(false);
    }
  }

  return (
    <View style={styles.wrap}>
      <View style={[styles.card, { backgroundColor: theme.surface, boxShadow: theme.shadows.raised, borderColor: theme.border }]}>
        <Row icon="key" label="Change password" onPress={handleResetPassword} disabled={sendingReset} />
        <View style={[styles.divider, { backgroundColor: theme.border }]} />
        <Row icon="alert-triangle" label="Report a bug" onPress={onReportBug} />
      </View>

      <Button
        label="Sign out"
        variant="dangerOutline"
        fullWidth
        onPress={() => {
          // Forget the open profile too, or it would reappear on the next sign-in.
          closePerson();
          signOut();
        }}
      />

      <Text style={[styles.version, { color: theme.textSecondary }]}>
        Kazi ERP · v{appVersion}
        {isSupabaseConfigured ? '' : ' · mock data'}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 14 },
  card: { borderRadius: 20, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 15 },
  rowSlot: { width: 20, height: 20, alignItems: 'center', justifyContent: 'center' },
  rowLabel: { flex: 1, fontFamily: fontFamily.medium, fontSize: 14, lineHeight: 20, includeFontPadding: false },
  divider: { height: StyleSheet.hairlineWidth },
  version: {
    fontFamily: fontFamily.medium,
    fontSize: 11.5,
    textAlign: 'center',
    paddingTop: 4
  },
});
