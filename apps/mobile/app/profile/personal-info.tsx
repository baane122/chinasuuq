import { ProfileIntro } from "@/components/profile/ProfileIntro";
import { GlassPressable } from "@/components/ui/Glass";
import { SignInPrompt } from "@/components/ui/SignInPrompt";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import React, { useEffect, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  Alert,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { User, MapPin, Mail, Briefcase, Phone, Save } from "lucide-react-native";
import * as Haptics from "expo-haptics";
import { COLORS, SPACING, RADIUS, FONTS } from "@/lib/theme";
import { useI18n } from "@/lib/i18n";
import { useAuthStore } from "@/store/auth";
import { getProfile, updateProfile } from "@/db/index";

export default function PersonalInfoScreen() {
  const { t, locale } = useI18n();
  const so = locale === "so";
  const user = useAuthStore((s) => s.user);

  const [fullName, setFullName] = useState(user?.full_name || "");
  const [phone, setPhone] = useState(user?.phone || "");
  const [city, setCity] = useState(user?.city || "");
  const [businessName, setBusinessName] = useState("");
  const [saving, setSaving] = useState(false);
  const [initialized, setInitialized] = useState(false);

  // Load persisted profile (from Supabase, fallback to local)
  useEffect(() => {
    (async () => {
      if (!user?.id) { setInitialized(true); return; }
      try {
        const p = await getProfile(user.id);
        if (p) {
          setFullName(p.full_name ?? user.full_name ?? "");
          setPhone(p.phone ?? user.phone ?? "");
          setCity(p.city ?? user.city ?? "");
          setBusinessName(p.business_name ?? "");
        }
      } catch (e) {
        // Falls back to the auth-store values above, so the form is still
        // usable — but a broken profile read must be visible in the log.
        console.warn("[profile:personal-info] profile read failed, using session values", e);
      }
      setInitialized(true);
    })();
  }, [user?.id]);

  const handleSave = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    // A guest has no profile row to update — the old code still said "Saved".
    if (!user?.id) {
      Alert.alert(so ? "Soo gal" : "Sign in required", so ? "Soo gal si aad u kaydiso xogtaada." : "Please sign in to save your details.");
      return;
    }
    if (!fullName.trim()) {
      Alert.alert(so ? "Magac ayaa loo baahan yahay" : "Name required", so ? "Fadlan geli magacaaga oo dhan." : "Please enter your full name.");
      return;
    }
    setSaving(true);
    try {
      // updateProfile resolves { error } — only claim success when it is null.
      const { error } = await updateProfile(user.id, {
        full_name: fullName.trim(),
        phone: phone.trim() || null,
        city: city.trim() || null,
        // The field was labelled "(optional)" and bound to state that was never
        // read or saved — a business name typed here simply vanished.
        business_name: businessName.trim() || null,
      });
      if (error) {
        Alert.alert(t("common.error"), so ? "Xogta lama kaydin. Mar kale isku day." : error || "Could not save. Please try again.");
      } else {
        Alert.alert(so ? "Waa la kaydiyay" : "Saved", so ? "Xogtaada waa la cusboonaysiiyay." : "Your personal information has been updated.");
      }
    } catch (e: any) {
      console.warn("[profile:personal-info] save threw", e);
      Alert.alert(t("common.error"), so ? "Xogta lama kaydin. Mar kale isku day." : e?.message || "Could not save. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        {/* Header */}
        <ScreenHeader>{so ? "Macluumaadka shakhsiga" : "Personal information"}</ScreenHeader>

        {!user ? <SignInPrompt image={require("../../assets/icons/profile.webp")} title={so ? "Soo gal si aad u sii waddo" : "Sign in to continue"}
          detail={so ? "Xogtaada ku kaydi akoonkaaga." : "Save your details to your account for faster checkout."} /> :
        <ScrollView style={styles.scroll} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          {!initialized ? (
            <View style={styles.centerLoading}>
              <ActivityIndicator color={COLORS.primary} />
            </View>
          ) : (
            <View style={styles.card}>
              <ProfileIntro compact art="person" title={fullName.trim() || (so ? "Akoonkayga" : "My account")}
                detail={so ? "Xogta loo adeegsado dalabyadaada." : "Contact details for your orders."} />
              <Field
                label={so ? "Magaca oo dhan" : "Full Name"} icon={<User size={18} color={COLORS.primaryDark} />}
                value={fullName} onChange={setFullName} placeholder={so ? "Magacaaga oo dhan" : "Your full name"}
              />
              <Field
                label={so ? "Iimaylka" : "Email"} icon={<Mail size={18} color={COLORS.primaryDark} />}
                value={user?.email || ""} onChange={() => {}} editable={false} disabled
              />
              <Field
                label={so ? "Telefoonka" : "Phone"} icon={<Phone size={18} color={COLORS.primaryDark} />}
                value={phone} onChange={setPhone} placeholder="+252 ..." keyboardType="phone-pad"
              />
              <Field
                label={so ? "Magaalada" : "City"} icon={<MapPin size={18} color={COLORS.primaryDark} />}
                value={city} onChange={setCity} placeholder="Mogadishu, Hargeisa"
              />
              <Field
                label={so ? "Magaca ganacsiga (ikhtiyaari)" : "Business name (optional)"} icon={<Briefcase size={18} color={COLORS.primaryDark} />}
                value={businessName} onChange={setBusinessName} placeholder={so ? "Magaca shirkadda" : "e.g. My Trading Co."}
              />

              <GlassPressable tone="primary" style={[styles.saveButton, saving && styles.saveButtonDisabled]} onPress={handleSave} disabled={saving} android_ripple={{ color: "rgba(255,255,255,0.2)" }}>
                {saving ? <ActivityIndicator size="small" color={COLORS.black} /> : <><Save size={18} color={COLORS.black} /><Text style={styles.saveButtonText}>{t("common.save")}</Text></>}
              </GlassPressable>

              <Text style={styles.syncNote}>
                {so ? "Kooxda ChinaSuuq ayaa xogtan u adeegsanaysa gaarsiinta dalabkaaga." : "ChinaSuuq uses these details to arrange delivery."}
              </Text>
            </View>
          )}
          <View style={{ height: SPACING.xxl }} />
        </ScrollView>}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function Field({
  label, icon, value, onChange, placeholder, keyboardType, editable, disabled,
}: {
  label: string; icon: React.ReactNode; value: string; onChange: (t: string) => void;
  placeholder?: string; keyboardType?: "default" | "phone-pad"; editable?: boolean; disabled?: boolean;
}) {
  const [focused,setFocused] = React.useState(false);
  return (
    <View style={styles.fieldGroup}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <View style={[styles.inputRow, focused && styles.focused, disabled && styles.inputRowDisabled]}>
        {icon}
        <TextInput onFocus={()=>setFocused(true)} onBlur={()=>setFocused(false)} accessibilityLabel={label}
          style={[styles.input, disabled && styles.inputDisabled]}
          value={value}
          onChangeText={onChange}
          placeholder={placeholder}
          placeholderTextColor={COLORS.gray400}
          keyboardType={keyboardType}
          editable={editable !== false}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.warmWhite },
  scroll: { flex: 1, width: "100%", maxWidth: 620, alignSelf: "center", },
  centerLoading: { paddingVertical: 80, alignItems: "center" },
  card: { backgroundColor: COLORS.white, borderRadius: 22, marginHorizontal: SPACING.lg, marginTop: SPACING.lg, padding: SPACING.lg, borderWidth: 1, borderColor: COLORS.border },
  fieldGroup: { marginBottom: SPACING.md },
  fieldLabel: { fontSize: 14, fontFamily: FONTS.semibold, color: COLORS.black, marginBottom: 7 },
  focused:{backgroundColor:COLORS.warmWhite, borderColor:COLORS.primary},
  inputRow: { flexDirection: "row", alignItems: "center", backgroundColor: COLORS.gray50, borderRadius: 15, borderWidth: 1, borderColor: COLORS.border, paddingHorizontal: SPACING.md, gap: SPACING.sm, minHeight: 48 },
  inputRowDisabled: { backgroundColor: COLORS.gray100 },
  input: { flex: 1, fontSize: 15, fontFamily: FONTS.regular, color: COLORS.black, minHeight: 48 },
  inputDisabled: { color: COLORS.textMuted },
  saveButton: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: SPACING.sm, backgroundColor: COLORS.primary, borderRadius: RADIUS.pill, minHeight:50, paddingVertical: SPACING.md, marginTop: SPACING.sm },
  saveButtonDisabled: { opacity: 0.6 },
  saveButtonText: { flexShrink: 1, textAlign: "center", fontSize: 15, fontFamily: FONTS.semibold, color: COLORS.black },
  syncNote: { fontSize: 12, fontFamily: FONTS.regular, color: COLORS.textMuted, textAlign: "center", marginTop: SPACING.lg },
});
