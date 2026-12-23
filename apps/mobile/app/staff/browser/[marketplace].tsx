import { Redirect, useLocalSearchParams } from "expo-router";
import { View, ActivityIndicator } from "react-native";
import { useAuthStore } from "@/store/auth";
import { isStaffRole } from "@/lib/roles";
import { marketplaceBySlug } from "@/config/marketplaceRegistry";
import StaffMarketplaceBrowser from "@/components/staff/StaffMarketplaceBrowser";
import { COLORS } from "@/lib/theme";

/** Supplier verification/capture is a distinct authenticated staff tool. */
export default function StaffBrowserRoute() {
  const { marketplace } = useLocalSearchParams<{ marketplace?: string }>();
  const user = useAuthStore(s => s.user);
  const ready = useAuthStore(s => s.initialized);
  if (!ready) return <View style={{flex:1,alignItems:"center",justifyContent:"center"}}><ActivityIndicator color={COLORS.primary}/></View>;
  if (!user || !isStaffRole(user.role)) return <Redirect href="/(tabs)/home" />;
  if (!marketplaceBySlug(typeof marketplace === "string" ? marketplace : null)) return <Redirect href="/staff/marketplaces" />;
  return <StaffMarketplaceBrowser key={user.id} />;
}
