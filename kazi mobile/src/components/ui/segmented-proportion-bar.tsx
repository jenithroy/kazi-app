import { StyleSheet, View } from 'react-native';

export interface Segment {
  weight: number;
  color: string;
}

export interface SegmentedProportionBarProps {
  segments: Segment[];
  height?: number;
  gap?: number;
}

/** "Pipeline as one bar" — proportions first, counts second, per the style guide's dashboard rule. */
export function SegmentedProportionBar({ segments, height = 12, gap = 3 }: SegmentedProportionBarProps) {
  // A segment with nothing in it is left out: it would still take its share of the gap, and a bar with empty segments came up
  // a few pixels shorter than its neighbours. (A bar with nothing in any segment keeps them all, so it is still drawn.)
  const filled = segments.filter((s) => s.weight > 0);
  const shown = filled.length > 0 ? filled : segments;
  return (
    <View style={[styles.row, { height, gap }]}>
      {shown.map((s, i) => (
        <View key={i} style={{ flex: Math.max(s.weight, 0.001), borderRadius: 999, backgroundColor: s.color }} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
  },
});
