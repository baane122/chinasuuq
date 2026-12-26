import { GlassPressable } from "@/components/ui/Glass";
import { expo as appConfig } from "../../app.json";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import React, { useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  Linking,
  Alert,
  TextInput,
  ActivityIndicator,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import {
  MessageCircle,
  HelpCircle,
  ChevronRight,
  ExternalLink,
  Mail,
  Phone,
  Send,
} from "lucide-react-native";
import * as Haptics from "expo-haptics";
import { COLORS, SPACING, RADIUS, FONTS } from "@/lib/theme";
import {
  WHATSAPP_LINK,
  SUPPORT_EMAIL,
  SUPPORT_PHONE_DISPLAY,
  SUPPORT_PHONE_E164,
} from "@/lib/constants";
import { useI18n } from "@/lib/i18n";
import { createSupportTicket } from "@/db";
import { useAuthStore } from "@/store/auth";
import { Image } from "expo-image";

const SUPPORT_HERO = require("../../assets/icons/support.webp");

const FAQ_ITEMS = [
  {
    q_en: "How do I place an order?",
    q_so: "Sideen u dalban karaa dalab?",
    a_en: "Search by name, photo or product link. Add available products to your basket or ask us for a quote from 1688, Alibaba.com, YiwuGo or ChinaGoods.",
    a_so: "Ku raadi magac, sawir ama isku xir. Alaabta aad hesho ku dar dambiisha ama noo soo dir codsi qiime oo ku saabsan 1688, Alibaba.com, YiwuGo ama ChinaGoods.",
  },
  {
    q_en: "What shipping methods are available?",
    q_so: "Nooca rarka ee la heli karo waa kuu?",
    a_en: "Air Freight (7–14 days) and Sea Freight (25–35 days). Shipping is paid upon arrival in Somalia.",
    a_so: "Rarka Hawada (7-14 maalmood) iyo Rarka Badda (25-35 maalmood). Rarka waa la bixiyaa marka la gaaro Soomaaliya.",
  },
  {
    q_en: "What payment methods do you accept?",
    q_so: "Hababka lacag bixinta ee la aqbalayo waa kuwa?",
    a_en: "We accept ZAAD, Edahab, Premier Wallet, EVC Plus, Sahal, and Bank Transfer.",
    a_so: "Waxaan aqbalnaa ZAAD, Edahab, Premier Wallet, EVC Plus, Sahal, iyo Bank Transfer.",
  },
  {
    q_en: "How can I track my order?",
    q_so: "Sideen u raadikaraa dalabkayga?",
    a_en: "Go to the Orders tab in your account. Each order has real-time tracking updates from purchase to delivery.",
    a_so: "Ku tag tab-ka Dalabka ee akoonkaaga. Dalab kasta wuxuu leeyahay cusbooneysiin raadraac toos ah.",
  },
  {
    q_en: "Can I return a product?",
    q_so: "Ma dib u CELIN karaa alaab?",
    a_en: "Returns are handled case by case. Contact us on WhatsApp and we'll assist you with any issues.",
    a_so: "Dib u celintu waa loo maamulaa xaalad walba. La xiriir WhatsApp oo waxaan ku caawin doonnaa dhibaato kasta.",
  },
  {
    q_en: "Do you ship to all cities in Somalia?",
    q_so: "Maad u dirtaa magaalooyinka Soomaaliya oo dhan?",
    a_en: "Yes, we ship to Mogadishu, Hargeisa, Bosaso, Kismayo, Baidoa, and all major cities across Somalia.",
    a_so: "Haa, waxaan u dirnaa Muqdisho, Hargeysa, Bosaso, Kismaayo, Baydhabo, iyo magaalooyiin kale oo waaweyn.",
  },
];

export default function SupportScreen() {
  const { t, locale } = useI18n();
  const router = useRouter();
  const authUser = useAuthStore((s) => s.user);

  const { topic } = useLocalSearchParams<{ topic?: string }>();
  const [subject, setSubject] = useState(topic === "return"
    ? (locale === "so" ? "Codsiga soo celinta alaabta" : "Request a return") : "");
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const openWhatsApp = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    Linking.openURL(WHATSAPP_LINK).catch(() => {
      Alert.alert(t("common.error"), t("support.whatsappError"));
    });
  };

  /**
   * A phone/mail tap that cannot be opened (no SIM, no mail app, a tablet) used
   * to fail silently — the row flashed and nothing happened. Say what failed.
   */
  const openContactLink = (url: string, label: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    Linking.openURL(url).catch(() => {
      Alert.alert(
        `Could not open ${label}`,
        `This device has no app that can open ${label.toLowerCase()}. Reach us on WhatsApp instead.`,
        [{ text: t("common.cancel"), style: "cancel" }, { text: "WhatsApp", onPress: openWhatsApp }]
      );
    });
  };

  const handleSubmitTicket = async () => {
    if (submitting) return;
    // Tickets are tied to an account (RLS), so a guest would fill the form and
    // only learn at the end that it cannot be sent. Send them to sign in first.
    if (!authUser?.id) {
      Alert.alert(
        t("support.signInRequiredTitle"),
        t("support.signInRequired"),
        [
          { text: t("common.cancel"), style: "cancel" },
          {
            text: t("support.signIn"),
            onPress: () => router.push({ pathname: "/(auth)/login", params: { resume: "1" } }),
          },
        ]
      );
      return;
    }
    if (!subject.trim() || !message.trim()) {
      Alert.alert(t("support.missingInfoTitle"), t("support.missingInfo"));
      return;
    }
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setSubmitting(true);
    try {
      const result = await createSupportTicket(
        { subject, message },
        authUser?.id ?? null
      );
      if (result.ok) {
        Alert.alert(t("support.ticketSubmittedTitle"), t("support.ticketSubmitted"));
        setSubject("");
        setMessage("");
      } else {
        Alert.alert(t("support.ticketFailedTitle"), result.error || t("support.ticketFailed"));
      }
    } catch (e) {
      // createSupportTicket rejected the request outright (network throw) —
      // without this the promise rejection was unhandled and the form gave
      // no feedback at all.
      console.warn("[support] ticket submit failed", e);
      Alert.alert(
        t("common.error"),
        locale === "en"
          ? "Couldn't send — check your connection and try again."
          : "Ma jirin — fadlan hubi isku xirka internetka kadibna isku day mar kale."
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      {/* Header */}
      <ScreenHeader>{t("profile.help")}</ScreenHeader>

      <ScrollView
        style={styles.scroll}
        showsVerticalScrollIndicator={false}
      >
        {/* Support Hero Illustration */}
        <View style={styles.heroWrap}>
          <Image source={SUPPORT_HERO} style={styles.heroImg} contentFit="contain" />
          <Text style={styles.heroTitle}>{t("support.heroTitle")}</Text>
        </View>

        {/* WhatsApp Contact Card */}
        <GlassPressable
          style={styles.whatsappCard}
          onPress={openWhatsApp}
          android_ripple={{ color: "rgba(37,211,102,0.1)" }}
        >
          <View style={styles.whatsappIconWrapper}>
            <MessageCircle size={28} color={COLORS.white} fill={COLORS.white} />
          </View>
          <View style={styles.whatsappTextBlock}>
            <Text style={styles.whatsappTitle}>{t("support.whatsappTitle")}</Text>
            <Text style={styles.whatsappSubtitle}>
              {t("support.whatsappSubtitle")}
            </Text>
          </View>
          <ExternalLink size={18} color={COLORS.whatsapp} />
        </GlassPressable>

        {/* Contact Options */}
        <View style={styles.contactCard}>
          <Text style={styles.contactCardTitle}>{t("support.otherWays")}</Text>

          <Pressable
            style={styles.contactRow}
            onPress={() => openContactLink(`tel:${SUPPORT_PHONE_E164}`, "the phone app")}
            android_ripple={{ color: COLORS.gray100 }}
          >
            <View style={[styles.contactIconWrapper, { backgroundColor: COLORS.softOrange }]}>
              <Phone size={18} color={COLORS.primary} />
            </View>
            <View style={styles.contactTextBlock}>
              <Text style={styles.contactLabel}>{t("common.phone")}</Text>
              <Text style={styles.contactValue}>{SUPPORT_PHONE_DISPLAY}</Text>
            </View>
            <ChevronRight size={18} color={COLORS.gray400} />
          </Pressable>

          <View style={styles.contactDivider} />

          <Pressable
            style={styles.contactRow}
            onPress={() => openContactLink(`mailto:${SUPPORT_EMAIL}`, "the email app")}
            android_ripple={{ color: COLORS.gray100 }}
          >
            <View style={[styles.contactIconWrapper, { backgroundColor: COLORS.infoBg }]}>
              <Mail size={18} color={COLORS.info} />
            </View>
            <View style={styles.contactTextBlock}>
              <Text style={styles.contactLabel}>{t("common.email")}</Text>
              <Text style={styles.contactValue}>support@chinasuuq.com</Text>
            </View>
            <ChevronRight size={18} color={COLORS.gray400} />
          </Pressable>
        </View>

        {/* FAQ Section */}
        <View style={styles.faqCard}>
          <Text style={styles.faqCardTitle}>
            <HelpCircle size={16} color={COLORS.primary} /> {t("support.faqTitle")}
          </Text>

          {FAQ_ITEMS.map((item, index) => (
            <React.Fragment key={index}>
              {index > 0 && <View style={styles.faqDivider} />}
              <View style={styles.faqItem}>
                <Text style={styles.faqQuestion}>{locale === "en" ? item.q_en : item.q_so}</Text>
                <Text style={styles.faqAnswer}>{locale === "en" ? item.a_en : item.a_so}</Text>
              </View>
            </React.Fragment>
          ))}
        </View>

        {/* Contact / Submit Ticket Form */}
        <View style={styles.ticketCard}>
          <View style={styles.ticketHeader}>
            <View style={styles.ticketIconWrap}>
              <Send size={18} color={COLORS.primary} />
            </View>
            <View>
              <Text style={styles.ticketTitle}>{t("support.ticketTitle")}</Text>
              <Text style={styles.ticketSubtitle}>
                {t("support.ticketSubtitle")}
              </Text>
            </View>
          </View>

          <Text style={styles.inputLabel}>{t("support.subjectLabel")}</Text>
          <TextInput
            style={styles.input}
            value={subject}
            onChangeText={setSubject}
            placeholder={t("support.subjectPlaceholder")}
            placeholderTextColor={COLORS.textMuted}
            maxLength={120}
          />

          <Text style={styles.inputLabel}>{t("support.messageLabel")}</Text>
          <TextInput
            style={[styles.input, styles.messageInput]}
            value={message}
            onChangeText={setMessage}
            placeholder={t("support.messagePlaceholder")}
            placeholderTextColor={COLORS.textMuted}
            multiline
            textAlignVertical="top"
            maxLength={2000}
          />

          <GlassPressable tone="primary"
            style={({ pressed }) => [
              styles.submitButton,
              pressed && { opacity: 0.85 },
              submitting && { opacity: 0.7 },
            ]}
            onPress={handleSubmitTicket}
            disabled={submitting}
            android_ripple={{ color: COLORS.primaryDark }}
          >
            {submitting ? (
              <ActivityIndicator color={COLORS.black} size="small" />
            ) : (
              <>
                <Send size={16} color={COLORS.black} />
                <Text style={styles.submitButtonText}>{t("support.submitTicket")}</Text>
              </>
            )}
          </GlassPressable>
        </View>

        {/* Footer */}
        <View style={styles.footer}>
          <Text style={styles.footerText}>{t("support.footer")}</Text>
          <Text style={styles.footerVersion}>v{appConfig.version}</Text>
        </View>

        <View style={{ height: SPACING.lg }} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.warmWhite,
  },
  heroWrap: {
    alignItems: "center",
    paddingTop: SPACING.xl,
    paddingBottom: SPACING.lg,
  },
  heroImg: {
    width: 112,
    height: 112,
    marginBottom: SPACING.md,
  },
  heroTitle: {
    textAlign: "center",
    fontSize: 22,
    fontFamily: FONTS.bold,
    color: COLORS.black,
  },
  scroll: {
    width: "100%", maxWidth: 720, alignSelf: "center", flex: 1,
  },
  whatsappCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.md,
    marginHorizontal: SPACING.lg,
    marginTop: SPACING.lg,
    backgroundColor: COLORS.successBg,
    borderRadius: RADIUS.lg,
    padding: SPACING.lg,
    borderWidth: 1,
    borderColor: "#A7F3D0",
  },
  whatsappIconWrapper: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: COLORS.whatsapp,
    alignItems: "center",
    justifyContent: "center",
  },
  whatsappTextBlock: {
    flex: 1,
  },
  whatsappTitle: {
    fontSize: 15,
    fontFamily: FONTS.semibold,
    color: COLORS.black,
    marginBottom: 2,
  },
  whatsappSubtitle: {
    fontSize: 12,
    fontFamily: FONTS.regular,
    color: COLORS.gray600,
  },
  contactCard: {
    backgroundColor: COLORS.white,
    borderRadius: RADIUS.lg,
    marginHorizontal: SPACING.lg,
    marginTop: SPACING.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: "hidden",
  },
  contactCardTitle: {
    fontSize: 14,
    fontFamily: FONTS.semibold,
    color: COLORS.black,
    padding: SPACING.lg,
    paddingBottom: SPACING.sm,
  },
  contactRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: SPACING.md,
    paddingHorizontal: SPACING.lg,
    gap: SPACING.md,
  },
  contactIconWrapper: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  contactTextBlock: {
    flex: 1,
  },
  contactLabel: {
    fontSize: 14,
    fontFamily: FONTS.medium,
    color: COLORS.black,
  },
  contactValue: {
    fontSize: 12,
    fontFamily: FONTS.regular,
    color: COLORS.textSecondary,
    marginTop: 1,
  },
  contactDivider: {
    height: 1,
    backgroundColor: COLORS.border,
    marginLeft: SPACING.lg + 36 + SPACING.md,
  },
  faqCard: {
    backgroundColor: COLORS.white,
    borderRadius: RADIUS.lg,
    marginHorizontal: SPACING.lg,
    marginTop: SPACING.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: "hidden",
  },
  faqCardTitle: {
    fontSize: 14,
    fontFamily: FONTS.semibold,
    color: COLORS.black,
    padding: SPACING.lg,
    paddingBottom: SPACING.sm,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  faqItem: {
    paddingVertical: SPACING.md,
    paddingHorizontal: SPACING.lg,
  },
  faqQuestion: {
    fontSize: 14,
    fontFamily: FONTS.semibold,
    color: COLORS.black,
    marginBottom: 4,
  },
  faqAnswer: {
    fontSize: 13,
    fontFamily: FONTS.regular,
    color: COLORS.textSecondary,
    lineHeight: 19,
  },
  faqDivider: {
    height: 1,
    backgroundColor: COLORS.border,
    marginLeft: SPACING.lg,
  },
  // Contact / Submit Ticket form
  ticketCard: {
    backgroundColor: COLORS.white,
    borderRadius: RADIUS.lg,
    marginHorizontal: SPACING.lg,
    marginTop: SPACING.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SPACING.lg,
  },
  ticketHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.md,
    marginBottom: SPACING.md,
  },
  ticketIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: COLORS.softOrange,
    alignItems: "center",
    justifyContent: "center",
  },
  ticketTitle: {
    fontSize: 15,
    fontFamily: FONTS.semibold,
    color: COLORS.black,
  },
  ticketSubtitle: {
    fontSize: 12,
    fontFamily: FONTS.regular,
    color: COLORS.textSecondary,
    marginTop: 1,
  },
  inputLabel: {
    fontSize: 12,
    fontFamily: FONTS.medium,
    color: COLORS.textSecondary,
    marginBottom: SPACING.xs,
  },
  input: {
    backgroundColor: COLORS.warmWhite,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    fontSize: 14,
    fontFamily: FONTS.regular,
    color: COLORS.black,
    minHeight: 44,
    marginBottom: SPACING.md,
  },
  messageInput: {
    minHeight: 96,
    paddingTop: SPACING.md,
  },
  submitButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: SPACING.sm,
    backgroundColor: COLORS.primary,
    paddingVertical: SPACING.md,
    borderRadius: RADIUS.pill,
    minHeight: 48,
    marginTop: SPACING.xs,
  },
  submitButtonText: {
    flexShrink: 1,
    textAlign: "center",
    color: COLORS.black,
    fontSize: 15,
    fontFamily: FONTS.semibold,
  },
  footer: {
    alignItems: "center",
    paddingTop: SPACING.xxl,
    paddingBottom: SPACING.lg,
  },
  footerText: {
    fontSize: 12,
    fontFamily: FONTS.regular,
    color: COLORS.textMuted,
    marginBottom: 4,
  },
  footerVersion: {
    fontSize: 11,
    fontFamily: FONTS.regular,
    color: COLORS.textMuted,
  },
});