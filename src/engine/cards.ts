import type { Card, DrawSource, Effect, Family, Material, Score, TrophyWhen } from './types.ts';
import { MATERIALS } from './types.ts';

// Raccourcis pour écrire la liste des cartes.
// Pouvoirs
const R = (draw: number, keep: number): Effect => ({ kind: 'ramasser', draw, keep });
const F = (look: number, take: number): Effect => ({ kind: 'fouiller', look, take });
const S = (from: Material, to: Material | '*'): Effect => ({ kind: 'substitute', from, to });
const I = (material: Material | '*'): Effect => ({ kind: 'ignore', material });
const D = (from: DrawSource): Effect => ({ kind: 'buildDraw', from });
const Z = (draw: number, trophies = 0): Effect => ({ kind: 'rest', draw, trophies });
const T = (when: TrophyWhen, points = 1): Effect => ({ kind: 'trophy', when, points });
// Score
const P = (points: number): Score => ({ kind: 'fixed', points });
const PM = (material: Material, points = 1): Score => ({ kind: 'perMaterial', material, points });
const PF = (family: Family, points = 1): Score => ({ kind: 'perFamily', family, points });
const PX = (points = 1): Score => ({ kind: 'perMonster', points });

const LETTER: Record<string, Material> = { C: 'corps', T: 'tete', P: 'pied', M: 'main' };
const cost = (s: string): Material[] => [...s].map((c) => LETTER[c]);

/**
 * [nom, coût (C=Corps T=Tête P=Pied M=Main), score, passif, actif]
 *
 * Lien croisé : l'actif sert l'action de la famille, le passif sert
 * toujours une AUTRE action. Jouer un monstre l'épuise : il perd son passif
 * jusqu'au repos. Les Dormeurs n'ont pas de passif, mais un actif plus fort,
 * et ne s'épuisent jamais. Ils ne valent rien seuls : ce sont les multiplicateurs.
 * Les 🏆 déclenchés par une création de famille valent +1 (monstre bon marché) ou +2.
 */
type Def = [string, string, Score, Effect | null, Effect];

/** ● Rond — Charognards. Actif sur Ramasser ; passifs sur Fouiller / Créer / Repos. */
const ROND: Def[] = [
  ['Rat-Glouton', 'CP', P(1), F(1, 0), R(2, 1)],
  ['Corbeau Recousu', 'TM', P(1), T({ on: 'buildFamily', family: 'triangle' }), R(1, 1)],
  ['Chiffonnier', 'MM', P(1), S('pied', 'main'), R(2, 1)],
  ['Pie Voleuse', 'TP', P(1), F(0, 1), R(1, 1)],
  ['Fouine Cousue', 'CTP', P(2), T({ on: 'buildFamily', family: 'rond' }, 2), R(2, 1)],
  ['Ramasse-Os', 'CCM', P(2), I('corps'), R(3, 1)],
  ['Sac-à-Tripes', 'CPM', P(3), F(1, 0), R(1, 1)],
  ['Hyène de Crypte', 'TPM', P(2), D('cimetiere'), R(2, 1)],
  ['Glaneur', 'CTM', P(3), S('tete', 'main'), R(1, 1)],
  ['Mille-Poches', 'CTPM', P(4), F(1, 1), R(2, 2)],
  ['Vautrin', 'CCTP', P(5), Z(1), R(2, 1)],
  ['Grand Récupérateur', 'TTPM', P(4), T({ on: 'buildFamily', family: 'carre' }, 2), R(3, 2)],
];

/** ▲ Triangle — Goules. Actif sur Fouiller ; passifs sur Ramasser / Créer / Repos. */
const TRIANGLE: Def[] = [
  ['Goule Pâle', 'CT', P(1), R(1, 0), F(1, 1)],
  ['Fossoyeur', 'PM', P(1), T({ on: 'keep', material: 'tete' }), F(2, 1)],
  ['Taupe Nécrophage', 'PP', P(1), S('corps', 'pied'), F(1, 1)],
  ['Ver de Caveau', 'CM', P(1), D('monstre'), F(2, 1)],
  ['Creuse-Tombe', 'CPM', P(2), R(1, 0), F(2, 1)],
  ["Liseur d'Épitaphes", 'TTM', P(2), Z(0, 1), F(1, 1)],
  ['Exhumeur', 'CTP', P(3), T({ on: 'buildMaterial', material: 'corps' }), F(1, 1)],
  ['Veuve Grise', 'TPM', P(2), S('main', 'tete'), F(2, 1)],
  ['Chien de Crypte', 'CCP', P(2), R(0, 1), F(1, 1)],
  ['Archiviste Mort', 'CTTM', P(4), I('tete'), F(2, 2)],
  ['Spectre Curieux', 'TPPM', P(5), T({ on: 'buildFamily', family: 'rond' }, 2), F(1, 1)],
  ['Grande Goule', 'CCTM', P(4), Z(2), F(3, 2)],
];

/** ■ Carré — Golems. Actif sur Créer ; passifs sur Ramasser / Fouiller / Repos. */
const CARRE: Def[] = [
  ["Golem d'Argile", 'CC', P(1), R(1, 0), I('*')],
  ['Couturier', 'MT', P(1), F(1, 0), S('main', '*')],
  ['Rapiéceur', 'PM', P(1), T({ on: 'keep', material: 'pied' }), I('*')],
  ['Greffeur', 'TC', P(1), F(0, 1), D('monstre')],
  ['Assembleur', 'CTM', P(2), R(0, 1), I('*')],
  ['Chimère Boulonnée', 'CPP', P(2), Z(1), I('*')],
  ['Homme-Charpente', 'TPM', P(3), F(1, 0), D('cimetiere')],
  ['Forgeron Cousu', 'CMM', P(2), R(1, 0), I('*')],
  ['Mécanos', 'CTP', P(3), T({ on: 'keep', material: 'main' }), I('*')],
  ['Patchwork', 'CTPM', P(4), F(1, 1), I('*')],
  ['Titan de Briques', 'CCPP', P(5), Z(1), I('*')],
  ['Colosse', 'CTTM', P(4), R(1, 1), T({ on: 'buildFamily', family: 'triangle' }, 2)],
];

/** ✚ Croix — Dormeurs. Pas de passif ; actif fort sur Se reposer, jamais épuisés. */
const CROIX: Def[] = [
  ['Somnambule', 'PT', PF('rond'), null, Z(2)],
  ['Momie Lasse', 'CM', PF('triangle'), null, Z(0, 1)],
  ['Gisant', 'CC', PF('carre'), null, Z(2)],
  ['Veilleur', 'TT', PM('tete'), null, Z(1, 1)],
  ['Linceul', 'CPM', PM('corps'), null, Z(2, 1)],
  ['Berceuse', 'TMM', PM('main'), null, Z(3)],
  ['Dormeur du Caveau', 'CTP', PM('pied'), null, Z(0, 2)],
  ['Sœur Requiem', 'PPM', PF('rond', 2), null, Z(3)],
  ['Vampire Repu', 'CTM', PF('triangle', 2), null, Z(2, 1)],
  ['Liche Endormie', 'CTPM', PF('carre', 2), null, Z(2, 2)],
  ['Sablier', 'TPMM', PX(), null, Z(3, 1)],
  ['Grand Sommeil', 'CCTT', PX(), null, Z(1, 2)],
];

const BY_FAMILY: [Family, Def[]][] = [
  ['rond', ROND],
  ['triangle', TRIANGLE],
  ['carre', CARRE],
  ['croix', CROIX],
];

/**
 * Le dos d'une carte : chaque famille a 3 dos de chaque matériau,
 * et une carte sur 6 a un dos double (« X / Y »).
 */
function backFor(index: number): Material[] {
  const first = MATERIALS[index % 4];
  if (index % 6 === 5) return [first, MATERIALS[(index + 2) % 4]];
  return [first];
}

export function buildDeck(): Card[] {
  const cards: Card[] = [];
  for (const [family, defs] of BY_FAMILY) {
    for (const [name, c, score, passive, active] of defs) {
      const id = cards.length;
      cards.push({ id, name, family, cost: cost(c), score, passive, active, back: backFor(id) });
    }
  }
  return cards;
}
