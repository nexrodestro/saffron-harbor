// Saffron Harbor — game state, rendering, input, modes and progression.
import { SUITS, buildDeck, shuffled, mulberry32, resolveTrick, applyDamage,
         freshDuelist, drawCards, makeCard } from './cards.js';
import { RIVALS, chooseRivalCard } from './ai.js';
import { sfx, setMuted, isMuted } from './audio.js';

const $ = id => document.getElementById(id);
const MAX_ROUNDS = 12;
let S = null;              // duel state
let discardMode = false;
let busy = false;
let selected = 0;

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
  $('title-record').textContent = `Duels won: ${wins} · best streak: ${streak}`;
}

// ---------- duel setup ----------
function startDuel(mode, rivalIndex, seed, carryLife) {
  const rivalDef = RIVALS[Math.min(rivalIndex, RIVALS.length - 1)];
  const rng = mulberry32(seed ?? (Date.now() % 2147483647));
  const player = freshDuelist('You', 24);
  if (carryLife) { player.life = carryLife; }
  const rival = freshDuelist(rivalDef.name, rivalDef.life + (mode === 'endless' ? Math.max(0, rivalIndex - 4) * 3 : 0));
  player.deck = shuffled(buildDeck(), rng);
  rival.deck = shuffled(buildDeck(), rng);
  drawCards(player, 6); drawCards(rival, 6);
  S = { mode, rivalIndex, rivalDef, player, rival, rng, round: 1, phase: 'play',
        momentum: { player: null, rival: null }, lastTrick: null, banner: 'Play a card!',
        log: [`${rivalDef.name}: “${rivalDef.taunt}”`], discardsUsed: 0, streak: S?.streak || 0 };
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
    player.hand.splice(index, 1); player.discard.push(card);
    player.energy = Math.min(player.maxEnergy, player.energy + 2);
    drawCards(player, 1); S.discardsUsed++; discardMode = false;
    S.banner = `Discarded ${card.name}: +2⚡, drew 1. Now play!`;
    logLine(`You discard ${card.name} (+2⚡).`);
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
  const r = resolveTrick(playerCard, rivalCard, S.momentum);
  S.lastTrick = { playerCard, rivalCard, pEff: r.pEff, rEff: r.rEff };
  player.discard.push(playerCard); rival.discard.push(rivalCard);
  let notes = [];
  if (r.winner === 'draw') {
    S.banner = `Draw ${r.pEff}–${r.rEff}! No damage.`;
    logLine(`Round ${S.round}: ${playerCard.name} vs ${rivalCard.name} — draw.`);
    sfx('click');
  } else {
    const winner = r.winner === 'player' ? player : rival;
    const loser = r.winner === 'player' ? rival : player;
    const winCard = r.winner === 'player' ? playerCard : rivalCard;
    const { absorbed, lost } = applyDamage(loser, r.damage);
    winner.score += lost * 10 + 25; winner.tricksWon++;
    S.momentum[r.winner] = winCard.suit;
    S.banner = r.winner === 'player'
      ? `You win ${r.pEff}–${r.rEff}! ${r.damage} damage${absorbed ? ` (${absorbed} shielded)` : ''}`
      : `${S.rivalDef.name} wins ${r.rEff}–${r.pEff}! You take ${r.damage}${absorbed ? ` (${absorbed} shielded)` : ''}`;
    logLine(`Round ${S.round}: ${playerCard.name} ${r.pEff} vs ${rivalCard.name} ${r.rEff} → ${lost} life lost.`);
    sfx(r.winner === 'player' ? 'win' : 'lose'); if (lost) sfx('hit');
  }
  notes = notes.concat(applyAbility(playerCard, player, rival, r.winner === 'player', r.winner === 'rival'));
  notes = notes.concat(applyAbility(rivalCard, rival, player, r.winner === 'rival', r.winner === 'player'));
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
  $('btn-next').style.display = won && S.mode !== 'quick' ? '' : 'none';
  $('btn-next').textContent = S.mode === 'endless' ? `Next rival — streak ${S.streak} →`
    : S.rivalIndex + 1 < RIVALS.length ? `Next rival: ${RIVALS[S.rivalIndex + 1].name} →` : 'Champion rematch →';
  show('screen-end');
  sfx(won ? 'fanfare' : 'dirge');
}

// ---------- input ----------
$('btn-campaign').addEventListener('click', () => {
  sfx('click'); startDuel('campaign', Math.min(storageGet('saffron-unlocked', 0), RIVALS.length - 1));
});
$('btn-quick').addEventListener('click', () => { sfx('click'); startDuel('quick', 2); });
$('btn-endless').addEventListener('click', () => { if (S) S.streak = 0; sfx('click'); startDuel('endless', 0); });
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
  if (kind === 'title') { refreshTitle(); show('screen-title'); return; }
  startDuel('quick', 2, 20261218);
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
  if (kind === 'table') { render(); return; }
  if (kind === 'win') {
    S.rival.life = 0; S.player.score = 320; S.player.tricksWon = 7; S.rival.tricksWon = 3; S.round = 9;
    endDuel(true, "Captain Saro's life is empty — the harbor cheers your name!");
  }
  if (kind === 'loss') {
    S.player.life = 0; S.rival.life = 9; S.player.score = 130; S.rival.score = 290;
    S.player.tricksWon = 3; S.rival.tricksWon = 7; S.round = 10;
    endDuel(false, 'Your life is empty. Captain Saro keeps the harbor… this time.');
  }
}
const params = new URLSearchParams(location.search);
if (params.get('shot')) shotState(params.get('shot'));
else { refreshTitle(); show('screen-title'); }
// Playtest hook: lets a headless bot drive real duels and read the outcome.
window.__saffron = { startDuel, playCard, get state() { return S; } };
