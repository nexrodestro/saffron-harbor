// Saffron Harbor — rival AI. It never peeks at the player's hand: it scores
// every affordable card against the distribution of cards the player could
// still hold (full 27-card deck minus everything already seen), weighing
// expected damage, lethal lines, energy efficiency, shield timing and the
// value of keeping a high card for a later trick.
import { SUIT_KEYS, makeCard, resolveTrick } from './cards.js';

export const RIVALS = [
  { name: 'Pippa the Porter', title: 'Dockside duelist', life: 20, depth: 0, noise: 3.2, glyph: '⚓', hue: '#2e9fd8',
    taunt: 'Mind the crates, friend — and my cards.' },
  { name: 'Brother Fenwick', title: 'Leaf-cloister monk', life: 23, depth: 1, noise: 2.0, glyph: '❦', hue: '#4caf6d',
    taunt: 'The canopy bends, but it does not break.' },
  { name: 'Captain Saro', title: 'Wave-rider corsair', life: 26, depth: 1, noise: 1.2, glyph: '≋', hue: '#35c4c4',
    taunt: 'Every tide owes me a debt. Pay up.' },
  { name: 'Madame Vesper', title: 'Sun-court duellist', life: 29, depth: 2, noise: 0.6, glyph: '☀', hue: '#f5a623',
    taunt: 'I have already seen how this trick ends.' },
  { name: 'The Harbor Warden', title: 'Keeper of Three Tides', life: 34, depth: 2, noise: 0.15, glyph: '♜', hue: '#c86dd7',
    taunt: 'Three tides turn. All of them turn against you.' },
];

// Cards the player might still hold: the whole deck minus seen discards.
export function unseenPlayerCards(seenIds) {
  const pool = [];
  for (const suit of SUIT_KEYS) for (let v = 1; v <= 9; v++) {
    const card = makeCard(suit, v);
    if (!seenIds.has(card.id)) pool.push(card);
  }
  return pool;
}

// Expected outcome of playing `card` into an unknown opposing card.
export function expectedOutcome(card, pool, momentum) {
  let dealt = 0, taken = 0, wins = 0;
  for (const foe of pool) {
    const r = resolveTrick(foe, card, { player: momentum.player, rival: momentum.rival });
    if (r.winner === 'rival') { dealt += r.damage; wins++; }
    else if (r.winner === 'player') taken += r.damage;
  }
  const n = Math.max(1, pool.length);
  return { dealt: dealt / n, taken: taken / n, winRate: wins / n };
}

export function scoreCandidate(card, ctx) {
  const exp = expectedOutcome(card, ctx.pool, ctx.momentum);
  let score = exp.dealt * 2.1 - exp.taken * 1.7 + exp.winRate * 2.4;
  score -= card.cost * 0.55;                       // energy efficiency
  if (exp.dealt >= ctx.playerLife) score += 6;     // lethal pressure
  if (card.ability.key === 'aegis' && ctx.rivalLife <= 12) score += 2.2; // shield when hurt
  if (card.ability.key === 'surge' && ctx.rivalHandSize <= 3) score += 1.4;
  if (card.value >= 8 && ctx.round < 4) score -= 1.1;  // keep finishers early
  if (card.value <= 3 && ctx.rivalLife > ctx.playerLife) score += 0.7; // cheap trick while ahead
  if (ctx.momentum.rival === card.suit) score += 0.8;  // ride momentum
  return score;
}

// Readable intent: the suit the rival's hand threatens most right now,
// weighted by card value and affordability. The table telegraphs it, so
// counter-play is a real decision instead of a guess — the AI still picks
// its actual card by expected value, intent only reports the pressure.
export function rivalIntent(rival) {
  const pressure = { sun: 0, wave: 0, leaf: 0 };
  for (const card of rival.hand)
    pressure[card.suit] += card.value * (card.cost <= rival.energy ? 1 : 0.35);
  const suit = SUIT_KEYS.reduce((a, k) => pressure[k] > pressure[a] ? k : a, 'sun');
  const strongest = rival.hand.filter(c => c.suit === suit)
    .reduce((m, c) => Math.max(m, c.value), 0);
  return { suit, pressure: Math.round(pressure[suit]), strongest };
}

// Choose a card index, or -1 to discard-and-recharge when nothing is playable
// or every play is deeply losing at higher depth.
export function chooseRivalCard(rival, player, state, rng) {
  const affordable = rival.hand
    .map((card, index) => ({ card, index }))
    .filter(({ card }) => card.cost <= rival.energy);
  if (affordable.length === 0) return -1;
  const seen = new Set([...player.discard, ...rival.discard].map(c => c.id));
  const pool = unseenPlayerCards(seen);
  const ctx = { pool, momentum: state.momentum, playerLife: player.life,
                rivalLife: rival.life, rivalHandSize: rival.hand.length, round: state.round };
  let best = null;
  for (const { card, index } of affordable) {
    let score = scoreCandidate(card, ctx);
    if (state.depth >= 2) {
      // One ply deeper: value the best follow-up the remaining hand allows.
      const rest = rival.hand.filter((_, i) => i !== index && rival.hand[i].cost <= rival.energy - card.cost + 2);
      if (rest.length) score += 0.35 * Math.max(...rest.map(c => scoreCandidate(c, ctx)));
    }
    score += (rng() - 0.5) * 2 * state.noise;
    if (!best || score > best.score) best = { index, score };
  }
  if (state.depth >= 1 && best.score < -3.4 && rival.hand.length > 2) return -1;
  return best.index;
}
