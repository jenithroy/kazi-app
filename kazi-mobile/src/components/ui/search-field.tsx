import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Icon } from '@/components/ui/icon';
import { useTheme } from '@/theme/theme-provider';
import { fontFamily } from '@/theme';

export interface SearchFieldProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}

/**
 * The search pill used above a filtered list. Deliberately not `TextField` —
 * the pill is the chrome, so the input inside it carries no label or border of
 * its own. A pane of glass like everything else; the input is 16px so iOS never
 * zooms on focus.
 */
export function SearchField({ value, onChange, placeholder = 'Search…' }: SearchFieldProps) {
  const theme = useTheme();

  return (
    <View style={[styles.row, { backgroundColor: theme.surface, boxShadow: theme.shadows.card }]}>
      <Icon name="search" size={16} color={theme.textSecondary} />
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={theme.textSecondary}
        autoCorrect={false}
        style={[styles.input, { color: theme.textPrimary }]}
      />
      {value.length > 0 ? (
        <Pressable onPress={() => onChange('')} hitSlop={8}>
          <Text style={[styles.clear, { color: theme.accentDeep }]}>Clear</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 9, height: 44, paddingHorizontal: 14, borderRadius: 14 },
  input: { flex: 1, fontSize: 15, fontFamily: fontFamily.regular, padding: 0 },
  clear: { fontFamily: fontFamily.semibold, fontSize: 12.5 },
});
