import './style.css';
import { apply, type Command } from './engine/commands.ts';
import { BASE, Game, SETUP, gridLinks } from './engine/game.ts';
import { ACTION_FAMILY, ACTIONS, GRID, MATERIALS, type ActionId, type Card, type Monster } from './engine/types.ts';
import { Net, newRoomCode, type Seat } from './net.ts';
import {
  ACTION_NAME,
  FAM_ICON,
  FAM_NAME,
  MAT_ICON,
  MAT_NAME,
  backText,
  effectText,
  conditionBadge,
  conditionText,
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
/** Monstre choisi pendant Créer, en attente d'une case de la grille. */
let building: number | null = null;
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
    </div>
    <div class="edges">
      <span class="edge left" title="Bord gauche : ${card.points} pt par occurrence de la condition de ton voisin de gauche">◀ ${card.points} pt</span>
      <span class="edge right" title="Bord droit : ton voisin de droite marque ses points ${conditionText(card.condition)}">${conditionBadge(card.condition)} ▶</span>
    </div>
    ${opts.now === undefined ? '' : `<div class="scoreline">marque <b>${opts.now} pt</b></div>`}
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
  return ACTIONS.map((a) => {
    const fam = ACTION_FAMILY[a];
    const ok = myTurn() && g.canPlay(a);
    return `<button class="action fam-${fam}" data-act="action" data-action="${a}"
      ${ok ? '' : 'disabled'} title="${myTurn() ? (g.whyNot(a) ?? '') : 'Ce n’est pas ton tour.'}">
      <span class="fam">${FAM_ICON[fam]}</span>
      <span class="aname">${ACTION_NAME[a]}</span>
      <span class="aval">${myTurn() ? actionValue(g, a) : ''}</span>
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
  const by = p.monsterId === undefined ? '' : ` par ${g.monster(p.monsterId)!.card.name}`;
  const n = g.buildOptions(p.monsterId).length;
  return `<section class="pending">
    <h3>Créer${by} : choisis un monstre en surbrillance (main ou rivière), puis sa case dans ta grille</h3>
    <p>${n ? `${n} monstre(s) constructible(s).` : 'Aucun monstre constructible avec tes ressources.'}</p>
    <button data-act="cancel">Annuler</button>
  </section>`;
}

function buildButton(g: Game, card: Card): { cls: string; extra: string } {
  const p = g.pending;
  if (p?.type !== 'creer' || !myTurn()) return { cls: '', extra: '' };
  const opt = g.buildOptions(p.monsterId).find((o) => o.card.id === card.id);
  if (!opt) return { cls: 'dim', extra: '' };
  const pay = opt.payment.used.map((c) => backText(c.back)).join(' + ') || 'rien';
  const ign = opt.payment.ignored.length ? ` · ignore ${opt.payment.ignored.map((m) => MAT_ICON[m]).join('')}` : '';
  return {
    cls: building === card.id ? 'buildable chosen' : 'buildable',
    extra: `<button class="primary small" data-act="build" data-id="${card.id}">${building === card.id ? '✔ Choisis une case ↓' : 'Créer'}</button>
      <div class="paywith">paie : ${pay}${ign}</div>`,
  };
}

function monsterCell(g: Game, m: Monster, owner: number): string {
  const now = g.pointsOf(m.card, owner);
  if (owner !== seat || !myTurn()) return front(m.card, { exhausted: m.exhausted, now });
  const action = g.actionOf(m);
  const ok = g.canPlay(action, m.card.id);
  const extra = `<button class="small" data-act="action" data-action="${action}" data-monster="${m.card.id}"
    ${ok ? '' : 'disabled'} title="${g.whyNot(action, m.card.id) ?? ''}">
    ▶ ${ACTION_NAME[action]}${ok ? ` (${actionValue(g, action, m.card.id)})` : ''}</button>`;
  return front(m.card, { exhausted: m.exhausted, extra, now });
}

/** La grille 3 × 3 : entre deux voisins d'une ligne, le lien « condition ▶ points ». */
function gridZone(g: Game, owner = seat): string {
  const tableau = g.players[owner].tableau;
  const at = new Map(tableau.map((m) => [m.slot, m]));
  const links = new Map(gridLinks(tableau).map((l) => [l.right.slot, l]));
  const placing = owner === seat && myTurn() && building !== null && g.pending?.type === 'creer';
  const card = placing ? [...g.hand, ...g.river].find((c) => c.id === building) : undefined;
  let html = '';
  for (let r = 0; r < GRID; r++) {
    for (let c = 0; c < GRID; c++) {
      const slot = r * GRID + c;
      if (c > 0) {
        const l = links.get(slot);
        html += `<div class="link ${l ? 'on' : ''}">${l ? `${conditionBadge(l.left.card.condition)}×${l.count}<br>= <b>${l.points}</b>` : '·'}</div>`;
      }
      const m = at.get(slot);
      if (m) html += `<div class="cell">${monsterCell(g, m, owner)}</div>`;
      else if (card) {
        const gain = g.scoreWith(card, slot) - g.score;
        html += `<div class="cell"><button class="card empty-slot place" data-act="place" data-slot="${slot}">Poser ici<br><b>${gain >= 0 ? '+' : ''}${gain}</b></button></div>`;
      } else html += `<div class="cell"><div class="card empty-slot">${c === 0 ? 'ne marque pas' : 'case'}</div></div>`;
    }
  }
  return `<div class="grid">${html}</div>`;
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
      const ready = p.tableau.filter((m) => !m.exhausted).length;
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
      .filter((m) => g.pointsOf(m.card, i) > 0)
      .map((m) => `<tr><td>${FAM_ICON[m.card.family]} ${m.card.name}</td><td>${m.card.points} pt ${conditionText(gridLinks(p.tableau).find((l) => l.right === m)!.left.card.condition)}</td><td><b>${g.pointsOf(m.card, i)}</b></td></tr>`)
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
    <section class="zone">
      <h2>Pioche <small>${g.deck.length} carte(s)</small></h2>
      ${g.deck.length ? back(g.deck[g.deck.length - 1], 'deck', true) : '<div class="card empty-slot">vide</div>'}
    </section>
    <section class="zone">
      <h2>Cimetière <small>${g.graveyard.length} carte(s)</small></h2>
      ${grave ? front(grave, { cls: 'mini' }) : '<div class="card empty-slot">vide</div>'}
    </section>
  </div>

  <section class="zone">
    <h2>Rivière <small>${BASE.river} monstres</small></h2>
    <div class="row">${g.river.map(card).join('')}</div>
  </section>


  <section class="zone">
    <h2>Actions par défaut <small>toujours disponibles · ou bien active un monstre prêt (▶ dans « Mes monstres ») pour une version plus forte</small></h2>
    <div class="row actions">${actionsZone(g)}</div>
  </section>

  ${pendingZone(g)}

  <section class="zone">
    <h2>Ma grille <small>${mine.tableau.length}/${GRID * GRID} · ${g.monsterScoreOf(seat)} pts · dans chaque ligne, le voisin de droite marque ses points ◀ × la condition ▶ de son voisin de gauche (compté sur toute la grille) · activer un monstre l’épuise et coupe son passif jusqu’au repos</small></h2>
    ${gridZone(g)}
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
      <li>À ton tour, fais <b>une</b> action : une des 4 <b>actions par défaut</b> (toujours disponibles), <b>ou active un monstre prêt</b> : il fait l’action de sa famille (● Ramasser, ▲ Fouiller, ■ Créer, ✚ Repos) avec son <b>actif</b> en plus.</li>
      <li>Un monstre activé est <b>épuisé</b> jusqu’au repos : il perd aussi son <b>passif</b>, qui sert toujours une <i>autre</i> action. Le jouer ou garder son passif ?</li>
      <li>Les ✚ Dormeurs n’ont pas de passif, un actif plus fort, et ne s’épuisent jamais.</li>
      <li><b>Ramasser</b> : pioche ${BASE.ramasserDraw}, garde ${BASE.ramasserKeep} comme ressources, le reste au cimetière. <b>Fouiller</b> : regarde ${BASE.fouillerLook} cartes du cimetière (complété par la pioche s’il en manque), prends-en ${BASE.fouillerTake} en main.</li>
      <li><b>Créer</b> : un monstre de ta main ou de la rivière, payé avec tes ressources (elles vont au cimetière), posé sur une case libre de ta <b>grille 3 × 3</b>.</li>
      <li><b>Se reposer</b> : tes monstres épuisés redeviennent prêts, prends <b>1 idée de monstre dans la rivière</b> (pas de ressource). Puis tu redescends à <b>${BASE.handLimit} cartes</b> (ressources + idées).</li>
      <li>Fin quand : un joueur a rempli sa grille (<b>${SETUP.monstersToEnd} monstres</b>), <b>ou</b> la réserve de 🏆 (${SETUP.trophiesPerPlayer} par joueur) est vide. Quand la pioche est vide, le cimetière est remélangé. En multi, on finit le tour de table.</li>
      <li><b>Score de grille</b> (façon Journey) : chaque carte a des <b>points à gauche</b> (◀ 1 ou 2 selon le coût) et une <b>condition à droite</b> (▶ un matériau pour les petits monstres, une famille pour les gros). Dans chaque ligne, les paires gauche + milieu et milieu + droite : le monstre de droite marque <b>ses points × le nombre de monstres de la grille qui remplissent la condition de son voisin de gauche</b>. Seules 6 cartes marquent (colonnes du milieu et de droite).</li>
      <li>Score = grille + 🏆.</li>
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
        dispatch({ t: 'play', action, monster });
        selected = new Set();
        break;
      }
      case 'place':
        dispatch({ t: 'build', id: building!, slot: Number(el.dataset.slot) });
        building = null;
        break;
      case 'select':
        if (selected.has(id!)) selected.delete(id!);
        else selected.add(id!);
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
        building = id!;
        selected = new Set();
        break;
      case 'cancel':
        building = null;
        dispatch({ t: 'cancel' });
        break;
    }
  } catch (e) {
    error = (e as Error).message;
  }
  render();
});

render();
