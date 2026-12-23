import React from "react";
import { useWhatsAppTemplates } from "@/api/useWhatsAppTemplates";
import { useI18n } from "@/lib/i18n";
import { Alert, View, Text, StyleSheet, TouchableOpacity, Linking } from "react-native";
import { Image } from "expo-image";
import { COLORS, SPACING, RADIUS, FONTS, SUPPORT_PHONE_DISPLAY } from "@/lib/constants";

const WA_ICON = require("../../../assets/brand/whatsapp.webp");

export function WhatsAppCard() {
  const { locale, t } = useI18n();
  const { supportLink } = useWhatsAppTemplates(locale);
  const so = locale === "so";
  return (
    <TouchableOpacity
      style={styles.container}
      activeOpacity={0.8}
      accessibilityRole="button"
      onPress={() => Linking.openURL(supportLink()).catch(() => Alert.alert(t("support.whatsappError"), SUPPORT_PHONE_DISPLAY))}
    >
      <View style={styles.iconWrapper}>
        <Image source={WA_ICON} style={styles.waIcon} contentFit="contain" />
      </View>
      <View style={styles.textBlock}>
        <Text style={styles.title}>{so ? "Ma weyday waxaad rabtay?" : "Can't find what you need?"}</Text>
        <Text style={styles.subtitle}>{so ? "WhatsApp nagala hadal si aan bilaash kuugu raadino" : "Chat with us on WhatsApp for free sourcing"}</Text>
      </View>
      <View style={styles.buttonBadge}>
        <Text style={styles.buttonText}>{so ? "Qor" : "Chat"}</Text>
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: "row",
    alignItems: "center",
    marginHorizontal: SPACING.lg,
    marginTop: SPACING.sm,
    marginBottom: SPACING.xxl,
    backgroundColor: COLORS.softOrange,
    borderRadius: RADIUS.lg,
    padding: SPACING.lg,
    gap: SPACING.md,
  },
  iconWrapper: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: COLORS.whatsapp,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  waIcon: { width: 28, height: 28 },
  textBlock: {
    flex: 1,
  },
  title: {
    fontSize: 14,
    fontFamily: FONTS.semibold,
    color: COLORS.black,
    marginBottom: 2,
  },
  subtitle: {
    fontSize: 12,
    fontFamily: FONTS.regular,
    color: COLORS.gray600,
  },
  buttonBadge: {
    backgroundColor: COLORS.whatsapp,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    borderRadius: RADIUS.pill,
  },
  buttonText: {
    fontSize: 13,
    fontFamily: FONTS.semibold,
    color: COLORS.white,
  },
});
