import { ProfileIntro } from "@/components/profile/ProfileIntro";
import { GlassPressable } from "@/components/ui/Glass";
import { Image } from "expo-image";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import React, { useCallback, useRef, useState } from "react";
import { View, Text, StyleSheet, Alert, ActivityIndicator, FlatList } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import { Home, MapPin, Plus, Trash2, Edit3, CheckCircle2 } from "lucide-react-native";
import * as Haptics from "expo-haptics";
import { COLORS, SPACING, RADIUS, FONTS } from "@/lib/theme";
import { useI18n } from "@/lib/i18n";
import { useAuthStore } from "@/store/auth";
import { readAddresses, deleteAddress, type SavedAddress } from "@/db/index";
import { EmptyState } from "@/components/EmptyState";

export default function AddressesScreen() {
  const router = useRouter();
  const { locale } = useI18n();
  const tt = (en: string, so: string) => (locale === "en" ? en : so);
  const user = useAuthStore((s) => s.user);
  const [addresses, setAddresses] = useState<SavedAddress[]>([]);
  const [loading, setLoading] = useState(true);
  /**
   * Kept apart from "the list is empty". The address read in db/ serves the
   * device cache and then an empty array, so a rejected or unreachable read
   * used to render as "No addresses yet" — the same shape wishlist.tsx already
   * avoids.
   */
  const [loadFailed, setLoadFailed] = useState(false);

  const request = useRef(0);
  const load = useCallback(async () => {
    const sequence = ++request.current;
    if (!user?.id) { setAddresses([]); setLoading(false); return; }
    setLoading(true);
    const read = await readAddresses(user.id).catch(() => ({addresses: [], failed: true}));
    if (sequence !== request.current) return;
    setAddresses(read.addresses);
    setLoadFailed(read.failed);
    setLoading(false);
  }, [user?.id]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const handleDelete = (addr: SavedAddress) => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    Alert.alert(
      tt("Delete address?", "Cinwaanka ma tirtirtaa?"),
      tt(`Remove ${addr.label}?`, `${addr.label} ma ka saartaa?`),
      [
      { text: tt("Cancel", "Jooji"), style: "cancel" },
      {
        text: tt("Delete", "Tirtir"),
        style: "destructive",
        onPress: async () => {
          if (!addr.id || !user?.id) return;
          const result = await deleteAddress(addr.id, user.id);
          // The row is off this device either way; ok:false means the server
          // still holds it, so the next good read brings it back. The customer
          // hears that now instead of finding the "deleted" address again.
          if (!result.ok) {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
            Alert.alert(
              tt("Could not delete", "Lama tirtiri karin"),
              result.error || tt("Please try again.", "Fadlan mar kale isku day.")
            );
          }
          await load();
        },
      },
    ]);
  };

  return (
    <SafeAreaView style={styles.container}>
      {/* Header */}
      <ScreenHeader>{tt("Saved Addresses", "Cinwaanada kaydsan")}</ScreenHeader>

      {loading ? (
        <View style={styles.centerLoading}><ActivityIndicator color={COLORS.primary} /></View>
      ) : !user?.id ? (
        // Guests have no address storage — say so instead of an empty list
        // that invites adding an address the save screen will refuse.
        <EmptyState
          compact image={require("../../assets/icons/address.webp")}
          title={tt("Sign in to manage addresses", "Soo gal si aad u maamusho cinwaanada")}
          subtitle={tt("Saved delivery addresses keep checkout fast and are tied to your account.", "Kaydi cinwaankaaga si aad si dhakhso ah u dalbato.")}
          actionLabel={tt("Sign In", "Soo gal")}
          onAction={() => router.push({ pathname: "/(auth)/login", params: { resume: "1" } })}
        />
      ) : loadFailed ? (
        <View style={styles.empty}>
          <View style={styles.emptyIcon}><MapPin size={40} color={COLORS.error} /></View>
          <Text style={styles.emptyTitle}>{tt("Couldn't load your addresses", "Cinwaanada lama soo dejin karin")}</Text>
          <Text style={styles.emptySub}>{tt("Check your connection and try again.", "Hubi isku xirka internetka kadibna isku day mar kale.")}</Text>
          <GlassPressable tone="primary" style={styles.retryBtn} onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); load(); }}>
            <Text style={styles.retryBtnText}>{tt("Try again", "Isku day mar kale")}</Text>
          </GlassPressable>
        </View>
      ) : addresses.length === 0 ? (
        <View style={styles.empty}>
          <Image source={require("../../assets/icons/address.webp")} style={{ width: 108, height: 108 }} contentFit="contain" />
          <Text style={styles.emptyTitle}>{tt("No addresses yet", "Weli cinwaan ma jiro")}</Text>
          <Text style={styles.emptySub}>{tt("Add a delivery address in Somalia to speed up checkout.", "Kaydi cinwaan si aad dalabka u fududayso.")}</Text>
        </View>
      ) : (
        <FlatList
          ListHeaderComponent={<ProfileIntro art="address" title={tt("Delivery locations","Goobaha gaarsiinta")}
            detail={tt("Choose an address at checkout or edit it here.", "Cinwaanka halkan ka beddel ama dooro markaad dalbanayso.")} />}
          data={addresses}
          keyExtractor={(a) => a.id || a.label}
          contentContainerStyle={styles.list}
          renderItem={({ item }) => (
            <View style={[styles.addrCard, item.is_default && {borderColor:"#FFBA81",backgroundColor:"#FFF9F2"}]}>
              <View style={styles.addrTop}>
                <View style={styles.addrIconWrap}><Home size={18} color={COLORS.primary} /></View>
                <View style={styles.addrTextBlock}>
                  <View style={styles.addrLabelRow}>
                    <Text style={styles.addrLabel}>{item.label}</Text>
                    {item.is_default && (
                      <View style={styles.defaultBadge}>
                        <CheckCircle2 size={12} color={COLORS.success} />
                        <Text style={styles.defaultText}>{tt("Default", "Asalka")}</Text>
                      </View>
                    )}
                  </View>
                  <Text style={styles.addrLine}>{item.full_name} · {item.phone}</Text>
                  <Text style={styles.addrLine2}>
                    {[item.district, item.address_line1, item.city].filter(Boolean).join(", ")}
                  </Text>
                </View>
              </View>
              <View style={styles.addrActions}>
                <GlassPressable
                  style={styles.actionBtn}
                  onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push({ pathname: "/profile/add-address", params: { id: item.id } } as any); }}
                >
                  <Edit3 size={16} color={COLORS.primary} />
                  <Text style={styles.actionText}>{tt("Edit", "Beddel")}</Text>
                </GlassPressable>
                <GlassPressable style={[styles.actionBtn, styles.deleteBtn]} onPress={() => handleDelete(item)}>
                  <Trash2 size={16} color={COLORS.error} />
                  <Text style={[styles.actionText, { color: COLORS.error }]}>{tt("Delete", "Tirtir")}</Text>
                </GlassPressable>
              </View>
            </View>
          )}
        />
      )}

      {/* Add button — signed-in users only */}
      {user?.id ? (
        <View style={styles.addBar}>
          <GlassPressable tone="primary"
            style={styles.addBtn}
            onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); router.push("/profile/add-address" as any); }}
          >
            <Plus size={20} color={COLORS.black} />
            <Text style={styles.addBtnText}>{tt("Add Address", "Ku dar cinwaan")}</Text>
          </GlassPressable>
        </View>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.warmWhite },
  list: { width: "100%", maxWidth: 720, alignSelf: "center", padding: SPACING.lg },
  centerLoading: { flex: 1, alignItems: "center", justifyContent: "center" },
  empty: { width: "100%", maxWidth: 620, alignSelf: "center", flex: 1, alignItems: "center", justifyContent: "center", padding: SPACING.xxxl },
  emptyIcon: { width: 84, height: 84, borderRadius: 42, backgroundColor: COLORS.softOrange, alignItems: "center", justifyContent: "center", marginBottom: SPACING.lg },
  emptyTitle: { fontSize: 18, fontFamily: FONTS.bold, color: COLORS.black, marginBottom: 4 },
  emptySub: { fontSize: 14, fontFamily: FONTS.regular, color: COLORS.textSecondary, textAlign: "center" },
  retryBtn: { marginTop: SPACING.lg, backgroundColor: COLORS.primary, paddingHorizontal: SPACING.xxl, paddingVertical: SPACING.md, borderRadius: RADIUS.pill },
  retryBtnText: { color: COLORS.black, fontSize: 15, fontFamily: FONTS.semibold },
  addrCard: { backgroundColor: COLORS.white, borderRadius: 22, borderWidth: 1, borderColor: COLORS.border, padding: SPACING.lg, marginBottom: SPACING.md },
  addrTop: { flexDirection: "row", gap: SPACING.md },
  addrIconWrap: { width: 44, height: 44, borderRadius: 12, backgroundColor: COLORS.softOrange, alignItems: "center", justifyContent: "center" },
  addrTextBlock: { flex: 1 },
  addrLabelRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: SPACING.sm },
  addrLabel: { flexShrink:1, fontSize: 15, fontFamily: FONTS.semibold, color: COLORS.black },
  defaultBadge: { flexDirection: "row", alignItems: "center", gap: 3, backgroundColor: COLORS.successBg, paddingHorizontal: 8, paddingVertical: 2, borderRadius: RADIUS.pill },
  defaultText: { fontSize: 11, fontFamily: FONTS.medium, color: COLORS.success },
  addrLine: { fontSize: 13, fontFamily: FONTS.regular, color: COLORS.textSecondary, marginTop: 4 },
  addrLine2: { fontSize: 13, fontFamily: FONTS.regular, color: COLORS.textSecondary, marginTop: 1 },
  addrActions: { flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: SPACING.md, marginTop: SPACING.md, borderTopWidth: 1, borderTopColor: COLORS.border, paddingTop: SPACING.sm },
  actionBtn: { flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 4, paddingVertical: 6, paddingHorizontal: 10, borderRadius: RADIUS.sm },
  deleteBtn: { backgroundColor: COLORS.errorBg },
  actionText: { flexShrink: 1, fontSize: 13, fontFamily: FONTS.medium, color: COLORS.primaryDark },
  addBar: { alignItems: "center", paddingVertical: SPACING.md, paddingHorizontal: SPACING.lg, borderTopWidth: StyleSheet.hairlineWidth, borderColor: COLORS.border, backgroundColor: COLORS.white },
  addBtn: { width: "100%", maxWidth: 460, minHeight: 50, justifyContent: "center", flexDirection: "row", alignItems: "center", gap: SPACING.sm, backgroundColor: COLORS.primary, paddingHorizontal: SPACING.xxl, paddingVertical: SPACING.md, borderRadius: RADIUS.pill, shadowColor: COLORS.primary, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.3, shadowRadius: 8, elevation: 5 },
  addBtnText: { flexShrink: 1, textAlign: "center", color: COLORS.black, fontSize: 15, fontFamily: FONTS.semibold },
});
