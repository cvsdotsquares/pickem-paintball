// Route tests: run the real Next.js API routes against the local Firebase emulators.
//   npm run test:api   (starts the Firestore + Auth emulators, project demo-pickem)
const nextJest = require("next/jest");
const createJestConfig = nextJest({ dir: "./" });
module.exports = createJestConfig({
  testEnvironment: "node",
  testMatch: ["<rootDir>/tests/api/**/*.test.ts"],
  moduleNameMapper: { "^@/(.*)$": "<rootDir>/$1" },
  setupFiles: ["<rootDir>/tests/api/env.js"],
  testTimeout: 30000,
});
