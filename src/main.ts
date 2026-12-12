import './style.css';
import { apply, type Command } from './engine/commands.ts';
import { BASE, COLLECTION, Game, SETUP, familyCounts, setsOf } from './engine/game.ts';
import { ACTION_FAMILY, ACTIONS, CHILD_KINDS, FAMILIES, type ActionId, type Card, type Child, type Monster } from './engine/types.ts';
import { Net, newRoomCode, type Seat } from './net.ts';
import { ACTION_NAME, FAM_ICON, FAM_NAME, KIND_ICON, KIND_NAME, MAT_ICON, MAT_NAME, backText, effectText, symbolText, traitText } from './ui/text.ts';

const app = document.getElementById('app')!;
const newSeed = () => Math.floor(Math.random() * 1_000_000);

// ------------------------------------------------------------------ état de l'écran

let game: Game | null = null;
/** Ma place à la table. */
let seat = 0;
let net: Net | null = null;
let lobby: Seat[] = [];
let status = '';
/** Cartes sacrifiées (Créer), monstres de l'équipe (Envoyer), cartes à défausser (Repos). */
let selected = new Set<number>();
/** Monstre choisi pendant Créer, en attente de ses sacrifices. */
let building: number | null = null;
let error = '';
let playerName = localStorage.getItem('monstres.name') ?? '';

const myTurn = () => !!game && !game.over && game.current === seat;

// ------------------------------------------------------------------ cartes

function front(card: Card, opts: { exhausted?: boolean; extra?: string; cls?: string } = {}): string {
  return `
  <div class="card front fam-${card.family} ${opts.exhausted ? 'exhausted' : ''} ${opts.cls ?? ''}" data-id="${card.id}">
    <div class="head">
      <span class="fam" title="${FAM_NAME[card.family]}">${FAM_ICON[card.family]}</span>
      <span class="name">${card.name}</span>
      <span class="pts" title="Frayeur qu'il apporte en mission">😱${card.fear}</span>
      ${card.points ? `<span class="pts" title="Points en fin de partie">${card.points} pt</span>` : ''}
    </div>
    <div class="cost">${card.cost.map((m) => `<span title="${MAT_NAME[m]}">${MAT_ICON[m]}</span>`).join('')}</div>
    ${
      card.passive
        ? `<div class="power ${opts.exhausted ? 'off' : ''}"><b>Passif</b> ${effectText(card.passive)}</div>`
        : '<div class="power none">Pas de passif · son repos ne l’épuise pas</div>'
    }
    <div class="power active"><b>Actif ${FAM_ICON[card.family]}</b> ${effectText(card.active)}</div>
    <div class="part" title="Sacrifie cette carte pour payer ce morceau">✂ sacrifice : <b>${backText(card.back)}</b></div>
    ${opts.extra ?? ''}
  </div>`;
}

function kidsLine(kids: Child[]): string {
  if (!kids.length) return '0';
  return CHILD_KINDS.map((k) => `${KIND_ICON[k]}${kids.filter((c) => c.kind === k).length}`).join(' ');
}

function childCard(c: Child, extra = '', cls = ''): string {
  return `<div class="card child kind-${c.kind} ${cls}">
    <div class="head"><span class="name">${KIND_ICON[c.kind]} ${c.name}</span><span class="pts" title="Points">${c.points} pt</span></div>
    <div class="kindname">${KIND_NAME[c.kind]}${c.trophies ? ` · <b>+${c.trophies} 🏆</b> en attente` : ''}</div>
    <div class="fearneed">😱 <b>${c.fear}</b></div>
    ${c.trait ? `<div class="trait">${traitText(c)}</div>` : '<div class="trait none">pas de phobie</div>'}
    ${extra}
  </div>`;
}

// ------------------------------------------------------------------ zones (partie)

function actionValue(g: Game, a: ActionId, monsterId?: number): string {
  if (a === 'piocher') return `prends ${g.piocherStats(monsterId)} carte(s)`;
  if (a === 'envoyer') {
    const b = g.envoyerBonus(monsterId);
    const sym = g.envoyerSymbols(monsterId).map(symbolText);
    const extra = [...sym.map((x) => `compte comme ${x}`), ...(b ? [`+${b} 😱`] : [])].join(', ');
    return monsterId === undefined ? `une équipe prête${extra ? `, ${extra}` : ''}` : `reste en retrait${extra ? `, ${extra}` : ''}`;
  }
  if (a === 'creer') return 'sacrifie des cartes';
  const s = g.reposStats(monsterId);
  return `monstres prêts, +${BASE.reposCards + s.draw} carte(s)${s.trophies ? `, +${s.trophies} 🏆` : ''}`;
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
  if (p.type === 'piocher') {
    return `<section class="pending">
      <h3>${p.rest ? 'Repos — ' : ''}Prends encore ${p.left} carte(s) <small>: la pioche (cachée), une carte de la rivière, ou le dessus du cimetière</small></h3>
    </section>`;
  }
  if (p.type === 'defausse') {
    return `<section class="pending">
      <h3>Limite de main : défausse ${p.count} carte(s) <small>(${BASE.handLimit} cartes maximum, sans rien gagner)</small></h3>
      <div class="row">${g.hand
        .map((c) => `<div class="pick ${selected.has(c.id) ? 'sel' : ''}" data-act="select" data-id="${c.id}">${front(c, { cls: 'mini' })}</div>`)
        .join('')}</div>
      <button class="primary" data-act="discard" ${selected.size === p.count ? '' : 'disabled'}>Défausser (${selected.size}/${p.count})</button>
    </section>`;
  }
  const by = p.monsterId === undefined ? '' : ` par ${g.monster(p.monsterId)!.card.name}`;
  if (p.type === 'envoyer') {
    const fear = g.teamFear([...selected], p.monsterId);
    const team = g.team([...selected], p.monsterId).map((m) => m.card.name);
    return `<section class="pending">
      <h3>Envoyer en mission${by} : coche ton équipe dans « Mes monstres », puis choisis l’enfant ↑</h3>
      <p>Équipe : ${team.join(' + ') || 'personne'} · Frayeur <b>${fear}</b>${g.envoyerSymbols(p.monsterId).length ? ` · compte comme ${g.envoyerSymbols(p.monsterId).map(symbolText).join(', ')}` : ''}
        — <b>attention</b> : l’équipe ne revient pas, elle reste bloquée sous l’enfant (ses points comptent toujours).</p>
      <button data-act="cancel">Annuler</button>
    </section>`;
  }
  const n = g.buildOptions(p.monsterId).length;
  const target = building === null ? undefined : [...g.hand, ...g.river].find((c) => c.id === building);
  if (target) {
    const pay = g.payWith(target, [...selected], p.monsterId);
    const names = g.hand.filter((c) => selected.has(c.id)).map((c) => `${c.name} (${backText(c.back)})`);
    const swap = pay?.swapped.length ? ` · ${pay.swapped.map((m) => MAT_ICON[m]).join('')} obtenu(s) en transformant 2 cartes` : '';
    return `<section class="pending">
      <h3>Créer ${target.name} ${target.cost.map((m) => MAT_ICON[m]).join('')}${by} : qui sacrifies-tu ?</h3>
      <p>Coche les cartes de ta main à sacrifier (2 cartes quelconques valent 1 morceau qui te manque).
        Sacrifiées : ${names.join(', ') || 'aucune'} — ${pay ? `<b>le compte est bon</b>${swap}` : '<b>ça ne paie pas exactement le coût</b>'}</p>
      <button class="primary" data-act="confirm" ${pay ? '' : 'disabled'}>Créer ${target.name}</button>
      <button data-act="cancel">Annuler</button>
    </section>`;
  }
  return `<section class="pending">
    <h3>Créer${by} : choisis un monstre en surbrillance (main ou rivière)</h3>
    <p>${n ? `${n} monstre(s) constructible(s) en sacrifiant d’autres cartes de ta main.` : 'Aucun monstre constructible avec ta main.'}</p>
    <button data-act="cancel">Annuler</button>
  </section>`;
}

function buildButton(g: Game, card: Card): { cls: string; extra: string } {
  const p = g.pending;
  if (p?.type !== 'creer' || !myTurn()) return { cls: '', extra: '' };
  // Choix des sacrifices : les autres cartes de la main se cochent.
  if (building !== null && building !== card.id) {
    if (!g.hand.includes(card)) return { cls: 'dim', extra: '' };
    const on = selected.has(card.id);
    return {
      cls: on ? 'sacrificed' : '',
      extra: `<button class="small ${on ? 'primary' : ''}" data-act="select" data-id="${card.id}">${on ? '✂ Sacrifiée' : `✂ Sacrifier (${backText(card.back)})`}</button>`,
    };
  }
  const opt = g.buildOptions(p.monsterId).find((o) => o.card.id === card.id);
  if (!opt) return { cls: 'dim', extra: '' };
  return {
    cls: building === card.id ? 'buildable chosen' : 'buildable',
    extra: `<button class="primary small" data-act="build" data-id="${card.id}">${building === card.id ? '✔ À créer' : 'Créer'}</button>`,
  };
}

function monsterCell(g: Game, m: Monster): string {
  if (!myTurn()) return front(m.card, { exhausted: m.exhausted });
  const p = g.pending;
  if (p?.type === 'envoyer') {
    if (m.card.id === p.monsterId) return front(m.card, { cls: 'chosen', extra: '<div class="paywith">reste en retrait</div>' });
    if (m.exhausted) return front(m.card, { exhausted: true });
    const on = selected.has(m.card.id);
    return front(m.card, {
      cls: on ? 'chosen' : '',
      extra: `<button class="small ${on ? 'primary' : ''}" data-act="select" data-id="${m.card.id}">${on ? '✔ Dans l’équipe' : `+ Équipe (😱${m.card.fear})`}</button>`,
    });
  }
  const action = g.actionOf(m);
  const ok = g.canPlay(action, m.card.id);
  const extra = `<button class="small" data-act="action" data-action="${action}" data-monster="${m.card.id}"
    ${ok ? '' : 'disabled'} title="${g.whyNot(action, m.card.id) ?? ''}">
    ▶ ${ACTION_NAME[action]}${ok ? ` (${actionValue(g, action, m.card.id)})` : ''}</button>`;
  return front(m.card, { exhausted: m.exhausted, extra });
}

function kidsZone(g: Game): string {
  const p = g.pending;
  return g.kidRiver
    .map((k) => {
      if (p?.type !== 'envoyer' || !myTurn()) return childCard(k);
      const why = g.whyNotSend(k.id, [...selected]);
      return childCard(
        k,
        `<button class="primary small" data-act="send" data-child="${k.id}" ${why ? 'disabled' : ''} title="${why ?? ''}">👻 Effrayer</button>`,
        why ? 'dim' : 'buildable',
      );
    })
    .join('');
}

function playersZone(g: Game): string {
  if (g.players.length === 1) return '';
  return `<section class="zone"><h2>Joueurs <small>tour ${g.round}</small></h2><div class="row players">${g.players
    .map((p, i) => {
      const ready = p.tableau.filter((m) => !m.exhausted).length;
      return `<div class="player ${i === g.current && !g.over ? 'turn' : ''} ${i === seat ? 'me' : ''}">
        <div class="pname">${i === g.current && !g.over ? '▶ ' : ''}${p.name}${i === seat ? ' (toi)' : ''}</div>
        <div>Score <b>${g.scoreOf(i)}</b> · 🏆 ${p.trophies}</div>
        <div>🧒 ${kidsLine(p.children)}</div>
        <div>${p.tableau.length} monstre(s) dont ${ready} prêt(s)</div>
        <div>${p.hand.length} carte(s) en main</div>
        <div class="muted">${p.tableau.map((m) => FAM_ICON[m.card.family]).join(' ')}</div>
      </div>`;
    })
    .join('')}</div></section>`;
}

function endDialog(g: Game): string {
  const order = g.players.map((_, i) => i).sort((a, b) => g.scoreOf(b) - g.scoreOf(a));
  const detail = (i: number) => {
    const p = g.players[i];
    return `<table class="breakdown">${p.children
      .map((k) => `<tr><td>${KIND_ICON[k.kind]} ${k.name}</td><td>😱 ${k.fear}${k.trait ? ` · ${traitText(k)}` : ''}</td><td><b>${k.points}</b></td></tr>`)
      .join('')}<tr><td>🎨 Collection</td><td>${familyCounts(g.monstersOf(i)).map((n, f) => `${FAM_ICON[FAMILIES[f]]}${n}`).join(' ')} · ${setsOf(g.monstersOf(i))} série(s)</td><td><b>${g.collectionOf(i)}</b></td></tr>
      <tr><td>👾 Monstres</td><td>${p.tableau.length} créé(s)</td><td><b>${g.monsterScoreOf(i)}</b></td></tr>
      <tr><td>🏆 Trophées</td><td></td><td><b>${p.trophies}</b></td></tr></table>`;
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
  const drawing = g.pending?.type === 'piocher' && myTurn();
  const take = (from: string, id?: number) =>
    `<button class="primary small" data-act="draw" data-from="${from}" ${id === undefined ? '' : `data-id="${id}"`}>Prendre</button>`;
  const riverCard = (c: Card) => {
    if (drawing) return front(c, { cls: 'buildable', extra: take('riviere', c.id) });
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
      <span title="Enfants effrayés par sorte : ${SETUP.sameKindToEnd} d'une sorte, ou un de chaque, termine la partie">🧒 ${kidsLine(mine.children)}</span>
      <span title="Tes trophées / restant dans la réserve">🏆 ${mine.trophies} · réserve <b>${g.trophyPool}</b></span>
      <button data-act="home">Accueil</button>
    </div>
  </header>

  ${error ? `<div class="error">${error}</div>` : ''}
  ${status && net ? `<div class="status">${status}</div>` : ''}

  ${playersZone(g)}

  <section class="zone kids">
    <h2>Enfants pas sages <small>${g.kids.length} dans la pioche · envoie une équipe dont la Frayeur 😱 atteint la leur (et qui a ce qui les terrifie)</small></h2>
    <div class="row">${kidsZone(g)}</div>
  </section>

  <div class="board">
    <section class="zone">
      <h2>Pioche <small>${g.deck.length} carte(s)</small></h2>
      ${g.deck.length ? `<div class="card back deck"><span class="mat">👾</span>${drawing ? take('pioche') : ''}</div>` : '<div class="card empty-slot">vide</div>'}
    </section>
    <section class="zone">
      <h2>Cimetière <small>${g.graveyard.length} carte(s) · on prend celle du dessus</small></h2>
      ${grave ? front(grave, { cls: 'mini', extra: drawing ? take('cimetiere') : '' }) : '<div class="card empty-slot">vide</div>'}
    </section>
    <section class="zone grow">
      <h2>Rivière de monstres <small>${BASE.river} cartes</small></h2>
      <div class="row">${g.river.map(riverCard).join('')}</div>
    </section>
  </div>

  <section class="zone">
    <h2>Actions <small>une par tour · ou active un monstre prêt (▶ dans « Mes monstres ») : son action en plus fort, mais il est épuisé jusqu’au repos</small></h2>
    <div class="row actions">${actionsZone(g)}</div>
  </section>

  ${pendingZone(g)}

  <section class="zone">
    <h2>Mes monstres <small>${mine.tableau.length} · tes ouvriers : activer un monstre ou l’envoyer en mission l’épuise (et coupe son passif) jusqu’au repos</small></h2>
    <div class="row">${mine.tableau.map((m) => monsterCell(g, m)).join('') || '<p class="empty">Aucun monstre : crée-en un !</p>'}</div>
  </section>

  <section class="zone">
    <h2>Main <small>${mine.hand.length}/${BASE.handLimit} (limite au repos) · chaque carte est un monstre à créer… ou le morceau ✂ que tu obtiens en la sacrifiant</small></h2>
    <div class="row">${hand.join('') || '<p class="empty">Vide — pioche !</p>'}</div>
  </section>

  ${
    mine.children.length
      ? `<section class="zone"><h2>Enfants effrayés <small>${g.childScoreOf(seat)} pts · les monstres envoyés restent bloqués dessous</small></h2><div class="row">${mine.children
          .map((k) => childCard(k, `<div class="locked">${k.team.map((c) => `${FAM_ICON[c.family]} ${c.name}${c.points ? ` (${c.points} pt)` : ''}`).join('<br>')}</div>`, 'mini'))
          .join('')}</div></section>`
      : ''
  }

  <details class="zone rules">
    <summary>Règles du prototype</summary>
    <ul>
      <li>Tu diriges une agence de monstres cousus main. But : <b>effrayer les enfants pas sages</b>. Chaque enfant effrayé rapporte ses points.</li>
      <li>À ton tour, fais <b>une</b> action : <b>● Piocher</b>, <b>▲ Envoyer en mission</b>, <b>■ Créer</b> ou <b>✚ Se reposer</b>. Ou <b>active un monstre prêt</b> : il fait l’action de sa famille avec son <b>actif</b> en plus.</li>
      <li><b>Main unique</b> : chaque carte est un monstre, et porte le <b>morceau ✂</b> qu’elle donne si tu la sacrifies.</li>
      <li><b>● Piocher</b> : prends ${BASE.piocher} cartes, une à une, dans la pioche (cachée), la rivière de monstres, ou sur le dessus du cimetière.</li>
      <li><b>■ Créer</b> : un monstre de ta main ou de la rivière, payé en <b>sacrifiant</b> d’autres cartes de ta main (elles vont au cimetière, face visible). <b>2 cartes quelconques</b> valent 1 morceau qui te manque.</li>
      <li><b>▲ Envoyer</b> : choisis une équipe de monstres <b>prêts</b>. Si sa Frayeur 😱 atteint celle d’un enfant de la rivière (et qu’elle a ce qui le terrifie), tu le prends. L’équipe <b>ne revient pas</b> : elle reste bloquée sous l’enfant (ses points comptent en fin de partie). Une Goule activée <b>reste en retrait</b> (épuisée) et donne un symbole pour la phobie ou de la Frayeur : de quoi économiser tes monstres.</li>
      <li>Un monstre épuisé perd son <b>passif</b> jusqu’au repos. L’activer, l’envoyer, ou garder son passif ?</li>
      <li><b>✚ Se reposer</b> : tes monstres redeviennent prêts, prends ${BASE.reposCards} carte, puis redescends à <b>${BASE.handLimit} cartes</b>. Un Dormeur activé pour se reposer n’est pas épuisé.</li>
      <li>4 sortes d’enfants : ${CHILD_KINDS.map((k) => `${KIND_ICON[k]} ${KIND_NAME[k]}`).join(', ')}.</li>
      <li><b>Collection de monstres</b> (créés ou bloqués sous les enfants) : dans une même famille, le ${COLLECTION.sameFrom}e monstre et chacun des suivants rapportent <b>+${COLLECTION.same}</b> ; chaque <b>série complète</b> (● ▲ ■ ✚) rapporte <b>+${COLLECTION.set}</b>.</li>
      <li>À chaque tour de table, l’enfant qui attend depuis le plus longtemps (à gauche) prend <b>1 🏆</b> (${SETUP.waitingTrophiesMax} au plus, hors réserve) : celui qui l’effraie les gagne.</li>
      <li>Fin quand un joueur a effrayé <b>${SETUP.sameKindToEnd} enfants d’une même sorte</b> ou <b>un de chaque sorte</b>, que la pile d’enfants est vide, ou que la réserve de 🏆 est vide. En multi, on finit le tour de table.</li>
      <li>Score = enfants + monstres (0 à 3 pts selon le coût, bloqués compris) + collection de monstres + 🏆.</li>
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
      case 'select':
        if (selected.has(id!)) selected.delete(id!);
        else selected.add(id!);
        break;
      case 'draw':
        dispatch({ t: 'draw', from: el.dataset.from as 'pioche' | 'riviere' | 'cimetiere', id });
        break;
      case 'send':
        dispatch({ t: 'send', child: Number(el.dataset.child), ids: [...selected] });
        selected = new Set();
        break;
      case 'discard':
        dispatch({ t: 'discard', ids: [...selected] });
        selected = new Set();
        break;
      case 'build': {
        building = id!;
        // Proposition par défaut : le paiement le plus simple ; le joueur peut la changer.
        const p = game!.pending;
        const opt = p?.type === 'creer' ? game!.buildOptions(p.monsterId).find((o) => o.card.id === id) : undefined;
        selected = new Set(opt?.payment.used.map((c) => c.id) ?? []);
        break;
      }
      case 'confirm':
        dispatch({ t: 'build', id: building!, pay: [...selected] });
        building = null;
        selected = new Set();
        break;
      case 'cancel':
        building = null;
        selected = new Set();
        dispatch({ t: 'cancel' });
        break;
    }
  } catch (e) {
    error = (e as Error).message;
  }
  render();
});

render();
