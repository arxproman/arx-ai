#!/usr/bin/env node
import { catalog, help, launch } from './creative-runtime.mjs';

const [command = 'list', id, ...extra] = process.argv.slice(2);
try {
  if (extra.length) throw new Error('usage');
  if (command === 'list' && !id) console.log(JSON.stringify(catalog(), null, 2));
  else if (command === 'launch' && id) console.log(JSON.stringify({ id, result: await launch(id) }));
  else if (command === 'help' && id) console.log(await help(id));
  else throw new Error('usage');
} catch (error) {
  console.error(error.message === 'usage' ? 'node scripts/arx-tools.mjs list | help ID | launch ID' : error.message);
  process.exitCode = 1;
}
