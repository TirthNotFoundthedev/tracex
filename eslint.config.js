import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "**/dist/**",
      "**/node_modules/**",
      "**/*.css",
      "backend/**",
      "e2e/test-results/**",
      "e2e/playwright-report/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    files: ["**/*.{ts,tsx}"],
    languageOptions: { globals: globals.browser },
    plugins: { "react-hooks": reactHooks },
    rules: reactHooks.configs.recommended.rules,
  },
  {
    files: ["**/*.config.{js,ts}"],
    languageOptions: { globals: globals.node },
  },
  {
    files: ["apps/*/src/**/*.{js,jsx,ts,tsx}", "packages/ui/src/**/*.{js,jsx,ts,tsx}"],
    ignores: ["**/*.test.{js,jsx,ts,tsx}", "**/*.config.{js,jsx,ts,tsx}", "**/*.d.ts"],
    plugins: {
      tracex: {
        rules: {
          "no-suggested-state-comparison": {
            meta: {
              type: "problem",
              docs: { description: "derive link strength from band instead of state" },
              schema: [],
            },
            create(context) {
              return {
                BinaryExpression(node) {
                  if (
                    (node.operator === "===" || node.operator === "!==") &&
                    ((node.left.type === "Literal" && node.left.value === "SUGGESTED") ||
                      (node.right.type === "Literal" && node.right.value === "SUGGESTED"))
                  ) {
                    context.report({
                      node,
                      message: "Derive link strength from band, not link state (T-009).",
                    });
                  }
                },
              };
            },
          },
          "no-hard-coded-ui-text": {
            meta: {
              type: "problem",
              docs: { description: "require Latin and Devanagari UI text to come from i18n" },
              schema: [],
            },
            create(context) {
              const hasLatinLetter = /[A-Za-z]/u;
              const hasDevanagariLetter = /\p{Script=Devanagari}/u;
              const containsLetter = (value) =>
                hasLatinLetter.test(value) || hasDevanagariLetter.test(value);
              const attributes = new Set(["aria-label", "title", "placeholder", "alt"]);
              return {
                JSXText(node) {
                  if (containsLetter(node.value)) {
                    context.report({
                      node,
                      message: "Keep JSX text in i18n/en.ts and i18n/hi.ts (T-003).",
                    });
                  }
                },
                JSXAttribute(node) {
                  if (
                    node.name.type === "JSXIdentifier" &&
                    attributes.has(node.name.name) &&
                    node.value?.type === "Literal" &&
                    typeof node.value.value === "string" &&
                    containsLetter(node.value.value)
                  ) {
                    context.report({
                      node,
                      message: `Keep ${node.name.name} text in i18n/en.ts and i18n/hi.ts (T-003).`,
                    });
                  }
                },
              };
            },
          },
          "table-row-name": {
            meta: {
              type: "problem",
              docs: { description: "require rowName on interactive TraceX Table components" },
              schema: [],
            },
            create(context) {
              let importsTableFromUi = false;
              return {
                ImportDeclaration(node) {
                  if (
                    node.source.value === "@tracex/ui" &&
                    node.specifiers.some(
                      (specifier) =>
                        specifier.type === "ImportSpecifier" && specifier.imported.name === "Table",
                    )
                  ) {
                    importsTableFromUi = true;
                  }
                },
                JSXOpeningElement(node) {
                  if (
                    importsTableFromUi &&
                    node.name.type === "JSXIdentifier" &&
                    node.name.name === "Table"
                  ) {
                    const names = node.attributes
                      .filter((attribute) => attribute.type === "JSXAttribute")
                      .map((attribute) => attribute.name.name);
                    if (names.includes("onOpenRow") && !names.includes("rowName")) {
                      context.report({
                        node,
                        message:
                          "Table with onOpenRow must have rowName so the Open button is named.",
                      });
                    }
                  }
                },
              };
            },
          },
        },
      },
    },
    rules: {
      "no-restricted-globals": [
        "error",
        {
          name: "localStorage",
          message: "Do not store tokens or setup codes in browser storage (D64, D95).",
        },
        {
          name: "sessionStorage",
          message: "Do not store tokens or setup codes in browser storage (D64, D95).",
        },
        {
          name: "indexedDB",
          message: "Do not store tokens or setup codes in browser storage (D64, D95).",
        },
      ],
      "no-restricted-properties": [
        "error",
        {
          object: "window",
          property: "localStorage",
          message: "Do not store tokens or setup codes in browser storage (D64, D95).",
        },
        {
          object: "window",
          property: "sessionStorage",
          message: "Do not store tokens or setup codes in browser storage (D64, D95).",
        },
        {
          object: "window",
          property: "indexedDB",
          message: "Do not store tokens or setup codes in browser storage (D64, D95).",
        },
        {
          object: "document",
          property: "cookie",
          message: "Do not store tokens or setup codes in document.cookie (D64, D95).",
        },
        {
          object: "console",
          property: "log",
          message: "Console log leaks risk setup codes and tokens (T-014).",
        },
        {
          object: "console",
          property: "info",
          message: "Console info leaks risk setup codes and tokens (T-014).",
        },
        {
          object: "console",
          property: "debug",
          message: "Console debug leaks risk setup codes and tokens (T-014).",
        },
        {
          object: "console",
          property: "trace",
          message: "Console trace leaks risk setup codes and tokens (T-014).",
        },
      ],
      "no-restricted-syntax": [
        "error",
        {
          selector: "Literal[value=/^#[0-9A-Fa-f]{3,8}$/]",
          message: "Use a design token instead of a raw hex colour (T-010).",
        },
      ],
      "tracex/no-hard-coded-ui-text": "error",
      "tracex/no-suggested-state-comparison": "warn",
      "tracex/table-row-name": "error",
    },
  },
  // apps/officer/src/App.tsx is the one allowed language preference storage location.
  // It stores only the UI language choice, never a token or setup code (D64, D95).
  {
    files: ["apps/officer/src/App.tsx"],
    rules: {
      "no-restricted-globals": "off",
      "no-restricted-properties": "off",
    },
  },
  // Raw hex values belong only in the shared design-token file.
  {
    files: ["packages/ui/src/tokens.{js,jsx,ts,tsx,css}", "packages/ui/src/tokens.css"],
    rules: {
      "no-restricted-syntax": "off",
    },
  },
);
