import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Workspace pages are dynamic: links into them prefetch on intent only (see the component).
  {
    files: ["src/app/app/**", "src/app/admin/**", "src/modules/**", "src/components/**"],
    ignores: ["src/components/help/**", "src/components/ui/link.tsx"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "next/link",
              message: 'Use `import Link from "@/components/ui/link"` (prefetches on intent only).',
            },
          ],
        },
      ],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Supabase Edge Functions run on Deno and are checked by Supabase on deploy.
    "supabase/functions/**",
    // Agent worktrees are separate checkouts.
    ".claude/**",
  ]),
]);

export default eslintConfig;
