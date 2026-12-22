import type { Metadata } from "next";

import UltronHud from "@/components/hud/UltronHud";

export const metadata: Metadata = {
  title: "ULTRON HUD",
  description: "Lightweight floating heads-up display for ULTRON.",
};

export default function HudPage() {
  return <UltronHud />;
}
