// Builds the print cover for Lulu: back cover, spine and front cover as one flat spread.
//
//   node book/cover.ts                 a paperback cover for the current page count
//   node book/cover.ts --pages 376     the same for another page count (the spine gets thicker or thinner)
//   node book/cover.ts --no-pdf        the HTML only
//
// Writes dist/book/cover.html and dist/book/seasoned-cover.pdf (git ignores dist/). Needs Google Chrome, like book/build.ts.
//
// The sheet is A5 trim (148 x 210 mm) plus Lulu's 3.175 mm bleed on every side, and a spine from Lulu's paperback formula:
// pages / 17.48 + 1.524 mm. Lulu says to keep text at least 12.7 mm inside the trim and 3.175 mm inside the spine edges.
// The ISBN barcode (book/assets/isbn-barcode.svg, on the cover colour) goes bottom right of the back cover, level with the logo.
// The words are in book/copy.json (title, subtitle, authors). A spine over 80 pages can carry text.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

import sharp from "sharp";

import { ICONS } from "../pages/page.ts";

const root = resolve(import.meta.dirname, "..");
const out = join(root, "dist", "book");
const copy = JSON.parse(readFileSync(join(root, "book", "copy.json"), "utf8"));

const pagesArg = process.argv.indexOf("--pages");
const PAGES = pagesArg > -1 ? Number(process.argv[pagesArg + 1]) : 376;
if (!Number.isInteger(PAGES) || PAGES < 32) throw new Error("--pages must be a whole number of at least 32, the paperback minimum.");

const BLEED = 3.175;
// Lulu's own cover template for A5 gives the trim as 5.83 x 8.27 in (148.08 x 210.06 mm) and a 325.55 x 216.41 mm sheet.
const TRIM_W = 148.08;
const TRIM_H = 210.06;
const SPINE = Math.round((PAGES / 17.48 + 1.524) * 100) / 100;
const WIDTH = +(BLEED * 2 + TRIM_W * 2 + SPINE).toFixed(2);
const HEIGHT = +(BLEED * 2 + TRIM_H).toFixed(2);
const FRONT = +(BLEED + TRIM_W + SPINE).toFixed(2); // where the front cover's trim edge starts
const SAFE = 14; // a little more than Lulu's 12.7 mm
// The barcode file is 180 x 122.4 units with white space around the bars. Measured on a render, the ink (bars and digits) runs from
// x 19.75 to 150.5 and y 17.9 to 104.5. It is sized to GS1's 100% size for an EAN-13 (37.3 mm wide) and placed so that ink,
// not the file's edge, lines up with the right edge of the paintings and sits on the same 14 mm bottom margin as everything else.
const BAR_INK_W = 37.3;
const BAR_UNIT = BAR_INK_W / (150.5 - 19.75);
const BAR_W = 180 * BAR_UNIT;
const BAR_RIGHT_GAP = (180 - 150.5) * BAR_UNIT;
const BAR_BOTTOM_GAP = (122.4 - 104.5) * BAR_UNIT;

const esc = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// One painting, the recipe for day 1. The book opens on it.
const PICTURE = "01-01";

const NAMES = `${copy.authors.slice(0, -1).join(", ")}, and ${copy.authors.at(-1)}`;

// One painting for each season on the back, labelled with the hairline season icon from the recipe pages.
const SEASON_COLOURS = [
  { name: "winter", file: "01-14" },
  { name: "spring", file: "04-22" },
  { name: "summer", file: "07-14" },
  { name: "autumn", file: "10-15" },
];

const BACK_PARAGRAPHS = [
  "Why can I buy blueberries in January? Or Brussels sprouts in July?",
  "We can get anything, any day, and most of us have forgotten what grows when.",
  "Seasoned is one recipe for every day of the year, built around what is in season in northern Europe.",
];

mkdirSync(join(out, "cover"), { recursive: true });
// The picture is 120 x 101 mm on the cover, so 1417 x 1192 pixels is 300 per inch.
await sharp(join(root, "pictures", "seasoned", `${PICTURE}.jpg`)).resize(1417, 1192, { fit: "cover" }).jpeg({ quality: 88 }).toFile(join(out, "cover", `${PICTURE}.jpg`));
// These are 58 x 38 mm on the back, so 700 x 460 pixels is about 300 per inch.
for (const { file } of SEASON_COLOURS) {
  await sharp(join(root, "pictures", "seasoned", `${file}.jpg`)).resize(700, 460, { fit: "cover" }).jpeg({ quality: 85 }).toFile(join(out, "cover", `${file}.jpg`));
}
// The logo is a navy box with lime, pink and gold type. On the cover it is the type alone, in the cover's ink, cropped to the letters.
const mono = readFileSync(join(root, "book", "assets", "40for40-logo.svg"), "utf8")
  .replace(/<rect[^>]*\/>/, "")
  .replace(/fill="#[0-9a-fA-F]{6}"/g, 'fill="#1E2A22"')
  .replace(/viewBox="[^"]*"/, 'viewBox="90 289 600 175"')
  .replace(/preserveAspectRatio="[^"]*"/, "");
writeFileSync(join(out, "cover", "logo.svg"), mono);
// The barcode comes on white. The cover is cream, so its white background is swapped for the cover colour: dark bars on a light ground still scan.
writeFileSync(join(out, "cover", "isbn-barcode.svg"), readFileSync(join(root, "book", "assets", "isbn-barcode.svg"), "utf8").replace("rgb(100%,100%,100%)", "#FBF7EF"));

const mm = (value: number) => `${value}mm`;
const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${esc(copy.title)} cover</title>
<link href="https://fonts.googleapis.com/css2?family=Figtree:wght@300;400;600;700&display=swap" rel="stylesheet">
<style>
@page{size:${mm(WIDTH)} ${mm(HEIGHT)};margin:0}
*{box-sizing:border-box}
body{margin:0;background:#FBF7EF}
.sheet{position:relative;width:${mm(WIDTH)};height:${mm(HEIGHT)};overflow:hidden;background:#FBF7EF;color:#1E2A22;font-family:'Figtree',system-ui,sans-serif;font-weight:300}
.panel{position:absolute;top:${mm(BLEED)};height:${mm(TRIM_H)}}
.front{left:${mm(FRONT)};width:${mm(TRIM_W)}}
.back{left:${mm(BLEED)};width:${mm(TRIM_W)}}
.spine{position:absolute;top:${mm(BLEED)};left:${mm(BLEED + TRIM_W)};width:${mm(SPINE)};height:${mm(TRIM_H)}}

.front .title{position:absolute;left:${mm(SAFE)};top:${mm(10.5)};font-size:27mm;line-height:1;font-weight:700;letter-spacing:-0.045em;margin:0}
.front .sub{position:absolute;left:${mm(SAFE)};top:${mm(43.6)};width:${mm(TRIM_W - SAFE * 2)};margin:0;font-size:6.2mm;line-height:8mm;font-weight:300;text-wrap:balance}
.front .sub b{font-weight:700;color:#E0482F}
.front .picture{position:absolute;left:${mm(SAFE)};top:${mm(74.5)};width:${mm(TRIM_W - SAFE * 2)};height:${mm(101)};display:block;object-fit:cover}
.front .by{position:absolute;left:${mm(SAFE)};bottom:${mm(13.2)};width:${mm(TRIM_W - SAFE * 2)};margin:0;font-size:3.5mm;line-height:5mm;font-weight:400;letter-spacing:0.01em}

.back .body{position:absolute;left:${mm(SAFE)};top:${mm(12.4)};width:${mm(TRIM_W - SAFE * 2 - 8)}}
.back .body p{margin:0 0 3.6mm;font-size:4.4mm;line-height:6.4mm;font-weight:400;text-wrap:balance}
.back .seasons{position:absolute;left:${mm(SAFE)};top:${mm(68.65)};width:${mm(TRIM_W - SAFE * 2)};display:grid;grid-template-columns:1fr 1fr;gap:${mm(5)} ${mm(4)}}
.back .seasons img{display:block;width:100%;aspect-ratio:700/460;object-fit:cover}
.back .seasons span{display:flex;align-items:center;gap:${mm(1.6)};margin-top:${mm(1.8)};font-size:2.8mm;line-height:3.6mm;font-weight:300;color:#4B5A4E}
.back .seasons svg{width:${mm(4)};height:${mm(4)};fill:none;stroke:#1E2A22;stroke-width:1.4;stroke-linecap:round;stroke-linejoin:round}
.back .barcode{position:absolute;right:${mm(+(SAFE - BAR_RIGHT_GAP).toFixed(2))};bottom:${mm(+(SAFE - BAR_BOTTOM_GAP).toFixed(2))};width:${mm(+BAR_W.toFixed(2))};display:block}

.spine{display:flex;flex-direction:column;align-items:center;justify-content:space-between;padding:${mm(SAFE)} 0}
.spine .name{writing-mode:vertical-rl;font-size:${mm(Math.min(13, SPINE - BLEED * 2 - 3))};line-height:1;font-weight:700;letter-spacing:-0.035em;white-space:nowrap}
.spine .authors{writing-mode:vertical-rl;font-size:3.3mm;line-height:1;font-weight:400;white-space:nowrap;color:#1E2A22}
.spine .mark{position:relative;width:${mm(4.5)};height:${mm(16)}}
.spine .mark img{position:absolute;left:50%;top:50%;width:${mm(16)};height:auto;transform:translate(-50%,-50%) rotate(90deg)}
</style>
</head>
<body>
${ICONS}
<div class="sheet">
  <div class="panel back">
    <div class="body">${BACK_PARAGRAPHS.map((text) => `<p>${esc(text)}</p>`).join("")}</div>
    <div class="seasons">${SEASON_COLOURS.map(({ name, file }) => `<div><img src="cover/${file}.jpg" alt=""><span><svg viewBox="0 0 24 24"><use href="#${name}"></use></svg>${name[0].toUpperCase()}${name.slice(1)}</span></div>`).join("")}</div>
    <img class="barcode" src="cover/isbn-barcode.svg" alt="ISBN 978-1-291-41537-7">
  </div>
  <div class="spine">
    <div class="name">${esc(copy.title)}</div>
    <div class="authors">${esc(NAMES)}</div>
    <div class="mark"><img src="cover/logo.svg" alt="40 for 40"></div>
  </div>
  <div class="panel front">
    <h1 class="title">${esc(copy.title)}</h1>
    <p class="sub"><b>${esc(copy.subtitle.split(" ").slice(0, 2).join(" "))}</b> ${esc(copy.subtitle.split(" ").slice(2).join(" "))}</p>
    <img class="picture" src="cover/${PICTURE}.jpg" alt="">
    <p class="by">${esc(NAMES)}</p>
  </div>
</div>
</body>
</html>
`;

writeFileSync(join(out, "cover.html"), html);
console.log(`Cover for ${PAGES} pages: spine ${SPINE} mm, sheet ${WIDTH} x ${HEIGHT} mm.`);

if (!process.argv.includes("--no-pdf")) {
  const chrome = [process.env.CHROME_PATH, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome", "/usr/bin/chromium"].find((path) => path && existsSync(path));
  if (!chrome) throw new Error("Google Chrome was not found. Set CHROME_PATH to print the PDF.");
  const sandbox = process.platform === "linux" ? ["--no-sandbox"] : [];
  const pdf = join(out, "seasoned-cover.pdf");
  execFileSync(chrome, ["--headless=new", "--disable-gpu", ...sandbox, "--no-pdf-header-footer", "--virtual-time-budget=60000", `--print-to-pdf=${pdf}`, `file://${join(out, "cover.html")}`], { stdio: "ignore" });
  console.log("Printed dist/book/seasoned-cover.pdf");
}
