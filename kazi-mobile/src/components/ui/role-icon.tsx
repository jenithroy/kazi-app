import { View } from 'react-native';

import { Icon, type IconName } from './icon';

/**
 * The icon for a role. Roles are free text from the positions table, so the
 * label is matched on its words; a label nothing matches gets a plain person.
 */
export function roleIconName(label: string): IconName {
  const text = label.toLowerCase();
  if (text.includes('director') || text.includes('owner')) return 'briefcase';
  if (text.includes('developer') || text.includes('engineer')) return 'code';
  if (text.includes('admin')) return 'shield';
  if (text.includes('operation') || text.includes('production')) return 'tool';
  if (text.includes('account') || text.includes('finance')) return 'dollar-sign';
  if (text.includes('design')) return 'scissors';
  if (text.includes('marketing')) return 'send';
  if (text.includes('content')) return 'edit-3';
  return 'user';
}

export interface RoleIconProps {
  label: string;
  /** Width and height of the mark. */
  box: number;
  /** Corner radius; half of `box` makes a circle. */
  radius: number;
  iconSize: number;
  background: string;
  color: string;
}

/** A role drawn as one icon in a coloured tile, in place of its initials. */
export function RoleIcon({ label, box, radius, iconSize, background, color }: RoleIconProps) {
  return (
    <View
      style={{
        width: box,
        height: box,
        borderRadius: radius,
        backgroundColor: background,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Icon name={roleIconName(label)} size={iconSize} color={color} />
    </View>
  );
}
