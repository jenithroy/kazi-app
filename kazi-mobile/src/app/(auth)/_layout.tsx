import type { ReactElement } from 'react';
import { Stack } from 'expo-router';

import { PageBackdrop } from '@/components/ui/page-light';
import { useTheme } from '@/theme/theme-provider';

// Sign-in is the first thing seen, so it gets the same page light as the app.
const withPageLight = ({ children }: { children: ReactElement }) => <PageBackdrop>{children}</PageBackdrop>;

export default function AuthLayout() {
  const theme = useTheme();
  // Fade, not a push: sign-in screens are alternatives to one another rather
  // than a trail you drill into and back out of.
  return (
    <Stack
      screenLayout={withPageLight}
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: theme.background },
        animation: 'fade',
      }}
    />
  );
}
