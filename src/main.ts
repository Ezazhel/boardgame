import './style.css';
import { apply, type Command } from './engine/commands.ts';
import { BASE, FOLLOW, Game, SETUP, type Pile } from './engine/game.ts';
import { progress } from './engine/quartiers.ts';
import { ACTION_FAMILY, ACTIONS, MATERIALS, type ActionId, type Card } from './engine/types.ts';
import { Net, newRoomCode, type Seat } from './net.ts';
import {
  ACTION_NAME,
  FAM_ICON,
  FAM_NAME,
  MAT_ICON,
  MAT_NAME,
  backText,
  conditionText,
  effectText,
  scoreBadge,
  scoreText,
} from './ui/text.ts';

const app = document.getElementById('app')!;
const newSeed = () => Math.floor(Math.random() * 1_000_000);

// ------------------------------------------------------------------ état de l'écran

let game: Game | null = null;
/** Ma place à la table. */
let seat = 0;
let net: Net | null = null;
let lobby: Seat[] = [];
let status = '';
let selected = new Set<number>();
/** Pioche choisie pour Ramasser (gauche 0, droite 1). */
let pile: Pile = 0;
let error = '';
let playerName = localStorage.getItem('monstres.name') ?? '';

const myTurn = () => !!game && !game.over && game.current === seat;

// ------------------------------------------------------------------ cartes

function front(card: Card, opts: { exhausted?: boolean; extra?: string; cls?: string; now?: number } = {}): string {
  return `
  <div class="card front fam-${card.family} ${opts.exhausted ? 'exhausted' : ''} ${opts.cls ?? ''}" data-id="${card.id}">
    <div class="head">
      <span class="fam" title="${FAM_NAME[card.family]}">${FAM_ICON[card.family]}</span>
      <span class="name">${card.name}</span>
      <span class="pts" title="${scoreText(card.score)}">${scoreBadge(card.score)}</span>
    </div>
    <div class="scoreline">${scoreText(card.score)}${opts.now === undefined || card.score.kind === 'fixed' ? '' : ` · <b>${opts.now} pt</b>`}</div>
    <div class="cost">${card.cost.map((m) => `<span title="${MAT_NAME[m]}">${MAT_ICON[m]}</span>`).join('')}</div>
    ${
      card.passive
        ? `<div class="power ${opts.exhausted ? 'off' : ''}"><b>Passif</b> ${effectText(card.passive)}</div>`
        : '<div class="power none">Pas de passif · jamais épuisé</div>'
    }
    <div class="power active"><b>Actif ${FAM_ICON[card.family]}</b> ${effectText(card.active)}</div>
    <div class="backhint">dos : ${backText(card.back)}</div>
    ${opts.extra ?? ''}
  </div>`;
}

function back(card: Card, cls = '', hidden = false): string {
  return `<div class="card back ${cls} ${card.back.length > 1 ? 'dual' : ''}" data-id="${card.id}" ${hidden ? '' : `title="${card.name}"`}>
    <span class="mat">${backText(card.back)}</span>
  </div>`;
}

// ------------------------------------------------------------------ zones (partie)

function actionValue(g: Game, a: ActionId, monsterId?: number): string {
  if (a === 'ramasser') {
    const s = g.ramasserStats(monsterId);
    return `pioche ${s.draw}, garde ${s.keep}`;
  }
  if (a === 'fouiller') {
    const s = g.fouillerStats(monsterId);
    return `regarde ${s.look}, prend ${s.take}`;
  }
  if (a === 'creer') return 'main ou rivière';
  const s = g.reposStats(monsterId);
  return `1 idée de la rivière${s.draw ? `, +${s.draw} ressource${s.draw > 1 ? 's' : ''}` : ''}${s.trophies ? `, +${s.trophies} 🏆` : ''}`;
}

function actionsZone(g: Game): string {
  const mine = g.players[seat];
  return ACTIONS.map((a) => {
    const fam = ACTION_FAMILY[a];
    const ok = myTurn() && g.canPlay(a);
    return `<button class="action fam-${fam} ${mine.available[a] ? '' : 'used'}" data-act="action" data-action="${a}"
      ${ok ? '' : 'disabled'} title="${myTurn() ? (g.whyNot(a) ?? '') : 'Ce n’est pas ton tour.'}">
      <span class="fam">${FAM_ICON[fam]}</span>
      <span class="aname">${ACTION_NAME[a]}</span>
      <span class="aval">${!mine.available[a] ? 'utilisée' : myTurn() ? actionValue(g, a) : ''}</span>
    </button>`;
  }).join('');
}

function pendingZone(g: Game): string {
  const p = g.pending;
  if (!p) return '';
  if (!myTurn()) return `<section class="pending"><h3>${g.me.name} réfléchit…</h3></section>`;
  if (p.type === 'ramasser') {
    return `<section class="pending">
      <h3>Ramasser : garde ${p.keep} carte(s) comme ressources <small>(les autres vont au cimetière)</small></h3>
      <div class="row">${p.drawn
        .map(
          (c) => `<div class="pick ${selected.has(c.id) ? 'sel' : ''}" data-act="select" data-id="${c.id}">
            ${back(c)}<div class="pickname">${FAM_ICON[c.family]} ${c.name}</div></div>`,
        )
        .join('')}</div>
      <button class="primary" data-act="keep" ${selected.size === p.keep ? '' : 'disabled'}>Garder (${selected.size}/${p.keep})</button>
    </section>`;
  }
  if (p.type === 'fouiller') {
    return `<section class="pending">
      <h3>Fouiller : prends jusqu’à ${p.take} idée(s) de monstre</h3>
      <div class="row">${p.looked
        .map((c) => `<div class="pick ${selected.has(c.id) ? 'sel' : ''}" data-act="select" data-id="${c.id}">${front(c)}</div>`)
        .join('')}</div>
      <button class="primary" data-act="take" ${selected.size <= p.take ? '' : 'disabled'}>Prendre (${selected.size}/${p.take})</button>
    </section>`;
  }
  if (p.type === 'repos') {
    return `<section class="pending">
      <h3>Repos : prends une idée de monstre dans la rivière <small>(bouton « Prendre » sur la carte)</small></h3>
    </section>`;
  }
  if (p.type === 'defausse') {
    const mine = [...g.hand, ...g.resources];
    return `<section class="pending">
      <h3>Limite de main : défausse ${p.count} carte(s) <small>(ressources ou idées, ${BASE.handLimit} cartes maximum)</small></h3>
      <div class="row">${mine
        .map(
          (c) => `<div class="pick ${selected.has(c.id) ? 'sel' : ''}" data-act="select" data-id="${c.id}">
            ${g.hand.includes(c) ? front(c, { cls: 'mini' }) : back(c)}<div class="pickname">${g.hand.includes(c) ? 'idée' : 'ressource'}</div></div>`,
        )
        .join('')}</div>
      <button class="primary" data-act="discard" ${selected.size === p.count ? '' : 'disabled'}>Défausser (${selected.size}/${p.count})</button>
    </section>`;
  }
  if (p.type === 'suivre') {
    const n = g.followOptions().length;
    return `<section class="pending">
      <h3>Bonus Créer offert par ${g.players[p.active].name} : crée un monstre de ta main coûtant ${FOLLOW.creerMaxCost} ou moins</h3>
      <p>${n} monstre(s) possible(s) : bouton « Créer » sur la carte.</p>
      <button data-act="follow">Passer</button>
    </section>`;
  }
  const by = p.monsterId === undefined ? '' : ` par ${g.monster(p.monsterId)!.card.name}`;
  const n = g.buildOptions(p.monsterId).length;
  return `<section class="pending">
    <h3>Créer${by} : clique sur un monstre en surbrillance (main ou rivière)</h3>
    <p>${n ? `${n} monstre(s) constructible(s).` : 'Aucun monstre constructible avec tes ressources.'}</p>
    <button data-act="cancel">Annuler</button>
  </section>`;
}

function buildButton(g: Game, card: Card): { cls: string; extra: string } {
  const p = g.pending;
  if ((p?.type !== 'creer' && p?.type !== 'suivre') || !myTurn()) return { cls: '', extra: '' };
  const opt = (p.type === 'suivre' ? g.followOptions() : g.buildOptions(p.monsterId)).find((o) => o.card.id === card.id);
  if (!opt) return { cls: 'dim', extra: '' };
  const pay = opt.payment.used.map((c) => backText(c.back)).join(' + ') || 'rien';
  const ign = opt.payment.ignored.length ? ` · ignore ${opt.payment.ignored.map((m) => MAT_ICON[m]).join('')}` : '';
  return {
    cls: 'buildable',
    extra: `<button class="primary small" data-act="build" data-id="${card.id}">Créer</button>
      <div class="paywith">paie : ${pay}${ign}</div>`,
  };
}

function tableauZone(g: Game): string {
  const mine = g.players[seat];
  if (!mine.tableau.length) return '<p class="empty">Aucun monstre pour l’instant.</p>';
  return mine.tableau
    .map((m) => {
      const action = g.actionOf(m);
      const now = g.pointsOf(m.card, seat);
      const placed = g.quartiers.find((q) => q.capturedBy?.player === seat && q.capturedBy.monster === m.card.id);
      if (placed)
        return front(m.card, { cls: 'placed', extra: `<div class="guard">🏴 Garde ${placed.quartier.name}</div>`, now });
      if (!myTurn()) return front(m.card, { exhausted: m.exhausted, now });
      const ok = g.canPlay(action, m.card.id);
      const captures = g.quartiers
        .map((_, i) => (g.whyNotCapture(i, m.card.id) === null ? i : -1))
        .filter((i) => i >= 0)
        .map(
          (i) =>
            `<button class="small capture" data-act="capture" data-q="${i}" data-monster="${m.card.id}">🏴 Capturer ${g.quartiers[i].quartier.name} (+${g.quartiers[i].quartier.points})</button>`,
        )
        .join('');
      const extra = `<button class="small" data-act="action" data-action="${action}" data-monster="${m.card.id}"
        ${ok ? '' : 'disabled'} title="${g.whyNot(action, m.card.id) ?? ''}">
        ▶ ${ACTION_NAME[action]}${ok ? ` (${actionValue(g, action, m.card.id)})` : ''}</button>${captures}`;
      return front(m.card, { exhausted: m.exhausted, extra, now });
    })
    .join('');
}

function quartiersZone(g: Game): string {
  const myCards = g.players[seat].tableau.map((m) => m.card);
  return g.quartiers
    .map((slot) => {
      const [have, need] = progress(slot.quartier.condition, myCards);
      const by = slot.capturedBy;
      const who = by ? g.players[by.player] : undefined;
      const monster = by ? who!.tableau.find((m) => m.card.id === by.monster) : undefined;
      return `<div class="quartier ${by ? 'taken' : have >= need ? 'ready' : ''}">
        <div class="qhead"><span class="qname">${slot.quartier.name}</span><span class="qpts">+${slot.quartier.points}</span></div>
        <div class="qcond">${conditionText(slot.quartier.condition)}</div>
        <div class="qprog">${by ? `🏴 ${monster?.card.name ?? ''}${g.players.length > 1 ? ` (${who!.name})` : ''}` : `toi : ${Math.min(have, need)} / ${need}`}</div>
      </div>`;
    })
    .join('');
}

function resourcesZone(g: Game): string {
  const res = g.players[seat].resources;
  const count = Object.fromEntries(MATERIALS.map((m) => [m, 0]));
  for (const r of res) if (r.back.length === 1) count[r.back[0]]++;
  const duals = res.filter((r) => r.back.length > 1).length;
  const summary = MATERIALS.map((m) => `${MAT_ICON[m]} ${count[m]}`).join('  ') + (duals ? `  · doubles ${duals}` : '');
  return `<div class="ressum">${summary}</div><div class="row small-cards">${res.map((c) => back(c)).join('')}</div>`;
}

function playersZone(g: Game): string {
  if (g.players.length === 1) return '';
  return `<section class="zone"><h2>Joueurs <small>tour ${g.round}</small></h2><div class="row players">${g.players
    .map((p, i) => {
      const ready = p.tableau.filter((m) => !m.exhausted && !m.quartier).length;
      return `<div class="player ${i === g.current && !g.over ? 'turn' : ''} ${i === seat ? 'me' : ''}">
        <div class="pname">${i === g.current && !g.over ? '▶ ' : ''}${p.name}${i === seat ? ' (toi)' : ''}</div>
        <div>Score <b>${g.scoreOf(i)}</b> · 🏆 ${p.trophies}</div>
        <div>${p.tableau.length} monstre(s) dont ${ready} prêt(s)</div>
        <div>${p.resources.length} ressource(s) · ${p.hand.length} idée(s)</div>
        <div class="muted">${p.tableau.map((m) => FAM_ICON[m.card.family]).join(' ')}</div>
      </div>`;
    })
    .join('')}</div></section>`;
}

function endDialog(g: Game): string {
  const order = g.players.map((_, i) => i).sort((a, b) => g.scoreOf(b) - g.scoreOf(a));
  const detail = (i: number) => {
    const p = g.players[i];
    return `<table class="breakdown">${p.tableau
      .map((m) => `<tr><td>${FAM_ICON[m.card.family]} ${m.card.name}</td><td>${scoreText(m.card.score)}</td><td><b>${g.pointsOf(m.card, i)}</b></td></tr>`)
      .join('')}${g.quartiers
      .filter((q) => q.capturedBy?.player === i)
      .map((q) => `<tr><td>🏴 ${q.quartier.name}</td><td>quartier capturé</td><td><b>${q.quartier.points}</b></td></tr>`)
      .join('')}<tr><td>🏆 Trophées</td><td></td><td><b>${p.trophies}</b></td></tr></table>`;
  };
  return `<div class="overlay"><div class="dialog">
    <h2>Fin de partie</h2>
    <p>Fin : ${g.endReason}, en ${g.round} tour(s) de table.</p>
    ${
      g.players.length === 1
        ? `<p class="big">${g.scoreOf(0)} points</p>${detail(0)}`
        : order.map((i, rank) => `<h3>${rank + 1}. ${g.players[i].name} — ${g.scoreOf(i)} pts</h3>${i === seat ? detail(i) : ''}`).join('')
    }
    <button class="primary" data-act="home">Retour à l’accueil</button>
  </div></div>`;
}

function renderGame(g: Game) {
  const grave = g.graveyard[g.graveyard.length - 1];
  const mine = g.players[seat];
  const card = (c: Card) => {
    if (g.pending?.type === 'repos' && myTurn())
      return front(c, { cls: 'buildable', extra: `<button class="primary small" data-act="idea" data-id="${c.id}">Prendre</button>` });
    const b = buildButton(g, c);
    return front(c, { cls: b.cls, extra: b.extra });
  };
  const pileZone = (p: Pile) => {
    const cards = g.piles[p];
    const top = cards[cards.length - 1];
    return `<section class="zone pilezone ${pile === p ? 'chosen' : ''}">
      <h2>Pioche ${p === 0 ? 'gauche' : 'droite'} <small>${cards.length} · remplit les cases ${p === 0 ? '1-3' : '4-6'}</small></h2>
      ${top ? back(top, 'deck', true) : '<div class="card empty-slot">vide</div>'}
      <button class="small" data-act="pile" data-pile="${p}" ${pile === p ? 'disabled' : ''}>${pile === p ? '✔ Ramasser ici' : 'Ramasser ici'}</button>
    </section>`;
  };
  const hand = mine.hand.map((c) => {
    const b = buildButton(g, c);
    return front(c, { cls: b.cls, extra: b.extra });
  });
  const turnInfo = g.players.length > 1 ? `<span class="${myTurn() ? 'yourturn' : ''}">${myTurn() ? 'À toi de jouer !' : `Tour de ${g.me.name}`}</span>` : '';

  app.innerHTML = `
  <header>
    <h1>Monstres <small>${net ? `salle ${net.code}` : 'solo'}</small></h1>
    <div class="stats">
      ${turnInfo}
      <span>Tour <b>${g.round}</b></span>
      <span>Score <b>${g.scoreOf(seat)}</b></span>
      <span title="Tes trophées / restant dans la réserve">🏆 ${mine.trophies} · réserve <b>${g.trophyPool}</b></span>
      <button data-act="home">Accueil</button>
    </div>
  </header>

  ${error ? `<div class="error">${error}</div>` : ''}
  ${status && net ? `<div class="status">${status}</div>` : ''}

  ${playersZone(g)}

  <div class="board">
    ${pileZone(0)}
    ${pileZone(1)}
    <section class="zone">
      <h2>Cimetière <small>${g.graveyard.length} carte(s)</small></h2>
      ${grave ? front(grave, { cls: 'mini' }) : '<div class="card empty-slot">vide</div>'}
    </section>
  </div>

  <section class="zone">
    <h2>Rivière <small>cases 1-3 ← pioche gauche · cases 4-6 ← pioche droite</small></h2>
    <div class="row">${g.rivers[0].map(card).join('')}<div class="river-split"></div>${g.rivers[1].map(card).join('')}</div>
  </section>

  <section class="zone">
    <h2>Quartiers <small>envoie un monstre prêt capturer un quartier dont tu remplis la condition · la partie s’arrête quand tous sont pris</small></h2>
    <div class="row">${quartiersZone(g)}</div>
  </section>

  <section class="zone">
    <h2>Actions <small>une carte par tour : une carte action ou un monstre prêt (▶) · le repos récupère tout</small></h2>
    <div class="row actions">${actionsZone(g)}</div>
  </section>

  ${pendingZone(g)}

  <section class="zone">
    <h2>Mes monstres <small>${mine.tableau.length} · chacun est un ouvrier : le jouer l’épuise et coupe son passif jusqu’au repos</small></h2>
    <div class="row">${tableauZone(g)}</div>
  </section>

  <div class="board">
    <section class="zone grow">
      <h2>Main <small>idées de monstres · ${mine.hand.length + mine.resources.length}/${BASE.handLimit} cartes avec les ressources (limite au repos)</small></h2>
      <div class="row">${hand.join('') || '<p class="empty">Vide — fouille le cimetière !</p>'}</div>
    </section>
    <section class="zone grow">
      <h2>Ressources <small>morceaux de monstres (dos des cartes)</small></h2>
      ${resourcesZone(g)}
    </section>
  </div>

  <details class="zone rules">
    <summary>Règles du prototype</summary>
    <ul>
      <li>À ton tour, joue <b>une</b> carte : une de tes 4 cartes action, <b>ou un de tes monstres prêts</b>, qui fait l’action de sa famille (● Ramasser, ▲ Fouiller, ■ Créer, ✚ Repos) avec son <b>actif</b> en plus.</li>
      <li>Un monstre joué est <b>épuisé</b> jusqu’au repos : il perd aussi son <b>passif</b>, qui sert toujours une <i>autre</i> action. Le jouer ou garder son passif ?</li>
      <li>Les ✚ Dormeurs n’ont pas de passif, un actif plus fort, et ne s’épuisent jamais.</li>
      <li><b>Ramasser</b> : dans la pioche de ton choix (gauche ou droite : tu vois le dos du dessus), pioche ${BASE.ramasserDraw}, garde ${BASE.ramasserKeep} comme ressources, le reste au cimetière. <b>Fouiller</b> : regarde ${BASE.fouillerLook} cartes du cimetière (complété par la pioche s’il en manque), prends-en ${BASE.fouillerTake} en main.</li>
      <li><b>Créer</b> : un monstre de ta main ou de la rivière, payé avec tes ressources (elles vont au cimetière).</li>
      <li><b>Se reposer</b> : récupère tout, prends <b>1 idée de monstre dans la rivière</b> (pas de ressource). Puis tu redescends à <b>${BASE.handLimit} cartes</b> (ressources + idées).</li>
      <li><b>Capturer</b> (un tour) : envoie un monstre prêt sur un quartier dont tu remplis la condition. Il ne travaillera plus, mais compte toujours.</li>
      <li><b>Bonus pour les autres</b> (à plusieurs) : quand tu joues une <b>carte action de base</b>, les autres en profitent — Ramasser : +1 ressource · Fouiller : +1 idée du cimetière · Créer : ils peuvent créer un monstre de leur main coûtant ${FOLLOW.creerMaxCost} ou moins · Se reposer : +1 idée de la pioche. Jouer un <b>monstre</b> ne leur donne rien.</li>
      <li>Fin quand : un joueur a <b>${SETUP.monstersToEnd} monstres</b>, <b>ou</b> tous les quartiers sont capturés, <b>ou</b> la réserve de 🏆 (${SETUP.trophiesPerPlayer} par joueur) est vide. Quand les pioches sont vides, le cimetière est remélangé. En multi, on finit le tour de table.</li>
      <li>Score = points des monstres + 🏆 + quartiers capturés.</li>
    </ul>
  </details>

  <section class="zone log"><h2>Journal</h2>${g.log
    .slice(0, 14)
    .map((l) => `<div>${l}</div>`)
    .join('')}</section>

  ${g.over ? endDialog(g) : ''}`;
}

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
    onStart(seed, players, log) {
      game = new Game(
        seed,
        players.map((p) => p.name),
      );
      seat = Math.max(
        0,
        players.findIndex((p) => p.id === net!.selfId),
      );
      for (const cmd of log) apply(game, cmd);
      selected = new Set();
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
      case 'action': {
        const monster = el.dataset.monster === undefined ? undefined : Number(el.dataset.monster);
        const action = el.dataset.action as ActionId;
        dispatch({ t: 'play', action, monster, ...(action === 'ramasser' ? { pile } : {}) });
        selected = new Set();
        break;
      }
      case 'pile':
        pile = Number(el.dataset.pile) as Pile;
        break;
      case 'select':
        if (selected.has(id!)) selected.delete(id!);
        else selected.add(id!);
        break;
      case 'follow':
        dispatch({ t: 'follow', id: null });
        break;
      case 'idea':
        dispatch({ t: 'idea', id: id! });
        break;
      case 'discard':
        dispatch({ t: 'discard', ids: [...selected] });
        selected = new Set();
        break;
      case 'keep':
        dispatch({ t: 'keep', ids: [...selected] });
        selected = new Set();
        break;
      case 'take':
        dispatch({ t: 'take', ids: [...selected] });
        selected = new Set();
        break;
      case 'build':
        dispatch(game?.pending?.type === 'suivre' ? { t: 'follow', id: id! } : { t: 'build', id: id! });
        selected = new Set();
        break;
      case 'capture':
        dispatch({ t: 'capture', quartier: Number(el.dataset.q), monster: Number(el.dataset.monster) });
        break;
      case 'cancel':
        dispatch({ t: 'cancel' });
        break;
    }
  } catch (e) {
    error = (e as Error).message;
  }
  render();
});

render();
