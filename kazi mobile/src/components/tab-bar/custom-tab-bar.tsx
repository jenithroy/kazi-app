import { useCallback, useEffect } from 'react';
import { Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import type { BottomTabBarProps } from 'expo-router/js-tabs';

import { useAuth } from '@/auth/auth-context';
import { tabLayoutFor } from '@/auth/tab-layout';
import { prefetchTab } from '@/data/prefetch';
import { useTheme } from '@/theme/theme-provider';
import { fontFamily } from '@/theme';
import { duration, easeOut } from '@/theme/motion';
import { GlassPane } from '@/components/ui/glass-pane';
import {
  BillingIcon,
  ChatIcon,
  DashboardIcon,
  FinanceIcon,
  InventoryIcon,
  MarketingIcon,
  MoreIcon,
  ProductionIcon,
  TasksIcon,
  type NavIconProps,
} from '@/components/ui/icon';

import { useSetDockHeight, useTabBarHidden } from './tab-bar-visibility';

// Rendered via `Tabs`' `tabBar` prop, which replaces React Navigation's
// default bar entirely (unlike `layout`, which wraps the whole navigator
// output — content AND the default bar — and left both stacked on screen).
//
// The navigator declares every screen that could be somebody's tab; this bar
// decides which of them that person actually sees, and in what order, from
// `tabLayoutFor(positionId)`. A screen with no button is still reachable (from
// More or a dashboard card) — it just isn't one of your five.

export type CustomTabBarProps = BottomTabBarProps;

const TAB_ICONS: Record<string, (props: NavIconProps) => React.JSX.Element> = {
  index: DashboardIcon,
  chat: ChatIcon,
  tasks: TasksIcon,
  inventory: InventoryIcon,
  finance: FinanceIcon,
  production: ProductionIcon,
  billing: BillingIcon,
  marketing: MarketingIcon,
  more: MoreIcon,
};

const TAB_LABELS: Record<string, string> = {
  index: 'Dashboard',
  chat: 'Chat',
  tasks: 'Tasks',
  inventory: 'Inventory',
  finance: 'Finance',
  production: 'Production',
  billing: 'Billing',
  marketing: 'Marketing',
  more: 'More',
};

interface TabCellProps {
  focused: boolean;
  label: string;
  Icon: (props: NavIconProps) => React.JSX.Element;
  onPress: () => void;
  onPressIn?: () => void;
}

/**
 * One button in the bar.
 *
 * The selected pill used to appear and vanish between frames, which made the
 * bar the one part of the app that still snapped after everything around it
 * had been given motion. It now grows in behind the icon, and the whole cell
 * dips under the finger so a press is acknowledged before the screen behind it
 * has begun to change.
 *
 * The pill is a separate absolutely-positioned layer rather than an animated
 * `backgroundColor`: opacity and transform run on the UI thread without
 * touching the JS one, and a tab bar is exactly where a dropped frame shows.
 */
function TabCell({ focused, label, Icon, onPress, onPressIn }: TabCellProps) {
  const theme = useTheme();
  const selected = useSharedValue(focused ? 1 : 0);
  const pressed = useSharedValue(0);

  useEffect(() => {
    selected.value = withTiming(focused ? 1 : 0, { duration: duration.fast, easing: easeOut });
  }, [focused, selected]);

  const pillStyle = useAnimatedStyle(() => ({
    opacity: selected.value,
    transform: [{ scale: 0.86 + 0.14 * selected.value }],
  }));

  const contentStyle = useAnimatedStyle(() => ({
    // A press dips the cell; selection lifts the icon a hair out of the pill.
    transform: [{ scale: 1 - 0.06 * pressed.value }, { translateY: -1 * selected.value }],
  }));

  const color = focused ? theme.accentWashText : theme.textSecondary;

  return (
    <Pressable
      onPress={onPress}
      onPressIn={() => {
        pressed.value = withTiming(1, { duration: duration.fast, easing: easeOut });
        onPressIn?.();
      }}
      onPressOut={() => {
        pressed.value = withTiming(0, { duration: duration.fast, easing: easeOut });
      }}
      accessibilityRole="button"
      accessibilityState={{ selected: focused }}
      style={styles.cell}
    >
      <Animated.View
        pointerEvents="none"
        style={[styles.pill, { backgroundColor: theme.accentWash }, pillStyle]}
      />
      <Animated.View style={[styles.cellContent, contentStyle]}>
        <Icon size={22} color={color} />
        <Text style={[styles.label, { color, fontFamily: focused ? fontFamily.semibold : fontFamily.medium }]}>
          {label}
        </Text>
      </Animated.View>
    </Pressable>
  );
}

export function CustomTabBar({ state, navigation, insets }: CustomTabBarProps) {
  const { canView, profile, role } = useAuth();
  const hidden = useTabBarHidden();
  const setDock = useSetDockHeight();

  // Tell the screens how much of the bottom the dock covers, and that it is gone when it goes (they pad by it).
  const onLayout = useCallback((event: LayoutChangeEvent) => setDock(event.nativeEvent.layout.height), [setDock]);
  useEffect(() => () => setDock(0), [setDock]);

  const activeName = state.routes[state.index]?.name;

  // The layout names the slots; `canView` decides which survive; the navigator
  // supplies the route key to navigate to. A slot whose screen isn't declared
  // (or isn't permitted) simply drops out, and the bar closes up around it.
  const slots = tabLayoutFor(profile?.positionId, role)
    .filter((slot) => canView(slot.section))
    .map((slot) => ({ ...slot, route: state.routes.find((r) => r.name === slot.name) }))
    .filter((slot): slot is typeof slot & { route: NonNullable<typeof slot.route> } => !!slot.route);

  // An open chat thread asks for the whole screen — its composer would
  // otherwise sit on top of a second bottom row.
  if (hidden) return null;

  // A floating dock: one rounded pane that lies OVER the screen. The bar around it is empty and lets touches through, so
  // content scrolls underneath and runs to the very bottom, with no strip of background behind the dock. (It used to sit in the
  // layout, which ended the content in a straight line above it.) Because the pane has no blur on a phone and content passes
  // beneath it, it is nearly opaque: a see-through one would show the text going by.
  return (
    <View pointerEvents="box-none" onLayout={onLayout} style={[styles.bar, { paddingBottom: insets.bottom > 0 ? insets.bottom - 6 : 12 }]}>
      <GlassPane tone="strong" shadow="raised" radius={26} style={styles.pane}>
        {slots.map(({ name, route }) => {
          const isFocused = name === activeName;
          const IconComponent = TAB_ICONS[name] ?? MoreIcon;
          const label = TAB_LABELS[name] ?? name;

          const onPress = () => {
            const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
            if (!isFocused && !event.defaultPrevented) {
              navigation.navigate(route.name);
            }
          };

          return (
            <TabCell
              key={route.key}
              focused={isFocused}
              label={label}
              Icon={IconComponent}
              onPress={onPress}
              // Warms the tab's reads while the finger is still down. Skipped for
              // the tab you are already on, which has nothing to arrive at.
              onPressIn={isFocused ? undefined : () => prefetchTab(name)}
            />
          );
        })}
      </GlassPane>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 14,
    paddingTop: 6,
  },
  pane: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 2,
    padding: 6,
  },
  cell: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 20,
    justifyContent: 'center',
  },
  // Fills the cell behind the icon and label; only its opacity and scale move.
  pill: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: 20,
  },
  cellContent: {
    alignItems: 'center',
    gap: 6,
  },
  label: {
    fontSize: 10.5,
  },
});
