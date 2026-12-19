import './style.css';
import { buildChildren, buildDeck } from './engine/cards.ts';
import { BASE, COLLECTION, SETUP } from './engine/game.ts';
import { CHILD_KINDS, FAMILIES, FAMILY_ACTION, effectAction, type ActionId, type Card } from './engine/types.ts';
import { CARD_SVG, FAM_SVG, MAT_SVG } from './ui/cardSvg.ts';
import { childCard, effectStrip, monsterCard } from './ui/cards.ts';
import { FAM_LABEL } from './ui/effects.ts';
import { ACTION_NAME, KIND_ICON, KIND_NAME, bonusText } from './ui/text.ts';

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
  'fe': 'Lance une attaque avec ce bonus de Frayeur. La Goule ne part pas.',
  'y': 'Lance une attaque : l’équipe compte un monstre de cette famille de plus (pour la peur de l’enfant). La Goule ne part pas.',
  'rest-plus': 'Pioche 1 carte visible qui donne ce morceau.',
  'rest-1': 'Pioche 1 carte.',
  'w': 'Réactive un monstre épuisé de cette famille.',
  'w-any': 'Réactive un monstre épuisé, au choix.',
  's': 'À chaque Créer : 1 carte qui donne ce morceau paie n’importe quel morceau. Une fois par création.',
  's-any': 'À chaque Créer : n’importe quelle carte paie n’importe quel morceau. Une fois par création.',
  'each': 'Quand il est dans l’équipe qui effraie : +1 Frayeur par monstre de cette famille dans l’équipe.',
  'bd': 'Après chaque création, pioche 1 carte.',
  'aucun': 'Pas d’effet, mais +1 Frayeur (déjà comptée dans le losange).',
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
      return e.from === '*' ? 's-any' : 's';
    case 'buildDraw':
      return 'bd';
    case 'aucun':
      return 'aucun';
  }
}
/** Le paramètre de l'effet de cette carte (morceau, famille ou Frayeur), en petite icône devant son nom. */
function param(c: Card): string {
  const e = c.effect;
  if ((e.kind === 'piocher' || e.kind === 'rest') && e.plus) return m(e.plus);
  if (e.kind === 'gain' && e.material !== '*') return m(e.material);
  if (e.kind === 'substitute' && e.from !== '*') return m(e.from);
  if (e.kind === 'reactive' && e.family) return f(e.family);
  if (e.kind === 'envoyer' && (e.symbol || e.each)) return f((e.symbol ?? e.each)!);
  if (e.kind === 'envoyer') return `<b>+${e.fear}</b>`;
  return '';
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
  <td class="ix-strip">${effectStrip(r.sample, 170)}</td>
  <td>${TEMPLATES[r.key]}</td>
  <td class="ix-cards">${r.cards.map((c) => `<span class="ix-card">${param(c)} ${f(c.family)} ${c.name} <span class="muted">(${costOf(c)})</span></span>`).join('')}</td>
</tr>`;
const table = (title: string, note: string, rows: Row[]) =>
  rows.length
    ? `<h3>${title}</h3>${note ? `<p class="note">${note}</p>` : ''}
       <table class="ix"><tbody>${rows.map(row).join('')}</tbody></table>`
    : '';

const actives = deck.filter((c) => !c.effect.passive && c.effect.kind !== 'aucun');
const ACTIONS: ActionId[] = ['piocher', 'creer', 'envoyer', 'repos'];
const ACTION_FAMILY = Object.fromEntries(FAMILIES.map((fa) => [FAMILY_ACTION[fa], fa])) as Record<ActionId, (typeof FAMILIES)[number]>;

const activeTables = ACTIONS.map((a) =>
  table(
    `${f(ACTION_FAMILY[a])} Actifs · ${ACTION_NAME[a]}`,
'',
    rowsOf(actives.filter((c) => effectAction(c.effect) === a)),
  ),
).join('');

const passives = deck.filter((c) => c.effect.passive);
const passiveTables = table(
  '∞ Passifs',
  'Ils ne s’activent pas et servent à chaque fois, quelle que soit leur famille. Ceux de Créer (morceau gagné, convertisseur) servent chacun une fois par création.',
  rowsOf(passives),
);
const plainTable = table('Sans effet', 'Ils ne s’activent pas, mais ils sont costauds : +1 Frayeur, déjà comptée dans le losange.', rowsOf(deck.filter((c) => c.effect.kind === 'aucun')));

const bonuses = new Map<string, number>();
for (const k of kids) if (k.bonus) bonuses.set(bonusText(k.bonus), (bonuses.get(bonusText(k.bonus)) ?? 0) + 1);
const bonusTable = `<h3>⚡ Bonus des enfants</h3>
  <p class="note">Quand tu effraies l’enfant, tout de suite, avant la suite du tour.</p>
  <table class="ix small"><tbody>${[...bonuses].map(([t, n]) => `<tr><td>⚡ ${t}</td><td class="muted">${n} enfant(s)</td></tr>`).join('')}</tbody></table>`;

// ------------------------------------------------------------------ pages

const sample = deck.find((c) => c.famCost) ?? deck[0];
const sampleKid = kids.find((k) => k.phobia && k.bonus) ?? kids[0];

document.getElementById('app')!.innerHTML = `
<section class="page">
  <h1>Monstres</h1>
  <p class="sub">Règles du prototype · en solo ou à plusieurs</p>
  <p class="lead">Tu diriges une agence de monstres cousus main. Assemble des monstres à partir des morceaux de ta main, puis envoie-les
  <b>effrayer les enfants pas sages</b>. Le plus de points en fin de partie l’emporte.</p>

  <h2>Matériel et mise en place</h2>
  <ul>
    <li><b>${deck.length} cartes monstre</b>, ${deck.length / 4} par famille : ${FAMILIES.map((fa) => `${f(fa)} ${FAM_LABEL[fa]}s (${ACTION_NAME[FAMILY_ACTION[fa]]})`).join(', ')}.
      Mélange-les en une pioche ; retourne-en <b>${BASE.river}</b> en ligne : c’est la <b>rivière</b>. Le cimetière est vide.</li>
    <li><b>${kids.length} enfants</b> en une pile ; retournes-en <b>${BASE.children}</b>.</li>
    <li>Chaque joueur reçoit <b>${SETUP.hand} cartes</b> en main, et n’a aucun monstre devant lui.</li>
  </ul>

  <h2>Les cartes</h2>
  <div class="anatomy">
    ${monsterCard(sample, { w: 220 })}
    <ol>
      <li><b>Famille</b> (carré en haut à gauche) : l’action que la carte donne dans la rivière.</li>
      <li><b>Coût</b> (en colonne dessous) : les morceaux à payer pour le créer — ${m('corps')} Corps, ${m('tete')} Tête, ${m('main')} Main, ${m('pied')} Pied,
        ${m('any')} n’importe lequel. Un symbole de famille : une carte de cette famille à sacrifier en plus.</li>
      <li><b>Frayeur</b> (losange noir) : ce qu’il apporte quand il effraie.</li>
      <li><b>Effet</b> (en bas) : bloc plein ${`<span class="ri tap">${CARD_SVG.tap}</span>`} = actif, on l’active ; tirets ∞ = passif, il sert tout seul ; vide = sans effet.</li>
      <li><b>Morceau</b> (coin en bas à droite) : ce que donne la carte quand on la sacrifie.</li>
    </ol>
    ${childCard(sampleKid, { w: 260 })}
    <ol>
      <li>En haut à droite : la <b>famille dont il a peur</b> (l’équipe doit en compter un), puis la <b>Frayeur à atteindre</b>.</li>
      <li>Ses <b>points</b>, sa <b>sorte</b> (${CHILD_KINDS.map((k) => `${KIND_ICON[k]} ${KIND_NAME[k]}`).join(', ')}) et parfois un <b>bonus ⚡</b>.</li>
    </ol>
  </div>
</section>

<section class="page">
  <h2>Ton tour : un choix parmi trois</h2>
  <ol class="steps" type="A">
    <li><b>Poser une carte</b> de ta main <b>à droite</b> de la rivière (elle a alors 4 cartes), puis :
      <ol>
        <li><b>La rangée</b> : fais l’action de chaque carte de la rivière, <b>de gauche à droite</b>, avec tes passifs ∞.</li>
        <li><b>Tes monstres</b>, posés en ligne dans l’ordre où tu les as créés : de gauche à droite, <b>active</b> chacun (l’action de son effet) <b>ou passe</b>.
          Un monstre ne sert <b>qu’une fois par tour</b> : activé, ou dans une équipe qui effraie.</li>
      </ol></li>
    <li><b>Se reposer</b> : tous tes monstres redeviennent prêts, et tu pioches 2 cartes (chacune sur la pioche ou le dessus du cimetière).</li>
    <li><b>Effrayer</b> : une équipe de tes monstres prêts effraie un enfant (voir Effrayer, plus bas) ; elle s’épuise.
      Tu ne poses rien : la rivière ne change pas, et tu n’offres pas de Goule ${f('triangle')} aux autres.</li>
  </ol>
  <ol class="steps" start="4" style="list-style:none;padding-left:0">
    <li><b>Fin du tour</b> : la carte <b>la plus à gauche</b> de la rivière va au cimetière ; s’il en manque, complète à ${BASE.river} par la droite depuis la pioche.
      Si les ${BASE.river} cartes sont toutes de la même famille, ou donnent toutes le même morceau, elles partent toutes et on en retourne ${BASE.river} nouvelles.
      Redescends à <b>${BASE.handLimit} cartes</b> en main.</li>
  </ol>
  <p class="note">Poser une carte rapporte en général plus (toute la rangée, et tes monstres) ; une Goule ${f('triangle')} dans la rivière permet d’effrayer en profitant aussi des autres actions.</p>

  <h2>Les actions de la rivière</h2>
  <table class="actions">
    <tr><td>${f('rond')} <b>Piocher</b></td><td>Prends ${BASE.drawCards} carte, sur la pioche ou le dessus du cimetière.</td></tr>
    <tr><td>${f('carre')} <b>Créer</b></td><td>Pose devant toi un monstre de ta main, à droite de ta ligne. Paie son coût en <b>sacrifiant d’autres cartes de ta main</b> au cimetière :
      chacune paie le morceau de son coin. <b>2 cartes quelconques</b> paient 1 morceau qui te manque. ${m('any')} se paie avec n’importe quelle carte.</td></tr>
    <tr><td>${f('triangle')} <b>Effrayer</b></td><td>Choisis une équipe de monstres prêts qui n’ont pas encore servi : la somme de leurs Frayeurs doit atteindre celle de l’enfant,
      et compter un monstre de la famille dont il a peur. Prends l’enfant ; l’équipe est <b>épuisée</b> (couchée) : elle ne sert plus tant qu’on ne la réactive pas.</td></tr>
    <tr><td>${f('croix')} <b>Se reposer</b></td><td>Réactive 1 monstre épuisé.</td></tr>
  </table>
  <p>Activer un effet <b>n’épuise pas</b> le monstre : seuls ceux qui effraient sont épuisés. Une Goule activée lance une nouvelle attaque avec son bonus, mais ne part pas elle-même.</p>

  <h2>Fin de partie et score</h2>
  <p>La fin est déclenchée quand un joueur a effrayé <b>${SETUP.sameKindToEnd} enfants d’une même sorte</b>, ou <b>un enfant de chaque sorte</b>, ou quand il n’y a plus d’enfants.
    On finit le tour de table, puis on compte :</p>
  <ul>
    <li>les <b>points des enfants</b> effrayés ;</li>
    <li>la <b>collection</b> de monstres créés : dans une famille, le ${COLLECTION.sameFrom}e et chacun des suivants +${COLLECTION.same} ;
      chaque série ${FAMILIES.map((fa) => f(fa)).join('')} complète +${COLLECTION.set}.</li>
  </ul>
  <p class="muted">Jouer en ligne, contre l’automate ou entre amis : ezazhel.github.io/boardgame/monstres</p>
</section>

<section class="page index">
  <h2>Index des effets</h2>
  <p class="note">Une ligne par effet ; devant chaque carte, son morceau, sa famille ou son bonus. Entre parenthèses, le coût du monstre.</p>
  ${activeTables}
  ${passiveTables}
  ${plainTable}
  ${bonusTable}
  <p class="muted credits">Icônes des morceaux : game-icons.net (CC BY 3.0) — Delapouite, Lorc.</p>
</section>`;
