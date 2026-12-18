import './style.css';
import { buildChildren, buildDeck } from './engine/cards.ts';
import { childCard, monsterCard } from './ui/cards.ts';

/**
 * Print-and-play : les monstres sur des planches A4 de 3 × 3 cartes poker (63 × 88 mm), les enfants sur des planches
 * de 4 × 4 cartes mini-euro (44 × 68 mm, tournées), avec traits de coupe. Avec `?solo`, chaque carte seule
 * à 750 × 1050 px (les enfants à 1050 × 680), pour l'export en images (`npm run pnp`).
 */

/** 1 mm en px CSS (96 dpi). */
const MM = 96 / 25.4;
/** Formats de carte (mm), et combien par planche A4. */
const POKER = { w: 63, h: 88, cols: 3, rows: 3 };
const MINI = { w: 44, h: 68, cols: 4, rows: 4 };

type Item = { name: string; html: (px: number) => string; landscape: boolean };

const monsters = buildDeck();
const kids = buildChildren();

const items: Item[] = [
  ...monsters.map((c) => ({ name: c.name, html: (px: number) => monsterCard(c, { w: px }), landscape: false })),
  ...kids.map((k) => ({ name: `enfant ${k.name.split(',')[0]}`, html: (px: number) => childCard(k, { w: px }), landscape: true })),
];

const slug = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

const app = document.getElementById('app')!;

if (new URLSearchParams(location.search).has('solo')) {
  document.body.classList.add('pnp-solo');
  app.innerHTML = items
    .map((it, i) => `<div class="pnp-one" data-file="${String(i + 1).padStart(3, '0')}-${slug(it.name)}">${it.html(it.landscape ? 1050 : 750)}</div>`)
    .join('');
} else {
  const pages: string[] = [];
  const sheets = (list: Item[], f: typeof POKER) => {
    const per = f.cols * f.rows;
    for (let i = 0; i < list.length; i += per) {
      const slots = list
        .slice(i, i + per)
        .map((it) =>
          it.landscape
            ? `<div class="pnp-slot" style="width:${f.w}mm;height:${f.h}mm"><div class="pnp-rot">${it.html(f.h * MM)}</div></div>`
            : `<div class="pnp-slot" style="width:${f.w}mm;height:${f.h}mm">${it.html(f.w * MM)}</div>`,
        )
        .join('');
      // Traits de coupe : dans la marge, au prolongement de chaque bord de carte.
      const marks = [
        ...Array.from({ length: f.cols + 1 }, (_, k) => [
          `<i class="cut v" style="left:${k * f.w}mm;top:-8mm"></i>`,
          `<i class="cut v" style="left:${k * f.w}mm;bottom:-8mm"></i>`,
        ]),
        ...Array.from({ length: f.rows + 1 }, (_, k) => [
          `<i class="cut h" style="top:${k * f.h}mm;left:-8mm"></i>`,
          `<i class="cut h" style="top:${k * f.h}mm;right:-8mm"></i>`,
        ]),
      ]
        .flat()
        .join('');
      const grid = `width:${f.cols * f.w}mm;height:${f.rows * f.h}mm;grid-template-columns:repeat(${f.cols}, ${f.w}mm);grid-template-rows:repeat(${f.rows}, ${f.h}mm)`;
      pages.push(`<section class="pnp-page"><div class="pnp-grid" style="${grid}">${slots}${marks}</div></section>`);
    }
  };
  sheets(items.filter((it) => !it.landscape), POKER);
  sheets(items.filter((it) => it.landscape), MINI);
  app.innerHTML = pages.join('');
}
