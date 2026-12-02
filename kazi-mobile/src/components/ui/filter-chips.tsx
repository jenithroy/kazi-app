import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View, type LayoutChangeEvent } from 'react-native';
import Animated, { interpolate, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { useTheme } from '@/theme/theme-provider';
import { fontFamily } from '@/theme';
import { duration, easeOut } from '@/theme/motion';

import { Icon } from './icon';
import { OptionSheet } from './option-sheet';

export interface FilterChip<T extends string> {
  id: T;
  label: string;
  count?: number;
}

export interface FilterChipsProps<T extends string> {
  chips: FilterChip<T>[];
  active: T;
  onChange: (id: T) => void;
  /** Accessibility name of the filter button. Default "Filter". */
  label?: string;
  /** Title of the options sheet. Defaults to `label`. */
  title?: string;
  /** Search, for lists that have one. Given together with `onQueryChange`, the bar gets a search icon on the left. */
  query?: string;
  onQueryChange?: (query: string) => void;
  searchPlaceholder?: string;
}

/** One button is a square this size, and the open search field is the same height, so the bar never changes height. */
const SIZE = 44;
/** Where the search icon sits inside the pill, the same whether the pill is a button or a field. */
const ICON_INSET = 14;

/**
 * The search and filter bar for a list: one slim row, not a row of pills.
 *
 * A search icon sits on the left and a filter icon on the right. The filter icon opens the options sheet. The search icon
 * opens the search field in place: the pill widens to the full bar on the same ease as everything else, and the filter icon
 * fades and shrinks away. Closing reverses it and clears the search. The row keeps one height throughout, so the list below
 * does not move while it animates.
 */
export function FilterChips<T extends string>({
  chips,
  active,
  onChange,
  label = 'Filter',
  title = label,
  query,
  onQueryChange,
  searchPlaceholder = 'Search…',
}: FilterChipsProps<T>) {
  const theme = useTheme();
  const [sheetOpen, setSheetOpen] = useState(false);
  // A search term keeps the field open, so a filtered list still shows what is filtering it.
  const [searchOpen, setSearchOpen] = useState(() => !!query);
  const progress = useSharedValue(query ? 1 : 0);
  // The bar's width, measured on layout. Until that lands, the window width minus the list's side margins stands in, so an
  // open search (a term kept from earlier, or opened before the first layout) never squeezes into the 44px icon.
  const rowWidth = useSharedValue(0);
  const windowWidth = useWindowDimensions().width;
  const fallbackWidth = useSharedValue(0);
  useEffect(() => {
    fallbackWidth.value = Math.max(windowWidth - 32, SIZE);
  }, [windowWidth, fallbackWidth]);
  const inputRef = useRef<TextInput>(null);

  const current = chips.find((c) => c.id === active) ?? chips[0];
  const lit = !!current && current.id !== chips[0]?.id;
  const searchable = onQueryChange !== undefined;

  const openSearch = useCallback(() => {
    setSearchOpen(true);
    progress.value = withTiming(1, { duration: duration.base, easing: easeOut });
    // Focus once the pill has mostly opened, so the keyboard does not fight the animation.
    setTimeout(() => inputRef.current?.focus(), duration.base * 0.5);
  }, [progress]);

  const closeSearch = useCallback(() => {
    inputRef.current?.blur();
    onQueryChange?.('');
    setSearchOpen(false);
    progress.value = withTiming(0, { duration: duration.base, easing: easeOut });
  }, [progress, onQueryChange]);

  const pillStyle = useAnimatedStyle(() => ({
    width: interpolate(progress.value, [0, 1], [SIZE, rowWidth.value > SIZE ? rowWidth.value : fallbackWidth.value]),
  }));
  const filterStyle = useAnimatedStyle(() => ({
    opacity: 1 - progress.value,
    transform: [{ scale: 1 - 0.2 * progress.value }],
  }));
  const fieldStyle = useAnimatedStyle(() => ({ opacity: progress.value }));

  if (!current && !searchable) return null;

  return (
    <>
      <View style={styles.row} onLayout={(e: LayoutChangeEvent) => (rowWidth.value = e.nativeEvent.layout.width)}>
        {searchable ? (
          <Animated.View style={[styles.pill, { backgroundColor: theme.surface, boxShadow: theme.shadows.card }, pillStyle]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Search"
              onPress={searchOpen ? undefined : openSearch}
              hitSlop={{ top: 13, bottom: 13, left: 13, right: 13 }}
              style={styles.searchIcon}
            >
              <Icon name="search" size={17} color={theme.textSecondary} />
            </Pressable>
            <Animated.View style={[styles.field, fieldStyle]} pointerEvents={searchOpen ? 'auto' : 'none'}>
              <TextInput
                ref={inputRef}
                value={query ?? ''}
                onChangeText={onQueryChange}
                placeholder={searchPlaceholder}
                placeholderTextColor={theme.textSecondary}
                autoCorrect={false}
                style={[styles.input, { color: theme.textPrimary }]}
              />
              {query ? (
                <Pressable onPress={() => onQueryChange?.('')} hitSlop={8}>
                  <Text style={[styles.clear, { color: theme.accentDeep }]}>Clear</Text>
                </Pressable>
              ) : null}
              <Pressable accessibilityRole="button" accessibilityLabel="Close search" onPress={closeSearch} hitSlop={8} style={styles.close}>
                <Icon name="x" size={16} color={theme.textSecondary} />
              </Pressable>
            </Animated.View>
          </Animated.View>
        ) : null}

        {current ? (
          <Animated.View style={[styles.filterWrap, filterStyle]} pointerEvents={searchOpen ? 'none' : 'auto'}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${label}: ${current.label}`}
              onPress={() => setSheetOpen(true)}
              style={[styles.filterBtn, { backgroundColor: theme.surface, boxShadow: theme.shadows.card }]}
            >
              <Icon name="filter" size={17} color={lit ? theme.accentWashText : theme.textSecondary} />
              {lit ? <View style={[styles.dot, { backgroundColor: theme.accent }]} /> : null}
            </Pressable>
          </Animated.View>
        ) : null}
      </View>

      {current ? (
        <OptionSheet visible={sheetOpen} onClose={() => setSheetOpen(false)} title={title} options={chips} active={active} onSelect={onChange} />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  row: {
    height: SIZE,
    marginBottom: 2,
  },
  pill: {
    position: 'absolute',
    left: 0,
    top: 0,
    height: SIZE,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: ICON_INSET,
    borderRadius: 14,
    overflow: 'hidden',
  },
  searchIcon: {
    width: 17,
    height: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  field: {
    flex: 1,
    height: SIZE,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingLeft: 9,
    paddingRight: 6,
  },
  input: {
    flex: 1,
    height: SIZE,
    fontSize: 15,
    fontFamily: fontFamily.regular,
    padding: 0,
  },
  clear: {
    fontFamily: fontFamily.semibold,
    fontSize: 12.5,
  },
  close: {
    width: 26,
    height: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterWrap: {
    position: 'absolute',
    right: 0,
    top: 0,
    width: SIZE,
    height: SIZE,
  },
  filterBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
  },
  dot: {
    position: 'absolute',
    top: 10,
    right: 10,
    width: 7,
    height: 7,
    borderRadius: 4,
  },
});
