// Scoring: a single game with golden point (no advantage), or a tie-break to 7 (win by 2).
const LABELS = ['0', '15', '30', '40'];

export class Score {
  constructor(mode = 'game', firstServer = 0) {
    this.mode = mode;
    this.first = firstServer;
    this.p = [0, 0];
    this.winner = -1;
  }

  get total() {
    return this.p[0] + this.p[1];
  }

  point(w) {
    if (this.winner >= 0) return { over: true, winner: this.winner };
    this.p[w]++;
    const a = this.p[w];
    const b = this.p[1 - w];
    // Golden point: at 40-40 the next point wins, so reaching 4 always wins the game.
    const over = this.mode === 'tiebreak' ? a >= 7 && a - b >= 2 : a >= 4;
    if (over) this.winner = w;
    return { over, winner: over ? w : -1 };
  }

  isGoldenPoint() {
    return this.mode === 'game' && this.p[0] === 3 && this.p[1] === 3;
  }

  label(i) {
    if (this.winner === i) return this.mode === 'game' ? 'GAME' : String(this.p[i]);
    return this.mode === 'tiebreak' ? String(this.p[i]) : LABELS[Math.min(this.p[i], 3)];
  }

  // One server for the whole game; in a tie-break 1 serve, then 2 each.
  server() {
    if (this.mode !== 'tiebreak') return this.first;
    return Math.floor((this.total + 1) / 2) % 2 === 0 ? this.first : 1 - this.first;
  }

  // Serve from the right (deuce) side on even point counts.
  fromRight() {
    return this.total % 2 === 0;
  }
}
