import js from "@eslint/js";
import ts from "typescript-eslint";
export default [
  js.configs.recommended,
  ...ts.configs.recommended,
  {
    files: ["**/*.mjs"],
    languageOptions: {
      globals: Object.fromEntries(
        [
          "Buffer",
          "process",
          "console",
          "URL",
          "fetch",
          "AbortController",
          "setTimeout",
          "URLSearchParams",
        ].map((k) => [k, "readonly"]),
      ),
    },
  },
];
