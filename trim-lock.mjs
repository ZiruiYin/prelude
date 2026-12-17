// Takes the Agent SDK's own copies of Claude out of package-lock.json. They are 340 MB each, and
// Prelude runs the Claude it was started from. Run by `npm run lock`, after any change of packages.
import { readFileSync, writeFileSync } from 'node:fs';

const file = new URL('package-lock.json', import.meta.url);
const lock = JSON.parse(readFileSync(file, 'utf8'));
const copies = Object.keys(lock.packages).filter((name) => /\/claude-agent-sdk-[a-z0-9-]+$/.test(name));
for (const name of copies) delete lock.packages[name];
// npm refuses a list without them for as long as the SDK asks for them.
delete lock.packages['node_modules/@anthropic-ai/claude-agent-sdk'].optionalDependencies;
writeFileSync(file, `${JSON.stringify(lock, null, 2)}\n`);
console.log(`Took ${copies.length} copies of Claude out of package-lock.json.`);
