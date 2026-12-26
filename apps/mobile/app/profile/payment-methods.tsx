import { formatUSD } from "@/lib/utils";
import { paymentLabel } from "@/lib/orderProgress";
import { ProfileIntro } from "@/components/profile/ProfileIntro";
import { GlassPressable } from "@/components/ui/Glass";
import { SignInPrompt } from "@/components/ui/SignInPrompt";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import React, { useEffect, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  Pressable,
  ActivityIndicator,
  TextInput,
  Alert,
  Modal,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import {
  CreditCard,
  Check,
  Wallet,
  Banknote,
  Plus,
  X,
} from "lucide-react-native";
import * as Haptics from "expo-haptics";
import { COLORS, SPACING, RADIUS, FONTS } from "@/lib/theme";
import { useI18n } from "@/lib/i18n";
import { useAuthStore } from "@/store/auth";
import { readPaymentPref, writePaymentPref } from "@/lib/prefs";
import {
  getPaymentsByUser,
  getSavedPaymentMethods,
  addSavedPaymentMethod,
  deleteSavedPaymentMethod,
  type PaymentRecord,
} from "@/db/index";

const PAYMENT_IMG = require("../../assets/icons/payment.webp");

const METHODS = [
  { id: "zaad", name: "ZAAD", kind: "mobile_money" },
  { id: "edahab", name: "Edahab", kind: "mobile_money" },
  { id: "evc_plus", name: "EVC Plus", kind: "mobile_money" },
  { id: "premier", name: "Premier Wallet", kind: "mobile_money" },
  { id: "sahal", name: "Sahal", kind: "mobile_money" },
  { id: "bank_transfer", name: "Bank Transfer", kind: "bank" },
];

interface SavedMethod {
  id: string;
  method: string;
  identifier: string;
  label: string | null;
  is_default: boolean;
}
// The API can serialize a decimal column as a string. An unavailable value
// is not evidence of a zero payment.
function paymentAmount(raw: unknown) {
  const amount = typeof raw === "number" ? raw
    : typeof raw === "string" && raw.trim() ? Number(raw) : NaN;
  return Number.isFinite(amount) ? formatUSD(amount) : "—";
}

export default function PaymentMethodsScreen() {
  const owner = useAuthStore((s) => s.user?.id);
  return <PaymentMethodsContent key={owner ?? "guest"} />;
}

function PaymentMethodsContent() {
  const { t, locale } = useI18n();
  const user = useAuthStore((s) => s.user);
  const [selected, setSelected] = useState("");
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [historyFailed, setHistoryFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saved, setSaved] = useState<SavedMethod[]>([]);
  // A failed read must not render as "no saved methods" — that told a customer
  // their saved accounts were gone and invited them to add them again.
  const [savedFailed, setSavedFailed] = useState(false);
  const [modalMethod, setModalMethod] = useState<string | null>(null);
  const [phone, setPhone] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    (async () => {
      if (!user?.id) { setLoading(false); return; }
      // Three independent reads. Awaited in series the spinner runs for the
      // sum of all three; issued together it costs the slowest one. allSettled
      // so one broken read cannot blank the other two.
      const [history, pref, methods] = await Promise.allSettled([
        getPaymentsByUser(user.id),
        readPaymentPref(),
        // Resilient read in db/ — cached methods when the backend is down.
        getSavedPaymentMethods(user.id),
      ]);
      if (history.status === "fulfilled") setPayments(history.value);
      else {
        // Render a failed read as a failure, never as "no payment history".
        setHistoryFailed(true);
        console.warn("[payment-methods] payment history load failed", history.reason);
      }
      if (pref.status === "fulfilled") {
        if (pref.value) setSelected(pref.value);
      } else {
        console.warn("[payment-methods] preferred method read failed", pref.reason);
      }
      if (methods.status === "fulfilled") setSaved(methods.value);
      else {
        setSavedFailed(true);
        console.warn("[payment-methods] saved methods load failed", methods.reason);
      }
      setLoading(false);
    })();
  }, [user?.id]);

  const choose = async (id: string) => {
    Haptics.selectionAsync();
    const previous = selected;
    setSelected(id);
    const stored = await writePaymentPref(id);
    if (!stored) {
      // Keep the highlight on the method the device actually remembered.
      setSelected(previous);
      Alert.alert(
        locale === "en" ? "Not saved" : "Lama kaydin",
        locale === "en"
          ? "This device refused to store your preferred method, so checkout will not preselect it."
          : "Qalabkan wuu diiday inuu kaydiyo habka aad doorbiday, sidaas darteed checkout ma horay u dooran doono."
      );
    }
  };

  const openAdd = (methodId: string) => {
    setModalMethod(methodId);
    setPhone("");
  };

  const saveMethod = async () => {
    if (!user?.id || !modalMethod) return;
    if (!/^\+?[0-9\s-]+$/.test(phone.trim()) || phone.replace(/\D/g, "").length < 7) {
      Alert.alert(
        locale === "en" ? "Invalid number" : "Lambarka khaldan",
        locale === "en"
          ? "Please enter a valid phone or account number."
          : "Fadlan geli lambar taleefan ama akoon sax ah."
      );
      return;
    }
    setSaving(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    try {
      const method = METHODS.find((m) => m.id === modalMethod);
      const { row, error } = await addSavedPaymentMethod({
        profileId: user.id,
        method: modalMethod,
        identifier: phone.trim(),
        label: method?.name || null,
        isDefault: saved.length === 0,
      });
      if (error) throw new Error(error);
      if (row) setSaved((prev) => [row as SavedMethod, ...prev]);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setModalMethod(null);
      setPhone("");
    } catch (e: any) {
      Alert.alert(t("common.error"), locale === "so" ? "Habka lacag bixinta lama kaydin." : e?.message || "Could not save payment method.");
    } finally {
      setSaving(false);
    }
  };

  const removeMethod = (id: string) => {
    if (!user?.id) return;
    // The old comment claimed a confirmation that did not exist: one tap on
    // the X deleted a saved payment identifier for good. addresses.tsx already
    // confirms its deletes; this now matches it.
    Alert.alert(
      locale === "en" ? "Remove this method?" : "Ma saarayaa habkan?",
      locale === "en"
        ? "The saved account number will be deleted from your profile."
        : "Lambarka akoonka ee kaydsan ayaa laga tirtiri doonaa borofaylkaaga.",
      [
        { text: t("common.cancel"), style: "cancel" },
        {
          text: t("common.delete"),
          style: "destructive",
          onPress: () => {
            void (async () => {
              try {
                const res = await deleteSavedPaymentMethod(user.id, id);
                if (!res.ok) {
                  Alert.alert(t("common.error"), locale === "so" ? "Habka lacag bixinta lama tirtirin." : res.error || "Could not remove payment method.");
                  return;
                }
                setSaved((prev) => prev.filter((m) => m.id !== id));
              } catch (e: any) {
                Alert.alert(t("common.error"), locale === "so" ? "Habka lacag bixinta lama tirtirin." : e?.message || "Could not remove payment method.");
              }
            })();
          },
        },
      ]
    );
  };

  return (
    <SafeAreaView style={styles.container}>
      {/* Header */}
      <ScreenHeader>{locale === "en" ? "Payment Methods" : "Hababka Lacag Bixinta"}</ScreenHeader>

      {!user?.id ? <SignInPrompt image={PAYMENT_IMG}
        title={locale === "so" ? "Soo gal si aad u maamusho lacag bixinta" : "Sign in to manage payments"}
        detail={locale === "so" ? "Dooro habka aad lacagta ku bixiso oo eeg lacag bixintaadii hore." : "Save your preferred method and review past payments."} /> :
      <FlatList
        style={{ flex: 1 }}
        contentContainerStyle={styles.list}
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={
          <ProfileIntro art="wallet" title={locale === "so" ? "Lacag bixintaada" : "Your payments"}
            detail={locale === "so" ? "Dooro habka lacag bixinta oo eeg lacagihii hore." : "Set a preference and review recent payments."}/>
        }
        data={[
          { key: "methods", title: locale === "en" ? "Choose your preferred method" : "Dooro habkaaga" },
          ...(user
            ? [{ key: "saved", title: locale === "en" ? "Saved methods" : "Hababka keydsan" }]
            : []),
          { key: "history", title: locale === "en" ? "Recent payments" : "Lacag bixintii u danbeysay" },
        ]}
        keyExtractor={(item) => item.key}
        renderItem={({ item }) => {
          if (item.key === "methods") {
            return (
              <View style={styles.card}>
                <Text style={styles.sectionTitle}>{item.title}</Text>
                {METHODS.map((m, i) => {
                  const isSel = selected === m.id;
                  return (
                    <React.Fragment key={m.id}>
                      {i > 0 && <View style={styles.divider} />}
                      <Pressable
                        style={[styles.methodRow,isSel && styles.methodSelected]} accessibilityRole="radio" accessibilityState={{ checked: isSel }}
                        onPress={() => choose(m.id)}
                      >
                        <View style={styles.methodIconWrap}>
                          {m.kind === "bank" ? (
                            <Banknote size={18} color={COLORS.primary} />
                          ) : (
                            <Wallet size={18} color={COLORS.primary} />
                          )}
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.methodName}>{m.name}</Text>
                          <Text style={styles.methodDesc}>{m.kind === "bank"
                            ? (locale === "en" ? "Direct deposit" : "Lacag dhigasho bangi")
                            : (locale === "en" ? "Mobile money" : "Lacagta taleefanka")}</Text>
                        </View>
                        <View style={[styles.radio, isSel && styles.radioSelected]}>
                          {isSel && <Check size={13} color={COLORS.black} />}
                        </View>
                      </Pressable>
                    </React.Fragment>
                  );
                })}
              </View>
            );
          }
          if (item.key === "saved") {
            return (
              <View style={styles.card}>
                <Text style={styles.sectionTitle}>{item.title}</Text>
                {savedFailed ? (
                  <Text style={[styles.emptyText, { color: COLORS.error }]}>
                    {locale === "en"
                      ? "Your saved accounts could not be loaded — this is a connection problem, not an empty list. Reopen this screen to try again."
                      : "Akoonadaada la keydiyay lama soo qaadan karin — waa dhibaato xiriir, ma aha liis madhan. Dib u fur shaashaddan si aad mar kale isku daydo."}
                  </Text>
                ) : saved.length === 0 ? (
                  <Text style={styles.emptyText}>
                    {locale === "en"
                      ? "Add a mobile money or bank account below for faster checkout."
                      : "Ku dar lacagta moobaylka ama akoonka bankiga si aad u dhaqso ugu bixiso."}
                  </Text>
                ) : (
                  saved.map((m, i) => {
                    const meta = METHODS.find((x) => x.id === m.method);
                    return (
                      <React.Fragment key={m.id}>
                        {i > 0 && <View style={styles.divider} />}
                        <View style={styles.savedRow}>
                          <View style={styles.methodIconWrap}>
                            {meta?.kind === "bank" ? (
                              <Banknote size={18} color={COLORS.primary} />
                            ) : (
                              <Wallet size={18} color={COLORS.primary} />
                            )}
                          </View>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.methodName}>
                              {meta?.name || m.method} {m.is_default ? " · ✓" : ""}
                            </Text>
                            <Text style={styles.methodDesc}>{m.identifier}</Text>
                          </View>
                          <Pressable
                            hitSlop={12}
                            onPress={() => removeMethod(m.id)}
                            accessibilityRole="button"
                            accessibilityLabel={
                              locale === "en" ? "Remove saved account" : "Ka saar akoonka kaydsan"
                            }
                            style={{ width: 32, height: 32, alignItems: "center", justifyContent: "center" }}
                          >
                            <X size={16} color={COLORS.textMuted} />
                          </Pressable>
                        </View>
                      </React.Fragment>
                    );
                  })
                )}
                <View style={styles.addMethodRow}>
                  {METHODS.map((m) => (
                    <GlassPressable tone="peach"
                      key={m.id}
                      style={styles.addMethodChip}
                      onPress={() => openAdd(m.id)}
                    >
                      <Plus size={14} color={COLORS.primary} />
                      <Text style={styles.addMethodChipText}>{m.name}</Text>
                    </GlassPressable>
                  ))}
                </View>
              </View>
            );
          }
          return (
            <View style={styles.card}>
              <Text style={styles.sectionTitle}>{item.title}</Text>
              {loading ? (
                <ActivityIndicator color={COLORS.primary} style={{ marginVertical: 20 }} />
              ) : payments.length === 0 ? (
                <Text style={styles.emptyText}>
                  {historyFailed
                    ? locale === "en"
                      ? "Could not load your payment history. This is a connection problem, not an empty history."
                      : "Lama soo qaadan karin taariikhda lacag bixintaada. Waa dhibaato xiriir, maaha taariikh madhan."
                    : locale === "en"
                      ? "No payment history yet. Payments appear after you place orders."
                      : "Wali taariikh lacag bixin ma jiro."}
                </Text>
              ) : (
                payments.map((p, i) => (
                  <React.Fragment key={p.id}>
                    {i > 0 && <View style={styles.divider} />}
                    <View style={styles.paymentRow}>
                      <View style={styles.paymentIconWrap}>
                        <CreditCard size={16} color={COLORS.primary} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.paymentRef}>{p.reference || (locale === "so" ? "Lacagta dalabka" : "Order payment")}</Text>
                        <Text style={styles.paymentStatus}>
                          {paymentLabel(p.status ?? "", locale === "so")}
                          {p.shipping_method === "air" ? (locale === "so" ? " · Hawada" : " · Air")
                            : p.shipping_method === "sea" ? (locale === "so" ? " · Badda" : " · Sea") : ""}
                        </Text>
                      </View>
                      <Text style={styles.paymentAmount}>{paymentAmount(p.amount)}</Text>
                    </View>
                  </React.Fragment>
                ))
              )}
            </View>
          );
        }}
      />}

      {/* Add method modal */}
      <Modal onRequestClose={() => setModalMethod(null)} visible={!!modalMethod} animationType="slide" transparent>
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.modalBackdrop}>
          <SafeAreaView style={styles.modalSheet} edges={["bottom", "left", "right"]}>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.modalContent}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>
                  {locale === "en" ? `Add ${METHODS.find((m) => m.id === modalMethod)?.name}` : `Ku dar ${METHODS.find((m) => m.id === modalMethod)?.name}`}
                </Text>
                <GlassPressable style={styles.close} accessibilityLabel={locale === "en" ? "Cancel" : "Jooji"} onPress={() => setModalMethod(null)}>
                  <X size={20} color={COLORS.black} />
                </GlassPressable>
              </View>
              <Text style={styles.label}>
                {locale === "en" ? "Phone or account number" : "Lambarka taleefanka ama akoonka"}
              </Text>
              <TextInput
                style={styles.input}
                placeholder="+252 61 234 5678"
                placeholderTextColor={COLORS.gray400}
                keyboardType="phone-pad"
                value={phone}
                onChangeText={setPhone}
              />
              <View style={styles.modalActions}>
                <GlassPressable
                  style={styles.cancelBtn}
                  onPress={() => setModalMethod(null)}
                >
                  <Text style={styles.cancelText}>
                    {locale === "en" ? "Cancel" : "Jooji"}
                  </Text>
                </GlassPressable>
                <GlassPressable tone="primary"
                  style={[styles.saveBtn, saving && { opacity: 0.6 }]}
                  onPress={saveMethod}
                  disabled={saving}
                >
                  {saving ? (
                    <ActivityIndicator color={COLORS.black} />
                  ) : (
                    <Text style={styles.saveText}>
                      {locale === "en" ? "Save" : "Kaydi"}
                    </Text>
                  )}
                </GlassPressable>
              </View>
            </ScrollView>
          </SafeAreaView>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  list: { width: "100%", maxWidth: 720, alignSelf: "center", padding: SPACING.lg, paddingBottom: SPACING.xxl },
  container: { flex: 1, backgroundColor: COLORS.warmWhite },
  card: {
    backgroundColor: COLORS.white,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SPACING.lg,
    marginBottom: SPACING.lg,
  },
  sectionTitle: { fontSize: 14, fontFamily: FONTS.semibold, color: COLORS.black, marginBottom: SPACING.sm },
  methodSelected:{backgroundColor:COLORS.primaryBg,borderRadius:15,paddingHorizontal:10},
  methodRow: { flexDirection: "row", alignItems: "center", gap: SPACING.md, paddingVertical: SPACING.md },
  savedRow: { flexDirection: "row", alignItems: "center", gap: SPACING.md, paddingVertical: SPACING.md },
  methodIconWrap: { width: 36, height: 36, borderRadius: 10, backgroundColor: COLORS.softOrange, alignItems: "center", justifyContent: "center" },
  methodName: { fontSize: 14, fontFamily: FONTS.semibold, color: COLORS.black },
  methodDesc: { fontSize: 12, fontFamily: FONTS.regular, color: COLORS.textSecondary },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: COLORS.gray300, alignItems: "center", justifyContent: "center" },
  radioSelected: { borderColor: COLORS.primary, backgroundColor: COLORS.primary },
  divider: { height: 1, backgroundColor: COLORS.border },
  paymentRow: { flexDirection: "row", alignItems: "center", gap: SPACING.md, paddingVertical: SPACING.md },
  paymentIconWrap: { width: 32, height: 32, borderRadius: 8, backgroundColor: COLORS.softOrange, alignItems: "center", justifyContent: "center" },
  paymentRef: { fontSize: 13, fontFamily: FONTS.semibold, color: COLORS.black },
  paymentStatus: { fontSize: 12, fontFamily: FONTS.regular, color: COLORS.textSecondary, textTransform: "capitalize" },
  paymentAmount: { fontSize: 15, fontFamily: FONTS.bold, color: COLORS.primaryDark },
  emptyText: { fontSize: 13, fontFamily: FONTS.regular, color: COLORS.textSecondary, paddingVertical: 12 },
  addMethodRow: { flexDirection: "row", flexWrap: "wrap", gap: SPACING.xs, marginTop: SPACING.md },
  addMethodChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: SPACING.md,
    paddingVertical: 6,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.softOrange,
  },
  addMethodChipText: { flexShrink: 1, fontSize: 13, fontFamily: FONTS.semibold, color: COLORS.primaryDark },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "flex-end",
  },
  modalSheet: {
    width: "100%", maxWidth: 540, maxHeight: "95%", alignSelf: "center",
    backgroundColor: COLORS.white,
    borderTopLeftRadius: RADIUS.xl,
    borderTopRightRadius: RADIUS.xl,
  },
  modalContent: { padding: SPACING.lg },
  close: { width: 44, borderRadius: 22, justifyContent: "center", alignItems: "center" },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: SPACING.lg,
  },
  modalTitle: { flexShrink: 1, marginRight: SPACING.sm, fontSize: 18, fontFamily: FONTS.bold, color: COLORS.black },
  label: {
    fontSize: 13,
    fontFamily: FONTS.semibold,
    color: COLORS.textSecondary,
    marginBottom: SPACING.xs,
  },
  input: {
    height: 52,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: SPACING.lg,
    fontSize: 15,
    color: COLORS.black,
    backgroundColor: COLORS.warmWhite,
  },
  modalActions: { flexDirection: "row", gap: SPACING.sm, marginTop: SPACING.lg },
  cancelBtn: {
    flex: 1,
    minHeight: 50,
    borderRadius: 22,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    alignItems: "center",
    justifyContent: "center",
  },
  cancelText: { color: COLORS.textSecondary, fontSize: 15, fontFamily: FONTS.semibold },
  saveBtn: {
    flex: 2,
    minHeight: 50,
    borderRadius: 22,
    backgroundColor: COLORS.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  saveText: { color: COLORS.black, fontSize: 15, fontFamily: FONTS.bold },
});
