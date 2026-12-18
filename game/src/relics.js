// Saffron Harbor — harbor relics: the between-duel draft.
// After every victory the harbor offers three relics; you keep one for the
// rest of the run (campaign / endless streak / quick rematches). Relics are
// rarity-weighted, never offered twice in one run, and every effect is a
// real hook in the duel loop — start-of-duel, trick resolution, or economy.
export const RELICS = [
  { id: 'brass-compass', glyph: '🧭', name: 'Brass Compass', rarity: 'common',
    text: 'Start each duel with +2 shield.', hook: 'start-shield', amount: 2 },
  { id: 'saffron-sachet', glyph: '🟠', name: 'Saffron Sachet', rarity: 'common',
    text: '+3 max life, and heal 3 when drafted.', hook: 'max-life', amount: 3 },
  { id: 'tide-ledger', glyph: '📒', name: 'Tide Ledger', rarity: 'common',
    text: 'Winning a trick scores +15 extra.', hook: 'score', amount: 15 },
  { id: 'dock-hook', glyph: '🪝', name: 'Dock Hook', rarity: 'common',
    text: 'Discarding refunds +3⚡ instead of +2⚡.', hook: 'discard-energy', amount: 3 },
  { id: 'sun-charm', glyph: '☀', name: 'Sun Charm', rarity: 'rare',
    text: 'Your SUN cards deal +1 damage when they win.', hook: 'suit-damage', suit: 'sun', amount: 1 },
  { id: 'wave-charm', glyph: '≋', name: 'Wave Charm', rarity: 'rare',
    text: 'Your WAVE cards deal +1 damage when they win.', hook: 'suit-damage', suit: 'wave', amount: 1 },
  { id: 'leaf-charm', glyph: '❦', name: 'Leaf Charm', rarity: 'rare',
    text: 'Your LEAF cards deal +1 damage when they win.', hook: 'suit-damage', suit: 'leaf', amount: 1 },
  { id: 'storm-lantern', glyph: '🏮', name: 'Storm Lantern', rarity: 'rare',
    text: 'Start each duel with full energy (6⚡).', hook: 'start-energy', amount: 6 },
  { id: 'ferry-token', glyph: '🎟', name: 'Ferry Token', rarity: 'rare',
    text: 'Draw an extra card at the start of each duel.', hook: 'start-draw', amount: 1 },
  { id: 'mendicant-bowl', glyph: '🥣', name: 'Mendicant Bowl', rarity: 'epic',
    text: 'Heal 1 life every trick you win.', hook: 'win-heal', amount: 1 },
  { id: 'aegis-bell', glyph: '🔔', name: 'Aegis Bell', rarity: 'epic',
    text: 'Drawn tricks grant you +3 shield.', hook: 'draw-shield', amount: 3 },
  { id: 'wardens-key', glyph: '🗝', name: "Warden's Key", rarity: 'epic',
    text: 'Momentum is +2 instead of +1 for you.', hook: 'momentum', amount: 2 },
];
export const RARITY_WEIGHT = { common: 55, rare: 33, epic: 12 };
export const RARITY_COLOR = { common: '#9fd8ef', rare: '#ffd97a', epic: '#e39bff' };

export function relicById(id) { return RELICS.find(r => r.id === id) || null; }
export function hasRelic(owned, hook) {
  return owned.map(relicById).filter(r => r && r.hook === hook);
}
export function relicAmount(owned, hook, fallback = 0) {
  const found = hasRelic(owned, hook);
  return found.length ? Math.max(...found.map(r => r.amount)) : fallback;
}
export function suitDamageBonus(owned, suit) {
  return hasRelic(owned, 'suit-damage')
    .filter(r => r.suit === suit)
    .reduce((sum, r) => sum + r.amount, 0);
}

// Offer three distinct relics the run does not own yet, rarity-weighted.
// Deterministic for a given rng, so seeded drafts and screenshots reproduce.
export function draftOffer(owned, rng) {
  const pool = RELICS.filter(r => !owned.includes(r.id));
  const offer = [];
  while (offer.length < 3 && pool.length) {
    const total = pool.reduce((s, r) => s + RARITY_WEIGHT[r.rarity], 0);
    let roll = rng() * total;
    let pick = pool[pool.length - 1];
    for (const r of pool) { roll -= RARITY_WEIGHT[r.rarity]; if (roll <= 0) { pick = r; break; } }
    offer.push(pick);
    pool.splice(pool.indexOf(pick), 1);
  }
  return offer;
}
