// ===== Shared game state (single source of truth) =====

export const G = {
  scene: null, camera: null, renderer: null, clock: null,
  world: null, entities: null, combat: null, ai: null, ui: null, audio: null,
  nations: [], player: null, playerId: 0,
  time: 0, speed: 1, paused: false, started: false, gameOver: false, winner: null,
  selected: [], controlGroups: [null, null, null, null, null, null, null, null, null],
  buildMode: null,           // building type being placed
  mouse: { x: 0, y: 0, down: false, rdown: false, sx: 0, sy: 0 },
  keys: {},
  stats: { kills: 0, losses: 0, built: 0, missiles: 0 },
  difficulty: 'normal',
  fogGrid: null, fogW: 0, fogH: 0,
  camTarget: null,
};

export function resetState() {
  G.time = 0; G.speed = 1; G.paused = false; G.gameOver = false; G.winner = null;
  G.selected = []; G.buildMode = null; G.controlGroups = [null, null, null, null, null, null, null, null, null];
  G.stats = { kills: 0, losses: 0, built: 0, missiles: 0 };
  G.nations = []; G.player = null;
}
