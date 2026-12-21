import { botTurn, PERSONA_NAME, PERSONAS, type Persona } from './engine/bot.ts';
import './style.css';
import { apply, type Command } from './engine/commands.ts';
import { BASE, COLLECTION, Game, PHASES, SETUP, familyCounts, setsOf } from './engine/game.ts';
import { CHILD_KINDS, FAMILIES, FAMILY_ACTION, effectAction, type Card, type Child, type Family, type Material, type Monster } from './engine/types.ts';
import { Net, newRoomCode, type Seat } from './net.ts';
import { childCard, deckBack, monsterCard } from './ui/cards.ts';
import { FAM_LABEL, MAT_LABEL } from './ui/effects.ts';
import { FAM_SVG } from './ui/cardSvg.ts';
/** Petite icône de famille dans le texte. */
const famIco = (f: Family) => `<i class="fam-ico fam-${f}" title="${FAM_LABEL[f]}">${FAM_SVG[f]}</i>`;
import { ACTION_NAME, FAMILY_ACTION_NAME, KIND_ICON, KIND_NAME } from './ui/text.ts';

const app = document.getElementById('app')!;
const newSeed = () => Math.floor(Math.random() * 1_000_000);

// ------------------------------------------------------------------ état de l'écran

let game: Game | null = null;
/** Ma place à la table (null : je regarde, ou je n'ai pas encore repris de place). */
let seat: number | null = 0;
/** Multijoueur, sans place : je regarde (sinon, on me propose une place libre). */
let watching = false;
/** Le joueur dont on regarde le plateau (null : on suit le tour — le mien, ou celui du joueur actif). */
let viewing: number | null = null;
/** Le dernier tour vu : quand mon tour commence, la vue revient sur moi et « À vous ! » s'affiche. */
let lastTurn = 0;
/** Le tour pour lequel j'ai fermé « À vous ! ». */
let ackTurn = 0;
let net: Net | null = null;
let lobby: Seat[] = [];
let status = '';
/** Carte à poser, cartes sacrifiées (Créer), équipe (Effrayer), cartes à défausser ou à garder. */
let selected = new Set<number>();
/** Monstre choisi pendant Créer, en attente de ses sacrifices. */
let building: number | null = null;
let error = '';
let playerName = localStorage.getItem('monstres.name') ?? '';
/** Partie contre l'automate : son style de jeu (null = pas d'automate). */
let automate: Persona | null = null;
let automateTimer = 0;
/** Délai avant le tour de l'automate, pour voir le plateau changer. */
const AUTOMATE_DELAY = 900;

const myTurn = () => !!game && !game.over && seat !== null && game.current === seat;

/** Le plateau affiché : celui qu'on a choisi, sinon le mien pendant mon tour, sinon celui du joueur actif. */
function viewed(g: Game): number {
  if (viewing !== null) return viewing;
  if (seat !== null && (myTurn() || g.over)) return seat;
  return g.current;
}

/** Ce joueur est-il là (toujours vrai hors ligne) ? */
const present = (i: number) => !net || !net.players[i] || net.present(net.players[i]);

/** Tailles des cartes (px). */
const W = { kid: 140, river: 140, mine: 150, hand: 150, zoomMonster: 340, zoomKid: 300 };

// ------------------------------------------------------------------ zones (partie)

/** Une carte cliquable : `act` et `id` partent au clic ; `ring` l'entoure (or : on peut la prendre). */
function slot(inner: string, o: { act?: string; id?: number; data?: string; ring?: 'gold' | 'blue' | 'red' | ''; below?: string } = {}) {
  return `<div class="slot ${o.ring ? `ring-${o.ring}` : ''} ${o.act ? 'clickable' : ''}" ${o.act ? `data-act="${o.act}"` : ''}
    ${o.id === undefined ? '' : `data-id="${o.id}"`} ${o.data ?? ''}>${inner}${o.below ?? ''}</div>`;
}

function kidsLine(kids: Child[]): string {
  if (!kids.length) return '0';
  return CHILD_KINDS.map((k) => `${KIND_ICON[k]}${kids.filter((c) => c.kind === k).length}`).join(' ');
}

/** Le bandeau de l'action en cours : ce qu'il faut faire, et les boutons Valider / Annuler. */
function banner(g: Game): { text: string; buttons: string } {
  const p = g.pending;
  if (g.over) return { text: 'Partie terminée.', buttons: '' };
  const b = banner1(g, p);
  // Fin déclenchée : chacun finit le tour de table (rien si c'est le dernier joueur qui la déclenche).
  return g.endReason ? { ...b, text: `<b>Dernier tour</b> (${g.endReason}) · ${b.text}` } : b;
}

function banner1(g: Game, p: Game['pending']): { text: string; buttons: string } {
  if (!myTurn()) return { text: seat === null ? `Tu regardes : ${g.me.name} joue…` : `${g.me.name} joue…`, buttons: '' };
  const skip = (label = 'Passer') => `<button class="ghost" data-act="skip">${label}</button>`;
  const step = g.currentStep;
  const where = g.boost
    ? `<b>${g.boost.card.name}</b> — `
    : step
      ? `<b>Rangée ${g.step + 1}/${g.steps.length} · ${FAMILY_ACTION_NAME[step.family]}</b> — `
      : '';
  if (!p) return { text: '', buttons: '' };
  switch (p.type) {
    case 'jouer': {
      if (!g.hand.length) return { text: `Main vide : tu passes ton tour (tu pioches ${BASE.endDraw} cartes à la fin).`, buttons: `<button class="primary" data-act="pass">Passer</button>` };
      const chosen = [...selected].find((id) => g.hand.some((c) => c.id === id));
      const card = chosen === undefined ? undefined : g.hand.find((c) => c.id === chosen);
      return {
        text: card
          ? `Poser <b>${card.name}</b> (${FAMILY_ACTION_NAME[card.family]}) à droite de la rivière ?`
          : 'À toi : <b>pose une carte</b> de ta main à droite de la rivière (clique-la).',
        buttons: card ? `<button class="primary" data-act="place">Poser à droite ▶</button><button class="ghost" data-act="unpick">Annuler</button>` : '',
      };
    }
    case 'monstre': {
      const m = g.monster(p.id)!;
      const rest = g.tableau.slice(g.tableau.indexOf(m) + 1).filter((x) => g.usable(x)).length;
      return {
        text: `Tes monstres, de gauche à droite : <b>${m.card.name}</b> (${ACTION_NAME[effectAction(m.card.effect) ?? FAMILY_ACTION[m.card.family]]} avec son effet) — l’activer, ou passer ?${rest ? ` Encore ${rest} après lui.` : ''}`,
        buttons: `<button class="primary" data-act="activate" data-id="${m.card.id}">Activer</button>${skip()}${rest ? '<button class="ghost" data-act="skip-all">Passer tous</button>' : ''}`,
      };
    }
    case 'fin':
      return { text: 'Ton tour est fini : la carte la plus à gauche de la rivière est partie au cimetière.', buttons: `<button class="primary" data-act="end">Fin de tour</button>` };
    case 'piocher': {
      const parts = [];
      if (p.left) parts.push(`encore ${p.left} carte(s) : clique la pioche ou le cimetière`);
      if (p.needs.length) parts.push(`${p.needs.length} carte(s) visible(s) qui donne(nt) ${p.needs.map((m) => MAT_LABEL[m]).join(', ')} : clique une carte en surbrillance`);
      return { text: `${where}Pioche : ${parts.join(' ; ')}.`, buttons: skip('Arrêter') };
    }
    case 'regard':
      return {
        text: `⚡ Regarde : garde ${p.keep} carte(s) parmi celles-ci (${selected.size}/${p.keep}). Les autres vont au cimetière.`,
        buttons: `<button class="primary" data-act="keep" ${selected.size === p.keep ? '' : 'disabled'}>Garder</button>`,
      };
    case 'reactive': {
      const slots = p.slots.map((f) => (f ? `un ${famIco(f)} ${FAM_LABEL[f]}` : 'n’importe lequel')).join(', ');
      const canReady = g.tableau.some((x) => g.canReactivate(x.card.id));
      return {
        text: `${where}${canReady ? `Redresse : clique un monstre incliné face visible (${slots})` : ''}${p.orDraw ? `${canReady ? ', <b>ou</b> p' : 'P'}ioche ${p.orDraw} : clique la pioche ou le cimetière` : ''}.`,
        buttons: skip(),
      };
    }
    case 'defausse':
      return {
        text: `Limite de main (${BASE.handLimit}) : clique ${p.count} carte(s) de ta main à défausser (${selected.size}/${p.count}).`,
        buttons: `<button class="primary" data-act="discard" ${selected.size === p.count ? '' : 'disabled'}>Défausser</button>`,
      };
    case 'envoyer': {
      const fear = g.teamFear([...selected]);
      return {
        text: `${where}clique tes monstres prêts qui n’ont pas encore servi (Frayeur <b>${fear}</b>), puis un enfant en surbrillance. Ils seront épuisés.`,
        buttons: skip(),
      };
    }
    case 'creer': {
      const target = building === null ? undefined : g.hand.find((c) => c.id === building);
      if (!target) {
        const n = g.buildOptions().length;
        return {
          text: `${where}${p.bonus ? '⚡ Bonus : ' : ''}Créer${g.discount.length ? ` avec ${g.discount.map((x) => MAT_LABEL[x]).join(', ')} offert(s)` : ''} : ${n ? 'clique un monstre en surbrillance dans ta main.' : 'aucun monstre constructible avec ta main.'}`,
          buttons: skip(),
        };
      }
      const pay = g.payWith(target, [...selected]);
      const swap = pay?.swapped.length ? ` (${pay.swapped.length} morceau(x) payé(s) par 2 cartes)` : '';
      return {
        text: `Créer ${target.name} : clique les cartes de ta main à sacrifier — ${pay ? `le compte est bon${swap}` : 'ça ne paie pas exactement le coût'}.${
          target.famCost ? ` Il faut aussi sacrifier une carte <b>${famIco(target.famCost)} ${FAM_LABEL[target.famCost]}</b>.` : ''
        }`,
        buttons: `<button class="primary" data-act="confirm" ${pay ? '' : 'disabled'}>Créer ${target.name}</button><button class="ghost" data-act="unbuild">Autre monstre</button>${skip()}`,
      };
    }
  }
}

/** La colonne de droite : les joueurs (cliquer pour voir leur plateau), puis le fil des derniers tours. */
function sidebar(g: Game): string {
  const vi = viewed(g);
  const players = g.players
    .map((p, i) => {
      const ready = p.tableau.filter((m) => !m.exhausted).length;
      const turn = i === g.current && !g.over;
      const here = present(i);
      return `<button class="pl ${turn ? 'turn' : ''} ${i === vi ? 'viewed' : ''} ${here ? '' : 'away'}" data-act="view" data-id="${i}">
        <span class="pl-name">${turn ? '▶ ' : ''}${p.name}${i === seat ? ' (toi)' : ''}${net ? `<i class="dot ${here ? 'on' : 'off'}" title="${here ? 'connecté' : 'absent'}"></i>` : ''}</span>
        <span class="pl-stats"><span>Score <b>${g.scoreOf(i)}</b></span><span title="Enfants effrayés par ville">🧒 ${kidsLine(p.children)}</span></span>
        <span class="pl-stats"><span>${p.tableau.length} monstre(s), ${ready} prêt(s)</span><span>${p.hand.length} en main</span></span>
        <span class="pl-fams">${p.tableau.map((m) => `<i class="fam-ico fam-${m.card.family} ${m.exhausted ? 'tired' : ''}">${FAM_SVG[m.card.family]}</i>`).join('')}</span>
        ${here ? '' : '<span class="pl-away">absent — sa place est gardée</span>'}
      </button>`;
    })
    .join('');
  const follow = viewing !== null ? `<button class="ghost small" data-act="follow">Suivre le tour</button>` : '';
  return `<aside class="side">
    <div class="label">Joueurs <small>· clique pour voir son plateau</small></div>
    <div class="pls">${players}</div>${follow}
    <div class="label">Derniers tours</div>
    ${feed(g)}
  </aside>`;
}

/** Le fil des derniers tours (le journal regroupé par tour), le tour en cours d'abord. */
function feed(g: Game): string {
  const turns: { t: number; who: string; lines: string[] }[] = [];
  for (const line of g.log) {
    const m = /^\[T(\d+)\] (.*)$/.exec(line);
    if (!m) continue;
    const t = Number(m[1]);
    // « Nom · message » à plusieurs (seulement si c'est bien le nom d'un joueur).
    const name = g.players.length > 1 ? g.players.find((p) => m[2].startsWith(`${p.name} · `))?.name : undefined;
    const text = name ? m[2].slice(name.length + 3) : m[2];
    let turn = turns[turns.length - 1];
    if (!turn || turn.t !== t) {
      if (turns.length >= 5) break;
      turn = { t, who: '', lines: [] };
      turns.push(turn);
    }
    if (name && !turn.who) turn.who = name;
    turn.lines.unshift(text);
  }
  return `<ol class="feed">${turns
    .map(
      (t) => `<li class="${t.t === g.turn && !g.over ? 'now' : ''}"><b>${t.t === g.turn && !g.over ? 'Ce tour-ci' : `Tour ${t.t}`}${t.who ? ` · ${t.who}` : ''}</b>
        <ul>${t.lines.map((l) => `<li>${l}</li>`).join('')}</ul></li>`,
    )
    .join('')}</ol>`;
}

/** « À vous ! » : quand mon tour commence (à plusieurs). */
function yourTurnDialog(g: Game): string {
  if (g.players.length < 2 || !myTurn() || ackTurn === g.turn) return '';
  return `<div class="overlay" data-act="ack"><div class="dialog yourturn-pop">
    <h2>À vous !</h2>
    <p>C’est ton tour${g.round > 1 ? ` (tour de table ${g.round})` : ''}.</p>
    <button class="primary" data-act="ack">Jouer</button>
  </div></div>`;
}

/** Multijoueur, en arrivant dans une partie lancée sans y avoir de place : prendre celle d'un absent, ou regarder. */
function joinDialog(g: Game): string {
  if (!net || seat !== null || watching || g.over) return '';
  const free = g.players.map((p, i) => ({ p, i })).filter(({ i }) => !present(i));
  return `<div class="overlay"><div class="dialog">
    <h2>Partie en cours</h2>
    ${
      free.length
        ? `<p>Ces joueurs sont absents : tu peux reprendre leur place.</p>
           <div class="row col">${free.map(({ p, i }) => `<button class="primary" data-act="claim" data-id="${i}">Jouer à la place de ${p.name}</button>`).join('')}</div>`
        : '<p>Tous les joueurs sont là.</p>'
    }
    <button data-act="watch">Regarder</button>
  </div></div>`;
}

function endDialog(g: Game): string {
  const order = g.players.map((_, i) => i).sort((a, b) => g.scoreOf(b) - g.scoreOf(a));
  const detail = (i: number) => {
    const p = g.players[i];
    return `<table class="breakdown">${p.children
      .map((k) => `<tr><td>${KIND_ICON[k.kind]} ${k.name}</td><td>Frayeur ${k.fear}${k.phobia ? ` · peur des ${FAM_LABEL[k.phobia]}s` : ''}</td><td><b>${k.points}</b></td></tr>`)
      .join('')}<tr><td>Monstres</td><td>points imprimés (hexagone)</td><td><b>${g.monsterPointsOf(i)}</b></td></tr><tr><td>Collection</td><td>${familyCounts(g.monstersOf(i)).map((n, f) => `${famIco(FAMILIES[f])}${n}`).join(' ')} · ${setsOf(g.monstersOf(i))} série(s)</td><td><b>${g.collectionOf(i)}</b></td></tr>
</table>`;
  };
  return `<div class="overlay"><div class="dialog">
    <h2>Fin de partie</h2>
    <p>Fin : ${g.endReason}, en ${g.round} tour(s) de table.</p>
    ${
      g.players.length === 1
        ? `<p class="big">${g.scoreOf(0)} points</p>${detail(0)}`
        : order.map((i, rank) => `<h3>${rank + 1}. ${g.players[i].name} — ${g.scoreOf(i)} pts</h3>${detail(i)}`).join('')
    }
    <button class="primary" data-act="home">Retour à l’accueil</button>
  </div></div>`;
}

const rules = () => `<ul>
  <li>Tu diriges une agence de monstres cousus main. But : <b>effrayer les enfants pas sages</b>.</li>
  <li>Mise en place : <b>${SETUP.hand} cartes</b> en main, aucun monstre. La <b>rivière</b> (${BASE.river} cartes) est une file d’actions commune : chaque carte donne l’action de sa famille — <b>● Pioche : regarde ${BASE.drawLook}, garde ${BASE.drawKeep}</b>, <b>■ Créer</b> avec le morceau de la carte en moins, <b>▲ Effrayer</b>, <b>✚ Pioche 1 ou redresse 1 monstre</b>. Les actions se font <b>dans cet ordre</b>, une fois par couleur présente ; chaque carte de la même couleur en plus donne <b>+1</b>.</li>
  <li>À ton tour : <b>pose une carte</b> de ta main <b>à droite</b> de la rivière (main vide : tu passes). À la fin de ton tour, tu <b>pioches ${BASE.endDraw} cartes</b>.</li>
  <li>1. <b>La rangée</b> : une action par couleur présente dans la rivière, <b>dans l’ordre ● ■ ▲ ✚</b> (pas l’ordre des cartes) ; +1 par carte de la même couleur en plus. 2. <b>Tes monstres</b>, posés en ligne : de gauche à droite, active chacun (l’action de sa famille avec son effet) ou passe. Chaque monstre ne sert <b>qu’une fois par tour</b> : activé, ou dans une équipe qui effraie. Un <b>passif ∞</b> ne s’active pas : son effet s’ajoute à chaque fois. Un monstre <b>sans effet</b> ne s’active pas, mais il a +1 Frayeur.</li>
  <li><b>Pioche</b> : regarde ${BASE.drawLook} cartes de la pioche, garde-en ${BASE.drawKeep} (l’autre au cimetière). ● Charognard : +1 carte, ou 1 carte visible de la rivière (ou du cimetière) qui donne le morceau en pastille.</li>
  <li><b>Créer</b> (■, et ▲ avant d’effrayer) : un monstre de ta main, payé en sacrifiant d’autres cartes de ta main. <b>2 cartes quelconques</b> valent 1 morceau qui te manque. Un symbole de famille dans le coût : sacrifie aussi une carte de cette famille. <b>Convertisseurs ∞</b> (toutes familles) : à chaque création, chacun fait payer 1 morceau au choix à 1 carte (qui donne son morceau, ou n’importe laquelle), une fois par création.</li>
  <li><b>Effrayer</b> : choisis des monstres prêts ; leur Frayeur doit atteindre celle de l’enfant, avec un monstre de la famille dont il a peur. Ils sont <b>épuisés</b> : face cachée ce tour, inclinés face visible au tour suivant, redressés au début du tour d’après (le ✚ peut redresser un monstre face visible). Une <b>▲ Goule</b> activée lance une autre attaque avec son symbole de famille, mais ne part pas.</li>
  <li><b>■ Golem</b> dans la rangée : le morceau de son coin est offert pour cette création (1 morceau de moins à sacrifier).</li>
  <li><b>Bonus de couleur</b> (cartes en plus de la même couleur) : ● regarde 1 et garde 1 de plus ; ■ le morceau de chaque carte bleue est offert ; ▲ +1 Frayeur ; ✚ 1 de plus (pioche ou redresse).</li>
  <li><b>✚ Repos</b> : pioche ${BASE.restDraw} carte, <b>ou</b> redresse 1 monstre incliné face visible ; un <b>✚ Dormeur</b> en réactive un autre, ou fait piocher.</li>
  <li><b>⚡ Bonus immédiat</b> de certains enfants, quand tu les effraies : tout de suite, avant la suite.</li>
  <li>Fin du tour : la carte <b>la plus à gauche</b> de la rivière va au cimetière (elle revient à ${BASE.river}) ; s’il en manque, on complète par la droite. Trois cartes de la même famille, ou du même morceau : elles partent toutes, 3 nouvelles. Redescends à ${BASE.handLimit} cartes en main, puis <b>Fin de tour</b>.</li>
  <li><b>Collection</b> de monstres créés : dans une famille, le ${COLLECTION.sameFrom}e et les suivants +${COLLECTION.same} ; chaque série ${FAMILIES.map(famIco).join('')} +${COLLECTION.set}.</li>
  <li>Fin : un joueur a <b>${SETUP.monstersToEnd} monstres</b> dans son équipe, ou <b>un enfant de chaque ville</b> (${CHILD_KINDS.map((k) => `${KIND_ICON[k]} ${KIND_NAME[k]}`).join(', ')}), ou plus d’enfants. On finit alors le tour de table.</li>
  <li>Score = enfants + points des monstres créés (hexagone : 1 par morceau, −1 passif, +1 sans effet, +2 famille précise) + collection.</li>
</ul>
<p class="muted">Icônes des morceaux : game-icons.net (CC BY 3.0) — Delapouite, Lorc.</p>`;

/** Ce que fait la phase d'une couleur, avec ces cartes de la rivière (+1 par carte en plus). */
function phaseText(f: Family, cards: Card[]): string {
  const more = cards.length - 1;
  const boost = more ? ` <b class="boost">+${more}</b>` : '';
  switch (f) {
    case 'rond':
      return `Pioche${boost} : regarde ${BASE.drawLook + more}, garde ${BASE.drawKeep + more}`;
    case 'carre':
      return `Créer${boost} : ${cards.map((c) => MAT_LABEL[c.back[0]]).join(', ')} offert${cards.length > 1 ? 's' : ''}`;
    case 'triangle':
      return `Effrayer${more ? ` <b class="boost">+${more} Frayeur</b>` : ''}`;
    case 'croix':
      return `Repos${boost} : pioche ${BASE.restDraw + more}, ou redresse ${1 + more} monstre${more ? 's' : ''}`;
  }
}

/** Encart en bas à droite : les 4 phases et leur effet ; celles de ce tour (ou de la rivière) avec leur renfort, la phase en cours surlignée. */
function phasesBox(g: Game): string {
  const inTurn = g.steps.length > 0;
  const rows = PHASES.map((f, i) => {
    const cards = g.river.filter((c) => c.family === f && (!inTurn || g.steps.some((s) => s.cardIds.includes(c.id))));
    const at = inTurn ? g.steps.findIndex((s) => s.family === f) : -1;
    const state = !cards.length ? 'off' : !inTurn ? 'on' : at < g.step ? 'on done' : at === g.step ? 'on now' : 'on';
    // Effet de base si la couleur est absente ; sinon avec son renfort et le morceau offert.
    const text = cards.length ? phaseText(f, cards) : PHASE_BASE[f];
    return `<li class="${state}"><span class="n">${i + 1}</span>${famIco(f)}<span>${text}</span></li>`;
  });
  const head = inTurn ? 'Phases de ce tour' : 'Phases <small>(rivière actuelle, + la carte que tu poses)</small>';
  return `<aside class="phases-box"><div class="label">${head}</div><ol>${rows.join('')}</ol>
    <p>Ordre fixe ● ■ ▲ ✚ ; grisée = couleur absente. Une couleur en double ou plus : une seule action, +1 par carte en plus.</p></aside>`;
}

const PHASE_BASE: Record<Family, string> = {
  rond: `Pioche : regarde ${BASE.drawLook}, garde ${BASE.drawKeep}`,
  carre: 'Créer : le morceau de la carte bleue est offert',
  triangle: 'Effrayer un enfant',
  croix: `Repos : pioche ${BASE.restDraw}, ou redresse 1 monstre`,
};

function renderGame(g: Game) {
  if (g.turn !== lastTurn) {
    lastTurn = g.turn;
    // Mon tour commence : la vue revient sur moi.
    if (myTurn()) viewing = null;
  }
  const p = myTurn() ? g.pending : null;
  const vi = viewed(g);
  const who = g.players[vi];
  const meP = seat === null ? null : g.players[seat];
  const mineView = vi === seat;
  // ✚ de la rangée : on peut piocher au lieu de réactiver.
  const drawing = p?.type === 'piocher' ? p : p?.type === 'reactive' && p.orDraw ? { left: p.orDraw, needs: [] as Material[] } : null;
  const creating = p?.type === 'creer' ? p : null;
  const options = creating ? new Set(g.buildOptions().map((o) => o.card.id)) : new Set<number>();
  const grave = g.graveyard[g.graveyard.length - 1];
  const step = g.currentStep;

  // ---- enfants
  const kids = g.kidRiver
    .map((k) => {
      const ok = p?.type === 'envoyer' && !g.whyNotSend(k.id, [...selected]);
      return slot(childCard(k, { w: W.kid }), ok ? { act: 'send', id: k.id, ring: 'gold' } : {});
    })
    .join('');

  // ---- pioche, cimetière, rivière (la file d'actions)
  const precise = (c: Card) => !!drawing && c.id !== g.played && drawing.needs.some((m) => c.back.includes(m));
  const deckSlot = g.deck.length
    ? slot(deckBack(g.deck.length, W.river), drawing?.left ? { act: 'draw', data: 'data-from="pioche"', ring: 'gold' } : {})
    : '<div class="empty-slot">vide</div>';
  const graveSlot = grave
    ? slot(monsterCard(grave, { w: W.river }), drawing && (drawing.left || precise(grave)) ? { act: 'draw', data: 'data-from="cimetiere"', ring: 'gold' } : {})
    : '<div class="empty-slot">vide</div>';
  const doneIds = new Set(g.steps.slice(0, g.step).flatMap((s) => s.cardIds));
  // La rangée déjà jouée est grisée, jusqu'à la fin du tour (ensuite, c'est la rivière du joueur suivant).
  const rowDone = g.steps.length > 0 && g.step >= g.steps.length && !['fin', 'defausse', 'jouer'].includes(g.pending?.type ?? '');
  const river = g.river
    .map((c, i) => {
      const card = monsterCard(c, { w: W.river, tired: rowDone || doneIds.has(c.id) });
      const now = !!step?.cardIds.includes(c.id) && g.step < g.steps.length;
      const leaving = i === 0 && g.river.length > BASE.river;
      const tag = now
        ? `<div class="under">▶ ${FAMILY_ACTION_NAME[step!.family]}</div>`
        : c.id === g.played
          ? '<div class="under">posée ce tour</div>'
          : leaving
            ? '<div class="under red">→ cimetière en fin de tour</div>'
            : '';
      if (precise(c)) return slot(card, { act: 'draw', id: c.id, data: 'data-from="riviere"', ring: 'gold', below: tag });
      return slot(card, { ring: now ? 'blue' : '', below: tag });
    })
    .join('');

  // ---- regard : les cartes regardées
  const looked =
    p?.type === 'regard'
      ? `<div class="looked">${p.cards
          .map((c) => slot(monsterCard(c, { w: W.river }), { act: 'select', id: c.id, ring: selected.has(c.id) ? 'blue' : 'gold' }))
          .join('')}</div>`
      : '';

  // ---- les monstres du plateau affiché (les miens, ou ceux d'un autre joueur)
  const live = g.pending;
  const senders = p?.type === 'envoyer' ? new Set(g.senders().map((m) => m.card.id)) : new Set<number>();
  const used = vi === g.current ? new Set(g.usedThisTurn) : new Set<number>();
  const monsterSlot = (m: Monster) => {
    const card = monsterCard(m.card, { w: W.mine, tired: m.exhausted, cls: m.hidden ? 'face-down' : '' });
    const state = `<div class="under">${m.card.effect.passive ? '∞ passif · ' : ''}${
      m.hidden ? 'face cachée : a effrayé ce tour' : m.exhausted ? 'incliné : se redresse au début de ton tour' : used.has(m.card.id) ? 'a servi ce tour' : 'prêt'
    }</div>`;
    const current = vi === g.current && live?.type === 'monstre' && live.id === m.card.id;
    if (!(mineView && myTurn())) {
      if (current) return slot(card, { ring: 'blue', below: '<div class="under">au tour de ce monstre</div>' });
      if (vi === g.current && g.boost?.card.id === m.card.id) return slot(card, { ring: 'blue', below: '<div class="under">activé</div>' });
      return slot(card, { below: state });
    }
    const on = selected.has(m.card.id);
    if (current) return slot(card, { act: 'activate', id: m.card.id, ring: 'gold', below: '<div class="under">activer ?</div>' });
    if (g.boost?.card.id === m.card.id) return slot(card, { ring: 'blue', below: '<div class="under">activé</div>' });
    if (p?.type === 'envoyer' && senders.has(m.card.id))
      return slot(card, { act: 'select', id: m.card.id, ring: on ? 'blue' : 'gold', below: `<div class="under">${on ? '✔ dans l’équipe' : 'ajouter à l’équipe'}</div>` });
    if (p?.type === 'reactive' && g.canReactivate(m.card.id)) return slot(card, { act: 'reactivate', id: m.card.id, ring: 'gold', below: state });
    return slot(card, { below: state });
  };
  const monsters = who.tableau.map(monsterSlot).join('');

  // ---- ma main
  const hand = (meP?.hand ?? [])
    .map((c) => {
      const card = monsterCard(c, { w: W.hand });
      if (!myTurn()) return slot(card);
      if (p?.type === 'jouer') return slot(card, { act: 'pick', id: c.id, ring: selected.has(c.id) ? 'blue' : '' });
      if (p?.type === 'defausse') return slot(card, { act: 'select', id: c.id, ring: selected.has(c.id) ? 'red' : '' });
      if (creating) {
        if (building === null) return slot(card, options.has(c.id) ? { act: 'build', id: c.id, ring: 'gold' } : {});
        if (building === c.id) return slot(card, { ring: 'blue', below: '<div class="under">à créer</div>' });
        const on = selected.has(c.id);
        return slot(card, { act: 'select', id: c.id, ring: on ? 'red' : '', below: on ? '<div class="under red">✂ sacrifiée</div>' : '' });
      }
      return slot(card);
    })
    .join('');

  const captured = who.children
    .map((k) => `<div class="cap kind-${k.kind}"><span class="bar"></span><span><b>${k.name}</b> · ${k.points} pt</span></div>`)
    .join('');

  const b = banner(g);
  const whose = mineView ? 'Mes' : `${who.name} ·`;
  const mode = net ? `salle ${net.code}` : automate ? `contre l’automate (${PERSONA_NAME[automate]})` : 'solo';

  app.innerHTML = `
  <header>
    <h1>Monstres <small>${mode}</small></h1>
    <div class="stats">
      ${g.players.length > 1 ? `<span class="${myTurn() ? 'yourturn' : ''}">${myTurn() ? 'À toi de jouer !' : `Tour de ${g.me.name}`}</span>` : ''}
      <span>Tour de table <b>${g.round}</b></span>
      ${meP ? `<span>Score <b>${g.scoreOf(seat!)}</b></span>` : '<span class="muted">Tu regardes</span>'}
      <details class="drop"><summary>Règles</summary><div class="panel">${rules()}</div></details>
      ${net ? '' : '<button class="ghost" data-act="quit">Abandonner</button>'}
    </div>
  </header>
  ${error ? `<div class="error">${error}</div>` : ''}
  ${status && net ? `<div class="status">${status}</div>` : ''}

  <div class="table">
  <main class="board">
  <section class="row-kids">
    <div class="label">Enfants pas sages <small>· à gauche : la Frayeur à atteindre, puis la famille dont il a peur</small></div>
    <div class="line">${kids}<div class="pile">${g.kids.length} enfants<br>dans la pile</div></div>
  </section>

  <section class="row-draw">
    <div><div class="label">Cimetière</div>${graveSlot}</div>
    <div><div class="label">Pioche</div>${deckSlot}</div>
    <div class="grow"><div class="label">Rivière <small>· une action par couleur, dans l’ordre ● ■ ▲ ✚ (encart en bas à droite) ; on pose à droite</small></div><div class="line">${river}</div></div>
  </section>

  <section class="bar">
    <div class="banner">${b.text}</div>
    ${b.buttons}
  </section>
  ${looked}

  <section class="dock ${mineView ? '' : 'other'}">
    <div class="label">${whose} monstres <small>· en ligne, activés de gauche à droite ; face cachée = a effrayé ce tour ; incliné = se redresse à ton prochain tour</small></div>
    <div class="scroll">${monsters || '<p class="muted">Aucun monstre.</p>'}</div>
    <div class="handrow">
      ${
        meP
          ? `<div class="grow"><div class="label">Ma main <small>· ${meP.hand.length} / ${BASE.handLimit} · chaque carte : une action à poser dans la rivière, un monstre à créer, ou le morceau qu’elle donne si on la sacrifie</small></div>
             <div class="scroll">${hand || '<p class="muted">Vide.</p>'}</div></div>`
          : ''
      }
      ${mineView ? '' : `<div class="other-hand"><div class="label">Main de ${who.name}</div>${who.hand.length ? deckBack(who.hand.length, 90) : '<p class="muted">Vide.</p>'}</div>`}
      <div class="captured"><div class="label">${mineView ? 'Mes enfants effrayés' : `Enfants de ${who.name}`}</div>${captured || '<p class="muted">Aucun pour l’instant.</p>'}</div>
    </div>
  </section>
  </main>
  ${sidebar(g)}
  ${phasesBox(g)}
  </div>

  <div id="zoom" class="zoom"></div>
  ${g.over ? endDialog(g) : joinDialog(g) || yourTurnDialog(g)}`;
  blinkTitle(!!yourTurnDialog(g));
}

/** Onglet caché pendant que mon tour commence : le titre clignote. */
const TITLE = document.title;
let blinkTimer = 0;
function blinkTitle(on: boolean) {
  if (on && document.hidden && !blinkTimer) {
    let flip = false;
    blinkTimer = window.setInterval(() => {
      flip = !flip;
      document.title = flip ? 'À vous ! — Monstres' : TITLE;
    }, 900);
  } else if ((!on || !document.hidden) && blinkTimer) {
    clearInterval(blinkTimer);
    blinkTimer = 0;
    document.title = TITLE;
  }
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) blinkTitle(false);
});

// Survol : la carte en grand, en haut à droite.
app.addEventListener('mouseover', (ev) => {
  const zoom = document.getElementById('zoom');
  if (!zoom) return;
  const el = (ev.target as HTMLElement).closest<HTMLElement>('[data-zoom]');
  if (!el || zoom.contains(el)) {
    if (!el) zoom.classList.remove('on');
    return;
  }
  const clone = el.cloneNode(true) as HTMLElement;
  clone.style.setProperty('--w', `${el.dataset.zoom === 'c' ? W.zoomKid : W.zoomMonster}px`);
  clone.classList.remove('tired');
  zoom.replaceChildren(clone);
  zoom.classList.add('on');
});
app.addEventListener('mouseleave', () => document.getElementById('zoom')?.classList.remove('on'));

// ------------------------------------------------------------------ accueil

function renderHome() {
  const params = new URLSearchParams(location.search);
  const code = params.get('salle') ?? '';
  const inLobby = net && !game;
  app.innerHTML = `
  <div class="home">
    <h1>Monstres</h1>
    <p class="muted">Prototype · engine-building où tes monstres sont tes ouvriers.</p>
    ${error ? `<div class="error">${error}</div>` : ''}
    ${
      inLobby
        ? `<section class="zone">
            <h2>Salle ${net!.code}</h2>
            <p>Lien à partager : <code>${location.origin}${location.pathname}?salle=${net!.code}</code></p>
            <ul class="lobby">${lobby.map((p, i) => `<li>${i === 0 ? '👑 ' : ''}${p.name}${p.id === net!.selfId ? ' (toi)' : ''}</li>`).join('') || '<li class="muted">…</li>'}</ul>
            <p class="muted">${status}</p>
            ${
              net!.isHost
                ? `<button class="primary" data-act="start" ${lobby.length >= 2 ? '' : 'disabled'}>Lancer la partie (${lobby.length} joueurs)</button>`
                : '<p>En attente du lancement par l’hôte…</p>'
            }
            <button data-act="home">Quitter</button>
          </section>`
        : `<section class="zone">
            <label>Ton nom <input id="name" value="${playerName}" placeholder="Pseudo" maxlength="16" /></label>
            <div class="row">
              <button class="primary" data-act="solo">Partie solo</button>
              <button data-act="host">Créer une salle</button>
            </div>
            <div class="row">
              <select id="persona" aria-label="Style de l’automate">
                <option value="">Automate au hasard</option>
                ${PERSONAS.map((p) => `<option value="${p}">${PERSONA_NAME[p]}</option>`).join('')}
              </select>
              <button data-act="automate">1 contre 1 : contre l’automate</button>
            </div>
            <div class="row">
              <input id="code" value="${code}" placeholder="CODE" maxlength="5" style="text-transform:uppercase" />
              <button data-act="join">Rejoindre</button>
            </div>
            <p class="muted">Multijoueur en pair-à-pair (WebRTC) : pas de serveur, les navigateurs se connectent directement.
              Sur certains réseaux d’entreprise, la connexion peut échouer.</p>
          </section>`
    }
  </div>`;
}

function render() {
  if (game) renderGame(game);
  else renderHome();
  scheduleAutomate();
}

/** Si c'est au tour de l'automate, il joue un tour complet après un court délai. */
function scheduleAutomate() {
  if (!automate || !game || game.over || game.current === seat || automateTimer) return;
  automateTimer = window.setTimeout(() => {
    automateTimer = 0;
    if (!automate || !game || game.over || game.current === seat) return;
    try {
      botTurn(game, automate);
    } catch (e) {
      error = `L’automate s’est trompé : ${(e as Error).message}`;
    }
    render();
  }, AUTOMATE_DELAY);
}

// ------------------------------------------------------------------ réseau

function readName(): string | null {
  const input = document.getElementById('name') as HTMLInputElement | null;
  const name = (input?.value ?? playerName).trim();
  if (!name) {
    error = 'Choisis un nom.';
    return null;
  }
  playerName = name;
  localStorage.setItem('monstres.name', name);
  return name;
}

function openRoom(code: string, isHost: boolean) {
  const name = readName();
  if (!name) return;
  net?.leave();
  lobby = [];
  status = 'Connexion…';
  net = new Net(code, name, isHost, {
    onLobby(players) {
      lobby = players;
      render();
    },
    onStart(seed, players, log, mine) {
      game = new Game(
        seed,
        players.map((p) => p.name),
      );
      // Ma place (je reviens), ou aucune : on me proposera celle d'un absent, ou de regarder.
      seat = mine;
      watching = false;
      viewing = null;
      for (const cmd of log) apply(game, cmd);
      // Je reviens en plein tour : pas de « À vous ! » pour un tour déjà commencé.
      lastTurn = game.turn;
      if (log.length) ackTurn = game.turn;
      selected = new Set();
      render();
    },
    onSeats(players) {
      // Quelqu'un a repris ma place (un autre onglet) : je regarde.
      if (seat !== null && players[seat] && players[seat].client !== net!.client) seat = null;
      render();
    },
    onCommand(_n, cmd) {
      if (!game) return;
      try {
        apply(game, cmd);
      } catch (e) {
        error = `Désynchronisation : ${(e as Error).message}`;
      }
      render();
    },
    onStatus(text) {
      status = text;
      render();
    },
  });
  history.replaceState(null, '', `?salle=${code}`);
}

function goHome() {
  clearTimeout(automateTimer);
  automateTimer = 0;
  automate = null;
  seat = 0;
  watching = false;
  viewing = null;
  net?.leave();
  net = null;
  game = null;
  lobby = [];
  status = '';
  history.replaceState(null, '', location.pathname);
}

/** Joue une commande chez soi, puis la diffuse aux autres. */
function dispatch(cmd: Command) {
  if (!game) return;
  apply(game, cmd);
  net?.command(cmd);
}

// ------------------------------------------------------------------ clics

app.addEventListener('click', (ev) => {
  const el = (ev.target as HTMLElement).closest<HTMLElement>('[data-act]');
  if (!el) return;
  const id = el.dataset.id === undefined ? undefined : Number(el.dataset.id);
  error = '';
  try {
    switch (el.dataset.act) {
      case 'solo':
        if (!readName()) break;
        game = new Game(newSeed(), [playerName]);
        seat = 0;
        break;
      case 'automate': {
        if (!readName()) break;
        const chosen = (document.getElementById('persona') as HTMLSelectElement).value as Persona | '';
        automate = chosen || PERSONAS[Math.floor(Math.random() * PERSONAS.length)];
        game = new Game(newSeed(), [playerName, 'Automate']);
        seat = 0;
        break;
      }
      case 'host':
        openRoom(newRoomCode(), true);
        break;
      case 'join': {
        const code = (document.getElementById('code') as HTMLInputElement).value.trim().toUpperCase();
        if (code.length !== 5) error = 'Le code fait 5 lettres.';
        else openRoom(code, false);
        break;
      }
      case 'start':
        net?.start();
        break;
      case 'home':
        goHome();
        break;
      case 'quit':
        if (confirm('Abandonner la partie et revenir à l’accueil ?')) goHome();
        break;
      case 'view':
        viewing = id === viewing ? null : id!;
        break;
      case 'follow':
        viewing = null;
        break;
      case 'ack':
        ackTurn = game!.turn;
        break;
      case 'claim':
        net!.claim(id!);
        seat = id!;
        viewing = null;
        ackTurn = game!.turn;
        break;
      case 'watch':
        watching = true;
        break;
      case 'pick':
        selected = selected.has(id!) ? new Set() : new Set([id!]);
        break;
      case 'unpick':
        selected = new Set();
        break;
      case 'place':
        dispatch({ t: 'play', id: [...selected][0] });
        selected = new Set();
        break;
      case 'pass':
        dispatch({ t: 'pass' });
        selected = new Set();
        break;
      case 'activate':
        dispatch({ t: 'activate', id: id! });
        selected = new Set();
        break;
      case 'unbuild':
        building = null;
        selected = new Set();
        break;
      case 'select':
        if (selected.has(id!)) selected.delete(id!);
        else selected.add(id!);
        break;
      case 'draw':
        dispatch({ t: 'draw', from: el.dataset.from as 'pioche' | 'riviere' | 'cimetiere', id });
        break;
      case 'send':
        dispatch({ t: 'send', child: id!, ids: [...selected] });
        selected = new Set();
        break;
      case 'keep':
        dispatch({ t: 'keep', ids: [...selected] });
        selected = new Set();
        break;
      case 'reactivate':
        dispatch({ t: 'reactivate', id: id! });
        break;
      case 'discard':
        dispatch({ t: 'discard', ids: [...selected] });
        selected = new Set();
        break;
      case 'build': {
        building = id!;
        // Proposition par défaut : le paiement le plus simple ; le joueur peut la changer.
        const opt = game!.buildOptions().find((o) => o.card.id === id);
        selected = new Set(opt?.payment.used.map((c) => c.id) ?? []);
        break;
      }
      case 'confirm':
        dispatch({ t: 'build', id: building!, pay: [...selected] });
        building = null;
        selected = new Set();
        break;
      case 'skip':
        building = null;
        selected = new Set();
        dispatch({ t: 'skip' });
        break;
      case 'skip-all':
        dispatch({ t: 'skip', all: true });
        break;
      case 'end':
        dispatch({ t: 'end' });
        selected = new Set();
        break;
    }
  } catch (e) {
    error = (e as Error).message;
  }
  render();
});

render();
