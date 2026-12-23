import "./unified.css";
import Hero from "@/components/landing/Hero";
import Marketplaces from "@/components/landing/Marketplaces";
import TopPicks from "@/components/landing/TopPicks";
import HowItWorks from "@/components/landing/HowItWorks";
import Shipping from "@/components/landing/Shipping";
import AppDownload from "@/components/landing/AppDownload";
import Help from "@/components/landing/Help";

export default function LandingPage() {
  return (
    <>
      <Hero />
      <Marketplaces />
      <TopPicks />
      <HowItWorks />
      <Shipping />
      <Help />
      <AppDownload unified />
    </>
  );
}
