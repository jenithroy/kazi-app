import { StyleSheet, Text, View } from 'react-native';

import { Icon } from '@/components/ui/icon';
import { ScreenHeader } from '@/components/ui/screen-header';
import { fontFamily } from '@/theme';
import { useTheme } from '@/theme/theme-provider';

/**
 * The Kazi AI page, UI only. The assistant is not built yet, so nothing here
 * sends or answers anything; this page keeps the Chat page's second option
 * from being a dead button until it is.
 */
export function KaziAiChat() {
  const theme = useTheme();
  return (
    <View style={[styles.flex, { backgroundColor: theme.screen }]}>
      <ScreenHeader title="Chat with AI" showBack />
      <View style={styles.body}>
        <View style={[styles.card, { backgroundColor: theme.surface, boxShadow: theme.shadows.card }]}>
          <View style={[styles.iconBox, { backgroundColor: theme.accentWash }]}>
            <Icon name="cpu" size={22} color={theme.accent} />
          </View>
          <Text style={[styles.title, { color: theme.textPrimary }]}>Kazi AI is coming soon</Text>
          <Text style={[styles.note, { color: theme.textSecondary }]}>
            This is where you will chat with Kazi AI once it is built. Nothing is connected yet, so nothing is sent or
            answered here.
          </Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  body: { padding: 20 },
  card: { alignItems: 'center', gap: 10, borderRadius: 18, padding: 22 },
  iconBox: { width: 48, height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  title: { fontFamily: fontFamily.semibold, fontSize: 17, textAlign: 'center' },
  note: { fontFamily: fontFamily.regular, fontSize: 14, lineHeight: 20, textAlign: 'center' },
});
