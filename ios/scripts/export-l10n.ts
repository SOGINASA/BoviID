// Exports the Kazakh dictionary of the web app (web/src/i18n/kk.ts) for the iOS app:
// one dictionary for both. Run from web/: npx vite-node ../ios/scripts/export-l10n.ts
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { KK } from '../../web/src/i18n/kk'

const out = fileURLToPath(new URL('../BoviID/Resources/kk.json', import.meta.url))
const sorted = Object.fromEntries(Object.entries(KK).sort(([a], [b]) => a.localeCompare(b, 'ru')))
writeFileSync(out, JSON.stringify(sorted, null, 1) + '\n')
console.log(`kk.json: ${Object.keys(sorted).length} phrases`)
