import { defineConfig } from "vite-plus";

export default defineConfig({
  staged: {
    "*": "vp check --fix",
  },
  fmt: {},
  lint: {
    ignorePatterns: ["apps/web/dist/**", "dist/**"],
    jsPlugins: [
      { name: "vite-plus", specifier: "vite-plus/oxlint-plugin" },
      "./lint/no-comments.js",
      { name: "drizzle", specifier: "eslint-plugin-drizzle" },
    ],
    plugins: ["eslint", "typescript", "unicorn", "oxc", "import"],
    rules: {
      "vite-plus/prefer-vite-plus-imports": "error",
      "boguan/no-comments": "error",
      "import/no-duplicates": "error",
      "import/no-self-import": "error",
      "import/no-cycle": "error",
      "typescript/no-floating-promises": "error",
      "drizzle/enforce-delete-with-where": ["error", { drizzleObjectName: ["db"] }],
      "drizzle/enforce-update-with-where": ["error", { drizzleObjectName: ["db"] }],
    },
    options: { typeAware: true, typeCheck: true },
  },
});
