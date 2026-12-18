// Saffron Harbor — card definitions and the pure rules engine.
// Three suits form a cycle: Sun scorches Leaf, Leaf drinks Wave, Wave douses Sun.
export const SUITS = {
  sun:  { key: 'sun',  label: 'SUN',  glyph: '☀', beats: 'leaf', color: '#f5a623', deep: '#8a4b08' },
  wave: { key: 'wave', label: 'WAVE', glyph: '≋', beats: 'sun',  color: '#2e9fd8', deep: '#0d4a6e' },
  leaf: { key: 'leaf', label: 'LEAF', glyph: '❦', beats: 'wave', color: '#4caf6d', deep: '#14532d' },
};
export const SUIT_KEYS = Object.keys(SUITS);

// One original name per suit/value pair (27 unique cards per deck).
const NAMES = {
  sun:  ['Cinder Sparrow','Dawn Lantern','Kiln Sprite','Saffron Kite','Noon Bell','Gilded Fox','Solar Anvil','Harbor Beacon','Crown of Noon'],
  wave: ['Puddle Imp','Tide Ribbon','Brine Archer','Mist Ferryman','Current Dancer','Pearl Diver','Storm Petrel','Deepwater Choir','Leviathan Bell'],
  leaf: ['Moss Button','Fern Archer','Orchard Wisp','Briar Knight','Canopy Drummer','Verdant Stag','Rootbound Giant','Elder Treant','Worldtree Heart'],
};

// One flavor line per named card, shown on the card face and in the log.
const FLAVOR = {
  sun:  ['first spark on the pier', 'lights the way home', 'small fire, big opinions',
         'rides the noon thermal', 'rings when the tide turns', 'steals glances, then tricks',
         'forged where the sun rests', 'every ship steers by it', 'noon, crowned and patient'],
  wave: ['barely a splash, mostly intent', 'ties the harbor together', 'arrows of brine and spite',
         'the fare is one secret', 'dances only downstream', 'dives where light gives up',
         'screams before the storm', 'a choir heard through hulls', 'rings from the deep'],
  leaf: ['soft landing, hard lesson', 'arrows fletched with fern', 'haunts the orchard rows',
         'thorns first, questions later', 'drums the canopy awake', 'antlers full of spring',
         'roots remember every duel', 'older than the harbor', 'the first tree, still beating'],
};
export function flavorFor(suit, value) { return FLAVOR[suit][value - 1]; }

// Ability bands by value: low cards are comeback tricks, high cards are aegis plays.
export function abilityFor(value) {
  if (value >= 9) return { key: 'aegis', label: 'AEGIS', text: '+4 shield' };
  if (value >= 7) return { key: 'surge', label: 'SURGE', text: 'draw 1 card' };
  if (value >= 4) return { key: 'mend',  label: 'MEND',  text: 'heal 2 on win' };
  return { key: 'trick', label: 'TRICK', text: 'steal 1 energy on loss' };
}
export function costFor(value) { return value <= 3 ? 1 : value <= 6 ? 2 : 3; }

export function makeCard(suit, value) {
  return { id: suit + '-' + value, suit, value, name: NAMES[suit][value - 1],
           flavor: flavorFor(suit, value),
           cost: costFor(value), ability: abilityFor(value) };
}
export function buildDeck() {
  const deck = [];
  for (const suit of SUIT_KEYS) for (let v = 1; v <= 9; v++) deck.push(makeCard(suit, v));
  return deck;
}
// Deterministic PRNG so seeded duels and screenshot states reproduce exactly.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function shuffled(deck, rng) {
  const out = deck.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
export function suitAdvantage(attackerSuit, defenderSuit) {
  if (SUITS[attackerSuit].beats === defenderSuit) return 3;
  if (SUITS[defenderSuit].beats === attackerSuit) return -3;
  return 0;
}
// Effective strength of a card in a trick, including the suit cycle and a
// momentum bonus when a duelist repeats the suit they last won with.
export function effectiveValue(card, foeCard, momentumSuit, momentumBonus = 1) {
  let v = card.value + suitAdvantage(card.suit, foeCard.suit);
  if (momentumSuit === card.suit) v += momentumBonus;
  return v;
}
// Harbor fatigue: from round 9 the loser of a trick takes +1 extra damage,
// so late duels always close instead of stalling to the tally.
export function fatigueBonus(round) { return round >= 9 ? 1 : 0; }
// Pure trick resolution: returns winner ('player' | 'rival' | 'draw'),
// both effective values, and the damage the loser takes before shield.
// opts: { round, playerMomentumBonus, playerSuitDamage } — relic hooks.
export function resolveTrick(playerCard, rivalCard, momentum, opts = {}) {
  const pEff = effectiveValue(playerCard, rivalCard, momentum.player,
                              opts.playerMomentumBonus ?? 1);
  const rEff = effectiveValue(rivalCard, playerCard, momentum.rival);
  if (pEff === rEff) return { winner: 'draw', pEff, rEff, damage: 0 };
  const winner = pEff > rEff ? 'player' : 'rival';
  let damage = Math.abs(pEff - rEff) + 2 + fatigueBonus(opts.round ?? 1);
  if (winner === 'player') damage += opts.playerSuitDamage ?? 0;
  return { winner, pEff, rEff, damage };
}
// Apply damage through shield first; returns the life actually lost.
export function applyDamage(duelist, damage) {
  const absorbed = Math.min(duelist.shield, damage);
  duelist.shield -= absorbed;
  const lost = damage - absorbed;
  duelist.life = Math.max(0, duelist.life - lost);
  return { absorbed, lost };
}
export function freshDuelist(name, life) {
  return { name, life, maxLife: life, shield: 0, energy: 4, maxEnergy: 6,
           hand: [], deck: [], discard: [], score: 0, tricksWon: 0 };
}
export function drawCards(duelist, count) {
  const drawn = [];
  for (let i = 0; i < count; i++) {
    if (duelist.deck.length === 0 && duelist.discard.length > 0) {
      duelist.deck = duelist.discard.splice(0).reverse();
    }
    if (duelist.deck.length === 0) break;
    const card = duelist.deck.pop();
    duelist.hand.push(card); drawn.push(card);
  }
  return drawn;
}
