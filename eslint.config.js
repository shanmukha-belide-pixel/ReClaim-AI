import ts from "typescript-eslint";

export default [
  {
    files: [
      "*.ts",
      "*.tsx",
      "tests/**/*.ts",
      "tests/**/*.tsx",
      "functions/**/*.ts",
    ],
    languageOptions: { parser: ts.parser },
    plugins: { "@typescript-eslint": ts.plugin },
    rules: {
      "no-debugger": "error",
      "no-unreachable": "error",
      "no-constant-condition": "error",
      "@typescript-eslint/no-unused-vars": "error",
    },
  },
];
