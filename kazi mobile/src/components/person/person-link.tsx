import { Text, type StyleProp, type TextStyle } from 'react-native';

import { usePeopleNames } from '@/data/profile/hooks';
import { resolvePersonId } from '@/data/profile/resolve';
import { useTheme } from '@/theme/theme-provider';
import { fontFamily } from '@/theme';

import { openPerson } from './person-sheet-store';

export interface PersonLinkProps {
  name: string;
  /** The person's id when the caller has it (an activity row does); otherwise the name is matched exactly. */
  personId?: string | null;
  style?: StyleProp<TextStyle>;
}

/**
 * A person's name that opens their profile. Falls back to plain text when the name does not match exactly one person, so two
 * people who share a name never open the wrong profile. It sits inside a line of text and takes that line's size.
 */
export function PersonLink({ name, personId, style }: PersonLinkProps) {
  const theme = useTheme();
  const people = usePeopleNames();
  const label = name.trim();
  if (!label) return null;

  const id = personId ?? resolvePersonId(label, people.data);
  if (!id) return <Text style={style}>{label}</Text>;

  return (
    <Text
      accessibilityRole="link"
      onPress={() => openPerson({ id, name: label })}
      style={[style, { color: theme.accentDeep, fontFamily: fontFamily.semibold }]}
    >
      {label}
    </Text>
  );
}
