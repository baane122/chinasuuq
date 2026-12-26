import { ProfileIntro } from "@/components/profile/ProfileIntro";
import { GlassPressable } from "@/components/ui/Glass";
import { EmptyState } from "@/components/EmptyState";
import { useI18n } from "@/lib/i18n";
import { SignInPrompt } from "@/components/ui/SignInPrompt";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import React, { useEffect, useState } from "react";
import { View, Text, StyleSheet, ScrollView, Pressable, TextInput, Alert, ActivityIndicator, Switch, KeyboardAvoidingView, Platform } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter, useLocalSearchParams } from "expo-router";
import { Home, MapPin, Phone, User, Save } from "lucide-react-native";
import * as Haptics from "expo-haptics";
import { COLORS, SPACING, RADIUS, FONTS } from "@/lib/theme";
import { useAuthStore } from "@/store/auth";
import { readAddresses, saveAddress } from "@/db/index";

const LABELS = ["Home", "Office", "Other"];

export default function AddAddressScreen() {
  const owner = useAuthStore(s => s.user?.id);
  const { id } = useLocalSearchParams<{ id?: string }>();
  return <AddressForm key={JSON.stringify([owner, id])} />;
}

function AddressForm() {
  const router = useRouter();
  const { locale } = useI18n();
  const so = locale === "so";
  const params = useLocalSearchParams<{ id?: string }>();
  const user = useAuthStore((s) => s.user);
  const editingId = params?.id;

  const [label, setLabel] = useState("Home");
  const [fullName, setFullName] = useState(user?.full_name || "");
  const [phone, setPhone] = useState(user?.phone || "");
  const [city, setCity] = useState(user?.city || "");
  const [district, setDistrict] = useState("");
  const [addressLine1, setAddressLine1] = useState("");
  const [addressLine2, setAddressLine2] = useState("");
  const [isDefault, setIsDefault] = useState(false);
  const [loadedId, setLoadedId] = useState<string>();
  const [saving, setSaving] = useState(false);

  const [readError, setReadError] = useState<"missing" | "offline" | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [saveError, setSaveError] = useState("");

  useEffect(() => {
    if (!editingId || !user?.id) return;
    let active = true;
    setReadError(null);
    void readAddresses(user.id).then((result) => {
      if (!active) return;
      if (result.failed) return setReadError("offline");
      const found = result.addresses.find(row => row.user_id === user.id && row.id === editingId);
      if (!found) return setReadError("missing");
      setLoadedId(editingId);
      setLabel(found.label || "Home");
      setFullName(found.full_name || "");
      setPhone(found.phone || "");
      setCity(found.city || "");
      setDistrict(found.district || "");
      setAddressLine1(found.address_line1 || "");
      setAddressLine2(found.address_line2 || "");
      setIsDefault(found.is_default || false);
    }).catch(() => { if (active) setReadError("offline"); });
    return () => { active = false; };
  }, [editingId, user?.id, attempt]);

  const handleSave = async () => {
    if (saving || (editingId && loadedId !== editingId)) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (!user?.id) { Alert.alert(so ? "Soo gal" : "Sign in required", so ? "Soo gal si aad u kaydiso cinwaanka." : "Please sign in to save an address."); return; }
    if (!fullName.trim() || !city.trim() || !addressLine1.trim()) {
      setSaveError(so ? "Geli magacaaga, magaalada iyo cinwaanka." : "Enter your name, city and street address.");
      return;
    }
    setSaveError("");
    setSaving(true);
    try {
      const result = await saveAddress({
        id: editingId,
        user_id: user.id,
        label,
        full_name: fullName.trim(),
        phone: phone.trim(),
        city: city.trim(),
        district: district.trim() || undefined,
        address_line1: addressLine1.trim(),
        address_line2: addressLine2.trim() || undefined,
        is_default: isDefault,
      });
      if (useAuthStore.getState().user?.id !== user.id) return;
      if (result.ok) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        if (router.canGoBack()) router.back();
        else router.replace("/profile/addresses");
      } else {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        setSaveError(so ? "Cinwaanka lama kaydin. Mar kale isku day." : result.error || "Could not save this address. Try again.");
      }
    } catch {
      setSaveError(so ? "Cinwaanka lama kaydin. Mar kale isku day." : "Could not save this address. Try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        {/* Header */}
        <ScreenHeader fallback="/profile/addresses">{editingId ? (so ? "Beddel cinwaanka" : "Edit address") : (so ? "Ku dar cinwaan" : "Add address")}</ScreenHeader>

        {!user ? <SignInPrompt image={require("../../assets/icons/address.webp")} title={so ? "Soo gal si aad u sii waddo" : "Sign in to continue"}
          detail={so ? "Xogtaada ku kaydi akoonkaaga." : "Save your details to your account for faster checkout."} /> :
        readError ? <EmptyState compact image={require("../../assets/icons/address.webp")}
          title={readError === "missing" ? (so ? "Cinwaanka lama helin" : "Address not found") : (so ? "Cinwaanka lama soo dejin" : "Couldn’t load this address")}
          actionLabel={so ? "Mar kale isku day" : "Try again"} onAction={() => setAttempt(n => n + 1)} /> :
        editingId && editingId !== loadedId ? <ActivityIndicator style={{ flex: 1 }} color={COLORS.primary} /> :
        <ScrollView style={styles.scroll} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          <View style={styles.card}>
            <ProfileIntro compact art="address" title={so ? "Goobta gaarsiinta" : "Delivery details"}
              detail={so ? "Geli magaca qaataha iyo goobta saxda ah." : "Include the recipient and the nearest landmark."} />
            <Text style={styles.fieldLabel}>{so ? "Nooca cinwaanka" : "Label"}</Text>
            <View style={styles.labelRow}>
              {LABELS.map((l) => (
                <Pressable
                  accessibilityRole="radio" accessibilityState={{ checked: label === l }}
                  key={l}
                  style={[styles.labelChip, label === l && styles.labelChipActive]}
                  onPress={() => { setLabel(l); Haptics.selectionAsync(); }}
                >
                  <Text style={[styles.labelChipText, label === l && styles.labelChipTextActive]}>{so ? ({Home:"Guri", Office:"Xafiis", Other:"Kale"} as Record<string,string>)[l] : l}</Text>
                </Pressable>
              ))}
            </View>

            <Field label={so ? "Magaca oo dhan" : "Full Name"} icon={<User size={18} color={COLORS.primaryDark} />} value={fullName} onChange={setFullName} placeholder={so ? "Magaca qofka qaadanaya" : "Recipient name"} />
            <Field label={so ? "Telefoonka" : "Phone"} icon={<Phone size={18} color={COLORS.primaryDark} />} value={phone} onChange={setPhone} placeholder="+252 ..." keyboardType="phone-pad" />
            <Field label={so ? "Magaalada" : "City"} icon={<MapPin size={18} color={COLORS.primaryDark} />} value={city} onChange={setCity} placeholder={so ? "Tusaale Muqdisho" : "e.g. Mogadishu"} />
            <Field label={so ? "Degmada" : "District / Area"} icon={<MapPin size={18} color={COLORS.primaryDark} />} value={district} onChange={setDistrict} placeholder={so ? "Tusaale Xamar Weyne" : "e.g. Hamar Weyne"} />
            <Field label={so ? "Cinwaanka" : "Address Line 1"} icon={<Home size={18} color={COLORS.primaryDark} />} value={addressLine1} onChange={setAddressLine1} placeholder={so ? "Waddada, dhismaha, calaamadda" : "Street, building, landmark"} />
            <Field label={so ? "Faahfaahin dheeraad ah" : "Address Line 2 (optional)"} icon={<Home size={18} color={COLORS.primaryDark} />} value={addressLine2} onChange={setAddressLine2} placeholder={so ? "Guriga, dabaqa" : "Apartment, floor"} />

            <View style={styles.defaultRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.defaultTitle}>{so ? "Ka dhig cinwaanka koowaad" : "Set as default"}</Text>
                <Text style={styles.defaultSub}>{so ? "U isticmaal cinwaankan dalabyada cusub" : "Use this address for new orders"}</Text>
              </View>
              <Switch value={isDefault} onValueChange={setIsDefault} trackColor={{ false: COLORS.gray300, true: COLORS.primary }} thumbColor={COLORS.white} />
            </View>

            {!!saveError && <Text accessibilityRole="alert" style={{ color: COLORS.error, marginTop: 10 }}>{saveError}</Text>}
            <GlassPressable tone="primary" style={[styles.saveButton, saving && styles.saveButtonDisabled]} onPress={handleSave} disabled={saving || (!!editingId && loadedId !== editingId)} android_ripple={{ color: "rgba(255,255,255,0.2)" }}>
              {saving ? <ActivityIndicator size="small" color={COLORS.black} /> : <><Save size={18} color={COLORS.black} /><Text style={styles.saveButtonText}>{so ? "Kaydi cinwaanka" : "Save address"}</Text></>}
            </GlassPressable>
          </View>
          <View style={{ height: SPACING.xxl }} />
        </ScrollView>}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function Field({ label, icon, value, onChange, placeholder, keyboardType }: { label: string; icon: React.ReactNode; value: string; onChange: (t: string) => void; placeholder?: string; keyboardType?: "default" | "phone-pad"; }) {
  const [focused,setFocused] = React.useState(false);
  return (
    <View style={styles.fieldGroup}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <View style={[styles.inputRow, focused && styles.focused]}>
        {icon}
        <TextInput onFocus={()=>setFocused(true)} onBlur={()=>setFocused(false)} accessibilityLabel={label} style={styles.input} value={value} onChangeText={onChange} placeholder={placeholder} placeholderTextColor={COLORS.gray400} keyboardType={keyboardType} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.warmWhite },
  scroll: { flex: 1, width: "100%", maxWidth: 620, alignSelf: "center", },
  card: { backgroundColor: COLORS.white, borderRadius: 22, marginHorizontal: SPACING.lg, marginTop: SPACING.lg, padding: SPACING.lg, borderWidth: 1, borderColor: COLORS.border },
  fieldLabel: { fontSize: 14, fontFamily: FONTS.semibold, color: COLORS.black, marginBottom: 7 },
  labelRow: { flexDirection: "row", flexWrap:"wrap", gap: SPACING.sm, marginBottom: SPACING.md },
  labelChip: { flexGrow:1, minHeight: 44, alignItems: "center", justifyContent: "center", paddingHorizontal: SPACING.xs, paddingVertical: SPACING.sm, borderRadius: RADIUS.pill, borderWidth: 1, borderColor: COLORS.gray300 },
  labelChipActive: { backgroundColor: COLORS.softOrange, borderColor: COLORS.primary },
  labelChipText: { textAlign: "center", fontSize: 13, fontFamily: FONTS.medium, color: COLORS.textSecondary },
  labelChipTextActive: { color: COLORS.primaryDark, fontFamily:FONTS.bold },
  fieldGroup: { marginBottom: SPACING.md },
  focused:{backgroundColor:COLORS.warmWhite, borderColor:COLORS.primary},
  inputRow: { flexDirection: "row", alignItems: "center", backgroundColor: COLORS.gray50, borderRadius: 15, borderWidth: 1, borderColor: COLORS.border, paddingHorizontal: SPACING.md, gap: SPACING.sm, minHeight: 48 },
  input: { flex: 1, fontSize: 15, fontFamily: FONTS.regular, color: COLORS.black, minHeight: 48 },
  defaultRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: SPACING.md, borderTopWidth: 1, borderTopColor: COLORS.border, marginTop: SPACING.sm },
  defaultTitle: { fontSize: 14, fontFamily: FONTS.semibold, color: COLORS.black },
  defaultSub: { fontSize: 12, fontFamily: FONTS.regular, color: COLORS.textSecondary, marginTop: 1 },
  saveButton: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: SPACING.sm, backgroundColor: COLORS.primary, borderRadius: RADIUS.pill, minHeight:50, paddingVertical: SPACING.md, marginTop: SPACING.sm },
  saveButtonDisabled: { opacity: 0.6 },
  saveButtonText: { flexShrink: 1, textAlign: "center", fontSize: 15, fontFamily: FONTS.semibold, color: COLORS.black },
});
