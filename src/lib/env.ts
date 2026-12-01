import { z } from "zod";

// Public configuration only. These values are embedded in the browser bundle
// and are safe to expose; data is protected by Row Level Security.
const publicEnvSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(20),
  NEXT_PUBLIC_SITE_URL: z.url().default("http://localhost:3000"),
});

const parsed = publicEnvSchema.safeParse({
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
});

if (!parsed.success) {
  // Fail the build (or start-up) with a message that says exactly what to fix.
  const names = [...new Set(parsed.error.issues.map((i) => String(i.path[0])))].join(", ");
  throw new Error(
    `Missing or invalid environment variables: ${names}. ` +
      "Set them in .env.local for local development, or in your host's settings " +
      "(Vercel: Project → Settings → Environment Variables, for Production and Preview). " +
      "See .env.example.",
  );
}

export const publicEnv = parsed.data;
