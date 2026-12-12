import './style.css';
import { BASE, Game, SETUP } from './engine/game.ts';
import { progress } from './engine/quartiers.ts';
import { ACTION_FAMILY, ACTIONS, MATERIALS, type ActionId, type Card } from './engine/types.ts';
import { ACTION_NAME, FAM_ICON, FAM_NAME, MAT_ICON, MAT_NAME, backText, conditionText, effectText, scoreBadge, scoreText } from './ui/text.ts';

const app = document.getElementById('app')!;
const newSeed = () => Math.floor(Math.random() * 1_000_000);

let game = new Game(newSeed());
let selected = new Set<number>();
let error = '';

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

// ------------------------------------------------------------------ zones

function actionValue(a: ActionId, monsterId?: number): string {
  if (a === 'ramasser') {
    const s = game.ramasserStats(monsterId);
    return `pioche ${s.draw}, garde ${s.keep}`;
  }
  if (a === 'fouiller') {
    const s = game.fouillerStats(monsterId);
    return `regarde ${s.look}, prend ${s.take}`;
  }
  if (a === 'creer') return 'main ou rivière';
  const s = game.reposStats(monsterId);
  return `+${s.draw} ressource${s.draw > 1 ? 's' : ''}${s.bonus ? ` (dont ${s.bonus} de cycle)` : ''}${s.trophies ? `, +${s.trophies} 🏆` : ''}`;
}

function actionsZone(): string {
  return ACTIONS.map((a) => {
    const fam = ACTION_FAMILY[a];
    const ok = game.canPlay(a);
    return `<button class="action fam-${fam} ${game.available[a] ? '' : 'used'}" data-act="action" data-action="${a}"
      ${ok ? '' : 'disabled'} title="${game.whyNot(a) ?? ''}">
      <span class="fam">${FAM_ICON[fam]}</span>
      <span class="aname">${ACTION_NAME[a]}</span>
      <span class="aval">${game.available[a] ? actionValue(a) : 'utilisée'}</span>
    </button>`;
  }).join('');
}

function pendingZone(): string {
  const p = game.pending;
  if (!p) return '';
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
        .map(
          (c) => `<div class="pick ${selected.has(c.id) ? 'sel' : ''}" data-act="select" data-id="${c.id}">${front(c)}</div>`,
        )
        .join('')}</div>
      <button class="primary" data-act="take" ${selected.size <= p.take ? '' : 'disabled'}>Prendre (${selected.size}/${p.take})</button>
    </section>`;
  }
  const by = p.monsterId === undefined ? '' : ` par ${game.monster(p.monsterId)!.card.name}`;
  const n = game.buildOptions(p.monsterId).length;
  return `<section class="pending">
    <h3>Créer${by} : clique sur un monstre en surbrillance (main ou rivière)</h3>
    <p>${n ? `${n} monstre(s) constructible(s).` : 'Aucun monstre constructible avec tes ressources.'}</p>
    <button data-act="cancel">Annuler</button>
  </section>`;
}

function buildButton(card: Card): { cls: string; extra: string } {
  const p = game.pending;
  if (p?.type !== 'creer') return { cls: '', extra: '' };
  const opt = game.buildOptions(p.monsterId).find((o) => o.card.id === card.id);
  if (!opt) return { cls: 'dim', extra: '' };
  const pay = opt.payment.used.map((c) => backText(c.back)).join(' + ') || 'rien';
  const ign = opt.payment.ignored.length ? ` · ignore ${opt.payment.ignored.map((m) => MAT_ICON[m]).join('')}` : '';
  return {
    cls: 'buildable',
    extra: `<button class="primary small" data-act="build" data-id="${card.id}">Créer</button>
      <div class="paywith">paie : ${pay}${ign}</div>`,
  };
}

function tableauZone(): string {
  if (!game.tableau.length) return '<p class="empty">Aucun monstre pour l’instant.</p>';
  return game.tableau
    .map((m) => {
      const action = game.actionOf(m);
      const placed = game.quartiers.find((q) => q.capturedBy === m.card.id);
      if (placed)
        return front(m.card, {
          cls: 'placed',
          extra: `<div class="guard">🏴 Garde ${placed.quartier.name}</div>`,
          now: game.pointsOf(m.card),
        });
      const ok = game.canPlay(action, m.card.id);
      const captures = game.quartiers
        .map((_, i) => (game.whyNotCapture(i, m.card.id) === null ? i : -1))
        .filter((i) => i >= 0)
        .map(
          (i) =>
            `<button class="small capture" data-act="capture" data-q="${i}" data-monster="${m.card.id}">🏴 Capturer ${game.quartiers[i].quartier.name} (+${game.quartiers[i].quartier.points})</button>`,
        )
        .join('');
      const extra = `<button class="small" data-act="action" data-action="${action}" data-monster="${m.card.id}"
        ${ok ? '' : 'disabled'} title="${game.whyNot(action, m.card.id) ?? ''}">
        ▶ ${ACTION_NAME[action]}${ok ? ` (${actionValue(action, m.card.id)})` : ''}</button>${captures}`;
      return front(m.card, { exhausted: m.exhausted, extra, now: game.pointsOf(m.card) });
    })
    .join('');
}

function quartiersZone(): string {
  return game.quartiers
    .map((slot) => {
      const [have, need] = progress(slot.quartier.condition, game.cards);
      const by = slot.capturedBy === undefined ? undefined : game.monster(slot.capturedBy);
      return `<div class="quartier ${by ? 'taken' : have >= need ? 'ready' : ''}">
        <div class="qhead"><span class="qname">${slot.quartier.name}</span><span class="qpts">+${slot.quartier.points}</span></div>
        <div class="qcond">${conditionText(slot.quartier.condition)}</div>
        <div class="qprog">${by ? `🏴 ${by.card.name}` : `${Math.min(have, need)} / ${need}`}</div>
      </div>`;
    })
    .join('');
}

function resourcesZone(): string {
  const count = Object.fromEntries(MATERIALS.map((m) => [m, 0]));
  for (const r of game.resources) if (r.back.length === 1) count[r.back[0]]++;
  const duals = game.resources.filter((r) => r.back.length > 1).length;
  const summary = MATERIALS.map((m) => `${MAT_ICON[m]} ${count[m]}`).join('  ') + (duals ? `  · doubles ${duals}` : '');
  return `<div class="ressum">${summary}</div><div class="row small-cards">${game.resources.map((c) => back(c)).join('')}</div>`;
}

function render() {
  const top = game.deck[game.deck.length - 1];
  const grave = game.graveyard[game.graveyard.length - 1];
  const river = game.river.map((c) => {
    const b = buildButton(c);
    return front(c, { cls: b.cls, extra: b.extra });
  });
  const hand = game.hand.map((c) => {
    const b = buildButton(c);
    return front(c, { cls: b.cls, extra: b.extra });
  });

  app.innerHTML = `
  <header>
    <h1>Monstres <small>prototype solo</small></h1>
    <div class="stats">
      <span>Tour <b>${game.turn}</b></span>
      <span>Score <b>${game.score}</b></span>
      <span title="Trophées gagnés / restant dans la réserve">🏆 ${game.trophies} · réserve <b>${game.trophyPool}</b></span>
      <span title="La partie s’arrête à la ${SETUP.deckExhaustions}e fois">Pioche épuisée <b>${game.deckExhausted}/${SETUP.deckExhaustions}</b></span>
      <span>Graine ${game.seed}</span>
      <button data-act="new">Nouvelle partie</button>
    </div>
  </header>

  ${error ? `<div class="error">${error}</div>` : ''}

  <div class="board">
    <section class="zone">
      <h2>Pioche <small>${game.deck.length} carte(s)</small></h2>
      ${top ? back(top, 'deck', true) : '<div class="card empty-slot">vide</div>'}
    </section>
    <section class="zone grow">
      <h2>Rivière <small>monstres disponibles · la plus vieille (à gauche) part au cimetière au repos</small></h2>
      <div class="row">${river.join('')}</div>
    </section>
    <section class="zone">
      <h2>Cimetière <small>${game.graveyard.length} carte(s)</small></h2>
      ${grave ? front(grave, { cls: 'mini' }) : '<div class="card empty-slot">vide</div>'}
    </section>
  </div>

  <section class="zone">
    <h2>Quartiers <small>envoie un monstre prêt capturer un quartier dont tu remplis la condition · la partie s’arrête quand tous sont pris</small></h2>
    <div class="row">${quartiersZone()}</div>
  </section>

  <section class="zone">
    <h2>Actions <small>une carte par tour : une carte action ou un monstre prêt (▶) · le repos récupère tout</small></h2>
    <div class="row actions">${actionsZone()}</div>
  </section>

  ${pendingZone()}

  <section class="zone">
    <h2>Mes monstres <small>${game.tableau.length} · chacun est un ouvrier : le jouer l’épuise et coupe son passif jusqu’au repos</small></h2>
    <div class="row">${tableauZone()}</div>
  </section>

  <div class="board">
    <section class="zone grow">
      <h2>Main <small>idées de monstres</small></h2>
      <div class="row">${hand.join('') || '<p class="empty">Vide — fouille le cimetière !</p>'}</div>
    </section>
    <section class="zone grow">
      <h2>Ressources <small>morceaux de monstres (dos des cartes)</small></h2>
      ${resourcesZone()}
    </section>
  </div>

  <details class="zone rules">
    <summary>Règles du prototype</summary>
    <ul>
      <li>À ton tour, joue <b>une</b> carte : une de tes 4 cartes action, <b>ou un de tes monstres prêts</b>, qui fait l’action de sa famille (● Ramasser, ▲ Fouiller, ■ Créer, ✚ Repos) avec son <b>actif</b> en plus.</li>
      <li>Un monstre joué est <b>épuisé</b> jusqu’au repos : il perd aussi son <b>passif</b>, qui sert toujours une <i>autre</i> action. Le jouer ou garder son passif ?</li>
      <li>Les ✚ Dormeurs n’ont pas de passif, un actif plus fort, et ne s’épuisent jamais.</li>
      <li><b>Ramasser</b> : pioche ${BASE.ramasserDraw}, garde ${BASE.ramasserKeep} comme ressources, le reste au cimetière. <b>Fouiller</b> : regarde ${BASE.fouillerLook} cartes du cimetière, prends-en ${BASE.fouillerTake} en main.</li>
      <li><b>Créer</b> : un monstre de ta main ou de la rivière, payé avec tes ressources (elles vont au cimetière).</li>
      <li><b>Se reposer</b> : récupère tout, pioche ${BASE.reposDraw} ressource <b>+1 par carte récupérée au-delà de ${BASE.reposThreshold}</b> (cartes action et monstres épuisés). La plus vieille carte de la rivière part au cimetière.</li>
      <li><b>Capturer</b> (un tour) : envoie un monstre prêt sur un quartier dont tu remplis la condition. Il ne travaillera plus, mais compte toujours pour ton score et les conditions.</li>
      <li>Fin de partie quand : tous les quartiers sont capturés, <b>ou</b> la réserve de ${SETUP.trophyPool} 🏆 est vide, <b>ou</b> la pioche s’épuise pour la ${SETUP.deckExhaustions}e fois.</li>
      <li>Score = points des monstres + 🏆 + quartiers capturés. Pas de limite de main.</li>
    </ul>
  </details>

  <section class="zone log"><h2>Journal</h2>${game.log
    .slice(0, 12)
    .map((l) => `<div>${l}</div>`)
    .join('')}</section>

  ${
    game.over
      ? `<div class="overlay"><div class="dialog">
          <h2>Fin de partie</h2>
          <p class="big">${game.score} points</p>
          <table class="breakdown">${game.tableau
            .map((m) => `<tr><td>${FAM_ICON[m.card.family]} ${m.card.name}</td><td>${scoreText(m.card.score)}</td><td><b>${game.pointsOf(m.card)}</b></td></tr>`)
            .join('')}${game.quartiers
            .filter((q) => q.capturedBy !== undefined)
            .map((q) => `<tr><td>🏴 ${q.quartier.name}</td><td>quartier capturé</td><td><b>${q.quartier.points}</b></td></tr>`)
            .join('')}<tr><td>🏆 Trophées</td><td></td><td><b>${game.trophies}</b></td></tr></table>
          <p>Fin : ${game.endReason}. ${game.tableau.length} monstre(s) en ${game.turn - 1} tours.</p>
          <button class="primary" data-act="new">Nouvelle partie</button>
        </div></div>`
      : ''
  }`;
}

// ------------------------------------------------------------------ clics

app.addEventListener('click', (ev) => {
  const el = (ev.target as HTMLElement).closest<HTMLElement>('[data-act]');
  if (!el) return;
  const id = el.dataset.id === undefined ? undefined : Number(el.dataset.id);
  error = '';
  try {
    switch (el.dataset.act) {
      case 'new':
        game = new Game(newSeed());
        break;
      case 'action': {
        const monster = el.dataset.monster === undefined ? undefined : Number(el.dataset.monster);
        game.play(el.dataset.action as ActionId, monster);
        selected = new Set();
        break;
      }
      case 'select':
        if (selected.has(id!)) selected.delete(id!);
        else selected.add(id!);
        break;
      case 'keep':
        game.keep([...selected]);
        selected = new Set();
        break;
      case 'take':
        game.take([...selected]);
        selected = new Set();
        break;
      case 'build':
        game.build(id!);
        selected = new Set();
        break;
      case 'capture':
        game.capture(Number(el.dataset.q), Number(el.dataset.monster));
        break;
      case 'cancel':
        game.cancel();
        break;
    }
  } catch (e) {
    error = (e as Error).message;
  }
  render();
});

render();
