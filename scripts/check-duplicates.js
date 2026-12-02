// Проверка перед коммитом: node scripts/check-duplicates.js
// Браузер берёт парсер графика из js/, edge-функция из supabase/functions/_shared/ (CLI не пускает импорт за пределы папки функций).
// Копии должны быть байт в байт одинаковыми. Источник правды: js/sheet-import.js.
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const PAIRS = [["js/sheet-import.js", "supabase/functions/_shared/sheet-import.js"]];

let bad = 0;
for (const [src, copy] of PAIRS) {
  const same = fs.readFileSync(path.join(root, src), "utf8") === fs.readFileSync(path.join(root, copy), "utf8");
  console.log(`${same ? "OK  " : "DIFF"} ${src} ↔ ${copy}`);
  if (!same) bad++;
}
if (bad) {
  console.error(`\nКопии разошлись. Скопируй ${PAIRS[0][0]} поверх ${PAIRS[0][1]}.`);
  process.exit(1);
}
