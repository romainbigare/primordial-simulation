// Layout the people's cells using the same shelf and pack table as the animal bake.
const readline = require('readline');
const { shelved, tableChunk } = require('./animal-pack.cjs');
readline.createInterface({ input: process.stdin }).on('line', line => {
  const { frame, cells } = JSON.parse(line);
  const height = shelved(cells);
  process.stdout.write(JSON.stringify({ height, places: cells.map(c => c.at), table: tableChunk(frame, cells).toString('base64') }) + '\n');
});
