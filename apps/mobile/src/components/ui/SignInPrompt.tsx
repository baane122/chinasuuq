import { useRouter } from "expo-router";
import { useI18n } from "@/lib/i18n";
import { CHINASUUQ_LOGO } from "./BrandSignature";
import { EmptyState } from "@/components/EmptyState";

export function SignInPrompt({title, detail, image}: {title: string; detail: string; image?: number}) {
  const router = useRouter();
  const { locale } = useI18n();
  return <EmptyState title={title} subtitle={detail} image={image ?? CHINASUUQ_LOGO}
    actionLabel={locale === "so" ? "Soo gal" : "Sign in"} compact
    onAction={() => router.push({pathname: "/(auth)/login", params: {resume: "1"}})} />;
}
