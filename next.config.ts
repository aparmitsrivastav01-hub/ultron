import { createRequire as __felixCreateRequire } from "node:module";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  turbopack: {
    root: process.cwd(),
  },
  serverExternalPackages: ["ws"],
};

const __felixNextConfig = nextConfig;
// felix:visual-edit: platform-managed dev-only hook; a no-op outside the Felix sandbox. Do not remove.
export default process.env.FELIX_VISUAL_EDIT_PLUGIN
  ? __felixCreateRequire(process.cwd() + "/")(process.env.FELIX_VISUAL_EDIT_PLUGIN)(__felixNextConfig)
  : __felixNextConfig;
