import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import prettier from "eslint-config-prettier";

const config = [
  { ignores: [".next/**", "next-env.d.ts"] },
  ...nextVitals,
  ...nextTs,
  // eslint-plugin-react cannot detect the version under ESLint 10, so it is named here.
  {
    settings: { react: { version: "19.3" } },
    rules: { "@typescript-eslint/no-explicit-any": "error" },
  },
  prettier,
];

export default config;
