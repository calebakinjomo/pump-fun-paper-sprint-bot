// pump-fun-paper-sprint-bot: a reserve-grower rider for agent-fun/replay/v2.
//
// The bot reads each hello batch as the replay unfolds, one batch at a time, and
// emits its buy/sell orders per slot: buy the first time a coin's real SOL reserve
// crosses 5 SOL, pyramid a little while it keeps growing, and exit on a stop-loss,
// a trailing stop, or an age limit. See strategy.ts for the evidence and the rules.

import { runBot } from './vendor/makefun-bot.ts';
import { createStrategy, DEFAULT_PARAMS } from './strategy.ts';

await runBot(createStrategy(DEFAULT_PARAMS));
