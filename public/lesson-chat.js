// Resolve only after the real reply. A possible engine line is not game history.
const openingReplies = new Map([
  [
    'e2e4 c7c5',
    'Black chose the Sicilian Defense. Your pawn controls d5, while the c5 pawn challenges d4. That’s the square to prepare for.',
  ],
  [
    'e2e4 e7e5',
    'Both sides have a pawn in the center. Look for a way to develop a piece while attacking e5.',
  ],
  [
    'e2e4 c7c6',
    'That’s the Caro-Kann. Your e-pawn controls d5, and Black is preparing to challenge it with a pawn supported by c6.',
  ],
  [
    'e2e4 e7e6',
    'The French Defense prepares ...d5. You can build a center with two pawns before Black challenges it.',
  ],
  [
    'd2d4 g8f6',
    'Black’s knight covers e4. Your pawn controls e5, so think about how to support a second pawn in the center.',
  ],
  [
    'd2d4 d7d5',
    'The two d-pawns block each other. Your c-pawn can challenge Black’s center without moving your d-pawn again.',
  ],
  [
    'e2e4 c7c5 g1f3 d7d6',
    'Your knight now supports d4. Black’s ...d6 covers e5. If you push d4 and Black captures there, which piece can recapture without exposing your queen?',
  ],
  [
    'e2e4 c7c5 g1f3 d7d6 d2d4 c5d4',
    'Black traded a flank pawn for your central pawn. This is where your knight on f3 helps. It can recapture on d4 without exposing the queen.',
  ],
  [
    'e2e4 c7c5 g1f3 d7d6 d2d4 b8c6',
    'Black left the tension between c5 and d4. Your d-pawn can now advance to d5 with an attack on the knight on c6.',
  ],
]);
const names = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const byLevel = new Map([
  [
    'e2e4 c7c5',
    [
      'Black chose the Sicilian Defense. Your pawn on e4 controls d5. Black’s pawn on c5 can take a white pawn that advances to d4.',
      'In the Sicilian Defense, ...c5 contests d4 without occupying the center. Compare preparing d4 with Nf3 against building a pawn center with c3.',
    ],
  ],
  [
    'e2e4 c7c6',
    [
      'In the Caro-Kann, the pawn on c6 protects d5. Black can push the d-pawn there to attack your pawn on e4.',
      'In the Caro-Kann, ...c6 prepares ...d5 without blocking the bishop on c8. Compare occupying d4 now with developing Nc3 first.',
    ],
  ],
  [
    'e2e4 e7e5',
    [
      'Black’s pawn on e5 has no defender. Which knight could attack it while moving toward the center?',
      'Compare Nf3, which attacks e5, with Bc4, which targets f7. Consider how each affects Black’s chance to play ...d5.',
    ],
  ],
  [
    'e2e4 c7c5 g1f3 d7d6',
    [
      'Your knight on f3 supports d4. If you move the pawn from d2 to d4 and Black takes it, your knight can take back.',
      'Nf3 supports d4. After ...d6, compare 3.d4 cxd4 4.Nxd4 with 3.Bb5+ Bd7. Which line gives Black less freedom to develop?',
    ],
  ],
  [
    'e2e4 c7c5 g1f3 d7d6 d2d4 c5d4',
    [
      'Black’s pawn took your pawn on d4. Both the knight on f3 and the queen on d1 can take back. The knight would move closer to the center.',
      'Compare Nxd4 with Qxd4. After Qxd4 Nc6, Black develops with tempo against your queen. Nxd4 leaves the queen at home.',
    ],
  ],
]);
export function withReply(lesson, board, start, moves, asked, context = {}) {
  const history = board.history({ verbose: true }),
    reply = history.at(-1),
    own = history.at(-2);
  if (!reply || board.isGameOver() || lesson.priority >= 300) return lesson;
  const path = start === new board.constructor().fen() && moves.length <= 6 && moves.join(' ');
  const { rating = 1500, recent = [] } = context;
  const band = rating < 1100 ? 0 : rating >= 1800 ? 1 : -1;
  const book = byLevel.get(path)?.[band] || openingReplies.get(path);
  const choose = (topic, text) => ({
    ...lesson,
    topic,
    text,
    question: text.includes('?'),
    alternatives: [],
  });
  if (book && (!asked || !book.includes('?')) && !recent.some((x) => x.text === book))
    return choose('opening', book);
  const who = reply.color === 'w' ? 'White' : 'Black';
  if (board.inCheck() && !board.isGameOver()) {
    const replies = board.moves({ verbose: true });
    const blocks = [...new Set(replies.filter((m) => m.piece !== 'k' && !m.captured).map((x) => x.to))];
    const escapes = replies.filter((m) => m.piece === 'k').map((m) => m.to);
    const takes = replies.filter((m) => m.captured);
    let text = who + ' gave check with ' + reply.san + '. ';
    if (replies.length === 1) text += 'Only ' + replies[0].san + ' is legal.';
    else if (takes.length)
      text +=
        'You can capture on ' +
        takes[0].to +
        '. Compare that with ' +
        replies.find((m) => m !== takes[0]).san +
        '.';
    else if (blocks.length)
      text += 'You can block on ' + blocks.join(' or ') + (escapes.length ? ' or move your king' : '') + '.';
    else text += 'Your king can escape to ' + escapes.join(' or ') + '.';
    return choose('defense', text);
  }
  const legal = board.moves({ verbose: true });
  // Only discuss the continuation if the opponent followed the engine line.
  // A legal recapture may lose material or overlook an immediate mate.
  const continuation = lesson.expected === reply.san ? lesson.continuation || [] : [];
  const next = legal.find((m) => m.san === continuation[0]);
  if (next?.san.endsWith('#')) {
    return choose(
      'mate',
      reply.san +
        ' allows mate in one. ' +
        (rating < 1100
          ? 'Look for a check with your ' + names[next.piece] + ' on ' + next.from + '.'
          : 'Find the check that closes every escape square.'),
    );
  }
  const recaptures = legal.filter((m) => m.captured && m.to === reply.to);
  if (reply.captured && recaptures.length && next && !recaptures.includes(next)) {
    return choose(
      'calculation',
      reply.san +
        ' took your ' +
        names[reply.captured] +
        '. Before taking back on ' +
        reply.to +
        ', ' +
        (rating < 1100
          ? 'look at your ' + names[next.piece] + ' on ' + next.from + '.'
          : 'calculate ' + continuation.slice(0, rating >= 1800 ? 3 : 2).join(' ') + '.'),
    );
  }
  if (reply.captured && recaptures.includes(next) && rating >= 1800 && continuation.length > 1) {
    return choose(
      'calculation',
      'After ' +
        reply.san +
        ', test ' +
        next.san +
        ' against ' +
        continuation[1] +
        (continuation[2] ? '. Evaluate the position after ' + continuation[2] + '.' : '.'),
    );
  }
  if (reply.promotion)
    return choose(
      'endgame',
      who +
        ' promoted on ' +
        reply.to +
        '. The new ' +
        names[reply.promotion] +
        ' can join the attack on your king.',
    );
  if (reply.captured && recaptures.length && rating < 1100) {
    const x = next || recaptures[0];
    return choose(
      'calculation',
      reply.san +
        ' took your ' +
        names[reply.captured] +
        '. Your ' +
        names[x.piece] +
        ' on ' +
        x.from +
        ' can take back on ' +
        x.to +
        '. Check whether that square is defended.',
    );
  }
  if (reply.captured && recaptures.length && !asked && !board.isGameOver()) {
    const responses = recaptures.map((m) => m.san);
    return choose(
      'calculation',
      who +
        ' took your ' +
        names[reply.captured] +
        ' with ' +
        reply.san +
        '. ' +
        (responses.length === 1
          ? 'Before playing ' + responses[0] + ', what would ' + who + ' have in reply?'
          : 'Compare ' + responses.slice(0, 2).join(' and ') + '. Which leaves your pieces better placed?'),
    );
  }
  if (reply.captured && own && (own.to === reply.to || reply.isEnPassant())) {
    if (!own.promotion && !reply.promotion && own.captured === reply.captured)
      return choose(
        'calculation',
        own.san +
          ' ' +
          reply.san +
          ' traded a ' +
          names[own.captured] +
          ' for a ' +
          names[reply.captured] +
          '. The material balance is unchanged. Check which lines opened up.',
      );
    return choose(
      'calculation',
      own.san +
        ' was met by ' +
        reply.san +
        '. ' +
        (recaptures.length
          ? 'A legal recapture is ' + recaptures[0].san + '.'
          : 'You have no immediate recapture on ' + reply.to + '.'),
    );
  }
  const targets = board
    .board()
    .flat()
    .filter(
      (x) =>
        x &&
        x.color !== reply.color &&
        'qrbn'.includes(x.type) &&
        board.attackers(x.square, reply.color).includes(reply.to),
    );
  targets.sort((a, b) => 'qrbn'.indexOf(a.type) - 'qrbn'.indexOf(b.type));
  // A defended piece can still be tied to the king. Prove the pin by
  // removing only that piece and checking the line from the last mover.
  if ('brq'.includes(reply.piece)) {
    const king = board.findPiece({ color: board.turn(), type: 'k' })[0];
    for (const x of targets) {
      const copy = new board.constructor(board.fen());
      copy.remove(x.square);
      if (copy.attackers(king, reply.color).includes(reply.to)) {
        const available = legal.filter((m) => m.from === x.square);
        return choose(
          'pins',
          reply.san +
            ' pins your ' +
            names[x.type] +
            ' on ' +
            x.square +
            ' to the king on ' +
            king +
            '. ' +
            (available.length
              ? 'It can still play ' + available[0].san + ' along the pin.'
              : 'It has no legal move until you break the pin.'),
        );
      }
    }
  }
  const loose = targets.find((x) => !board.isAttacked(x.square, x.color));
  if (loose && own && loose.square === own.to) {
    const counter = legal.filter((m) => m.from === loose.square && m.captured && 'qr'.includes(m.captured));
    if (counter.length)
      return choose(
        'tactics',
        reply.san +
          ' attacks your ' +
          names[loose.type] +
          ' on ' +
          loose.square +
          ', but it can take the ' +
          names[counter[0].captured] +
          ' on ' +
          counter[0].to +
          '. Check the reply before retreating.',
      );
  }
  if (loose)
    return choose(
      'loose',
      reply.san +
        ' attacks your ' +
        names[loose.type] +
        ' on ' +
        loose.square +
        '. It has no defender. Look for a way to move it, defend it or create a stronger threat.',
    );
  if (targets.length && reply.piece === 'p') {
    const victim = targets[0];
    const warning = reply.san + ' attacks your ' + names[victim.type] + ' on ' + victim.square + '. ';
    const captures = legal.filter((m) => m.captured && m.to === reply.to);
    const active = legal.filter((m) => m.from === victim.square && (m.captured || m.san.endsWith('+')));
    if (captures.length)
      return choose(
        'tactics',
        warning +
          'You can also remove the attacking pawn with ' +
          captures.map((m) => m.san).join(' or ') +
          '. Check the recapture first.',
      );
    if (active.length)
      return choose(
        'tactics',
        warning + 'Before retreating, calculate the forcing move ' + active[0].san + '.',
      );
    return choose(
      'tactics',
      warning + 'Even with a defender, trading that piece for a pawn would cost material.',
    );
  }
  if (reply.piece === 'p' && (reply.color === 'b' ? +reply.to[1] <= 3 : +reply.to[1] >= 6)) {
    const goal = reply.to[0] + (reply.color === 'b' ? '1' : '8');
    const dist = Math.abs(+reply.to[1] - +goal[1]);
    return choose(
      'endgame',
      who +
        '’s pawn on ' +
        reply.to +
        ' is ' +
        dist +
        ' step' +
        (dist === 1 ? '' : 's') +
        ' from promotion. Check whether you can control ' +
        goal +
        ' in time.',
    );
  }
  if (lesson.topic === 'race' && reply.piece === 'p')
    return choose(
      'endgame',
      who +
        ' advanced the pawn to ' +
        reply.to +
        '. Check the path to ' +
        reply.to[0] +
        (reply.color === 'w' ? '8' : '1') +
        ' before choosing your next move.',
    );
  if (
    own &&
    new board.constructor(reply.before).attackers(reply.from, own.color).includes(own.to) &&
    'qrbn'.includes(reply.piece)
  ) {
    return choose(
      'tactics',
      own.san +
        ' attacked the ' +
        names[reply.piece] +
        ' on ' +
        reply.from +
        '. ' +
        who +
        ' moved it to ' +
        reply.to +
        '. Check what it can reach from there.',
    );
  }
  if (reply.piece === 'p' && !reply.captured && 'cdef'.includes(reply.to[0])) {
    const contested = board
      .board()
      .flat()
      .find(
        (x) =>
          x &&
          x.color === board.turn() &&
          x.type === 'p' &&
          board.attackers(x.square, reply.color).includes(reply.to),
      );
    if (contested) {
      const take = legal.find((m) => m.from === contested.square && m.to === reply.to);
      const push = legal.find((m) => m.from === contested.square && !m.captured);
      if (take && push)
        return choose(
          'strategy',
          reply.san +
            ' challenges your pawn on ' +
            contested.square +
            '. Compare ' +
            take.san +
            ' with ' +
            push.san +
            (asked
              ? '. Check which files would open after the exchange.'
              : '. Which files would open after the exchange?'),
        );
    }
  }
  if (
    lesson.question ||
    (lesson.expected !== reply.san && ['calculation', 'comparison'].includes(lesson.topic))
  ) {
    if (!lesson.fallback) return lesson;
    if (lesson.fallback.topic === 'position' && lesson.expected !== reply.san && lesson.expected) {
      return choose(
        'comparison',
        who +
          ' chose ' +
          reply.san +
          '. Stockfish considered ' +
          lesson.expected +
          ' in the same position. Compare the threats each move creates.',
      );
    }
    return { ...lesson.fallback, phase: lesson.phase, alternatives: [] };
  }
  if (lesson.topic === 'fork' && own)
    return choose(
      'fork',
      own.san +
        ' attacked two targets. ' +
        who +
        ' answered with ' +
        reply.san +
        '. Look for a target that is still exposed.',
    );
  lesson = {
    ...lesson,
    alternatives: lesson.alternatives?.filter((x) => !x.question && x.topic !== 'calculation'),
  };
  return lesson;
}

// Optional on-device language model. It composes a lesson from verified clauses.
// No download, secret, network request, user text or arbitrary model prose.
export async function compose(lesson, context, model = globalThis.LanguageModel) {
  const candidates = [lesson, ...(lesson.alternatives || [])].filter(
    (c, i) => !i || !context.recent?.some((x) => x.text === c.text),
  );
  const allowQuestion =
    !lesson.question && !context.recent?.slice(-3).some((x) => x.question) && lesson.text.length < 130;
  if (!model || (!allowQuestion && candidates.length < 2) || lesson.priority >= 300) return lesson;
  const ctrl = new AbortController();
  let session, timer;
  const generate = async () => {
    if ((await model.availability()) !== 'available' || ctrl.signal.aborted) return lesson;
    session = await model.create({ signal: ctrl.signal });
    if (ctrl.signal.aborted) {
      session.destroy();
      return lesson;
    }
    const options = candidates.map(({ topic, text }, id) => ({ id, topic, text }));
    const result = await session.prompt(
      'You are a chess instructor. Choose one verified lesson for this student. Avoid repeating recent topics. Return JSON only with integer id and string question. ' +
        (allowQuestion
          ? 'Optionally write one short open question grounded in that lesson. Use only a square or piece mentioned there. Ask about a possible plan or a choice. Begin with How, What, Which or Where. Never assert anything or propose a move.'
          : 'Leave question empty.') +
        JSON.stringify({
          context: {
            ...context,
            recent: context.recent?.map(({ topic, question }) => ({ topic, question })),
          },
          options,
        }),
      { signal: ctrl.signal },
    );
    const { id, question } = JSON.parse(result);
    if (!Number.isInteger(id) || !candidates[id]) return lesson;
    const choice = candidates[id];
    const append = allowQuestion && !choice.text.includes('?') && groundedQuestion(question, choice.text);
    return {
      ...choice,
      text: append ? choice.text + ' ' + question : choice.text,
      phase: lesson.phase,
      source: 'device',
    };
  };
  try {
    return await Promise.race([
      generate(),
      new Promise((resolve) => {
        timer = setTimeout(() => resolve(lesson), 1100);
      }),
    ]);
  } catch {
    return lesson;
  } finally {
    clearTimeout(timer);
    ctrl.abort();
    session?.destroy();
  }
}

// Model prose can only supply a question in this limited grammar. It cannot
// invent a move, name an unsupported target, declare a threat or grade a move.
export function groundedQuestion(q, text) {
  if (typeof q !== 'string' || q.length > 90) return false;
  const shape =
    /^(?:How (?:could|would|might) you (?:use|support|improve|protect|challenge|attack|defend|develop|coordinate)|Which (?:piece|pawn) (?:could|would|might) (?:help|support|protect|challenge|attack|defend)|What (?:could|would) you do (?:with|about)|Where (?:could|would) you (?:move|place|develop)) (?:(?:the|your|that) )?(?:(pawn|rook|queen|king|knight|bishop)(?: on )?)?([a-h][1-8])?(?: next| first| now| from here)?\?$/;
  const match = q.match(shape);
  if (
    !match ||
    !(match[1] || match[2]) ||
    !text.toLowerCase().includes([match[1], match[2]].filter(Boolean).join(' on '))
  )
    return false;
  if (match[1] && match[2] && !q.includes(' on ')) return false;
  if (!match[1] && /(?:your |that |the |move |place |develop )/.test(q)) return false;
  return true;
}
