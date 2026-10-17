import { LiveCarousel } from "@/components/home/home-client";
import { HomeFeatures, HomeHero } from "@/components/home/home-hero";

export default function Home() {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-16 px-4 py-16">
      <HomeHero />
      <LiveCarousel />
      <HomeFeatures />
    </div>
  );
}
