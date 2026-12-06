/**
 * 秘境迷宮 3D — Main Game Controller
 * Handles mobile multi-touch controls, desktop keyboard/mouse, collision,
 * fog-of-war minimap, compass, progression, and animation loop.
 */

import { generateMaze, findShortestPath } from './maze.js';
import { MazeRenderer } from './renderer.js';
import { SoundEngine } from './audio.js';

const DIFFICULTIES = {
  easy: { label: '簡單', baseSize: 9, relics: 3 },
  normal: { label: '普通', baseSize: 13, relics: 4 },
  hard: { label: '困難', baseSize: 17, relics: 5 },
};

const COMPASS_POINTS = [
  { deg: 0, label: '北', isNorth: true },
  { deg: 45, label: '東北' },
  { deg: 90, label: '東' },
  { deg: 135, label: '東南' },
  { deg: 180, label: '南' },
  { deg: 225, label: '西南' },
  { deg: 270, label: '西' },
  { deg: 315, label: '西北' },
];

const PLAYER_RADIUS = 0.24;
const MOVE_SPEED = 2.65;
const MAX_PITCH = 0.42;

class MazeGame {
  constructor() {
    // DOM Elements
    this.canvas = document.getElementById('game-canvas');
    this.minimapCanvas = document.getElementById('minimap-canvas');
    this.minimapCtx = this.minimapCanvas.getContext('2d');
    this.minimapContainer = document.getElementById('minimap-container');
    this.compassStrip = document.getElementById('compass-strip');

    this.hudLevel = document.getElementById('hud-level');
    this.hudTimer = document.getElementById('hud-timer');
    this.hudRelics = document.getElementById('hud-relics');
    this.toastEl = document.getElementById('toast');
    this.lookHintEl = document.getElementById('look-hint');

    this.joystickBase = document.getElementById('joystick-base');
    this.joystickKnob = document.getElementById('joystick-knob');

    this.overlayStart = document.getElementById('overlay-start');
    this.overlayPause = document.getElementById('overlay-pause');
    this.overlayVictory = document.getElementById('overlay-victory');

    this.btnSound = document.getElementById('btn-sound');
    this.iconSoundOn = document.getElementById('icon-sound-on');
    this.iconSoundOff = document.getElementById('icon-sound-off');
    this.sensitivitySlider = document.getElementById('sensitivity-slider');

    // Core Engines
    this.renderer = new MazeRenderer(this.canvas);
    this.sound = new SoundEngine();

    // Game State
    this.mode = 'menu'; // 'menu' | 'playing' | 'paused' | 'victory'
    this.difficulty = 'normal';
    this.level = 1;
    this.elapsedSec = 0;
    this.sensitivity = 1.1;
    this.hintPath = [];
    this.hintTimer = 0;
    this.toastTimer = 0;
    this.hasMovedOnce = false;

    this.maze = null;
    this.player = {
      x: 1.5,
      z: 1.5,
      yaw: 0,
      pitch: 0,
      bobPhase: 0,
      bobOffset: 0,
      lastStepSign: 1,
    };

    // Input State
    this.keys = new Set();
    this.joyInput = { x: 0, y: 0 };
    this.joystickTouchId = null;
    this.joystickCenter = { x: 0, y: 0 };
    this.lookTouchId = null;
    this.lastLookPos = { x: 0, y: 0 };
    this.mouseLooking = false;

    this._initCompassDOM();
    this._bindUI();
    this._bindControls();
    this._loadLevel(true);

    this.lastFrameTime = performance.now();
    requestAnimationFrame((t) => this._loop(t));
  }

  // ==========================================================================
  // Initialization & UI Binding
  // ==========================================================================

  _initCompassDOM() {
    this.compassNodes = COMPASS_POINTS.map((pt) => {
      const el = document.createElement('span');
      el.className = 'compass-marker' + (pt.isNorth ? ' cardinal-n' : '');
      el.textContent = pt.label;
      this.compassStrip.appendChild(el);
      return { deg: pt.deg, el };
    });
  }

  _bindUI() {
    // Difficulty selection
    document.querySelectorAll('.diff-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.sound.unlock();
        document.querySelectorAll('.diff-btn').forEach((b) => b.classList.remove('selected'));
        btn.classList.add('selected');
        this.difficulty = btn.dataset.diff;
        this.level = 1;
        this._loadLevel(true);
      });
    });

    // Start button
    document.getElementById('btn-start').addEventListener('click', () => {
      this.sound.unlock();
      this.level = 1;
      this._loadLevel(false);
      this._setMode('playing');
      this._showToast('尋找光石並前往翡翠傳送門');
    });

    // Pause / Resume / Restart / Menu
    document.getElementById('btn-pause').addEventListener('click', () => {
      if (this.mode === 'playing') this._setMode('paused');
      else if (this.mode === 'paused') this._setMode('playing');
    });

    document.getElementById('btn-resume').addEventListener('click', () => {
      this._setMode('playing');
    });

    document.getElementById('btn-restart').addEventListener('click', () => {
      this._loadLevel(false);
      this._setMode('playing');
      this._showToast('已重新生成迷宮');
    });

    document.getElementById('btn-menu').addEventListener('click', () => {
      this._setMode('menu');
    });

    // Victory Actions
    document.getElementById('btn-next-level').addEventListener('click', () => {
      this.level += 1;
      this._loadLevel(false);
      this._setMode('playing');
      this._showToast(`第 ${this.level} 關開始`);
    });

    document.getElementById('btn-victory-menu').addEventListener('click', () => {
      this._setMode('menu');
    });

    // Sound Toggle
    this.btnSound.addEventListener('click', () => {
      this.sound.unlock();
      const nextMuted = !this.sound.isMuted();
      this.sound.setMuted(nextMuted);
      this.iconSoundOn.style.display = nextMuted ? 'none' : 'block';
      this.iconSoundOff.style.display = nextMuted ? 'block' : 'none';
      this.btnSound.classList.toggle('active', !nextMuted);
    });

    // Sensitivity Slider
    this.sensitivitySlider.addEventListener('input', (e) => {
      this.sensitivity = parseFloat(e.target.value);
    });

    // Minimap Expand Toggle
    const toggleMinimap = (e) => {
      e.stopPropagation();
      this.minimapContainer.classList.toggle('expanded');
    };
    this.minimapContainer.addEventListener('click', toggleMinimap);
    this.minimapContainer.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') toggleMinimap(e);
    });

    // Hint Button
    document.getElementById('btn-hint').addEventListener('click', (e) => {
      e.stopPropagation();
      if (this.mode !== 'playing') return;
      this.sound.unlock();
      this._triggerHint();
    });

    // Resize listener
    window.addEventListener('resize', () => this.renderer.resize());
  }

  _bindControls() {
    // --- Multi-Touch Controls (Mobile First) ---
    const isInteractiveTarget = (target) => {
      return Boolean(
        target.closest('button') ||
        target.closest('.minimap-container') ||
        target.closest('.overlay') ||
        target.closest('input')
      );
    };

    const maxJoyRadius = 42;

    this.canvas.addEventListener(
      'touchstart',
      (e) => {
        if (this.mode !== 'playing') return;
        this.sound.unlock();
        e.preventDefault();

        const halfW = window.innerWidth * 0.48;
        const baseRect = this.joystickBase.getBoundingClientRect();

        for (const touch of e.changedTouches) {
          if (isInteractiveTarget(touch.target)) continue;

          if (touch.clientX <= halfW && this.joystickTouchId === null) {
            this.joystickTouchId = touch.identifier;
            this.joystickCenter = {
              x: baseRect.left + baseRect.width / 2,
              y: baseRect.top + baseRect.height / 2,
            };
            this.joystickBase.classList.add('active');
            this._updateJoystick(touch.clientX, touch.clientY, maxJoyRadius);
            this._markInteracted();
          } else if (this.lookTouchId === null) {
            this.lookTouchId = touch.identifier;
            this.lastLookPos = { x: touch.clientX, y: touch.clientY };
            this._markInteracted();
          }
        }
      },
      { passive: false }
    );

    window.addEventListener(
      'touchmove',
      (e) => {
        if (this.mode !== 'playing') return;
        if (this.joystickTouchId === null && this.lookTouchId === null) return;
        e.preventDefault();

        for (const touch of e.changedTouches) {
          if (touch.identifier === this.joystickTouchId) {
            this._updateJoystick(touch.clientX, touch.clientY, maxJoyRadius);
          } else if (touch.identifier === this.lookTouchId) {
            const dx = touch.clientX - this.lastLookPos.x;
            const dy = touch.clientY - this.lastLookPos.y;
            this.lastLookPos = { x: touch.clientX, y: touch.clientY };

            const rotScale = 0.0046 * this.sensitivity;
            this.player.yaw += dx * rotScale;
            this.player.pitch = Math.max(
              -MAX_PITCH,
              Math.min(MAX_PITCH, this.player.pitch - dy * rotScale * 0.65)
            );
          }
        }
      },
      { passive: false }
    );

    const endTouch = (e) => {
      for (const touch of e.changedTouches) {
        if (touch.identifier === this.joystickTouchId) {
          this.joystickTouchId = null;
          this.joyInput.x = 0;
          this.joyInput.y = 0;
          this.joystickKnob.style.transform = 'translate(0px, 0px)';
          this.joystickBase.classList.remove('active');
        }
        if (touch.identifier === this.lookTouchId) {
          this.lookTouchId = null;
        }
      }
    };

    window.addEventListener('touchend', endTouch);
    window.addEventListener('touchcancel', endTouch);

    // --- Desktop Mouse Drag & Keyboard Support ---
    this.canvas.addEventListener('mousedown', (e) => {
      if (this.mode !== 'playing') return;
      this.sound.unlock();
      this.mouseLooking = true;
      this.lastLookPos = { x: e.clientX, y: e.clientY };
      this._markInteracted();
    });

    window.addEventListener('mousemove', (e) => {
      if (!this.mouseLooking || this.mode !== 'playing') return;
      const dx = e.clientX - this.lastLookPos.x;
      const dy = e.clientY - this.lastLookPos.y;
      this.lastLookPos = { x: e.clientX, y: e.clientY };
      const rotScale = 0.0042 * this.sensitivity;
      this.player.yaw += dx * rotScale;
      this.player.pitch = Math.max(
        -MAX_PITCH,
        Math.min(MAX_PITCH, this.player.pitch - dy * rotScale * 0.65)
      );
    });

    window.addEventListener('mouseup', () => {
      this.mouseLooking = false;
    });

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (this.mode === 'playing') this._setMode('paused');
        else if (this.mode === 'paused') this._setMode('playing');
        return;
      }
      if (this.mode !== 'playing') return;
      this.sound.unlock();
      this.keys.add(e.code);
      if (e.code === 'KeyH') this._triggerHint();
      if (e.code === 'KeyM') this.minimapContainer.classList.toggle('expanded');
      this._markInteracted();
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });
  }

  _updateJoystick(clientX, clientY, maxR) {
    let dx = clientX - this.joystickCenter.x;
    let dy = clientY - this.joystickCenter.y;
    const dist = Math.hypot(dx, dy);
    if (dist > maxR) {
      dx = (dx / dist) * maxR;
      dy = (dy / dist) * maxR;
    }
    this.joystickKnob.style.transform = `translate(${dx}px, ${dy}px)`;
    // Normalize to [-1, 1] with small deadzone
    const nx = dx / maxR;
    const ny = dy / maxR;
    const mag = Math.hypot(nx, ny);
    if (mag < 0.12) {
      this.joyInput.x = 0;
      this.joyInput.y = 0;
    } else {
      this.joyInput.x = nx;
      this.joyInput.y = -ny; // Up on screen = forward (+1)
    }
  }

  _markInteracted() {
    if (!this.hasMovedOnce) {
      this.hasMovedOnce = true;
      setTimeout(() => {
        this.lookHintEl.classList.add('hidden');
      }, 2800);
    }
  }

  // ==========================================================================
  // Level Lifecycle
  // ==========================================================================

  _loadLevel(previewOnly = false) {
    const preset = DIFFICULTIES[this.difficulty] || DIFFICULTIES.normal;
    // Gently scale maze size as level increases (capped at 23x23 for mobile smoothness)
    const size = Math.min(23, preset.baseSize + (this.level - 1) * 2);
    const relicCount = Math.min(8, preset.relics + Math.floor((this.level - 1) / 2));

    this.maze = generateMaze(size, relicCount);
    this.renderer.buildMazeGeometry(this.maze);

    this.player.x = this.maze.start.x + 0.5;
    this.player.z = this.maze.start.z + 0.5;
    this.player.yaw = this.maze.startYaw;
    this.player.pitch = 0;
    this.player.bobPhase = 0;
    this.player.bobOffset = 0;

    this.elapsedSec = 0;
    this.hintPath = [];
    this.hintTimer = 0;
    this.joyInput.x = 0;
    this.joyInput.y = 0;
    this.joystickKnob.style.transform = 'translate(0px, 0px)';

    this._revealAroundPlayer();
    this._updateHUD();
    this._drawMinimap();

    if (!previewOnly) {
      this.renderer.resize();
    }
  }

  _setMode(nextMode) {
    this.mode = nextMode;
    this.overlayStart.classList.toggle('hidden', nextMode !== 'menu');
    this.overlayPause.classList.toggle('hidden', nextMode !== 'paused');
    this.overlayVictory.classList.toggle('hidden', nextMode !== 'victory');
    this.keys.clear();
    this.mouseLooking = false;
  }

  _triggerHint() {
    const path = findShortestPath(
      this.maze,
      this.player.x,
      this.player.z,
      this.maze.exit.x,
      this.maze.exit.z
    );
    if (path.length > 1) {
      this.hintPath = path;
      this.hintTimer = 6.0;
      this.sound.playHint();
      this._showToast('金色螢火已照亮前往出口的路徑');
    }
  }

  _showToast(message) {
    this.toastEl.textContent = message;
    this.toastEl.classList.add('visible');
    this.toastTimer = 2.6;
  }

  // ==========================================================================
  // Simulation & Collision
  // ==========================================================================

  _update(dt) {
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) {
        this.toastEl.classList.remove('visible');
      }
    }

    // Gentle idle camera sway on Start Menu
    if (this.mode === 'menu') {
      this.player.yaw = this.maze.startYaw + Math.sin(performance.now() * 0.00045) * 0.22;
      return;
    }

    if (this.mode !== 'playing') return;

    this.elapsedSec += dt;

    if (this.hintTimer > 0) {
      this.hintTimer = Math.max(0, this.hintTimer - dt);
    }

    // Keyboard turn support (Left/Right arrows or Q/E)
    const turnSpeed = 2.0 * this.sensitivity;
    if (this.keys.has('ArrowLeft') || this.keys.has('KeyQ')) {
      this.player.yaw -= turnSpeed * dt;
    }
    if (this.keys.has('ArrowRight') || this.keys.has('KeyE')) {
      this.player.yaw += turnSpeed * dt;
    }

    // Combine Virtual Joystick + Keyboard Movement
    let forward = this.joyInput.y;
    let strafe = this.joyInput.x;

    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) forward += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) forward -= 1;
    if (this.keys.has('KeyD')) strafe += 1;
    if (this.keys.has('KeyA')) strafe -= 1;

    const inputMag = Math.hypot(forward, strafe);
    if (inputMag > 1) {
      forward /= inputMag;
      strafe /= inputMag;
    }

    const fwdX = Math.sin(this.player.yaw);
    const fwdZ = -Math.cos(this.player.yaw);
    const rightX = Math.cos(this.player.yaw);
    const rightZ = Math.sin(this.player.yaw);

    const vx = (fwdX * forward + rightX * strafe) * MOVE_SPEED * dt;
    const vz = (fwdZ * forward + rightZ * strafe) * MOVE_SPEED * dt;

    if (Math.abs(vx) > 1e-5 || Math.abs(vz) > 1e-5) {
      this._moveWithCollision(vx, vz);

      // Head-bob & footstep audio
      const speedFactor = Math.min(1, inputMag);
      this.player.bobPhase += dt * 9.5 * speedFactor;
      const sinVal = Math.sin(this.player.bobPhase);
      this.player.bobOffset = sinVal * 0.032 * speedFactor;

      // Play footstep at bottom of bob cycle
      const stepSign = Math.cos(this.player.bobPhase) >= 0 ? 1 : -1;
      if (stepSign !== this.player.lastStepSign && sinVal < -0.5) {
        this.sound.playFootstep();
      }
      this.player.lastStepSign = stepSign;

      this._revealAroundPlayer();
      this._checkInteractions();
    } else {
      // Smoothly return head-bob to neutral
      this.player.bobOffset *= Math.max(0, 1 - dt * 10);
    }

    this._updateHUD();
    this._updateCompass();
    this._drawMinimap();
  }

  /** Smooth circle-vs-grid AABB wall sliding collision */
  _moveWithCollision(dx, dz) {
    const { grid, size: n } = this.maze;
    const r = PLAYER_RADIUS;

    let nx = this.player.x + dx;
    let nz = this.player.z + dz;

    const minCx = Math.max(0, Math.floor(nx - r) - 1);
    const maxCx = Math.min(n - 1, Math.floor(nx + r) + 1);
    const minCz = Math.max(0, Math.floor(nz - r) - 1);
    const maxCz = Math.min(n - 1, Math.floor(nz + r) + 1);

    for (let cz = minCz; cz <= maxCz; cz++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        if (grid[cz][cx] !== 1) continue;
        // Closest point on wall square [cx, cx+1] x [cz, cz+1]
        const closestX = Math.max(cx, Math.min(nx, cx + 1));
        const closestZ = Math.max(cz, Math.min(nz, cz + 1));
        const distX = nx - closestX;
        const distZ = nz - closestZ;
        const distSq = distX * distX + distZ * distZ;

        if (distSq < r * r) {
          const dist = Math.sqrt(distSq);
          if (dist > 1e-5) {
            const push = r - dist;
            nx += (distX / dist) * push;
            nz += (distZ / dist) * push;
          } else {
            // Fallback push back
            nx -= dx;
            nz -= dz;
          }
        }
      }
    }

    this.player.x = nx;
    this.player.z = nz;
  }

  _revealAroundPlayer() {
    const { explored, size: n } = this.maze;
    const px = Math.floor(this.player.x);
    const pz = Math.floor(this.player.z);

    for (let dz = -2; dz <= 2; dz++) {
      for (let dx = -2; dx <= 2; dx++) {
        if (dx * dx + dz * dz > 5) continue;
        const cx = px + dx;
        const cz = pz + dz;
        if (cx >= 0 && cx < n && cz >= 0 && cz < n) {
          explored[cz][cx] = 1;
        }
      }
    }
  }

  _checkInteractions() {
    // 1. Collect Relics
    for (const r of this.maze.relics) {
      if (r.collected) continue;
      const d = Math.hypot(this.player.x - (r.x + 0.5), this.player.z - (r.z + 0.5));
      if (d < 0.48) {
        r.collected = true;
        this.sound.playRelicPickup();
        const collectedCount = this.maze.relics.filter((item) => item.collected).length;
        const total = this.maze.relics.length;
        if (collectedCount === total) {
          this._showToast(`已集齊全部 ${total} 顆光石！快前往傳送門`);
        } else {
          this._showToast(`獲得光石 (${collectedCount}/${total})`);
        }
      }
    }

    // 2. Reach Exit Portal
    const exitDist = Math.hypot(
      this.player.x - (this.maze.exit.x + 0.5),
      this.player.z - (this.maze.exit.z + 0.5)
    );
    if (exitDist < 0.44) {
      this._onVictory();
    }
  }

  _onVictory() {
    this.sound.playVictory();
    this._setMode('victory');

    const collectedCount = this.maze.relics.filter((item) => item.collected).length;
    const total = this.maze.relics.length;
    const timeStr = this._formatTime(this.elapsedSec);

    // Best Time Persistence (per difficulty + level)
    const storageKey = `maze3d_best_${this.difficulty}_L${this.level}`;
    let bestSec = parseFloat(localStorage.getItem(storageKey));
    let isNewRecord = false;
    if (Number.isNaN(bestSec) || this.elapsedSec < bestSec) {
      bestSec = this.elapsedSec;
      localStorage.setItem(storageKey, bestSec.toFixed(2));
      isNewRecord = true;
    }

    document.getElementById('stat-time').textContent = timeStr;
    document.getElementById('stat-relics').textContent = `${collectedCount}/${total}`;
    document.getElementById('stat-best').textContent = this._formatTime(bestSec);

    const msgEl = document.getElementById('victory-message');
    if (collectedCount === total && isNewRecord) {
      msgEl.textContent = '完美通關並刷新最佳紀錄！所有光石已歸位。';
    } else if (collectedCount === total) {
      msgEl.textContent = '完美探索！你收集了全部光石並成功逃出迷宮。';
    } else {
      msgEl.textContent = '成功抵達翡翠傳送門！下一層迷宮正等著你。';
    }
  }

  // ==========================================================================
  // HUD, Compass & Minimap Rendering
  // ==========================================================================

  _formatTime(sec) {
    const total = Math.max(0, Math.floor(sec));
    const m = String(Math.floor(total / 60)).padStart(2, '0');
    const s = String(total % 60).padStart(2, '0');
    return `${m}:${s}`;
  }

  _updateHUD() {
    this.hudLevel.textContent = String(this.level);
    this.hudTimer.textContent = this._formatTime(this.elapsedSec);
    const collected = this.maze.relics.filter((r) => r.collected).length;
    this.hudRelics.textContent = `${collected}/${this.maze.relics.length}`;
  }

  _updateCompass() {
    // Convert yaw (0 = North, +PI/2 = East) to degrees [0, 360)
    const yawDeg = (((this.player.yaw * 180) / Math.PI) % 360 + 360) % 360;
    const stripW = this.compassStrip.clientWidth;
    if (stripW === 0) return;

    const pxPerDeg = stripW / 120; // 120 deg field visible on compass
    for (const node of this.compassNodes) {
      let diff = node.deg - yawDeg;
      if (diff > 180) diff -= 360;
      if (diff < -180) diff += 360;
      const x = stripW * 0.5 + diff * pxPerDeg;
      node.el.style.left = `${x}px`;
      node.el.style.opacity = Math.abs(diff) > 65 ? '0' : '1';
    }
  }

  _drawMinimap() {
    const ctx = this.minimapCtx;
    const w = this.minimapCanvas.width;
    const h = this.minimapCanvas.height;
    const { grid, explored, size: n, exit, relics } = this.maze;

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#120f0c';
    ctx.fillRect(0, 0, w, h);

    const pad = 8;
    const cell = (w - pad * 2) / n;

    // Draw maze cells with Fog-of-War
    for (let z = 0; z < n; z++) {
      for (let x = 0; x < n; x++) {
        if (!explored[z][x]) continue;
        const px = pad + x * cell;
        const py = pad + z * cell;

        if (grid[z][x] === 1) {
          ctx.fillStyle = '#3b332b';
        } else {
          ctx.fillStyle = '#746656';
        }
        ctx.fillRect(px, py, Math.ceil(cell), Math.ceil(cell));
      }
    }

    // Hint breadcrumb path
    if (this.hintTimer > 0 && this.hintPath.length > 1) {
      ctx.strokeStyle = 'rgba(242, 203, 133, 0.85)';
      ctx.lineWidth = Math.max(2, cell * 0.28);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      this.hintPath.forEach((pt, idx) => {
        const cx = pad + (pt.x + 0.5) * cell;
        const cy = pad + (pt.z + 0.5) * cell;
        if (idx === 0) ctx.moveTo(cx, cy);
        else ctx.lineTo(cx, cy);
      });
      ctx.stroke();
    }

    // Draw Relics (if explored)
    for (const r of relics) {
      if (r.collected || !explored[r.z][r.x]) continue;
      ctx.fillStyle = '#f2cb85';
      ctx.beginPath();
      ctx.arc(
        pad + (r.x + 0.5) * cell,
        pad + (r.z + 0.5) * cell,
        Math.max(2.5, cell * 0.28),
        0,
        Math.PI * 2
      );
      ctx.fill();
    }

    // Draw Exit Portal (if explored or during active Hint)
    if (explored[exit.z][exit.x] || this.hintTimer > 0) {
      ctx.fillStyle = '#4ecdc4';
      ctx.beginPath();
      ctx.arc(
        pad + (exit.x + 0.5) * cell,
        pad + (exit.z + 0.5) * cell,
        Math.max(3.5, cell * 0.36),
        0,
        Math.PI * 2
      );
      ctx.fill();
    }

    // Draw Player Vision Cone & Position Dot
    const plX = pad + this.player.x * cell;
    const plY = pad + this.player.z * cell;
    const angle = this.player.yaw - Math.PI / 2;

    ctx.fillStyle = 'rgba(242, 203, 133, 0.26)';
    ctx.beginPath();
    ctx.moveTo(plX, plY);
    ctx.arc(plX, plY, cell * 1.9, angle - 0.52, angle + 0.52);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#fff5e4';
    ctx.beginPath();
    ctx.arc(plX, plY, Math.max(3.2, cell * 0.32), 0, Math.PI * 2);
    ctx.fill();
  }

  // ==========================================================================
  // Main Animation Loop
  // ==========================================================================

  _loop(now) {
    const dt = Math.min(0.05, (now - this.lastFrameTime) / 1000);
    this.lastFrameTime = now;

    this._update(dt);
    this.renderer.render(
      {
        player: this.player,
        maze: this.maze,
        hintPath: this.hintPath,
        hintTimer: this.hintTimer,
      },
      now / 1000
    );

    requestAnimationFrame((t) => this._loop(t));
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new MazeGame();
});
