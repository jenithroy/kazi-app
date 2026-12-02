import { router, Stack } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '@/theme/theme-provider';
import { fontFamily } from '@/theme';

export default function NotFoundScreen() {
  const theme = useTheme();

  return (
    <>
      <Stack.Screen options={{ title: 'Not found' }} />
      <View style={[styles.container, { backgroundColor: theme.screen }]}>
        <Text style={[styles.title, { color: theme.textPrimary }]}>This screen doesn&apos;t exist.</Text>
        {/* A real button that REPLACES the route: a bare text `Link` here did nothing when tapped, and with nothing behind this
            screen (it is where an old notification link lands) the person was stuck on it. */}
        <Pressable
          onPress={() => router.replace('/')}
          accessibilityRole="button"
          accessibilityLabel="Go back home"
          hitSlop={12}
          style={({ pressed }) => [styles.button, { backgroundColor: theme.accentWash, opacity: pressed ? 0.7 : 1 }]}
        >
          <Text style={[styles.link, { color: theme.accentWashText }]}>Go back home</Text>
        </Pressable>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
    padding: 20,
  },
  title: {
    fontFamily: fontFamily.semibold,
    fontSize: 18,
  },
  button: {
    minHeight: 46,
    paddingHorizontal: 20,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  link: {
    fontFamily: fontFamily.semibold,
    fontSize: 15,
  },
});
