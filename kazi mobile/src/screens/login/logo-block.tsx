import { Image, StyleSheet, View } from 'react-native';

import { useTheme } from '@/theme/theme-provider';

// Kazi wordmark, white on transparent. tintColor turns it black in light mode and white in dark mode.
const logo = require('../../../assets/images/kazi-logo-white.png');

// Trimmed logo is 2435 x 1775, so height = width * 1775 / 2435.
const LOGO_WIDTH = 200;
const LOGO_HEIGHT = Math.round((LOGO_WIDTH * 1775) / 2435);

/** Stays fixed while the form content below it swaps states — matches the design's single-frame recovery flow. */
export function LogoBlock() {
  const theme = useTheme();

  return (
    <View style={styles.wrap}>
      <Image
        source={logo}
        style={{ width: LOGO_WIDTH, height: LOGO_HEIGHT, tintColor: theme.textPrimary }}
        resizeMode="contain"
        accessibilityLabel="Kazi manufacturing"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    paddingBottom: 38,
  },
});
