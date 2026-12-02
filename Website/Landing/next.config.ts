import type { NextConfig } from "next";

/**
 * Test hooks on the phone input page (the stub screening classifier) exist only in development, tests
 * and Vercel preview deployments. The flag is inlined as a literal, so production builds drop the
 * hooks' modules entirely.
 */
const PhoneTestHooks: boolean = process.env.NODE_ENV !== "production" || process.env.VERCEL_ENV === "preview";

const Config: NextConfig = {
  env: {
    BEDFORM_PHONE_TEST_HOOKS: PhoneTestHooks ? "1" : "0",
  },
};

export default Config;
