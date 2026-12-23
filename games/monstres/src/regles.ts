import './style.css';
import { buildChildren, buildDeck } from './engine/cards.ts';
import { BASE, SETUP } from './engine/game.ts';
import { CHILD_KINDS, FAMILIES, FAMILY_ACTION, effectAction, type ActionId, type Card } from './engine/types.ts';
import { FAM_SVG, MAT_SVG } from './ui/cardSvg.ts';
import { childCard, effectStrip, monsterCard } from './ui/cards.ts';
import { KIND_NAME, bonusText } from './ui/text.ts';

/**
 * Les règles, à imprimer (A4) : `npm run pnp` les écrit dans docs/regles.pdf.
 * L'index des effets est calculé depuis le paquet : mêmes icônes que sur les cartes, mêmes textes, et les cartes qui les portent.
 */

const deck = buildDeck();
const kids = buildChildren();

/** Petites icônes dans le texte. */
const m = (k: keyof typeof MAT_SVG) => `<span class="ri">${MAT_SVG[k]}</span>`;
const f = (k: (typeof FAMILIES)[number]) => `<span class="ri fam-ri fam-${k}">${FAM_SVG[k]}</span>`;

// ------------------------------------------------------------------ index des effets

/** Le gabarit d'un effet (sans son paramètre : morceau ou famille), et ce qu'il fait, en une phrase. */
const TEMPLATES: Record<string, string> = {
  'pi-plus': 'Pioche 1 carte visible (rivière ou dessus du cimetière) qui donne ce morceau, jamais la carte posée ce tour.',
  'pi-1': 'Pioche 1 carte.',
  'g': 'À chaque Créer : 1 morceau de ce type gratuit (il paie aussi un ?).',
  'g-any': 'À chaque Créer : 1 morceau au choix gratuit.',
  'fe': 'Effraie un enfant avec ce bonus de Frayeur. La Goule ne part pas avec eux.',
  'y': 'Effraie un enfant ; ton groupe compte en plus cette famille (pour sa peur). La Goule ne part pas avec eux.',
  'rest-plus': 'Pioche 1 carte visible qui donne ce morceau.',
  'rest-1': 'Pioche 1 carte.',
  'w': 'Redresse un monstre incliné face visible de cette famille.',
  'w-any': 'Redresse un monstre incliné face visible, au choix.',
  's': 'À chaque Créer : 1 carte qui donne ce morceau paie n’importe quel morceau. Une fois par création.',
  'each': 'Tes monstres de cette famille ont +1 Frayeur quand ils effraient, même sans la Goule.',
  'bd': 'Après chaque création, pioche 1 carte.',
  'aucun': 'Pas d’effet, mais +1 point (déjà compté dans l’hexagone).',
};
function template(c: Card): string {
  const e = c.effect;
  switch (e.kind) {
    case 'piocher':
      return e.plus ? 'pi-plus' : 'pi-1';
    case 'rest':
      return e.plus ? 'rest-plus' : 'rest-1';
    case 'reactive':
      return e.family ? 'w' : 'w-any';
    case 'envoyer':
      return e.symbol ? 'y' : e.each ? 'each' : 'fe';
    case 'gain':
      return e.material === '*' ? 'g-any' : 'g';
    case 'substitute':
      return 's';
    case 'buildDraw':
      return 'bd';
    case 'aucun':
      return 'aucun';
  }
}
type Row = { key: string; sample: Card; cards: Card[] };
const rowsOf = (cards: Card[]): Row[] => {
  const byKey = new Map<string, Row>();
  for (const c of cards) {
    const key = template(c);
    const row = byKey.get(key);
    if (row) row.cards.push(c);
    else byKey.set(key, { key, sample: c, cards: [c] });
  }
  for (const r of byKey.values()) r.cards.sort((a, b) => costOf(a) - costOf(b) || a.name.localeCompare(b.name));
  return [...byKey.values()].sort((a, b) => costOf(a.cards[0]) - costOf(b.cards[0]));
};

const costOf = (c: Card) => c.cost.length + (c.famCost ? 1 : 0);
const row = (r: Row) => `<tr>
  <td class="ix-strip">${effectStrip(r.sample, 150)}</td>
  <td>${TEMPLATES[r.key]}</td>
</tr>`;
const table = (title: string, note: string, rows: Row[]) =>
  rows.length
    ? `<h3>${title}</h3>${note ? `<p class="note">${note}</p>` : ''}
       <table class="ix"><tbody>${rows.map(row).join('')}</tbody></table>`
    : '';

const actives = deck.filter((c) => !c.effect.passive && c.effect.kind !== 'aucun');
const ACTIONS: ActionId[] = ['piocher', 'creer', 'envoyer', 'repos'];
const ACTION_TITLE: Record<ActionId, string> = { piocher: 'Pioche', creer: 'Créer', envoyer: 'Effrayer', repos: 'Repos' };
const ACTION_FAMILY = Object.fromEntries(FAMILIES.map((fa) => [FAMILY_ACTION[fa], fa])) as Record<ActionId, (typeof FAMILIES)[number]>;

const activeTables = ACTIONS.map((a) =>
  table(
    `${f(ACTION_FAMILY[a])} Actifs · ${ACTION_TITLE[a]}`,
'',
    rowsOf(actives.filter((c) => effectAction(c.effect) === a)),
  ),
).join('');

const passives = deck.filter((c) => c.effect.passive);
const passiveTables = table(
  '∞ Passifs',
  'Rien à activer : ils servent tout seuls, à chaque fois, tant que le monstre est prêt.',
  rowsOf(passives),
);
const plainTable = `<h3>Sans effet</h3><p>Bas de carte vide : rien à activer, mais +1 point, déjà compté dans l’hexagone.</p>`;

const bonuses = new Map<string, number>();
for (const k of kids) if (k.bonus) bonuses.set(bonusText(k.bonus), 0);
const bonusTable = `<h3>⚡ Bonus des enfants</h3>
  <p>Quand tu effraies l’enfant, tout de suite : ${[...bonuses.keys()].map((t) => `<b>${t}</b>`).join(' · ')}.</p>`;

// ------------------------------------------------------------------ pages

const sample = deck.find((c) => c.famCost) ?? deck[0];
const sampleKid = kids.find((k) => k.phobia && k.bonus) ?? kids[0];

/** Un rond numéroté. */
const n = (x: number | string) => `<span class="num">${x}</span>`;
/** Une carte avec ses ronds numérotés : [numéro, gauche %, haut %]. */
const marked = (card: string, marks: [number | string, number, number][]) =>
  `<div class="marked">${card}${marks.map(([k, x, y]) => `<span class="num at" style="left:${x}%;top:${y}%">${k}</span>`).join('')}</div>`;
/** Une action de la rivière : son nom, puis ses étapes numérotées. */
const action = (fa: (typeof FAMILIES)[number], name: string, steps: string[]) => `<div class="act fam-${fa}">
    <h3>${f(fa)} ${name}</h3><ol>${steps.map((x) => `<li>${x}</li>`).join('')}</ol></div>`;

document.getElementById('app')!.innerHTML = `
<section class="page">
  <h1>Monstres</h1>
  <p class="lead">Assemble des monstres, envoie-les <b>effrayer les enfants pas sages</b>. Le plus de points l’emporte.</p>

  <h2>Matériel</h2>
  <p><b>${deck.length} cartes monstre</b> · <b>${kids.length} cartes enfant</b></p>

  <h2>Mise en place</h2>
  <ol>
    <li>Mélangez les cartes monstre. Donnez-en <b>${SETUP.hand}</b> à chaque joueur.</li>
    <li>Posez le reste en pioche au centre de la table. Révélez <b>${BASE.river} monstres</b> en ligne : c’est la <b>rivière</b>.</li>
    <li>Mélangez les cartes enfant. Révélez <b>${BASE.children} enfants</b>.</li>
  </ol>

  <h2>Les cartes</h2>
  <div class="anatomy">
    ${marked(monsterCard(sample, { w: 210 }), [[1, 0, 8], [2, 0, 32], [3, 100, 8], [4, 66, 79], [5, 0, 91], [6, 100, 91]])}
    <div>
      <h3>Monstre</h3>
      <ul class="legend">
        <li>${n(1)}<span><b>Famille</b> : son action dans la rivière.</span></li>
        <li>${n(2)}<span><b>Coût</b> : les morceaux à payer pour le créer.<br>${m('corps')} Corps · ${m('tete')} Tête · ${m('main')} Main · ${m('pied')} Pied · ${m('any')} au choix<br>
          Une icône de famille : sacrifie aussi une carte de cette famille.</span></li>
        <li>${n(3)}<span><b>Frayeur</b> : sa force pour effrayer.</span></li>
        <li>${n(4)}<span><b>Points</b> en fin de partie.</span></li>
        <li>${n(5)}<span><b>Effet</b> : bloc plein, tu l’actives ; tirets ∞, il sert tout seul.</span></li>
        <li>${n(6)}<span><b>Morceau</b> donné quand tu sacrifies la carte.</span></li>
      </ul>
    </div>
    ${marked(childCard(sampleKid, { w: 160 }), [['A', 64, 4], ['B', 0, 18], ['C', 0, 31], ['D', 100, 93], ['E', 0, 93]])}
    <div>
      <h3>Enfant</h3>
      <ul class="legend">
        <li>${n('A')}<span><b>Ville</b> : ${CHILD_KINDS.map((k) => KIND_NAME[k]).join(', ')}.</span></li>
        <li>${n('B')}<span><b>Frayeur</b> à atteindre.</span></li>
        <li>${n('C')}<span><b>Peur</b> : il faut un monstre de cette famille.</span></li>
        <li>${n('D')}<span><b>Points</b> en fin de partie.</span></li>
        <li>${n('E')}<span><b>Bonus ⚡</b> : à faire tout de suite.</span></li>
      </ul>
    </div>
  </div>
</section>

<section class="page">
  <h2>Ton tour</h2>
  <ol class="steps">
    <li><b>Récupération</b> :
      <ul><li>redresse tes monstres inclinés ;</li><li>puis retourne face visible ceux qui sont face cachée : ils restent <b>inclinés</b>.</li></ul></li>
    <li><b>Pose une carte</b> de ta main à droite de la rivière.</li>
    <li><b>Active la rivière</b> : fais l’action de chaque carte, <b>de gauche à droite</b>.</li>
    <li><b>Active tes monstres</b>, de gauche à droite. Chacun sert <b>une fois par tour</b> : pour son effet, ou pour effrayer.</li>
    <li><b>Fin de tour</b> : défausse la carte la plus à gauche de la rivière, puis <b>pioche ${BASE.endDraw} cartes</b>.</li>
  </ol>
  <p class="note">Main vide : passe de l’étape 1 à l’étape 5. · ${BASE.handLimit} cartes en main au maximum. · La rivière revient toujours à ${BASE.river} cartes ;
    si elles sont toutes de la même famille ou donnent toutes le même morceau, remplace-les.</p>

  <h2>Les actions de la rivière</h2>
  <div class="acts">
    ${action('rond', 'Pioche', [`Regarde <b>${BASE.drawLook} cartes</b> de la pioche.`, `Garde-en <b>${BASE.drawKeep}</b>, défausse l’autre.`])}
    ${action('carre', 'Créer', ['Choisis un monstre de ta main.', '<b>Sacrifie</b> d’autres cartes de ta main pour payer son coût. Le morceau de la carte bleue est <b>offert</b> ; 2 cartes quelconques valent 1 morceau.', 'Pose-le à droite de tes monstres.'])}
    ${action('triangle', 'Effrayer', ['Choisis un enfant et un ou plusieurs monstres <b>prêts</b>.', 'Leur Frayeur totale doit atteindre la sienne, avec la famille dont il a peur.', 'Prends l’enfant. Tes monstres sont <b>épuisés</b>.'])}
    ${action('croix', 'Repos', [`Choisis : <b>pioche ${BASE.restDraw} carte</b>, ou <b>redresse 1 monstre</b> incliné.`])}
  </div>

  <h2>Épuisement</h2>
  <div class="tired3">
    <div><div class="mini back"></div><b>1. Il effraie</b><span>Retourne-le face cachée.</span></div>
    <i>→</i>
    <div><div class="mini tilt">${f('triangle')}</div><b>2. Récupération</b><span>Face visible, incliné.<br>${f('croix')} peut le redresser.</span></div>
    <i>→</i>
    <div><div class="mini">${f('triangle')}</div><b>3. Récupération</b><span>Redresse-le : il est prêt.</span></div>
  </div>
  <p class="center">Face cachée ou incliné, un monstre <b>ne s’active pas et n’effraie pas</b>, et son passif ∞ <b>ne sert pas</b>. Activer un effet n’épuise pas.</p>

  <h2>Fin de partie</h2>
  <p>Finissez la manche dès qu’un joueur a <b>${SETUP.monstersToEnd} monstres</b> devant lui, ou <b>un enfant de chaque ville</b> (ou s’il n’y a plus d’enfants).<br><b>Score</b> = points de tes enfants + points de tes monstres.</p>
</section>

<section class="page index">
  <h2>Index des effets</h2>
  <p class="note">Une ligne par effet. Le morceau ou la famille dessinés changent d’une carte à l’autre : l’effet reste le même.</p>
  ${activeTables}
  ${passiveTables}
  ${plainTable}
  ${bonusTable}
  <p class="muted credits">Icônes des morceaux : game-icons.net (CC BY 3.0) — Delapouite, Lorc.</p>
</section>`;
