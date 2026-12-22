import { type ReactNode } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { AlertCircle, ArrowLeft, ShieldCheck } from "lucide-react-native";
import { COLORS, FONTS, RADIUS, SPACING } from "@/lib/theme";
import { ErrorBoundary } from "@/components/ui/ErrorBoundary";
import { SpringIn, SpringPop } from "@/components/auth/AuthMotion";

const SHOPPING_ART = require("../../../assets/hargeisa/orbit.webp");

interface AuthScreenProps {
  children: ReactNode;
  /** Tagline under the wordmark. Already localized by the caller. */
  tagline?: string;
  showBrand?: boolean;
  /** Optional top-left control, e.g. a back button. */
  headerLeft?: ReactNode;
  /** Optional node rendered below the card (trust footer, links). */
  footer?: ReactNode;
}

/** Android uses adjustResize. Only iOS needs keyboard padding here. */
export function AuthScreen({
  children,
  tagline,
  showBrand = true,
  headerLeft,
  footer,
}: AuthScreenProps) {
  const { width, fontScale } = useWindowDimensions();
  const compact = width < 360;
  const wide = showBrand && width >= 920 && fontScale < 1.4;
  const stackBrand = wide || fontScale > 1.22;
  const artSize = wide ? Math.min(width * 0.29, 330) : Math.min(width * 0.385, 176);
  const typeSize = wide ? 55 : Math.min(43, width * 0.095);

  return (
    <ErrorBoundary>
      <LinearGradient
        colors={["#FFE6CC", "#FFF4E9", COLORS.warmWhite]}
        locations={[0, 0.38, 0.8]}
        style={styles.outer}
      >
        <SafeAreaView style={styles.safeArea}>
          <KeyboardAvoidingView
            behavior={Platform.OS === "ios" ? "padding" : undefined}
            style={styles.keyboardView}
          >
            <ScrollView
              style={styles.scroll}
              contentContainerStyle={[styles.scrollContent, compact && styles.compactContent]}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              {headerLeft ? (
                <View style={[styles.headerRow, wide && styles.wide]}>{headerLeft}</View>
              ) : null}
              <View style={[styles.layout, wide && styles.wide]}>
                {showBrand ? (
                  <View style={[
                    styles.brandSection,
                    stackBrand && styles.brandStack,
                    wide && styles.brandWide,
                  ]}>
                    <SpringIn fromY={10} style={stackBrand ? styles.centerCopy : styles.brandCopy}>
                      <Text
                        accessibilityLabel="ChinaSuuq"
                        allowFontScaling={false}
                        style={[styles.brandName, { fontSize: typeSize, letterSpacing: -typeSize * 0.065 }]}
                      >
                        China<Text style={styles.brandAccent}>Suuq</Text>
                      </Text>
                      {tagline ? (
                        <Text style={[
                          styles.brandTagline,
                          stackBrand && styles.centerTagline,
                          wide && styles.wideTagline,
                        ]}>{tagline}</Text>
                      ) : null}
                    </SpringIn>
                    <SpringPop delay={40}>
                      <Image
                        source={SHOPPING_ART}
                        accessible={false}
                        contentFit="contain"
                        style={{ width: artSize, height: artSize }}
                      />
                    </SpringPop>
                  </View>
                ) : null}

                <View style={[styles.formColumn, wide && styles.formWide]}>
                  <SpringIn delay={showBrand ? 65 : 0} fromY={14} style={styles.cardWrap}>
                    <View style={[styles.card, compact && styles.compactCard]}>{children}</View>
                  </SpringIn>
                  {footer ? (
                    <SpringIn delay={130} fromY={8} style={styles.footerWrap}>
                      {footer}
                    </SpringIn>
                  ) : null}
                </View>
              </View>
            </ScrollView>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </LinearGradient>
    </ErrorBoundary>
  );
}

interface AuthHeadingProps {
  title: string;
  subtitle?: string;
}

/** Card heading + one-line helper, consistent size across screens. */
export function AuthHeading({ title, subtitle }: AuthHeadingProps) {
  return (
    <View style={styles.headingWrap}>
      <Text accessibilityRole="header" style={styles.headingTitle}>{title}</Text>
      {subtitle ? <Text style={styles.headingSubtitle}>{subtitle}</Text> : null}
    </View>
  );
}

/** Screen-level error (failed request). Field-level errors live in AuthField. */
export function AuthErrorBanner({ message }: { message: string }) {
  return (
    <View style={styles.errorBanner} accessibilityRole="alert" accessibilityLiveRegion="polite">
      <AlertCircle size={16} color={COLORS.error} style={styles.errorBannerIcon} />
      <Text style={styles.errorBannerText}>{message}</Text>
    </View>
  );
}

/** Small, honest trust line — no fabricated numbers, no emoji. */
export function AuthTrustFooter({ text }: { text: string }) {
  return (
    <View style={styles.trustFooter}>
      <ShieldCheck size={16} color="#76685C" />
      <Text style={styles.trustText}>{text}</Text>
    </View>
  );
}

interface AuthBackButtonProps {
  label: string;
  onPress: () => void;
}

/** Keep the icon and translated label in a single touch target. */
export function AuthBackButton({ label, onPress }: AuthBackButtonProps) {
  return (
    <TouchableOpacity
      style={styles.backHit}
      onPress={onPress}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <View style={styles.backTile}>
        <ArrowLeft size={20} color={COLORS.gray700} />
      </View>
      <Text style={styles.backLabel}>{label}</Text>
    </TouchableOpacity>
  );
}

interface AuthLinkRowProps {
  question: string;
  action: string;
  onPress: () => void;
  actionLoading?: boolean;
}

/** "Already have an account? Sign in" row, one action, 44px tall. */
export function AuthLinkRow({ question, action, onPress, actionLoading }: AuthLinkRowProps) {
  return (
    <View style={styles.linkRow}>
      <Text style={styles.linkRowQuestion}>{question}</Text>
      <TouchableOpacity
        onPress={onPress}
        disabled={actionLoading}
        activeOpacity={0.7}
        hitSlop={{ top: 12, bottom: 12, left: 8, right: 8 }}
        accessibilityRole="button"
        accessibilityLabel={action}
        accessibilityState={{ disabled: !!actionLoading }}
      >
        {actionLoading ? (
          <ActivityIndicator size="small" color={COLORS.primary} />
        ) : (
          <Text style={styles.linkRowAction}>{action}</Text>
        )}
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  outer: {
    flex: 1,
    backgroundColor: COLORS.warmWhite,
  },
  safeArea: {
    flex: 1,
  },
  keyboardView: {
    flex: 1,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: "center",
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.md,
    paddingBottom: SPACING.xxl,
  },
  compactContent: {
    paddingHorizontal: SPACING.md,
    paddingTop: SPACING.sm,
    paddingBottom: SPACING.lg,
  },
  layout: {
    width: "100%",
    maxWidth: 460,
    alignSelf: "center",
  },
  wide: {
    maxWidth: 1020,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 40,
  },
  headerRow: {
    width: "100%",
    maxWidth: 460,
    alignSelf: "center",
    marginBottom: SPACING.sm,
  },
  backHit: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
    minHeight: 44,
    justifyContent: "center",
    alignSelf: "flex-start",
    paddingRight: SPACING.lg,
  },
  backTile: {
    width: 40,
    height: 40,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: COLORS.black,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 1,
  },
  backLabel: {
    fontSize: 15,
    fontFamily: FONTS.medium,
    color: "#6D655E",
  },

  brandSection: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: SPACING.xs,
    marginBottom: SPACING.md,
  },
  brandStack: {
    flexDirection: "column-reverse",
    justifyContent: "center",
    gap: SPACING.sm,
    marginBottom: SPACING.xl,
  },
  brandWide: {
    flex: 1,
    marginBottom: 0,
    gap: SPACING.lg,
  },
  brandCopy: {
    flex: 1,
    paddingLeft: SPACING.sm,
  },
  centerCopy: {
    alignItems: "center",
  },
  brandName: {
    fontFamily: FONTS.bold,
    color: "#191816",
    includeFontPadding: false,
  },
  brandAccent: {
    color: "#FF690F",
  },
  brandTagline: {
    fontSize: 14,
    fontFamily: FONTS.medium,
    color: "#60584F",
    marginTop: SPACING.sm,
    lineHeight: 20,
    maxWidth: 220,
  },
  centerTagline: {
    textAlign: "center",
    maxWidth: 380,
  },
  wideTagline: {
    fontSize: 17,
    lineHeight: 25,
  },
  formColumn: {
    width: "100%",
  },
  formWide: {
    width: "49%",
    maxWidth: 460,
  },
  cardWrap: {
    width: "100%",
  },
  card: {
    width: "100%",
    backgroundColor: COLORS.white,
    borderRadius: 28,
    paddingHorizontal: SPACING.xl,
    paddingTop: SPACING.xxl,
    paddingBottom: SPACING.lg,
    borderWidth: 1,
    borderColor: "#F5E8DC",
    shadowColor: "#8C4E1D",
    shadowOffset: { width: 0, height: 9 },
    shadowOpacity: 0.08,
    shadowRadius: 24,
    elevation: 3,
  },
  compactCard: {
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.xl,
    paddingBottom: SPACING.md,
    borderRadius: RADIUS.xxl,
  },

  headingWrap: {
    marginBottom: SPACING.xl,
  },
  headingTitle: {
    fontSize: 26,
    fontFamily: FONTS.bold,
    color: COLORS.black,
    marginBottom: SPACING.xs,
    letterSpacing: -1.05,
  },
  headingSubtitle: {
    fontSize: 14,
    fontFamily: FONTS.regular,
    color: "#6D655E",
    lineHeight: 20,
  },

  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: COLORS.errorBg,
    borderRadius: RADIUS.md,
    padding: SPACING.md,
    marginBottom: SPACING.lg,
    borderWidth: 1,
    borderColor: "rgba(217,45,32,0.14)",
  },
  errorBannerIcon: {
    marginRight: SPACING.sm,
    flexShrink: 0,
  },
  errorBannerText: {
    fontSize: 13,
    fontFamily: FONTS.medium,
    color: COLORS.error,
    flex: 1,
    lineHeight: 18,
  },

  footerWrap: {
    marginTop: SPACING.xl,
    alignItems: "center",
  },
  trustFooter: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.xs,
  },
  trustText: {
    flexShrink: 1,
    textAlign: "center",
    fontSize: 12,
    lineHeight: 18,
    fontFamily: FONTS.medium,
    color: "#70665D",
  },

  linkRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    alignItems: "center",
    minHeight: 44,
    marginTop: SPACING.md,
  },
  linkRowQuestion: {
    fontSize: 14,
    fontFamily: FONTS.regular,
    color: COLORS.gray500,
  },
  linkRowAction: {
    fontSize: 14,
    fontFamily: FONTS.semibold,
    color: COLORS.primary,
    marginLeft: SPACING.xs,
  },
});
