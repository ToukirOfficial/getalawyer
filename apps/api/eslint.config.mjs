import base from "../../eslint.config.mjs";

export default [
  ...base,
  {
    // Nest reads constructor parameter types at runtime for dependency injection,
    // so injected classes must stay as value imports.
    rules: { "@typescript-eslint/consistent-type-imports": "off" },
  },
];
