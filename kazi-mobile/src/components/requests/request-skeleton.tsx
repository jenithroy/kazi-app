import { useEffect } from 'react';
import { StyleSheet, View, type DimensionValue } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';

import { useTheme } from '@/theme/theme-provider';

/** The sheet's shape while the request is being fetched: grey blocks where the words will be, pulsing softly (still when motion is reduced). */
export function RequestSkeleton() {
  const theme = useTheme();
  const reduceMotion = useReducedMotion();
  const pulse = useSharedValue(1);

  useEffect(() => {
    if (!reduceMotion) pulse.value = withRepeat(withTiming(0.45, { duration: 850 }), -1, true);
  }, [pulse, reduceMotion]);

  const animated = useAnimatedStyle(() => ({ opacity: pulse.value }));
  const block = (width: DimensionValue, height: number, radius = 8) => (
    <View style={{ width, height, borderRadius: radius, backgroundColor: theme.borderStrong }} />
  );

  return (
    <Animated.View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="Loading the request"
      style={[styles.root, animated]}
    >
      <View style={styles.row}>
        {block(104, 24, 999)}
        {block(72, 24, 999)}
      </View>
      {block('70%', 24)}
      {block('34%', 12)}

      <View style={styles.section}>
        {block(70, 11)}
        {block('62%', 14)}
        {block('48%', 14)}
      </View>
      <View style={styles.section}>
        {block(110, 11)}
        {block('100%', 62, 12)}
      </View>
      <View style={styles.section}>
        {block(110, 11)}
        {block('92%', 14)}
        {block('84%', 14)}
        {block('56%', 14)}
      </View>
      {block('100%', 46, 14)}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 14 },
  row: { flexDirection: 'row', gap: 8 },
  section: { gap: 9, marginTop: 6 },
});
