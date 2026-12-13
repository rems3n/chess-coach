import fs from 'node:fs';
const dir = 'public/vendor/';
fs.mkdirSync(dir, { recursive: true });
for (const [src, dest] of [
  ['@lichess-org/chessground/dist', 'ground'],
  ['@lichess-org/chessground/assets', 'assets'],
  ['chess.js/dist/esm/chess.js', 'chess.js'],
  ...['fraunces', 'dm-sans'].map((n) => [
    '@fontsource-variable/' + n + '/files/' + n + '-latin-wght-normal.woff2',
    n + '.woff2',
  ]),
])
  fs.cpSync('node_modules/' + src, dir + dest, { recursive: true });
const icons = {};
for (const name of 'house chess-knight play book-open chart-no-axes-combined circle-user-round scan-eye chevron-right chevron-left arrow-right rotate-ccw flip-vertical-2 settings-2 clock-3 plus import bookmark mic volume-2 check target lightbulb flag trophy swords puzzle graduation-cap circle-help x menu refresh-cw timer list-checks crosshair search pause send circle-check chevrons-left chevrons-right'.split(
  ' ',
)) {
  icons[name] = fs
    .readFileSync('node_modules/lucide-static/icons/' + name + '.svg', 'utf8')
    .replace(/width="24"/, 'width="20"')
    .replace(/height="24"/, 'height="20"')
    .replace('<svg', '<svg aria-hidden="true"');
}
fs.writeFileSync(dir + 'icons.js', 'export default ' + JSON.stringify(icons));

fs.writeFileSync(
  dir + 'knight.svg',
  icons['chess-knight']
    .replace('width="20"', 'width="512"')
    .replace('height="20"', 'height="512"')
    .replace('stroke="currentColor"', 'stroke="#f5cf83"')
    .replace('<path', '<rect x="-1" y="-1" width="26" height="26" fill="#113d35" stroke="none"/><path'),
);
