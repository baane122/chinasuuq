import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Check, ExternalLink, MessageCircle, RotateCw, X } from "lucide-react-native";
import { BottomSheet } from "@/components/BottomSheet";
import { useI18n } from "@/lib/i18n";
import { COLORS, FONTS } from "@/lib/theme";

export type BrowserMenuKind = "language" | "actions" | null;

export function BrowserMenu({ menu, close, store, language, select, reload, openExternal, help }: {
  menu: BrowserMenuKind; close: () => void; store: string; language: string | null;
  select: (value: string | null) => void; reload: () => void; openExternal: () => void; help: () => void;
}) {
  const { locale, t } = useI18n();
  const so = locale === "so";
  const translating = menu === "language";
  const options = [
    { name: "English", value: "en" }, { name: "Soomaali", value: "so" },
    { name: t("browser.showOriginal"), value: null },
  ];
  const actions = [
    { name: so ? "Fur biraawsarka" : "Open in browser", icon: ExternalLink, run: openExternal },
    { name: so ? "Dib u cusboonaysii" : "Reload page", icon: RotateCw, run: reload },
    { name: t("browser.help") + " · WhatsApp", icon: MessageCircle, run: help },
  ];
  return (
    <BottomSheet visible={!!menu} onClose={close} height={260}>
      <View style={styles.heading}>
        <Text accessibilityRole="header" style={styles.title}>{translating ? (so ? "Luqadda bogga" : "Page language") : store}</Text>
        <Pressable onPress={close} accessibilityRole="button" accessibilityLabel={t("common.cancel")} style={styles.close}>
          <X size={20} color={COLORS.black} />
        </Pressable>
      </View>
      <ScrollView>
        {translating ? options.map(({name, value}) => (
          <Pressable key={name} accessibilityRole="radio" accessibilityState={{checked: value === language}}
            style={({pressed}) => [styles.row, (pressed || value === language) && styles.active]}
            onPress={() => { close(); select(value); }}>
            <Text style={styles.label}>{name}</Text>
            {value === language && <Check color={COLORS.primaryDark} size={20} />}
          </Pressable>
        )) : <>
          {actions.map(({name, icon: Icon, run}) => (
            <Pressable key={name} accessibilityRole="button" style={({pressed}) => [styles.row, pressed && styles.active]}
              onPress={() => { close(); run(); }}>
              <Icon size={20} color={COLORS.gray700} /><Text style={styles.label}>{name}</Text>
            </Pressable>
          ))}
        </>}
      </ScrollView>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  heading: { flexDirection: "row", alignItems: "center", marginBottom: 6, paddingLeft: 10 },
  title: { flex: 1, fontFamily: FONTS.bold, fontSize: 20, letterSpacing: -0.6, color: COLORS.black },
  close: { width: 44, height: 44, borderRadius: 22, backgroundColor: COLORS.gray50, alignItems: "center", justifyContent: "center" },
  row: { minHeight: 54, padding: 13, borderRadius: 14, flexDirection: "row", alignItems: "center", gap: 12 },
  active: { backgroundColor: COLORS.softOrange },
  label: { flex: 1, color: COLORS.black, fontFamily: FONTS.semibold, fontSize: 15 },
});
