import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { Chess } from 'chess.js';
import { StockfishSession } from '../lib/stockfish.mjs';

test(
  'Stockfish uses 1600, respects engine boundaries and releases the cap for analysis',
  {
    skip: !existsSync(process.env.STOCKFISH_PATH || '/usr/games/stockfish'),
  },
  async () => {
    const engine = new StockfishSession();
    try {
      await engine.init();
      const fen = new Chess().fen();
      const commands = [];
      const send = engine.send.bind(engine);
      engine.send = (cmd) => {
        commands.push(cmd);
        send(cmd);
      };
      const run = (elo) => engine.analyze(fen, { elo, movetime: 100, multiPv: 1 });
      assert.equal((await run(1600)).effectiveElo, 1600);
      assert.ok(commands.includes('setoption name UCI_LimitStrength value true'));
      assert.ok(commands.includes('setoption name UCI_Elo value 1600'));
      assert.equal((await run(9999)).effectiveElo, engine.eloRange[1]);
      assert.equal((await run(500)).effectiveElo, engine.eloRange[0]);
      assert.equal((await run(null)).effectiveElo, null);
      assert.ok(commands.includes('setoption name UCI_LimitStrength value false'));
    } finally {
      engine.close();
    }
  },
);
