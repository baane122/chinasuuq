import React from "react";
import { Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, useWindowDimensions, View, type ViewStyle } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { COLORS, SPACING, RADIUS } from "@/lib/theme";
import { usePrefersReduceMotion } from "@/lib/useReduceMotion";
import { useI18n } from "@/lib/i18n";
import { FadeIn } from "./animations/FadeIn";

interface BottomSheetProps {
  visible: boolean;
  onClose: () => void;
  children: React.ReactNode;
  height?: number;
  style?: ViewStyle;
  dismissOnBackdrop?: boolean;
}

export function BottomSheet({ visible, onClose, children, height = 400, style, dismissOnBackdrop = true }: BottomSheetProps) {
  const { height: viewport } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const reduce = usePrefersReduceMotion();
  const { t } = useI18n();
  React.useEffect(() => { if (visible) Keyboard.dismiss(); }, [visible]);
  if (!visible) return null;
  return (
    <Modal transparent visible animationType={reduce ? "none" : "fade"} onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView style={[styles.overlay, { paddingTop: insets.top + 12 }]}
        behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <Pressable disabled={!dismissOnBackdrop} accessibilityLabel={t("common.cancel")}
          accessibilityRole="button" style={styles.backdrop} onPress={onClose} />
        <FadeIn fromY={30} duration={245} style={[styles.sheet, {
          height: Math.min(viewport, height + 36 + insets.bottom),
          paddingBottom: Math.max(insets.bottom, SPACING.lg),
        }, style]}>
          <View style={styles.handle} />
          <View style={styles.content}>{children}</View>
        </FadeIn>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: "flex-end", alignItems: "center" },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: "rgba(17,17,17,0.48)" },
  sheet: {
    backgroundColor: COLORS.white, width: "100%", maxWidth: 600, flexShrink: 1,
    borderTopLeftRadius: RADIUS.xxl, borderTopRightRadius: RADIUS.xxl, overflow: "hidden",
  },
  handle: { alignSelf: "center", width: 38, height: 4, marginVertical: 10, borderRadius: 2, backgroundColor: COLORS.gray300 },
  content: { flex: 1, paddingHorizontal: SPACING.lg },
});
