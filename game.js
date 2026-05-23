'use strict';

// ─────────────────────────────────────────────
//  Constants
// ─────────────────────────────────────────────
const canvas = document.getElementById('c');
const ctx    = canvas.getContext('2d');
const W      = 680;
const H      = 420;
const TILE   = 20;
const COLS   = W / TILE;   // 34
const ROWS   = H / TILE;   // 21

// ─────────────────────────────────────────────
//  Zone definitions
// ─────────────────────────────────────────────
const ZONES = [
  {
    name:          'Cave of Hunger',
    monsterSpeed:  0.85,
    foodCount:     7,
    obstacleCount: 18,
    bgTint:        'rgba(58, 26, 0, 0.35)',
  },
  {
    name:          'Cursed Tunnels',
    monsterSpeed:  1.35,
    foodCount:     9,
    obstacleCount: 26,
    bgTint:        'rgba(0, 26, 58, 0.35)',
  },
  {
    name:          'The Final Vault',
    monsterSpeed:  1.9,
    foodCount:     5,
    obstacleCount: 33,
    bgTint:        'rgba(26, 0, 26, 0.35)',
  },
];

const FOODS       = ['🍖', '🍄', '💎', '🪙', '🍯', '🫙', '🔮'];
const FOOD_SCORES = [  10,   15,   50,   30,   20,   25,  100];

// ─────────────────────────────────────────────
//  Game state
// ─────────────────────────────────────────────
let game   = null;
let animId = null;
const keys = {};

// ─────────────────────────────────────────────
//  Utility helpers
// ─────────────────────────────────────────────
function rand(a, b)      { return Math.floor(Math.random() * (b - a)) + a; }
function randFloat(a, b) { return Math.random() * (b - a) + a; }
function dist(a, b)      { return Math.hypot(a.x - b.x, a.y - b.y); }

// ─────────────────────────────────────────────
//  Zone initialisation
// ─────────────────────────────────────────────
function initZone(zoneIdx) {
  const zone      = ZONES[zoneIdx];
  const obstacles = new Set();

  /* ── Obstacle placement (clustered rocks) ── */
  for (let i = 0; i < zone.obstacleCount; i++) {
    let x = rand(1, COLS - 1);
    let y = rand(1, ROWS - 1);
    const clusterLen = rand(1, 5);
    const dirs = [[1,0],[-1,0],[0,1],[0,-1]];
    for (let d = 0; d < clusterLen; d++) {
      obstacles.add(`${x},${y}`);
      const [dx, dy] = dirs[rand(0, 4)];
      x = Math.max(0, Math.min(COLS - 1, x + dx));
      y = Math.max(0, Math.min(ROWS - 1, y + dy));
    }
  }

  /* ── Find a free tile ── */
  function freeTile() {
    for (let t = 0; t < 1000; t++) {
      const x = rand(1, COLS - 1);
      const y = rand(1, ROWS - 1);
      if (!obstacles.has(`${x},${y}`)) return { x, y };
    }
    return { x: 1, y: 1 };
  }

  /* ── Player ── */
  const pTile  = freeTile();
  obstacles.delete(`${pTile.x},${pTile.y}`);
  const player = {
    x:         pTile.x,
    y:         pTile.y,
    px:        pTile.x * TILE,
    py:        pTile.y * TILE,
    hp:        game ? game.player.hp : 100,
    lastHit:   -999,
    flashTimer: 0,
  };

  /* ── Exit portal (placed far from player) ── */
  let exit;
  for (let t = 0; t < 300; t++) {
    const candidate = freeTile();
    if (dist(
      { x: candidate.x * TILE, y: candidate.y * TILE },
      { x: player.px,          y: player.py }
    ) > 200) { exit = candidate; break; }
  }
  if (!exit) exit = freeTile();
  obstacles.delete(`${exit.x},${exit.y}`);

  /* ── Food items ── */
  const foods = [];
  for (let i = 0; i < zone.foodCount; i++) {
    const t  = freeTile();
    const fi = rand(0, FOODS.length);
    foods.push({
      x:     t.x,
      y:     t.y,
      emoji: FOODS[fi],
      score: FOOD_SCORES[fi],
      bob:   randFloat(0, Math.PI * 2),
    });
  }

  /* ── Monster ── */
  let monsterTile;
  for (let t = 0; t < 300; t++) {
    const candidate = freeTile();
    if (dist(
      { x: candidate.x * TILE, y: candidate.y * TILE },
      { x: player.px,          y: player.py }
    ) > 180) { monsterTile = candidate; break; }
  }
  if (!monsterTile) monsterTile = freeTile();

  const monster = {
    x:         monsterTile.x,
    y:         monsterTile.y,
    px:        monsterTile.x * TILE,
    py:        monsterTile.y * TILE,
    speed:     zone.monsterSpeed,
    roarTimer: 0,
  };

  return {
    zoneIdx,
    zone,
    obstacles,
    player,
    exit,
    foods,
    monster,
    particles: [],
    score:     game ? game.score : 0,
    t:         0,
  };
}

// ─────────────────────────────────────────────
//  Particle system
// ─────────────────────────────────────────────
function addParticles(x, y, color, count = 8) {
  for (let i = 0; i < count; i++) {
    const angle = randFloat(0, Math.PI * 2);
    const speed = randFloat(1, 4);
    game.particles.push({
      x, y,
      vx:    Math.cos(angle) * speed,
      vy:    Math.sin(angle) * speed,
      life:  1,
      decay: randFloat(0.025, 0.06),
      color,
      size:  randFloat(2, 5),
    });
  }
}

// ─────────────────────────────────────────────
//  Zone label flash
// ─────────────────────────────────────────────
function showMessage(text, color = '#e8c97a') {
  const el = document.getElementById('zone-label');
  el.textContent  = text;
  el.style.color  = color;
  el.style.opacity = '1';
  clearTimeout(el._t);
  el._t = setTimeout(() => { el.style.opacity = '0'; }, 1600);
}

// ─────────────────────────────────────────────
//  Overlay (start / win / death)
// ─────────────────────────────────────────────
function showOverlay(title, bodyHTML, btnLabel) {
  const ov = document.getElementById('overlay');
  ov.innerHTML = `
    <h1>${title}</h1>
    <p>${bodyHTML}</p>
    <button id="start-btn">${btnLabel}</button>
  `;
  ov.style.display = 'flex';
  document.getElementById('start-btn').addEventListener('click', startGame);
}

// ─────────────────────────────────────────────
//  Start / restart
// ─────────────────────────────────────────────
function startGame() {
  document.getElementById('overlay').style.display = 'none';
  game = null;                    // reset hp via initZone default
  game = initZone(0);
  document.getElementById('hud-zone').textContent = '1 / 3';
  showMessage(ZONES[0].name.toUpperCase());
  if (animId) cancelAnimationFrame(animId);
  loop();
}

// ─────────────────────────────────────────────
//  Collision helpers
// ─────────────────────────────────────────────
function isTileBlocked(px, py) {
  if (px < 0 || py < 0 || px >= W || py >= H) return true;
  return game.obstacles.has(`${Math.floor(px / TILE)},${Math.floor(py / TILE)}`);
}

/**
 * Try to slide an entity along one axis at a time.
 * entity must have { px, py } (pixel position).
 * Returns the new { px, py }.
 */
function slide(entity, dx, dy, speed) {
  const MARGIN = 3;
  const S = TILE;
  let { px, py } = entity;

  if (dx !== 0) {
    const nx = px + dx * speed;
    const edgeX = dx > 0 ? nx + S - MARGIN : nx + MARGIN;
    const topY  = py + MARGIN;
    const botY  = py + S - MARGIN - 1;
    if (!isTileBlocked(edgeX, topY) && !isTileBlocked(edgeX, botY)) {
      px = Math.max(0, Math.min(W - S, nx));
    }
  }

  if (dy !== 0) {
    const ny = py + dy * speed;
    const edgeY = dy > 0 ? ny + S - MARGIN : ny + MARGIN;
    const leftX  = px + MARGIN;
    const rightX = px + S - MARGIN;
    if (!isTileBlocked(leftX, edgeY) && !isTileBlocked(rightX, edgeY)) {
      py = Math.max(0, Math.min(H - S, ny));
    }
  }

  return { px, py };
}

// ─────────────────────────────────────────────
//  Update: player movement
// ─────────────────────────────────────────────
const PLAYER_SPEED = 2;

function updatePlayer() {
  const p  = game.player;
  let dx   = 0, dy = 0;

  if (keys['ArrowLeft']  || keys['a'] || keys['A']) dx = -1;
  if (keys['ArrowRight'] || keys['d'] || keys['D']) dx =  1;
  if (keys['ArrowUp']    || keys['w'] || keys['W']) dy = -1;
  if (keys['ArrowDown']  || keys['s'] || keys['S']) dy =  1;

  // Normalise diagonal
  if (dx !== 0 && dy !== 0) {
    const f = 1 / Math.SQRT2;
    dx *= f; dy *= f;
  }

  const moved = slide(p, dx, dy, PLAYER_SPEED);
  p.px = moved.px;
  p.py = moved.py;
  p.x  = Math.floor(p.px / TILE);
  p.y  = Math.floor(p.py / TILE);
}

// ─────────────────────────────────────────────
//  Update: monster AI (pursue player)
// ─────────────────────────────────────────────
function updateMonster() {
  const m  = game.monster;
  const p  = game.player;
  const dx = (p.px + TILE / 2) - (m.px + TILE / 2);
  const dy = (p.py + TILE / 2) - (m.py + TILE / 2);
  const d  = Math.hypot(dx, dy) || 1;

  const nx = dx / d;
  const ny = dy / d;

  const moved = slide(m, nx, ny, m.speed);

  // If completely stuck, random nudge to unstick
  if (moved.px === m.px && moved.py === m.py) {
    m.px = Math.max(0, Math.min(W - TILE, m.px + randFloat(-m.speed, m.speed)));
    m.py = Math.max(0, Math.min(H - TILE, m.py + randFloat(-m.speed, m.speed)));
  } else {
    m.px = moved.px;
    m.py = moved.py;
  }
}

// ─────────────────────────────────────────────
//  Update: collision checks
// ─────────────────────────────────────────────
function updateCollisions() {
  const p   = game.player;
  const pcx = p.px + TILE / 2;
  const pcy = p.py + TILE / 2;

  /* ── Food pickup ── */
  game.foods = game.foods.filter(f => {
    const fx = f.x * TILE + TILE / 2;
    const fy = f.y * TILE + TILE / 2;
    if (Math.abs(pcx - fx) < TILE - 2 && Math.abs(pcy - fy) < TILE - 2) {
      game.score += f.score;
      addParticles(fx, fy, '#ffe066', 10);
      showMessage(`+${f.score}`, '#ffe066');
      document.getElementById('hud-score').textContent = game.score;
      return false;
    }
    return true;
  });

  /* ── Monster hit ── */
  const m   = game.monster;
  const mcx = m.px + TILE / 2;
  const mcy = m.py + TILE / 2;

  if (Math.abs(pcx - mcx) < TILE - 4 && Math.abs(pcy - mcy) < TILE - 4) {
    if (game.t - p.lastHit > 45) {
      p.hp        = Math.max(0, p.hp - 20);
      p.lastHit   = game.t;
      p.flashTimer = 22;
      m.roarTimer  = 22;
      addParticles(pcx, pcy, '#ff4444', 12);
      updateHPBar();
      if (p.hp <= 0) {
        cancelAnimationFrame(animId);
        setTimeout(() => showOverlay(
          '☠ YOU DIED',
          'The monster caught you in the dark...<br>Better luck next time.',
          '[ TRY AGAIN ]'
        ), 200);
      }
    }
  }

  /* ── Exit portal ── */
  const ex = game.exit.x * TILE + TILE / 2;
  const ey = game.exit.y * TILE + TILE / 2;

  if (Math.abs(pcx - ex) < TILE && Math.abs(pcy - ey) < TILE) {
    const next = game.zoneIdx + 1;
    addParticles(pcx, pcy, '#50ffaa', 20);

    if (next >= ZONES.length) {
      cancelAnimationFrame(animId);
      setTimeout(() => showOverlay(
        '🏆 VICTORY!',
        `You escaped the cursed cave system!<br>Final Score: <strong>${game.score}</strong>`,
        '[ PLAY AGAIN ]'
      ), 300);
    } else {
      const savedHp    = p.hp;
      const savedScore = game.score;
      game            = initZone(next);
      game.player.hp  = savedHp;
      game.score      = savedScore;
      document.getElementById('hud-zone').textContent = `${next + 1} / 3`;
      showMessage(ZONES[next].name.toUpperCase(), '#88ccff');
      updateHPBar();
    }
  }
}

/* ── HP bar sync ── */
function updateHPBar() {
  document.getElementById('hp-fill').style.width = Math.max(0, game.player.hp) + '%';
}

/* ── Food counter sync ── */
function updateFoodHUD() {
  const total   = game.zone.foodCount;
  const eaten   = total - game.foods.length;
  document.getElementById('hud-food').textContent = `${eaten}/${total}`;
}

// ─────────────────────────────────────────────
//  Update: particles
// ─────────────────────────────────────────────
function updateParticles() {
  game.particles = game.particles.filter(p => {
    p.x    += p.vx;
    p.y    += p.vy;
    p.vy   += 0.12;
    p.life -= p.decay;
    return p.life > 0;
  });
}

// ─────────────────────────────────────────────
//  Master update tick
// ─────────────────────────────────────────────
function update() {
  game.t++;
  if (game.player.flashTimer > 0) game.player.flashTimer--;
  if (game.monster.roarTimer  > 0) game.monster.roarTimer--;
  updatePlayer();
  updateMonster();
  updateCollisions();
  updateParticles();
  updateFoodHUD();
}

// ─────────────────────────────────────────────
//  Draw: background
// ─────────────────────────────────────────────
function drawBackground() {
  ctx.fillStyle = '#080810';
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = game.zone.bgTint;
  ctx.fillRect(0, 0, W, H);

  // Faint grid
  ctx.strokeStyle = 'rgba(255,255,255,0.03)';
  ctx.lineWidth   = 0.5;
  for (let x = 0; x <= W; x += TILE) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
  }
  for (let y = 0; y <= H; y += TILE) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
  }
}

// ─────────────────────────────────────────────
//  Draw: obstacles
// ─────────────────────────────────────────────
function drawObstacles() {
  game.obstacles.forEach(key => {
    const [gx, gy] = key.split(',').map(Number);
    const x = gx * TILE, y = gy * TILE;

    ctx.fillStyle = '#252535';
    ctx.fillRect(x, y, TILE, TILE);

    ctx.fillStyle = '#181828';
    ctx.fillRect(x + 1, y + 1, TILE - 2, TILE - 2);

    // Highlight edges (3D feel)
    ctx.fillStyle = '#35354a';
    ctx.fillRect(x, y, TILE, 2);
    ctx.fillRect(x, y, 2, TILE);

    // Occasional crack
    if ((gx * 7 + gy * 13) % 3 === 0) {
      ctx.strokeStyle = '#0f0f1a';
      ctx.lineWidth   = 1;
      ctx.beginPath();
      ctx.moveTo(x + 4, y + 3);
      ctx.lineTo(x + 10, y + 14);
      ctx.stroke();
    }
  });
}

// ─────────────────────────────────────────────
//  Draw: exit portal
// ─────────────────────────────────────────────
function drawExit() {
  const { exit, t } = game;
  const ex  = exit.x * TILE;
  const ey  = exit.y * TILE;
  const cx  = ex + TILE / 2;
  const cy  = ey + TILE / 2;
  const pulse = (Math.sin(t * 0.08) + 1) / 2;
  const alpha = 0.3 + pulse * 0.2;

  // Outer glow
  const grd = ctx.createRadialGradient(cx, cy, 2, cx, cy, TILE * 2.2);
  grd.addColorStop(0, `rgba(80,255,160,${alpha})`);
  grd.addColorStop(1, 'rgba(80,255,160,0)');
  ctx.fillStyle = grd;
  ctx.fillRect(ex - TILE, ey - TILE, TILE * 3, TILE * 3);

  // Portal block
  ctx.fillStyle = `rgba(40,200,120,${0.55 + pulse * 0.3})`;
  ctx.fillRect(ex, ey, TILE, TILE);
  ctx.strokeStyle = `rgba(120,255,180,${0.85 + pulse * 0.15})`;
  ctx.lineWidth = 2;
  ctx.strokeRect(ex + 1, ey + 1, TILE - 2, TILE - 2);

  // Symbol
  ctx.fillStyle   = '#ffffff';
  ctx.font        = `${11 + pulse * 3}px monospace`;
  ctx.textAlign   = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('⬡', cx, cy);

  // Rotating dashed ring
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(t * 0.04);
  ctx.strokeStyle = `rgba(80,255,160,${0.35 + pulse * 0.3})`;
  ctx.lineWidth   = 1;
  ctx.setLineDash([4, 6]);
  ctx.beginPath();
  ctx.arc(0, 0, TILE - 1, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
}

// ─────────────────────────────────────────────
//  Draw: food items
// ─────────────────────────────────────────────
function drawFoods() {
  const { foods, t } = game;
  foods.forEach(f => {
    const fx = f.x * TILE + TILE / 2;
    const fy = f.y * TILE + TILE / 2 + Math.sin(t * 0.06 + f.bob) * 2.5;

    // Item glow
    const grd = ctx.createRadialGradient(fx, fy, 1, fx, fy, TILE);
    grd.addColorStop(0, 'rgba(255,220,80,0.22)');
    grd.addColorStop(1, 'rgba(255,220,80,0)');
    ctx.fillStyle = grd;
    ctx.beginPath();
    ctx.arc(fx, fy, TILE, 0, Math.PI * 2);
    ctx.fill();

    ctx.font        = '13px serif';
    ctx.textAlign   = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(f.emoji, fx, fy);
  });
}

// ─────────────────────────────────────────────
//  Draw: player
// ─────────────────────────────────────────────
function drawPlayer() {
  const { player, t } = game;
  const px  = player.px;
  const py  = player.py;
  const cx  = px + TILE / 2;
  const cy  = py + TILE / 2;

  // Shadow ellipse
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath();
  ctx.ellipse(cx, py + TILE - 2, TILE / 3, 3, 0, 0, Math.PI * 2);
  ctx.fill();

  // Flicker on damage
  const flashing = player.flashTimer > 0 && Math.floor(player.flashTimer / 4) % 2 === 1;

  ctx.fillStyle   = flashing ? '#ff4444' : '#e8c97a';
  ctx.strokeStyle = flashing ? '#ffaaaa' : '#f5e09a';
  ctx.lineWidth   = 1.5;
  ctx.beginPath();
  ctx.roundRect(px + 3, py + 3, TILE - 6, TILE - 6, 3);
  ctx.fill();
  ctx.stroke();

  // Torch glow around player
  const grd = ctx.createRadialGradient(cx, cy, 2, cx, cy, 44);
  grd.addColorStop(0, 'rgba(255,200,80,0.14)');
  grd.addColorStop(1, 'rgba(255,200,80,0)');
  ctx.fillStyle = grd;
  ctx.beginPath();
  ctx.arc(cx, cy, 44, 0, Math.PI * 2);
  ctx.fill();

  // Face
  ctx.font        = '10px monospace';
  ctx.textAlign   = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle   = '#1a1a2a';
  ctx.fillText('☺', cx, cy - 1);
}

// ─────────────────────────────────────────────
//  Draw: monster
// ─────────────────────────────────────────────
function drawMonster() {
  const { monster, player, t } = game;
  const mx  = monster.px;
  const my  = monster.py;
  const cx  = mx + TILE / 2;
  const cy  = my + TILE / 2;

  const proximity = dist({ x: mx, y: my }, { x: player.px, y: player.py });
  const angry     = proximity < 90;

  // Roar expanding ring
  if (monster.roarTimer > 0) {
    const progress = 1 - monster.roarTimer / 22;
    const radius   = progress * 45;
    ctx.strokeStyle = `rgba(255,60,40,${(1 - progress) * 0.7})`;
    ctx.lineWidth   = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Danger glow
  const grd = ctx.createRadialGradient(cx, cy, 2, cx, cy, TILE * 2);
  grd.addColorStop(0, angry ? 'rgba(255,40,40,0.4)' : 'rgba(160,20,20,0.2)');
  grd.addColorStop(1, 'rgba(160,20,20,0)');
  ctx.fillStyle = grd;
  ctx.beginPath();
  ctx.arc(cx, cy, TILE * 2, 0, Math.PI * 2);
  ctx.fill();

  // Body wobble
  const wobble = Math.sin(t * 0.18) * 1.5;
  ctx.fillStyle   = angry ? '#bb2222' : '#771e1e';
  ctx.strokeStyle = angry ? '#ff5555' : '#cc4444';
  ctx.lineWidth   = 1.5;
  ctx.beginPath();
  ctx.roundRect(mx + 2, my + 2 + wobble, TILE - 4, TILE - 4, 4);
  ctx.fill();
  ctx.stroke();

  // Face
  ctx.font        = '11px monospace';
  ctx.textAlign   = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(angry ? '👿' : '😈', cx, cy + wobble);
}

// ─────────────────────────────────────────────
//  Draw: particles
// ─────────────────────────────────────────────
function drawParticles() {
  game.particles.forEach(p => {
    ctx.globalAlpha = Math.max(0, p.life);
    ctx.fillStyle   = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size * p.life, 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.globalAlpha = 1;
}

// ─────────────────────────────────────────────
//  Main render
// ─────────────────────────────────────────────
function draw() {
  drawBackground();
  drawObstacles();
  drawExit();
  drawFoods();
  drawPlayer();
  drawMonster();
  drawParticles();
}

// ─────────────────────────────────────────────
//  Game loop
// ─────────────────────────────────────────────
function loop() {
  update();
  draw();
  animId = requestAnimationFrame(loop);
}

// ─────────────────────────────────────────────
//  Input: keyboard
// ─────────────────────────────────────────────
document.addEventListener('keydown', e => {
  keys[e.key] = true;
  // Prevent page scroll with arrow keys
  if (['ArrowUp','ArrowDown','ArrowLeft','ArrowRight',' '].includes(e.key)) {
    e.preventDefault();
  }
});
document.addEventListener('keyup', e => {
  keys[e.key] = false;
});

// ─────────────────────────────────────────────
//  Input: touch (mobile swipe)
// ─────────────────────────────────────────────
let touchOrigin = null;

canvas.addEventListener('touchstart', e => {
  touchOrigin = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  e.preventDefault();
}, { passive: false });

canvas.addEventListener('touchmove', e => {
  if (!touchOrigin) return;
  const dx = e.touches[0].clientX - touchOrigin.x;
  const dy = e.touches[0].clientY - touchOrigin.y;
  const DEAD = 10;
  keys['ArrowLeft']  = dx < -DEAD;
  keys['ArrowRight'] = dx >  DEAD;
  keys['ArrowUp']    = dy < -DEAD;
  keys['ArrowDown']  = dy >  DEAD;
  e.preventDefault();
}, { passive: false });

canvas.addEventListener('touchend', () => {
  keys['ArrowLeft'] = keys['ArrowRight'] = keys['ArrowUp'] = keys['ArrowDown'] = false;
  touchOrigin = null;
});

// ─────────────────────────────────────────────
//  Boot
// ─────────────────────────────────────────────
document.getElementById('start-btn').addEventListener('click', startGame);
