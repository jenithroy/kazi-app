import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Icon } from '@/components/ui/icon';
import { restartToApply } from '@/data/updates/use-auto-update';
import { useUpdateStatus } from '@/data/updates/update-state';
import { fontFamily } from '@/theme';
import { useTheme } from '@/theme/theme-provider';

/**
 * The "Update ready" notice. It sits above the notification list, outside its scroll area, so it is always the
 * first thing on the page while an update is waiting. Nothing is shown when no update is waiting.
 */
export function UpdateNotice() {
  const theme = useTheme();
  const status = useUpdateStatus();
  const [restarting, setRestarting] = useState(false);

  if (status !== 'ready') return null;

  const onRestart = async () => {
    setRestarting(true);
    try {
      await restartToApply();
    } finally {
      setRestarting(false);
    }
  };

  return (
    <View
      accessibilityRole="alert"
      style={[styles.card, { backgroundColor: theme.accentWash, borderColor: theme.accent }]}
    >
      <View style={[styles.iconWrap, { backgroundColor: theme.accent }]}>
        <Icon name="download" size={16} color={theme.accentText} />
      </View>
      <View style={styles.body}>
        <Text style={[styles.title, { color: theme.accentWashText }]}>Update ready</Text>
        <Text style={[styles.message, { color: theme.accentWashText }]}>
          A new version of the app is downloaded. Restart to apply it, or it will apply the next time you open the app.
        </Text>
      </View>
      <Pressable
        onPress={onRestart}
        disabled={restarting}
        accessibilityRole="button"
        accessibilityLabel="Restart to apply the update"
        style={({ pressed }) => [
          styles.button,
          { backgroundColor: theme.accent, opacity: restarting ? 0.6 : pressed ? 0.85 : 1 },
        ]}
      >
        <Text style={[styles.buttonText, { color: theme.accentText }]}>{restarting ? 'Restarting…' : 'Restart'}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 14,
    borderWidth: 1,
    marginHorizontal: 20,
    marginTop: 4,
    marginBottom: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  iconWrap: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: { flex: 1, gap: 2 },
  title: { fontFamily: fontFamily.semibold, fontSize: 14 },
  message: { fontFamily: fontFamily.medium, fontSize: 12, lineHeight: 12 * 1.4 },
  button: {
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  buttonText: { fontFamily: fontFamily.semibold, fontSize: 13 },
});
