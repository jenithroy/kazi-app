import { useCallback, useEffect, useRef } from 'react';
import { Pressable, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import type { BottomTabBarProps } from 'expo-router/js-tabs';

import { useAuth } from '@/auth/auth-context';
import { MORE_SLOT, tabLayoutFor } from '@/auth/tab-layout';
import { prefetchTab } from '@/data/prefetch';
import { useTheme } from '@/theme/theme-provider';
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
// `tabLayoutFor(positionId)`. At most four buttons show: three of the person's
// modules and More. Anything else is reached from More or a dashboard card.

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

/*
 * The bar is built from fixed sizes, so it is the same however it is measured, and the highlight can sit exactly under the
 * active button. A button is CELL_W wide and CELL_H tall; buttons sit GAP apart inside a pane with PAD of padding on every side.
 */
const CELL_W = 66;
const CELL_H = 58;
const GAP = 4;
const PAD = 6;
const CELL_RADIUS = 22;
const PANE_RADIUS = 28;

interface TabCellProps {
  focused: boolean;
  label: string;
  Icon: (props: NavIconProps) => React.JSX.Element;
  onPress: () => void;
  onPressIn?: () => void;
}

/**
 * One button in the bar. The selected highlight is not drawn here: a single tile in `CustomTabBar` slides between the
 * buttons, so the highlight travels from the tab you left to the tab you tapped. The whole button still dips under the
 * finger, so a press is acknowledged before the screen behind it has begun to change.
 */
function TabCell({ focused, label, Icon, onPress, onPressIn }: TabCellProps) {
  const theme = useTheme();
  const selected = useSharedValue(focused ? 1 : 0);
  const pressed = useSharedValue(0);

  useEffect(() => {
    selected.value = withTiming(focused ? 1 : 0, { duration: duration.fast, easing: easeOut });
  }, [focused, selected]);

  const contentStyle = useAnimatedStyle(() => ({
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
      accessibilityLabel={label}
      accessibilityState={{ selected: focused }}
      style={styles.cell}
    >
      <Animated.View style={contentStyle}>
        <Icon size={24} color={color} />
      </Animated.View>
    </Pressable>
  );
}

export function CustomTabBar({ state, navigation, insets }: CustomTabBarProps) {
  const theme = useTheme();
  const { canView, profile, role } = useAuth();
  const hidden = useTabBarHidden();
  const setDock = useSetDockHeight();

  // Tell the screens how much of the bottom the dock covers, and that it is gone when it goes (they pad by it).
  const onLayout = useCallback((event: LayoutChangeEvent) => setDock(event.nativeEvent.layout.height), [setDock]);
  useEffect(() => () => setDock(0), [setDock]);

  const activeName = state.routes[state.index]?.name;

  // The layout names the slots; `canView` decides which survive; the navigator supplies the route key to navigate to.
  // A slot whose screen isn't declared (or isn't permitted) drops out, and the bar closes up around it.
  const permitted = tabLayoutFor(profile?.positionId, role)
    .filter((slot) => canView(slot.section))
    .map((slot) => ({ ...slot, route: state.routes.find((r) => r.name === slot.name) }))
    .filter((slot): slot is typeof slot & { route: NonNullable<typeof slot.route> } => !!slot.route);
  // Four buttons at most: the first three the person can open, then More.
  const slots = [
    ...permitted.filter((slot) => slot.name !== MORE_SLOT.name).slice(0, 3),
    ...permitted.filter((slot) => slot.name === MORE_SLOT.name),
  ];

  // Where the highlight belongs: exactly under the active button, using the fixed sizes above.
  const paneWidth = slots.length * CELL_W + Math.max(slots.length - 1, 0) * GAP + PAD * 2;
  const activeIndex = slots.findIndex((slot) => slot.name === activeName);
  const targetX = activeIndex >= 0 ? PAD + activeIndex * (CELL_W + GAP) : undefined;

  // The one highlight. It starts under the active button without sliding in from the edge, then travels between buttons on the
  // same ease as everything else in the app. It fades out when no tab is active (for example on a page opened from More).
  const pillX = useSharedValue(0);
  const pillOpacity = useSharedValue(0);
  const placed = useRef(false);

  useEffect(() => {
    if (targetX === undefined) {
      pillOpacity.value = withTiming(0, { duration: duration.fast, easing: easeOut });
      return;
    }
    if (!placed.current) {
      placed.current = true;
      pillX.value = targetX;
      pillOpacity.value = withTiming(1, { duration: duration.fast, easing: easeOut });
      return;
    }
    pillOpacity.value = withTiming(1, { duration: duration.fast, easing: easeOut });
    pillX.value = withTiming(targetX, { duration: duration.base, easing: easeOut });
  }, [targetX, pillX, pillOpacity]);

  const pillStyle = useAnimatedStyle(() => ({
    opacity: pillOpacity.value,
    transform: [{ translateX: pillX.value }],
  }));

  // An open chat thread asks for the whole screen; its composer would otherwise sit on top of a second bottom row.
  if (hidden) return null;

  // A floating dock: one rounded pane that lies OVER the screen, centred along the bottom and lifted clear of the phone's own
  // bottom bar. The space around it lets touches through, so content scrolls underneath and runs to the very bottom.
  return (
    <View
      pointerEvents="box-none"
      onLayout={onLayout}
      style={[styles.bar, { paddingBottom: insets.bottom > 0 ? insets.bottom + 12 : 18 }]}
    >
      <GlassPane tone="strong" shadow="raised" radius={PANE_RADIUS} style={[styles.pane, { width: paneWidth }]}>
        <Animated.View
          pointerEvents="none"
          style={[styles.pill, { backgroundColor: theme.accentWash }, pillStyle]}
        />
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
              // Warms the tab's reads while the finger is still down. Skipped for the tab you are already on.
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
    alignItems: 'center',
    paddingTop: 6,
  },
  pane: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: GAP,
    padding: PAD,
  },
  cell: {
    width: CELL_W,
    height: CELL_H,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: CELL_RADIUS,
  },
  // The sliding highlight: the same size as a button, set exactly over the active one by `translateX`.
  pill: {
    position: 'absolute',
    left: 0,
    top: PAD,
    width: CELL_W,
    height: CELL_H,
    borderRadius: CELL_RADIUS,
  },
});
