// Saffron Harbor — game state, rendering, input, modes and progression.
import { SUITS, buildDeck, shuffled, mulberry32, resolveTrick, applyDamage,
         freshDuelist, drawCards, makeCard } from './cards.js';
import { RIVALS, chooseRivalCard, rivalIntent } from './ai.js';
import { RELICS, RARITY_COLOR, draftOffer, relicById, relicAmount,
         suitDamageBonus } from './relics.js';
import { sfx, setMuted, isMuted } from './audio.js';

const $ = id => document.getElementById(id);
const MAX_ROUNDS = 12;
let S = null;              // duel state
let discardMode = false;
let busy = false;
let selected = 0;
// Run state: relics drafted after victories persist across the rivals of a
// campaign / endless streak (and quick rematches) until a fresh run starts
// from the title screen.
let run = { relics: [], wins: 0, drafted: false };

function storageGet(key, fallback) {
  try { const v = localStorage.getItem(key); return v === null ? fallback : JSON.parse(v); }
  catch { return fallback; }
}
function storageSet(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} }

function show(screenId) {
  for (const id of ['screen-title', 'screen-table', 'screen-end'])
    $(id).classList.toggle('active', id === screenId);
}
function refreshTitle() {
  const unlocked = storageGet('saffron-unlocked', 0);
  const wins = storageGet('saffron-wins', 0);
  const streak = storageGet('saffron-best-streak', 0);
  $('campaign-desc').textContent = unlocked >= RIVALS.length
    ? 'Harbor champion! Replay any rival — the Warden awaits a rematch.'
    : `Rival ${unlocked + 1} of ${RIVALS.length}: ${RIVALS[unlocked].name}, ${RIVALS[unlocked].title}.`;
  $('title-record').textContent = `Duels won: ${wins} · best streak: ${streak} · ` +
    `${RELICS.length} harbor relics to draft`;
  // Campaign map: every rival, their life and AI tier, beaten / next / locked.
  $('campaign-map').innerHTML = RIVALS.map((r, i) => {
    const state = i < unlocked ? 'beaten' : i === unlocked ? 'next' : 'locked';
    const tier = ['Novice AI', 'Reader AI', 'Reader AI', 'Deep AI', 'Deep AI'][i];
    return `<div class="map-node ${state}"><div class="map-glyph" style="color:${r.hue}">${r.glyph}</div>
      <div class="map-name">${r.name}</div>
      <div class="map-meta">♥ ${r.life} · ${tier}${state === 'beaten' ? ' · ✓ beaten' : state === 'next' ? ' · ▶ next' : ' · 🔒'}</div></div>`;
  }).join('<div class="map-arrow">›</div>');
}

// ---------- duel setup ----------
function startDuel(mode, rivalIndex, seed, carryLife) {
  const rivalDef = RIVALS[Math.min(rivalIndex, RIVALS.length - 1)];
  const rng = mulberry32(seed ?? (Date.now() % 2147483647));
  const player = freshDuelist('You', 24 + relicAmount(run.relics, 'max-life'));
  if (carryLife) { player.life = Math.min(player.maxLife, carryLife); }
  player.shield = relicAmount(run.relics, 'start-shield');
  if (relicAmount(run.relics, 'start-energy')) player.energy = player.maxEnergy;
  const rival = freshDuelist(rivalDef.name, rivalDef.life + (mode === 'endless' ? Math.max(0, rivalIndex - 4) * 3 : 0));
  player.deck = shuffled(buildDeck(), rng);
  rival.deck = shuffled(buildDeck(), rng);
  drawCards(player, 6 + relicAmount(run.relics, 'start-draw')); drawCards(rival, 6);
  S = { mode, rivalIndex, rivalDef, player, rival, rng, round: 1, phase: 'play',
        momentum: { player: null, rival: null }, lastTrick: null, banner: 'Play a card!',
        log: [`${rivalDef.name}: “${rivalDef.taunt}”`], discardsUsed: 0, streak: S?.streak || 0,
        stats: { dealt: 0, taken: 0, bestTrick: 0, suitWins: { sun: 0, wave: 0, leaf: 0 },
                 rivalSuitWins: { sun: 0, wave: 0, leaf: 0 }, abilities: 0, discards: 0 } };
  discardMode = false; busy = false; selected = 0;
  show('screen-table');
  render();
}
function logLine(text) { S.log.unshift(text); S.log = S.log.slice(0, 6); }

// ---------- rendering ----------
function cardHTML(card, keyHint) {
  const suit = SUITS[card.suit];
  return `<div class="corner"><span class="value">${card.value}</span>
      <span class="cost" title="Energy cost">${card.cost}</span></div>
    <div class="glyph">${suit.glyph}</div>
    <div class="cname">${card.name}</div>
    <div class="ability"><b>${suit.label} · ${card.ability.label}</b><br>${card.ability.text}</div>
    <div class="flavor">“${card.flavor}”</div>
    ${keyHint ? `<span class="keyhint">${keyHint}</span>` : ''}`;
}
function energyHTML(d) {
  let out = '⚡ ';
  for (let i = 0; i < d.maxEnergy; i++) out += i < d.energy ? '●' : '<span class="off">●</span>';
  return out + ` ${d.energy}/${d.maxEnergy}`;
}
function render() {
  if (!S) return;
  const { player, rival, rivalDef } = S;
  $('rival-portrait').textContent = rivalDef.glyph;
  $('rival-portrait').style.color = rivalDef.hue;
  $('rival-name').textContent = rivalDef.name;
  $('rival-role').textContent = rivalDef.title + (S.mode === 'campaign' ? ` · Rival ${S.rivalIndex + 1}/${RIVALS.length}` : '');
  $('rival-life').textContent = `${rival.life} / ${rival.maxLife}`;
  $('rival-shield').textContent = rival.shield ? `🛡 ${rival.shield}` : '';
  $('rival-lifefill').style.width = (100 * rival.life / rival.maxLife) + '%';
  $('rival-score').textContent = rival.score;
  $('rival-deck').textContent = rival.deck.length;
  $('player-life').textContent = `${player.life} / ${player.maxLife}`;
  $('player-shield').textContent = player.shield ? `🛡 ${player.shield}` : '';
  $('player-lifefill').style.width = (100 * player.life / player.maxLife) + '%';
  $('player-energy').innerHTML = energyHTML(player);
  $('player-score').textContent = player.score;
  $('player-deck').textContent = player.deck.length;
  $('mode-label').textContent = S.mode === 'campaign' ? 'CAMPAIGN' : S.mode === 'endless' ? `STREAK ${S.streak}` : 'QUICK';
  $('round-label').textContent = `ROUND ${S.round} / ${MAX_ROUNDS}`;
  $('banner').textContent = S.banner;
  $('pips').innerHTML = '●'.repeat(player.tricksWon) + '<span style="color:#33566e">' +
    '●'.repeat(Math.max(0, S.round - 1 - player.tricksWon - rival.tricksWon)) + '</span>' +
    '<span style="color:#ff8a96">' + '●'.repeat(rival.tricksWon) + '</span>';
  $('log-lines').innerHTML = S.log.map(l => `<div>${l}</div>`).join('');
  $('rival-hand').innerHTML = rival.hand.map(() => '<div class="card-back">⚓</div>').join('');
  const intent = rivalIntent(rival);
  $('intent').innerHTML = `⚠ intent: <b style="color:${SUITS[intent.suit].color}">${SUITS[intent.suit].glyph} ${SUITS[intent.suit].label}</b> pressure ${intent.pressure} · strongest ${intent.strongest}` +
    (S.round >= 9 ? ' · <b>harbor fatigue +1 dmg</b>' : '');
  $('relic-bar').innerHTML = run.relics.length
    ? 'Relics: ' + run.relics.map(id => { const r = relicById(id);
        return `<span class="relic-chip" title="${r.name} — ${r.text}" style="border-color:${RARITY_COLOR[r.rarity]}">${r.glyph} ${r.name}</span>`; }).join(' ')
    : 'Relics: none yet — win a duel to draft 1 of 3';
  const t = S.lastTrick;
  $('slot-player').innerHTML = t ? `<div class="card ${t.playerCard.suit}">${cardHTML(t.playerCard)}</div>`
                                 : '<div class="slot-empty">?</div>';
  $('slot-rival').innerHTML = t ? `<div class="card ${t.rivalCard.suit}">${cardHTML(t.rivalCard)}</div>`
                                : '<div class="slot-empty">?</div>';
  $('eff-player').textContent = t ? `strength ${t.pEff}` : '';
  $('eff-rival').textContent = t ? `strength ${t.rEff}` : '';
  $('player-hand').innerHTML = '';
  player.hand.forEach((card, i) => {
    const btn = document.createElement('button');
    btn.className = 'card ' + card.suit + (i === selected ? ' selected' : '');
    btn.innerHTML = cardHTML(card, i + 1);
    btn.disabled = busy || S.phase !== 'play' || (!discardMode && card.cost > player.energy);
    btn.title = `${card.name} — ${SUITS[card.suit].label} ${card.value}, cost ${card.cost}, ${card.ability.label}: ${card.ability.text}`;
    btn.addEventListener('click', () => playCard(i));
    btn.addEventListener('mouseenter', () => { selected = i; renderSelection(); });
    $('player-hand').appendChild(btn);
  });
  $('btn-discard').textContent = `Discard mode (D): ${discardMode ? 'ON — click a card' : 'off'}`;
}
function renderSelection() {
  [...$('player-hand').children].forEach((el, i) => el.classList.toggle('selected', i === selected));
}

// ---------- trick flow ----------
function playCard(index) {
  if (!S || busy || S.phase !== 'play') return;
  const { player, rival } = S;
  const card = player.hand[index];
  if (!card) return;
  if (discardMode) {
    if (S.discardsUsed >= 1) { S.banner = 'One discard per round!'; render(); return; }
    const refund = relicAmount(run.relics, 'discard-energy', 2);
    player.hand.splice(index, 1); player.discard.push(card);
    player.energy = Math.min(player.maxEnergy, player.energy + refund);
    drawCards(player, 1); S.discardsUsed++; S.stats.discards++; discardMode = false;
    S.banner = `Discarded ${card.name}: +${refund}⚡, drew 1. Now play!`;
    logLine(`You discard ${card.name} (+${refund}⚡).`);
    sfx('draw'); render(); return;
  }
  if (card.cost > player.energy) { S.banner = `Need ${card.cost}⚡ — discard (D) to recharge!`; render(); return; }
  busy = true;
  player.hand.splice(index, 1);
  player.energy -= card.cost;
  S.banner = `You play ${card.name}…`;
  S.lastTrick = { playerCard: card, rivalCard: rival.hand[0], pEff: card.value, rEff: '?' };
  sfx('play'); render();
  setTimeout(() => rivalResponds(card), 620);
}
function rivalResponds(playerCard) {
  const { player, rival } = S;
  let idx = chooseRivalCard(rival, player,
    { momentum: S.momentum, round: S.round, depth: S.rivalDef.depth, noise: S.rivalDef.noise }, S.rng);
  if (idx < 0) { // rival recharges: discard weakest, gain energy, play cheapest
    const weak = rival.hand.reduce((a, c, i) => c.value < rival.hand[a].value ? i : a, 0);
    const [gone] = rival.hand.splice(weak, 1);
    rival.discard.push(gone);
    rival.energy = Math.min(rival.maxEnergy, rival.energy + 2);
    drawCards(rival, 1);
    logLine(`${S.rivalDef.name} discards ${gone.name} to recharge.`);
    idx = rival.hand.reduce((a, c, i) => c.cost < rival.hand[a].cost ? i : a, 0);
  }
  const rivalCard = rival.hand.splice(idx, 1)[0];
  rival.energy = Math.max(0, rival.energy - rivalCard.cost);
  resolveAndAdvance(playerCard, rivalCard);
}
function applyAbility(card, owner, foe, won, lost) {
  const notes = [];
  if (card.ability.key === 'aegis') { owner.shield += 4; notes.push(`${owner.name} +4 shield`); sfx('shield'); }
  if (card.ability.key === 'surge') { drawCards(owner, 1); notes.push(`${owner.name} draws 1`); }
  if (card.ability.key === 'mend' && won) {
    owner.life = Math.min(owner.maxLife, owner.life + 2); notes.push(`${owner.name} heals 2`); sfx('heal');
  }
  if (card.ability.key === 'trick' && lost && foe.energy > 0) {
    foe.energy--; owner.energy = Math.min(owner.maxEnergy, owner.energy + 1);
    notes.push(`${owner.name} steals 1⚡`);
  }
  return notes;
}
function resolveAndAdvance(playerCard, rivalCard) {
  const { player, rival } = S;
  const r = resolveTrick(playerCard, rivalCard, S.momentum, {
    round: S.round,
    playerMomentumBonus: relicAmount(run.relics, 'momentum', 1),
    playerSuitDamage: suitDamageBonus(run.relics, playerCard.suit),
  });
  S.lastTrick = { playerCard, rivalCard, pEff: r.pEff, rEff: r.rEff };
  player.discard.push(playerCard); rival.discard.push(rivalCard);
  let notes = [];
  if (r.winner === 'draw') {
    const bell = relicAmount(run.relics, 'draw-shield');
    if (bell) player.shield += bell;
    S.banner = `Draw ${r.pEff}–${r.rEff}! No damage.${bell ? ` Aegis Bell +${bell} shield.` : ''}`;
    logLine(`Round ${S.round}: ${playerCard.name} vs ${rivalCard.name} — draw.`);
    sfx('click');
  } else {
    const winner = r.winner === 'player' ? player : rival;
    const loser = r.winner === 'player' ? rival : player;
    const winCard = r.winner === 'player' ? playerCard : rivalCard;
    const { absorbed, lost } = applyDamage(loser, r.damage);
    winner.score += lost * 10 + 25 +
      (r.winner === 'player' ? relicAmount(run.relics, 'score') : 0);
    winner.tricksWon++;
    if (r.winner === 'player') {
      S.stats.dealt += lost; S.stats.bestTrick = Math.max(S.stats.bestTrick, lost);
      S.stats.suitWins[playerCard.suit]++;
      const bowl = relicAmount(run.relics, 'win-heal');
      if (bowl) player.life = Math.min(player.maxLife, player.life + bowl);
    } else {
      S.stats.taken += lost; S.stats.rivalSuitWins[rivalCard.suit]++;
    }
    S.momentum[r.winner] = winCard.suit;
    S.banner = r.winner === 'player'
      ? `You win ${r.pEff}–${r.rEff}! ${r.damage} damage${absorbed ? ` (${absorbed} shielded)` : ''}`
      : `${S.rivalDef.name} wins ${r.rEff}–${r.pEff}! You take ${r.damage}${absorbed ? ` (${absorbed} shielded)` : ''}`;
    logLine(`Round ${S.round}: ${playerCard.name} ${r.pEff} vs ${rivalCard.name} ${r.rEff} → ${lost} life lost.`);
    sfx(r.winner === 'player' ? 'win' : 'lose'); if (lost) sfx('hit');
  }
  notes = notes.concat(applyAbility(playerCard, player, rival, r.winner === 'player', r.winner === 'rival'));
  notes = notes.concat(applyAbility(rivalCard, rival, player, r.winner === 'rival', r.winner === 'player'));
  S.stats.abilities += notes.length;
  if (notes.length) logLine(notes.join(' · ') + '.');
  render();
  setTimeout(nextRound, 1050);
}
function nextRound() {
  const { player, rival } = S;
  if (rival.life <= 0) return endDuel(true, `${S.rivalDef.name}'s life is empty — the harbor cheers your name!`);
  if (player.life <= 0) return endDuel(false, `Your life is empty. ${S.rivalDef.name} keeps the harbor… this time.`);
  if (S.round >= MAX_ROUNDS) {
    const pTotal = player.life * 10 + player.score, rTotal = rival.life * 10 + rival.score;
    return endDuel(pTotal >= rTotal,
      `Twelve rounds done — final tally You ${pTotal} vs ${S.rivalDef.name} ${rTotal} (life×10 + score).`);
  }
  S.round++; S.discardsUsed = 0;
  for (const d of [player, rival]) {
    d.energy = Math.min(d.maxEnergy, d.energy + 2);
    if (d.hand.length < 7) drawCards(d, 1);
  }
  S.banner = 'Play a card!';
  busy = false; selected = 0;
  sfx('draw'); render();
}
function endDuel(won, line) {
  S.phase = 'over'; busy = false;
  const { player, rival } = S;
  if (won) {
    storageSet('saffron-wins', storageGet('saffron-wins', 0) + 1);
    if (S.mode === 'campaign')
      storageSet('saffron-unlocked', Math.max(storageGet('saffron-unlocked', 0), S.rivalIndex + 1));
    if (S.mode === 'endless') {
      S.streak++;
      storageSet('saffron-best-streak', Math.max(storageGet('saffron-best-streak', 0), S.streak));
    }
  } else if (S.mode === 'endless') S.streak = 0;
  $('screen-end').className = 'screen' + (won ? '' : ' loss');
  $('end-glyph').textContent = won ? '♛' : '⚓';
  $('end-title').textContent = won ? 'VICTORY!' : 'DEFEAT';
  $('end-line').textContent = line;
  $('end-stats').innerHTML = [
    [player.life + ' ♥', 'YOUR LIFE LEFT'], [rival.life + ' ♥', 'RIVAL LIFE'],
    [player.score, 'YOUR SCORE'], [`${player.tricksWon}–${rival.tricksWon}`, 'TRICKS WON'],
    [S.round, 'ROUNDS'],
  ].map(([v, k]) => `<div class="end-stat"><div class="v">${v}</div><div class="k">${k}</div></div>`).join('');
  // Run summary: the whole duel in one line — damage race, best trick,
  // suit record, abilities fired, relics carried.
  const st = S.stats;
  const suitLine = ['sun', 'wave', 'leaf']
    .map(k => `${SUITS[k].glyph} ${st.suitWins[k]}W`).join(' · ');
  $('end-summary').innerHTML =
    `⚔ dealt <b>${st.dealt}</b> · taken <b>${st.taken}</b> · best trick <b>${st.bestTrick}</b> dmg · ` +
    `${suitLine} · abilities fired <b>${st.abilities}</b> · discards <b>${st.discards}</b>` +
    (run.relics.length ? ` · relics ${run.relics.map(id => relicById(id).glyph).join(' ')}` : '');
  // Defeat analysis: name the suit that beat you, so the rematch has a plan.
  if (!won) {
    const worst = ['sun', 'wave', 'leaf']
      .reduce((a, k) => st.rivalSuitWins[k] > st.rivalSuitWins[a] ? k : a, 'sun');
    $('end-summary').innerHTML += `<br>What beat you: ${S.rivalDef.name}'s ` +
      `<b>${SUITS[worst].glyph} ${SUITS[worst].label}</b> won ${st.rivalSuitWins[worst]} tricks — ` +
      `answer it with ${SUITS[['sun', 'wave', 'leaf'].find(k => SUITS[k].beats === worst)].label} (+3 edge).`;
  }
  // Victory draft: pick 1 of 3 rarity-weighted relics for the rest of the run.
  run.drafted = false;
  const draftEl = $('end-draft');
  if (won && run.relics.length < RELICS.length) {
    const offer = draftOffer(run.relics, S.rng);
    draftEl.innerHTML = '<div class="draft-head">⚓ Harbor draft — keep 1 relic for the run:</div>' +
      offer.map(r => `<button class="draft-card" data-relic="${r.id}" style="border-color:${RARITY_COLOR[r.rarity]}">
        <span class="draft-glyph">${r.glyph}</span><span class="draft-name">${r.name}</span>
        <span class="draft-rarity" style="color:${RARITY_COLOR[r.rarity]}">${r.rarity.toUpperCase()}</span>
        <span class="draft-text">${r.text}</span></button>`).join('');
    draftEl.querySelectorAll('.draft-card').forEach(btn =>
      btn.addEventListener('click', () => {
        if (run.drafted) return;
        run.drafted = true;
        run.relics.push(btn.dataset.relic);
        draftEl.querySelectorAll('.draft-card').forEach(b =>
          b.classList.toggle('picked', b === btn));
        logLine(`Drafted ${relicById(btn.dataset.relic).name}.`);
        sfx('fanfare');
      }));
  } else if (won) {
    draftEl.innerHTML = '<div class="draft-head">⚓ Every harbor relic is yours.</div>';
  } else {
    // Counter-picks: the three cards that answer the suit that beat you.
    const worst = ['sun', 'wave', 'leaf']
      .reduce((a, k) => st.rivalSuitWins[k] > st.rivalSuitWins[a] ? k : a, 'sun');
    const counter = ['sun', 'wave', 'leaf'].find(k => SUITS[k].beats === worst);
    draftEl.innerHTML = `<div class="draft-head">⚓ Counter-picks vs ${SUITS[worst].label} — hold these ${SUITS[counter].label} cards for the rematch:</div>` +
      '<div class="counter-row">' + [9, 7, 5].map(v => {
        const c = makeCard(counter, v);
        return `<div class="card ${c.suit}">${cardHTML(c)}</div>`;
      }).join('') + '</div>';
  }
  $('btn-next').style.display = won && S.mode !== 'quick' ? '' : 'none';
  $('btn-next').textContent = S.mode === 'endless' ? `Next rival — streak ${S.streak} →`
    : S.rivalIndex + 1 < RIVALS.length ? `Next rival: ${RIVALS[S.rivalIndex + 1].name} →` : 'Champion rematch →';
  show('screen-end');
  sfx(won ? 'fanfare' : 'dirge');
}

// ---------- input ----------
$('btn-campaign').addEventListener('click', () => {
  run = { relics: [], wins: 0, drafted: false };
  sfx('click'); startDuel('campaign', Math.min(storageGet('saffron-unlocked', 0), RIVALS.length - 1));
});
$('btn-quick').addEventListener('click', () => {
  run = { relics: [], wins: 0, drafted: false };
  sfx('click'); startDuel('quick', 2);
});
$('btn-endless').addEventListener('click', () => {
  run = { relics: [], wins: 0, drafted: false };
  if (S) S.streak = 0; sfx('click'); startDuel('endless', 0);
});
$('btn-discard').addEventListener('click', () => { discardMode = !discardMode; sfx('click'); render(); });
$('btn-quit').addEventListener('click', () => { refreshTitle(); show('screen-title'); });
$('btn-menu').addEventListener('click', () => { refreshTitle(); show('screen-title'); });
$('btn-rematch').addEventListener('click', () => startDuel(S.mode, S.rivalIndex));
$('btn-next').addEventListener('click', () => {
  if (S.mode === 'endless')
    startDuel('endless', Math.min(S.rivalIndex + 1, RIVALS.length - 1), undefined,
              Math.min(24, S.player.life + 6));
  else startDuel('campaign', Math.min(S.rivalIndex + 1, RIVALS.length - 1));
});
$('btn-sound').addEventListener('click', () => {
  setMuted(!isMuted()); $('btn-sound').textContent = isMuted() ? '♪ Muted' : '♪ Sound';
});
document.addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  if (k === 'm') { $('btn-sound').click(); return; }
  if (!$('screen-table').classList.contains('active')) {
    if (k === 'enter' && $('screen-title').classList.contains('active')) $('btn-campaign').click();
    if (k === 'r' && S && $('screen-end').classList.contains('active')) startDuel(S.mode, S.rivalIndex);
    return;
  }
  if (k >= '1' && k <= '9') playCard(Number(k) - 1);
  else if (k === 'd') { discardMode = !discardMode; render(); }
  else if (k === 'r') startDuel(S.mode, S.rivalIndex);
  else if (k === 'arrowleft') { selected = Math.max(0, selected - 1); renderSelection(); }
  else if (k === 'arrowright') { selected = Math.min(S.player.hand.length - 1, selected + 1); renderSelection(); }
  else if (k === 'enter' || k === ' ') { e.preventDefault(); playCard(selected); }
});

// ---------- deterministic screenshot / playtest states ----------
function shotState(kind) {
  if (kind === 'title') {
    storageSet('saffron-unlocked', 2); storageSet('saffron-wins', 7);
    storageSet('saffron-best-streak', 3);
    refreshTitle(); show('screen-title'); return;
  }
  run = { relics: ['sun-charm', 'brass-compass'], wins: 2, drafted: false };
  startDuel(kind === 'win' ? 'campaign' : 'quick', 2, 20261218);
  S.player.hand = [makeCard('sun', 9), makeCard('wave', 7), makeCard('leaf', 5),
                   makeCard('sun', 4), makeCard('wave', 2), makeCard('leaf', 8)];
  S.rival.hand = [makeCard('leaf', 6), makeCard('sun', 3), makeCard('wave', 8),
                  makeCard('leaf', 2), makeCard('sun', 6), makeCard('wave', 4)];
  S.player.life = 19; S.rival.life = 17; S.player.shield = 4;
  S.player.score = 145; S.rival.score = 110; S.round = 5;
  S.player.tricksWon = 3; S.rival.tricksWon = 1; S.player.energy = 5;
  S.lastTrick = { playerCard: makeCard('wave', 8), rivalCard: makeCard('sun', 6), pEff: 11, rEff: 3 };
  S.banner = 'You win 11–3! WAVE douses SUN (+3)';
  S.log = ['Round 4: Deepwater Choir 11 vs Gilded Fox 3 → 8 life lost.',
           'Captain Saro: “Every tide owes me a debt.”',
           'Round 3: Briar Knight 5 vs Tide Ribbon 2 → 5 life lost.'];
  S.stats = { dealt: 21, taken: 9, bestTrick: 8,
              suitWins: { sun: 2, wave: 1, leaf: 0 },
              rivalSuitWins: { sun: 0, wave: 1, leaf: 0 }, abilities: 5, discards: 1 };
  if (kind === 'table') { render(); return; }
  if (kind === 'win') {
    S.rival.life = 0; S.player.score = 320; S.player.tricksWon = 7; S.rival.tricksWon = 3; S.round = 9;
    S.stats = { dealt: 34, taken: 11, bestTrick: 9,
                suitWins: { sun: 3, wave: 3, leaf: 1 },
                rivalSuitWins: { sun: 1, wave: 1, leaf: 1 }, abilities: 9, discards: 2 };
    endDuel(true, "Captain Saro's life is empty — the harbor cheers your name!");
  }
  if (kind === 'loss') {
    S.player.life = 0; S.rival.life = 9; S.player.score = 130; S.rival.score = 290;
    S.player.tricksWon = 3; S.rival.tricksWon = 7; S.round = 10;
    S.stats = { dealt: 14, taken: 31, bestTrick: 6,
                suitWins: { sun: 1, wave: 1, leaf: 1 },
                rivalSuitWins: { sun: 2, wave: 4, leaf: 1 }, abilities: 6, discards: 3 };
    endDuel(false, 'Your life is empty. Captain Saro keeps the harbor… this time.');
  }
}
const params = new URLSearchParams(location.search);
if (params.get('shot')) shotState(params.get('shot'));
else { refreshTitle(); show('screen-title'); }
// Headless balance simulator: plays a full duel synchronously with the same
// rules engine, rival AI and relic hooks as the table. Policies: 'strong'
// (best expected trick) and 'weak' (cheapest card) — used by playtests to
// prove both victory and defeat are reachable, and to sanity-check balance.
function simulateDuel(seed, rivalIndex = 2, policy = 'strong', relics = []) {
  const rng = mulberry32(seed);
  const rivalDef = RIVALS[Math.min(rivalIndex, RIVALS.length - 1)];
  const player = freshDuelist('You', 24 + relicAmount(relics, 'max-life'));
  player.shield = relicAmount(relics, 'start-shield');
  const rival = freshDuelist(rivalDef.name, rivalDef.life);
  player.deck = shuffled(buildDeck(), rng);
  rival.deck = shuffled(buildDeck(), rng);
  drawCards(player, 6 + relicAmount(relics, 'start-draw')); drawCards(rival, 6);
  const momentum = { player: null, rival: null };
  for (let round = 1; round <= MAX_ROUNDS; round++) {
    let affordable = player.hand.map((card, i) => ({ card, i }))
      .filter(({ card }) => card.cost <= player.energy);
    if (!affordable.length) {
      player.energy = Math.min(player.maxEnergy, player.energy + 2);
      affordable = player.hand.map((card, i) => ({ card, i }))
        .filter(({ card }) => card.cost <= player.energy);
      if (!affordable.length) break;
    }
    const pick = policy === 'weak'
      ? affordable.reduce((a, b) => b.card.value < a.card.value ? b : a)
      : affordable.reduce((a, b) => b.card.value + (momentum.player === b.card.suit ? 1 : 0) >
                                    a.card.value + (momentum.player === a.card.suit ? 1 : 0) ? b : a);
    const playerCard = player.hand.splice(pick.i, 1)[0];
    player.energy -= playerCard.cost;
    let idx = chooseRivalCard(rival, player,
      { momentum, round, depth: rivalDef.depth, noise: rivalDef.noise }, rng);
    if (idx < 0) idx = rival.hand.reduce((a, c, i) => c.cost < rival.hand[a].cost ? i : a, 0);
    const rivalCard = rival.hand.splice(idx, 1)[0];
    rival.energy = Math.max(0, rival.energy - rivalCard.cost);
    const r = resolveTrick(playerCard, rivalCard, momentum, {
      round, playerMomentumBonus: relicAmount(relics, 'momentum', 1),
      playerSuitDamage: suitDamageBonus(relics, playerCard.suit) });
    player.discard.push(playerCard); rival.discard.push(rivalCard);
    if (r.winner !== 'draw') {
      const winner = r.winner === 'player' ? player : rival;
      const loser = r.winner === 'player' ? rival : player;
      applyDamage(loser, r.damage);
      winner.tricksWon++;
      momentum[r.winner] = (r.winner === 'player' ? playerCard : rivalCard).suit;
      if (r.winner === 'player' && relicAmount(relics, 'win-heal'))
        player.life = Math.min(player.maxLife, player.life + relicAmount(relics, 'win-heal'));
    } else if (relicAmount(relics, 'draw-shield')) {
      player.shield += relicAmount(relics, 'draw-shield');
    }
    applyAbility(playerCard, player, rival, r.winner === 'player', r.winner === 'rival');
    applyAbility(rivalCard, rival, player, r.winner === 'rival', r.winner === 'player');
    if (rival.life <= 0) return { won: true, round, playerLife: player.life, rivalLife: 0 };
    if (player.life <= 0) return { won: false, round, playerLife: 0, rivalLife: rival.life };
    for (const d of [player, rival]) {
      d.energy = Math.min(d.maxEnergy, d.energy + 2);
      if (d.hand.length < 7) drawCards(d, 1);
    }
  }
  return { won: player.life >= rival.life, round: MAX_ROUNDS,
           playerLife: player.life, rivalLife: rival.life };
}

// Playtest hook: lets a headless bot drive real duels and read the outcome.
window.__saffron = { startDuel, playCard, simulateDuel, draftOffer,
                     get state() { return S; }, get run() { return run; } };
