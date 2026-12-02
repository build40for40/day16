// Builds the whole book interior: front pages, the 365 recipe pages, then the back pages.
//
//   node book/build.ts            build dist/book/interior.html and print it to PDF
//   node book/build.ts --no-pdf   build the HTML only
//   node book/build.ts --ebook    print only dist/seasoned/seasoned.pdf, the free download on the site
//
// Run `npm run pages:book` first. This reads the recipe pages it built (pages/out/book/book.html),
// the words in book/copy.json and the recipe data, and writes into dist/book/ (ignored by git):
//
//   interior.html           the whole book, in colour
//   seasoned-interior.pdf   A5 print file, in colour
//   seasoned-interior-bw.pdf  the same, with grey pictures for a black and white print run
//   pictures/, pictures-bw/ the illustrations resized for print (300 pixels per inch)
//
// The ebook has smaller pictures and runs anywhere with Chrome, so CI builds it on every deploy.
// For the print files, resizing uses the macOS `sips` tool and printing uses Google Chrome. Set CHROME_PATH if Chrome
// lives somewhere else. Needs Node 22.18 or newer.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import sharp from "sharp";

import { BOX } from "../pages/page.ts";

interface Slot { day: number; label: string; month: number; meal: string }
interface Ingredient { id: string; name: string }
interface Recipe { title: string; ingredients: Ingredient[] }
interface RecipeFile { slot: Slot; recipe: Recipe }
interface IndexItem { html: string; lines: number }

const root = resolve(import.meta.dirname, "..");
const out = join(root, "dist", "book");
const copy = JSON.parse(readFileSync(join(root, "book", "copy.json"), "utf8"));
const glyphs: Record<string, number> = JSON.parse(readFileSync(join(root, "recipes", "data", "glyphs.json"), "utf8"));
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const isEbook = process.argv.includes("--ebook");

const esc = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// How many lines a piece of text takes in a column. Letter widths are measured at 13px, so 12px text is scaled.
function wrap(text: string, widthPx: number, scale = 12 / 13): number {
  const space = glyphs[" "] * scale;
  let count = 1;
  let used = 0;
  for (const word of text.trim().split(/\s+/)) {
    const size = [...word].reduce((sum, char) => sum + (glyphs[char] ?? 7) * scale, 0);
    if (used && used + space + size > widthPx) {
      count += 1;
      used = size;
    } else {
      used += (used ? space : 0) + size;
    }
  }
  return count;
}

// ---------- recipe pages, as already built ----------

const built = readFileSync(join(root, "pages", "out", "book", "book.html"), "utf8");
const recipeCss = built.match(/<style>([\s\S]*?)<\/style>/)![1];
const fontLink = built.match(/<link[^>]*>/)![0];
const icons = built.match(/<svg aria-hidden="true" width="0"[\s\S]*?<\/svg>/)![0];
const recipePages = built
  .slice(built.indexOf('<div class="page'), built.lastIndexOf("</body>"))
  .replace(/src="[^"]*\/(\d\d-\d\d)\.jpg"/g, 'src="PICTURES/$1.jpg"')
  .trim();

const recipeDir = join(root, "recipes", "out", "book", "recipes");
const recipes: RecipeFile[] = readdirSync(recipeDir)
  .filter((name) => name.endsWith(".json"))
  .map((name) => JSON.parse(readFileSync(join(recipeDir, name), "utf8")) as RecipeFile)
  .sort((a, b) => a.slot.day - b.slot.day);

// ---------- the other pages ----------

const INDEX_COLUMN = (BOX.width - 16) / 2;

const CSS = `
.matter .box{position:absolute;left:${BOX.left}px;top:${BOX.top}px;width:${BOX.width}px;height:${BOX.height}px;display:flex;flex-direction:column}
.matter h2{margin:0 0 20px;font-size:25px;line-height:31px;font-weight:400;letter-spacing:-0.2px}
.matter h3{margin:16px 0 8px;font-size:12px;line-height:16px;font-weight:600;letter-spacing:0.4px}
.matter p{margin:0 0 12px;font-size:13px;line-height:21px}
.matter .lead{color:#4B5A4E}
.matter .small p,.matter p.small{font-size:12px;line-height:18px;color:#4B5A4E}
.matter .middle{justify-content:center}
.matter .wordmark{font-size:44px;line-height:48px;font-weight:600;letter-spacing:-1.5px}
.matter .subtitle{margin-top:14px;font-size:15px;line-height:22px;font-weight:300;max-width:260px}
.matter .authors{margin-top:auto;font-size:13px;line-height:21px}
.matter dl{margin:0;font-size:13px;line-height:21px}
.matter dt{font-weight:600;margin-top:10px}
.matter dd{margin:0}
.matter .contents{display:grid;grid-template-columns:1fr auto;gap:0 16px;font-size:13px;line-height:26px}
.matter .contents span:nth-child(even){color:#8C968C;text-align:right}
.matter .columns2{display:flex;gap:16px;align-items:flex-start;font-size:12px;line-height:16px}
.matter .columns2 > div{flex:0 0 ${INDEX_COLUMN}px;min-width:0}
.matter .entry{margin-bottom:6px}
.matter .entry b{font-weight:600;display:block}
.matter .entry span{color:#4B5A4E}
.matter .row{display:flex;gap:6px}
.matter .row i{flex:0 0 44px;font-style:normal;color:#8C968C}
.matter .group{font-weight:600;letter-spacing:0.4px;margin:0 0 6px;padding-top:2px}
.matter .quote{font-size:26px;line-height:32px;font-weight:700;letter-spacing:-0.5px;text-align:center}
.matter .middle{align-items:center}
.matter .compact p{margin:0 0 8px;font-size:12px;line-height:17px}
.matter .compact h3{margin:14px 0 6px}
.matter .compact h3:first-child{margin-top:0}
.matter .compact .small p{font-size:10.5px;line-height:14px;margin:0 0 6px}
.matter .compact .small h3{margin:0 0 6px}
.matter .ruled{flex:1;margin-top:8px;background:repeating-linear-gradient(to bottom,transparent 0,transparent 27px,#B9B9AE 27px,#B9B9AE 28px)}
`;

const side = (pageNumber: number) => (pageNumber % 2 === 0 ? " verso" : "");
const paragraphs = (list: string[]) => list.map((text) => `<p>${esc(text)}</p>`).join("\n");

// Bold, Paul Arden style: the book opens on the quote and goes straight into day 1. Page 1 is the quote, page 2 is blank,
// and day 1 is the next right-hand page. Anything else (title, contents, introduction) is left out on purpose.
function frontPages(): string[] {
  return [`<div class="box middle"><div class="quote">${esc(copy.quote)}</div></div>`, ``];
}

// Lays index items out in two columns a page, filling each column before starting the next.
function indexPages(heading: string, lead: string, items: IndexItem[]): string[] {
  const pages: string[] = [];
  let columns: string[][] = [[]];
  let used = 0;
  const room = () => (pages.length === 0 ? 36 : 40);
  const flush = () => {
    const head = pages.length === 0 ? `<h2>${esc(heading)}</h2>${lead ? `<p class="lead" style="margin-top:-8px">${esc(lead)}</p>` : ""}` : "";
    pages.push(`<div class="box">${head}<div class="columns2">${columns.map((column) => `<div>${column.join("")}</div>`).join("")}</div></div>`);
    columns = [[]];
    used = 0;
  };
  for (const item of items) {
    if (used + item.lines > room()) {
      if (columns.length === 2) flush();
      else columns.push([]);
      used = 0;
    }
    columns[columns.length - 1].push(item.html);
    used += item.lines;
  }
  if (columns.some((column) => column.length)) flush();
  return pages;
}

function ingredientIndex(): string[] {
  const fresh = new Map<string, string>();
  for (const line of readFileSync(join(root, "recipes", "data", "seasonal.csv"), "utf8").trim().split("\n").slice(1)) {
    const [id, name] = line.split(",");
    fresh.set(id, name);
  }
  const uses = new Map<string, Map<number, number[]>>();
  for (const { slot, recipe } of recipes) {
    for (const id of new Set(recipe.ingredients.map((ingredient) => ingredient.id))) {
      const name = fresh.get(id);
      if (!name) continue;
      const months = uses.get(name) ?? uses.set(name, new Map()).get(name)!;
      const days = months.get(slot.month) ?? months.set(slot.month, []).get(slot.month)!;
      days.push(Number(slot.label.split(" ")[0]));
    }
  }
  const items = [...uses.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([name, months]) => {
      const dates = [...months.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([month, days]) => `${MONTHS[month - 1].slice(0, 3)} ${days.join(", ")}`)
        .join(" · ");
      return { html: `<div class="entry"><b>${esc(name)}</b><span>${esc(dates)}</span></div>`, lines: 1 + wrap(dates, INDEX_COLUMN - 7) + 0.4 };
    });
  return indexPages(copy.index_ingredients_heading, copy.index_ingredients_lead, items);
}

// One page for everything that is left: thanks, the authors and the waitlist.
function lastWordsPage(): string {
  const { acknowledgements, about, more } = copy;
  const section = (heading: string, list: string[]) => `<h3>${esc(heading)}</h3>${paragraphs(list)}`;
  return `<div class="box compact">${section(acknowledgements.heading, acknowledgements.paragraphs)}${section(about.heading, about.paragraphs)}${section(more.heading, more.paragraphs)}</div>`;
}

// The last page of the book.
function copyrightPage(): string {
  const { copyright } = copy;
  return `<div class="box small" style="justify-content:flex-end"><p>${esc(copy.title)}<br>${esc(copy.subtitle)}</p><p>${copy.authors.map(esc).join("<br>")}</p><p>${esc(copyright.line)}</p><p>${esc(copyright.rights)}</p><p>${esc(copyright.isbn)}<br>${esc(copyright.imprint)}</p><h3>${esc(copyright.note_heading)}</h3>${paragraphs(copyright.note)}<p>${esc(copyright.edition)}</p></div>`;
}

function backPages(): string[] {
  return [...ingredientIndex(), lastWordsPage(), copyrightPage()];
}

// ---------- put it together ----------

const front = frontPages();
const back = backPages();
// The first recipe has to open on a right-hand page, which means an even number of pages before it.
if (front.length % 2) throw new Error(`The front pages come to ${front.length}. They must be an even number so day 1 lands on a right-hand page.`);
// A printed book has an even number of sides, so a blank page goes before the copyright page if needed.
if ((front.length + recipes.length + back.length) % 2) back.splice(back.length - 1, 0, "");

const matter = (inner: string, pageNumber: number) => `<div class="page matter${side(pageNumber)}">${inner}</div>`;
const total = front.length + recipes.length + back.length;

function interior(pictures: string, extraCss = ""): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(copy.title)}</title>
${fontLink}
<style>${recipeCss}${CSS}${extraCss}</style>
</head>
<body>
${icons}
${front.map((inner, index) => matter(inner, index + 1)).join("\n")}
${recipePages.replaceAll("PICTURES/", `${pictures}/`)}
${back.map((inner, index) => matter(inner, front.length + recipes.length + index + 1)).join("\n")}
</body>
</html>
`;
}

const keyOf = (slot: Slot) => {
  const [day, month] = slot.label.split(" ");
  return `${String(MONTHS.indexOf(month) + 1).padStart(2, "0")}-${day.padStart(2, "0")}`;
};

function print(html: string, pdf: string) {
  const chrome = [process.env.CHROME_PATH, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome", "/usr/bin/chromium"].find((path) => path && existsSync(path));
  if (!chrome) throw new Error("Google Chrome was not found. Set CHROME_PATH to print the PDF.");
  // Chrome's sandbox can't start on GitHub's Linux runners.
  const sandbox = process.platform === "linux" ? ["--no-sandbox"] : [];
  execFileSync(chrome, ["--headless=new", "--disable-gpu", ...sandbox, "--no-pdf-header-footer", "--virtual-time-budget=120000", `--print-to-pdf=${pdf}`, `file://${html}`], { stdio: "ignore" });
}

console.log(`Built ${total} pages: ${front.length} front, ${recipes.length} recipes, ${back.length} back.`);

if (isEbook) {
  // Pictures at twice the size they show on a screen, which keeps the whole book small enough to serve from the site.
  const work = mkdtempSync(join(tmpdir(), "seasoned-ebook-"));
  mkdirSync(join(work, "pictures"));
  for (const { slot } of recipes) {
    const source = join(root, "pictures", "seasoned", `${keyOf(slot)}.jpg`);
    if (existsSync(source)) await sharp(source).resize({ width: 680 }).jpeg({ quality: 62, mozjpeg: true }).toFile(join(work, "pictures", `${keyOf(slot)}.jpg`));
  }
  writeFileSync(join(work, "ebook.html"), interior("pictures"));
  const pdf = join(root, "dist", "seasoned", "seasoned.pdf");
  mkdirSync(join(root, "dist", "seasoned"), { recursive: true });
  print(join(work, "ebook.html"), pdf);
  rmSync(work, { recursive: true });
  const megabytes = statSync(pdf).size / 1e6;
  if (megabytes > 25) throw new Error(`The ebook is ${megabytes.toFixed(1)} MB. Cloudflare serves files up to 25 MB.`);
  console.log(`Printed dist/seasoned/seasoned.pdf (${megabytes.toFixed(1)} MB)`);
} else {
  mkdirSync(out, { recursive: true });

  // Pictures at print size: the picture box is 3.5 inches wide, so 1120 pixels is a little over 300 per inch.
  const grayProfile = "/System/Library/ColorSync/Profiles/Generic Gray Gamma 2.2 Profile.icc";
  for (const [folder, gray] of [["pictures", false], ["pictures-bw", true]] as const) {
    mkdirSync(join(out, folder), { recursive: true });
    for (const { slot } of recipes) {
      const source = join(root, "pictures", "seasoned", `${keyOf(slot)}.jpg`);
      const target = join(out, folder, `${keyOf(slot)}.jpg`);
      if (!existsSync(source) || existsSync(target)) continue;
      const options = ["-Z", "1120", "-s", "format", "jpeg", "-s", "formatOptions", "75"];
      if (gray && existsSync(grayProfile)) options.push("--matchTo", grayProfile);
      execFileSync("sips", [...options, source, "--out", target], { stdio: "ignore" });
    }
  }

  writeFileSync(join(out, "interior.html"), interior("pictures"));
  // For a black and white print run the pictures are grey and the badge is a plain dark pill.
  writeFileSync(join(out, "interior-bw.html"), interior("pictures-bw", ".badge.spring,.badge.summer,.badge.autumn,.badge.winter{background:#1E2A22;color:#ffffff}"));

  if (!process.argv.includes("--no-pdf")) {
    for (const [html, pdf] of [["interior.html", "seasoned-interior.pdf"], ["interior-bw.html", "seasoned-interior-bw.pdf"]]) {
      print(join(out, html), join(out, pdf));
      console.log(`Printed dist/book/${pdf}`);
    }
  }
}
