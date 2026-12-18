// Copies firestore.rules into server/firestoreRules.ts, so the Check setup button can publish them.
// Run after changing firestore.rules: npm run embed-rules
import { readFileSync, writeFileSync } from 'node:fs';
const rules = readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');
writeFileSync(new URL('../server/firestoreRules.ts', import.meta.url),
  `// Made by scripts/embed-rules.mjs from firestore.rules. Do not edit by hand.\nexport const FIRESTORE_RULES = ${JSON.stringify(rules)};\n`);
