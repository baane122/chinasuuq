import React from "react";
import { ScrollView } from "react-native";
import { EmptyState } from "@/components/EmptyState";
import { MarketStrip } from "@/components/home/MarketStrip";
import { useRouter } from "expo-router";
import { useI18n } from "@/lib/i18n";

const EMPTY_IMG = require("../../../assets/hargeisa/screens-empty_cart.webp");

export default function EmptyCart() {
  const router = useRouter();
  const { t } = useI18n();

  return (
    <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: "center", paddingBottom: 54 }}>
      <EmptyState compact image={EMPTY_IMG} title={t("cart.emptyTitle")} subtitle={t("cart.emptySubtitle")}
        actionLabel={t("cart.startShopping")} onAction={() => router.replace("/(tabs)/markets")} />
      <MarketStrip />
    </ScrollView>
  );
}
