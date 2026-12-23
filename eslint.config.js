import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist", "dist-e2e", "playwright-report", "coverage", "node_modules"] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ["**/*.{ts,tsx}"],
    languageOptions: { ecmaVersion: 2022, globals: globals.browser },
    plugins: { "react-hooks": reactHooks, "react-refresh": reactRefresh },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "react-refresh/only-export-components": ["warn", { allowConstantExport: true }],
    },
  },
  {
    // I componenti non parlano direttamente con Supabase: passano da src/data
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/data/**", "src/**/*.test.ts"],
    rules: {
      "no-console": "error",
      "no-restricted-imports": ["error", { paths: [{ name: "@supabase/supabase-js", message: "Usa src/data." }] }],
    },
  }
);
