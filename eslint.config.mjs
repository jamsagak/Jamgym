import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { FlatCompat } from "@eslint/eslintrc";

const compat = new FlatCompat({ baseDirectory: dirname(fileURLToPath(import.meta.url)) });

const config = [
  {
    ignores: [
      "node_modules/**",
      ".next/**",
      "drizzle/**",
      "next-env.d.ts",
      // Legacy folders from the previous app (pending deletion) and native leftovers.
      "app/**",
      "components/**",
      "lib/**",
      "types/**",
      "android/**",
      ".expo/**",
      ".atl/**",
      "tailwind.config.ts",
    ],
  },
  ...compat.extends("next/core-web-vitals", "next/typescript"),
];

export default config;
