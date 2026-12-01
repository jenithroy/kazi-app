import { router } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useAuth } from '@/auth/auth-context';
import { useModulePresentation } from '@/components/tab-bar/use-own-tab';
import { HeaderAccount } from '@/components/ui/header-account';
import { Icon } from '@/components/ui/icon';
import { ScreenHeader } from '@/components/ui/screen-header';
import { fontFamily } from '@/theme';
import { useTheme } from '@/theme/theme-provider';

interface ChatOptionProps {
  icon: 'message-circle' | 'cpu';
  title: string;
  note: string;
  disabled?: boolean;
  onPress: () => void;
}

function ChatOption({ icon, title, note, disabled, onPress }: ChatOptionProps) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={disabled ? undefined : onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: !!disabled }}
      style={[
        styles.option,
        { backgroundColor: theme.surface, boxShadow: theme.shadows.card, opacity: disabled ? 0.5 : 1 },
      ]}
    >
      <View style={[styles.optionIcon, { backgroundColor: theme.accentWash }]}>
        <Icon name={icon} size={20} color={theme.accent} />
      </View>
      <View style={styles.optionText}>
        <Text style={[styles.optionTitle, { color: theme.textPrimary }]}>{title}</Text>
        <Text style={[styles.optionNote, { color: theme.textSecondary }]}>{note}</Text>
      </View>
      <Icon name="chevron-right" size={17} color={theme.textSecondary} />
    </Pressable>
  );
}

/**
 * The Chat tab. It holds no messages of its own: it offers the two places a
 * conversation can happen. Leads is the inbox that already exists; Kazi AI is
 * only a placeholder page until the assistant is built.
 */
export function ChatChooser() {
  const theme = useTheme();
  const { messengerTab } = useAuth();
  const { showBack, bottomInset } = useModulePresentation('messenger');
  const canLeads = messengerTab('leads');

  return (
    <View style={[styles.flex, { backgroundColor: theme.screen }]}>
      <ScreenHeader
        title="Chat"
        subtitle="Pick who you want to talk to"
        showBack={showBack}
        rightSlot={<HeaderAccount size="md" />}
      />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: 100 + bottomInset }]}>
        <ChatOption
          icon="message-circle"
          title="Chat with leads"
          note={canLeads ? 'Enquiries and auto replies' : 'Needs Leads access'}
          disabled={!canLeads}
          onPress={() => router.push('/leads-chat')}
        />
        <ChatOption icon="cpu" title="Chat with AI" note="Coming soon" onPress={() => router.push('/kazi-ai')} />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: 20, gap: 12 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 14, borderRadius: 18, padding: 16 },
  optionIcon: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  optionText: { flex: 1, gap: 2 },
  optionTitle: { fontFamily: fontFamily.semibold, fontSize: 16 },
  optionNote: { fontFamily: fontFamily.regular, fontSize: 13 },
});
