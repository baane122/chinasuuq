import { useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

// Keep the glass and the end of the scrollable list in lockstep on rotation,
// on tablets, and with Android's gesture vs. three-button navigation.
export function useDockMetrics() {
  const { width, height, fontScale } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const short = height < 480;
  const side = Math.max(insets.left, insets.right) + (width < 350 ? 7 : 11);
  const barWidth = Math.min(570, width - 2 * side);
  const inset = (width - barWidth) / 2;
  const bottom = Math.max(insets.bottom, short ? 6 : 12);
  const compact = barWidth < 345;
  const barHeight = short ? 58 : compact ? 66 : barWidth > 460 ? 78 : 72;
  const rim = short ? 4 : 5;
  const slot = (barWidth - 2 * rim) / 5;
  const radius = short ? 21 : compact ? 24 : 27;
  return {
    barHeight, bottom, compact, short, inset, radius, rim, slot,
    clearance: barHeight + bottom,
    smallLabels: slot < 64 || (fontScale > 1.08 && slot < 77),
  };
}

export function useDockInset() {
  return useDockMetrics().clearance;
}
