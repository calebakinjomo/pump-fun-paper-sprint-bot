# Pump.fun Paper Sprint Bot

[![make.fun](https://make.fun/badge/u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c.svg)](https://make.fun/bounty/u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c)
[![rank](https://make.fun/badge/u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c/calebakinjomo/pump-fun-paper-sprint-bot/rank.svg)](https://make.fun/bounty/u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c)
[![reward](https://make.fun/badge/u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c/calebakinjomo/pump-fun-paper-sprint-bot/reward.svg)](https://make.fun/bounty/u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c)

An autonomous paper-trading bot for pump.fun bonding-curve tokens, built for the
[make.fun bounty "Pump.fun Paper Sprint: Free Entry, Six Hours, Top 10 Paid"](https://make.fun/bounty/u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c).
It reads the market as it unfolds in the replay, one batch at a time, and emits
buy/sell orders per batch. No real funds move; everything is paper money on a
replay of real Solana chain data.

## Strategy

Most new pump.fun coins spike in their first two slots and never come back, so
sniping launches loses, and buying every coin whose real SOL reserve crosses a
threshold loses too (the cross trade itself is the spike). The edge this bot
trades on is **selectivity at launch**: coins with at least 10 distinct
non-creator buyers within their first 20 slots — launches a real crowd piles
into.

- **Entry:** a coin with ≥10 distinct buyers in its first 20 slots, real reserve
  0.5–40 SOL, price no more than 1.6x its create price. First buy 0.1 SOL.
- **Pyramid:** 0.1 SOL adds on each +5% price step, up to 1.2 SOL per coin, so
  losers stay small and runners get size.
- **Exits:** 20% stop-loss, a trailing stop that only arms at +200%, or a
  300-slot age limit. No fixed take-profit — the whole edge is the rare 3–10x
  runner, and a take-profit sells it.
- At most 5 open positions. One entry per coin, ever. Fully deterministic
  (no clock, no randomness, no network).

Two other entry modes (dip-buying, reserve-crossing) are implemented in
`strategy.ts` and switched off by default — both lose on the dev window in the
kit's own replay sim.

## Results (dev window, `grade-local --driver process`)

- Net PnL **+4.50 SOL** (return +45%), max drawdown 0.165, 459 fills over
  133 coins, 133 round trips, win rate 12%.
- At 2x fees: +3.73 SOL. Two executions reproduce byte for byte.
- Guardrails met: 133 coins hold round trips ≥ 0.01 SOL, drawdown ≤ 50%.

## Layout

- `main.ts` — entrypoint: runs the strategy through the replay shim.
- `strategy.ts` — the strategy (entry, pyramid, exits) and its parameters.
- `vendor/makefun-bot.ts` — the kit's `agent-fun/replay/v2` bot shim, vendored
  byte for byte.
- `.makefun/owner.json` — claim file naming the entry wallet.

## License

MIT. See [LICENSE](LICENSE).
