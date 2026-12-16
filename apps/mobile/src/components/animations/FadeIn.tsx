import React, { useEffect, useRef } from "react";
import { Animated, Easing, type ViewStyle, type StyleProp } from "react-native";
import { usePrefersReduceMotion } from "@/lib/useReduceMotion";

interface FadeInProps {
  delay?: number;
  duration?: number;
  fromY?: number;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}

export function FadeIn({ delay = 0, duration = 275, fromY = 10, style, children }: FadeInProps) {
  const reduced = usePrefersReduceMotion();
  const value = useRef(new Animated.Value(reduced ? 1 : 0)).current;
  useEffect(() => {
    if (reduced) { value.setValue(1); return; }
    const animation = Animated.timing(value, {
      toValue: 1, duration, delay, easing: Easing.out(Easing.cubic),
      useNativeDriver: true, isInteraction: false,
    });
    animation.start();
    return () => animation.stop();
  }, [delay, duration, reduced, value]);

  return (
    <Animated.View style={[style, !reduced && {
      opacity: value, transform: [{ translateY: value.interpolate({ inputRange: [0, 1], outputRange: [fromY, 0] }) }],
    }]}>
      {children}
    </Animated.View>
  );
}
