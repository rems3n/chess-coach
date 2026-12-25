# Coaching checks

Run `npm run eval:coach` with Stockfish installed. The Railway cron uses this command. Its 20 scenarios check board grounding, challenged moves, legal continuations, clarification, silence and selected response assertions. The same command then runs position tests for level, reply selection, repetition, pin detection, hints, conversation context and opponent strength. The process exits nonzero on failure. Legacy judge flags have no effect. A passing run does not certify teaching quality.

## Independent teaching review

Before describing the coach as equivalent to a titled instructor, collect 50 anonymized, consented decisions with learner level, clock, side, position, question, expected reply, actual reply and the full engine evidence. Sample ten each from openings, tactical defense, calculation, quiet planning and endings. Include both colors, several strength bands, multiple sound moves, uncertain evaluations and positions where silence is preferable.

Have a titled coach assess responses without seeing which system produced them. For each one, record factual accuracy, correct position, relevance, level, restraint, a useful follow-up and the first issue found. Reject any fabricated move or tactic. The proposed usefulness threshold is 45 of 50. Save disagreements and repeat failed cases after changes. Keep engine outages and skipped cases out of the denominator and report them separately.

Compare play against Maia and limited Stockfish with the names hidden. Ask players to rate opponent realism and challenge. Track complete games and early resignations separately. Compare later unassisted games with a similar control and skill level before making improvement claims.
