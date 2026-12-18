# Saffron Harbor — Duel of Three Tides

[![make.fun · best-card-game-20261218-0000](https://make.fun/badge/best-card-game-20261218-0000.svg)](https://make.fun/bounty/best-card-game-20261218-0000?utm_source=github&utm_medium=readme&utm_campaign=best-card-game-20261218-0000)
[![rank](https://make.fun/badge/best-card-game-20261218-0000/nexrodestro/saffron-harbor/rank.svg)](https://make.fun/bounty/best-card-game-20261218-0000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-card-game-20261218-0000)
[![reward](https://make.fun/badge/best-card-game-20261218-0000/nexrodestro/saffron-harbor/reward.svg)](https://make.fun/bounty/best-card-game-20261218-0000?utm_source=github&utm_medium=readme&utm_campaign=best-card-game-20261218-0000)

![License: MIT](https://img.shields.io/badge/license-MIT-green)
![make.fun](https://img.shields.io/badge/make.fun-best--card--game-blue)

An original trick-duelling card game for the desktop browser, built for the
make.fun competition **best-card-game-20261218-0000**:
https://make.fun/bounty/best-card-game-20261218-0000

Three suits form a cycle — **☀ SUN** scorches **❦ LEAF**, **❦ LEAF** drinks
**≋ WAVE**, **≋ WAVE** douses **☀ SUN** (suit edge +3). Each round you and a
harbor rival play one card from a 27-card deck (values 1–9, energy cost 1–3);
the higher effective strength wins the trick and deals the gap +2 damage.
Ability bands add depth: **9** Aegis shield, **7–8** Surge draw, **4–6** Mend
heal, **1–3** Trick steals energy on a loss. Repeating a winning suit earns
momentum +1. Discard once per round to recharge energy.

## Relic draft, intent & fatigue
Win a duel and the harbor offers a **draft of 3 relics** (12 total,
common/rare/epic, rarity-weighted, never twice in one run): suit charms,
shield bells, momentum keys and more, carried through the campaign or
streak. The table telegraphs the rival's **intent** — the suit their hand
threatens most — and from round 9 **harbor fatigue** adds +1 damage so
duels close instead of stalling. Every duel ends with a run summary
(damage race, best trick, suit record, abilities fired); defeat names the
suit that beat you and its counter. The title screen shows the full
**campaign map**: five rivals with life totals and AI tiers.

## Modes
- **Campaign** — five rivals (Pippa the Porter → The Harbor Warden), rising
  life and AI depth, progression saved locally.
- **Quick Duel** — one duel against Captain Saro.
- **Endless Streak** — win, heal a little, face a stronger rival.

The rival AI never peeks at your hand: it scores every affordable card against
the distribution of cards you could still hold, weighing expected damage,
lethal lines, energy efficiency and shield timing (deeper rivals add a
one-ply follow-up evaluation).

## Play
Open `game/index.html` in desktop Chrome, or serve it:

```
node serve.ts   # http://localhost:8080
```

Mouse or keyboard: `1`–`6` play a card, `←`/`→` + `Enter` select, `D`
discard mode, `M` sound, `R` restart. Fully offline, no network requests;
sound is synthesized with WebAudio.

## Build the entry
```
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```
Writes `game/`, `screenshots/` and `dossier.json` deterministically.
