import React from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { ShoppingPrompt } from "@/components/home/TabCanvas";
import { MarketStrip } from "@/components/home/MarketStrip";
import { useRouter } from "expo-router";
import { useI18n } from "@/lib/i18n";

const EMPTY_IMG = require("../../../assets/hargeisa/screens-empty_cart.webp");

export default function EmptyCart() {
  const router = useRouter();
  const { t } = useI18n();

  return (
    <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <ShoppingPrompt image={EMPTY_IMG} title={t("cart.emptyTitle")} subtitle={t("cart.emptySubtitle")}
        actionLabel={t("cart.startShopping")} onAction={() => router.replace("/(tabs)/markets")} />
      <View style={styles.shortcuts}>
        <MarketStrip />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { flexGrow: 1, justifyContent: "center", paddingTop: 14, paddingBottom: 44 },
  shortcuts: { width: "100%", maxWidth: 610, alignSelf: "center", marginTop: 28 },
});
