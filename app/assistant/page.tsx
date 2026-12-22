import type { Metadata, Viewport } from "next";

import AssistantExperience from "@/components/assistant/AssistantExperience";

export const metadata: Metadata = {
  title: "ULTRON — AI Assistant",
  description:
    "Desktop AI assistant with Gnani Prisma streaming voice recognition, Mayson AI Router, TinyFish web tools, and Gnani Timbre voice replies.",
};

export const viewport: Viewport = {
  themeColor: "#ffffff",
};

export default function AssistantPage() {
  return (
    <div className="assistant-theme min-h-dvh bg-[#FFFFFF] text-[#0B0B0C]">
      <AssistantExperience />
    </div>
  );
}
