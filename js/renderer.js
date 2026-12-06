/**
 * Hardware-Accelerated WebGL 3D Maze Renderer
 * Features:
 * - Procedural textured stone walls, tiled floor, coffered ceiling
 * - Dynamic flickering golden torchlight + Exit Portal emerald-teal spill light
 * - Atmospheric distance fog
 * - 3D rotating crystal Relics, dual-ring Exit Portal, and Hint Firefly beacons
 */

import {
  createWallTextureCanvas,
  createFloorTextureCanvas,
  createCeilingTextureCanvas,
} from './textures.js';

export const WALL_HEIGHT = 1.28;

// ============================================================================
// Minimal 4x4 Matrix Math (Column-Major for WebGL)
// ============================================================================

function mat4Perspective(fovRad, aspect, near, far) {
  const f = 1.0 / Math.tan(fovRad / 2);
  const nf = 1 / (near - far);
  return new Float32Array([
    f / aspect, 0, 0, 0,
    0, f, 0, 0,
    0, 0, (far + near) * nf, -1,
    0, 0, (2 * far * near) * nf, 0,
  ]);
}

function mat4Multiply(a, b) {
  const out = new Float32Array(16);
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 4; row++) {
      out[col * 4 + row] =
        a[0 * 4 + row] * b[col * 4 + 0] +
        a[1 * 4 + row] * b[col * 4 + 1] +
        a[2 * 4 + row] * b[col * 4 + 2] +
        a[3 * 4 + row] * b[col * 4 + 3];
    }
  }
  return out;
}

function mat4Identity() {
  return new Float32Array([
    1, 0, 0, 0,
    0, 1, 0, 0,
    0, 0, 1, 0,
    0, 0, 0, 1,
  ]);
}

function mat4View(eyeX, eyeY, eyeZ, yaw, pitch) {
  // Camera rotation: first rotate by -yaw around Y, then -pitch around X, then translate by -eye
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);

  // Basis vectors in world space:
  // Right   = (cy, 0, sy)
  // Forward = (sy * cp, sp, -cy * cp)  (looking along -Z when yaw=0, pitch=0)
  // Back    = (-sy * cp, -sp, cy * cp)
  // Up      = Right x Back = (-sy * sp, cp, cy * sp)
  const rx = cy, ry = 0, rz = sy;
  const ux = -sy * sp, uy = cp, uz = cy * sp;
  const bx = -sy * cp, by = -sp, bz = cy * cp;

  const tx = -(rx * eyeX + ry * eyeY + rz * eyeZ);
  const ty = -(ux * eyeX + uy * eyeY + uz * eyeZ);
  const tz = -(bx * eyeX + by * eyeY + bz * eyeZ);

  return new Float32Array([
    rx, ux, bx, 0,
    ry, uy, by, 0,
    rz, uz, bz, 0,
    tx, ty, tz, 1,
  ]);
}

function mat4TRS(x, y, z, rotY, rotX, sx, sy, sz) {
  const cy = Math.cos(rotY), syr = Math.sin(rotY);
  const cx = Math.cos(rotX), sxr = Math.sin(rotX);

  // R = Ry * Rx
  const m00 = cy * sx;
  const m01 = syr * sxr * sy;
  const m02 = syr * cx * sz;

  const m10 = 0;
  const m11 = cx * sy;
  const m12 = -sxr * sz;

  const m20 = -syr * sx;
  const m21 = cy * sxr * sy;
  const m22 = cy * cx * sz;

  return new Float32Array([
    m00, m10, m20, 0,
    m01, m11, m21, 0,
    m02, m12, m22, 0,
    x, y, z, 1,
  ]);
}

// ============================================================================
// Shaders
// ============================================================================

const VERT_SRC = `
  attribute vec3 aPos;
  attribute vec3 aNormal;
  attribute vec2 aUv;

  uniform mat4 uProj;
  uniform mat4 uView;
  uniform mat4 uModel;

  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying vec2 vUv;

  void main() {
    vec4 worldPos = uModel * vec4(aPos, 1.0);
    vWorldPos = worldPos.xyz;
    vNormal = mat3(uModel) * aNormal;
    vUv = aUv;
    gl_Position = uProj * uView * worldPos;
  }
`;

const FRAG_SRC = `
  precision mediump float;

  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying vec2 vUv;

  uniform sampler2D uTex;
  uniform int uUseTex;
  uniform vec3 uSolidColor;
  uniform float uEmissive;

  uniform vec3 uCameraPos;
  uniform vec3 uTorchPos;
  uniform float uTorchIntensity;
  uniform vec3 uPortalPos;

  void main() {
    vec3 baseColor = uUseTex == 1 ? texture2D(uTex, vUv).rgb : uSolidColor;

    vec3 N = normalize(vNormal);
    vec3 toCam = uCameraPos - vWorldPos;
    float camDist = length(toCam);
    vec3 V = toCam / max(camDist, 0.0001);

    // 1. Player warm flickering torchlight
    vec3 toTorch = uTorchPos - vWorldPos;
    float torchDist = length(toTorch);
    vec3 L = toTorch / max(torchDist, 0.0001);
    float diff = max(dot(N, L), 0.0);
    float atten = uTorchIntensity / (1.0 + 0.24 * torchDist + 0.14 * torchDist * torchDist);

    // Subtle specular sheen for stone
    vec3 H = normalize(L + V);
    float spec = pow(max(dot(N, H), 0.0), 22.0) * 0.18 * atten;

    vec3 torchColor = vec3(1.0, 0.78, 0.48);
    vec3 lit = baseColor * (vec3(0.16, 0.14, 0.12) + torchColor * (diff * 1.15 + 0.22) * atten) + torchColor * spec;

    // 2. Exit portal emerald-teal spill light
    vec3 toPortal = uPortalPos - vWorldPos;
    float pDist = length(toPortal);
    vec3 Lp = toPortal / max(pDist, 0.0001);
    float pDiff = max(dot(N, Lp), 0.0) * 0.8 + 0.2;
    float pAtten = 2.6 / (1.0 + 0.55 * pDist + 0.45 * pDist * pDist);
    lit += baseColor * vec3(0.32, 0.95, 0.86) * pDiff * pAtten;

    // 3. Emissive objects (relics, portal rings, fireflies)
    vec3 finalColor = mix(lit, baseColor * 1.35, uEmissive);

    // 4. Warm obsidian-umber atmospheric fog
    vec3 fogColor = vec3(0.065, 0.055, 0.048);
    float fogFactor = clamp(1.0 - exp(-0.022 * camDist * camDist), 0.0, 1.0);
    // Emissive beacons cut through fog slightly further
    fogFactor *= (1.0 - uEmissive * 0.45);
    finalColor = mix(finalColor, fogColor, fogFactor);

    gl_FragColor = vec4(finalColor, 1.0);
  }
`;

// ============================================================================
// Renderer Class
// ============================================================================

export class MazeRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.gl = canvas.getContext('webgl', {
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });

    if (!this.gl) {
      throw new Error('此瀏覽器不支援 WebGL 3D 渲染');
    }

    const gl = this.gl;
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.clearColor(0.065, 0.055, 0.048, 1.0);

    this.program = this._createProgram(VERT_SRC, FRAG_SRC);
    gl.useProgram(this.program);

    this.loc = {
      aPos: gl.getAttribLocation(this.program, 'aPos'),
      aNormal: gl.getAttribLocation(this.program, 'aNormal'),
      aUv: gl.getAttribLocation(this.program, 'aUv'),
      uProj: gl.getUniformLocation(this.program, 'uProj'),
      uView: gl.getUniformLocation(this.program, 'uView'),
      uModel: gl.getUniformLocation(this.program, 'uModel'),
      uTex: gl.getUniformLocation(this.program, 'uTex'),
      uUseTex: gl.getUniformLocation(this.program, 'uUseTex'),
      uSolidColor: gl.getUniformLocation(this.program, 'uSolidColor'),
      uEmissive: gl.getUniformLocation(this.program, 'uEmissive'),
      uCameraPos: gl.getUniformLocation(this.program, 'uCameraPos'),
      uTorchPos: gl.getUniformLocation(this.program, 'uTorchPos'),
      uTorchIntensity: gl.getUniformLocation(this.program, 'uTorchIntensity'),
      uPortalPos: gl.getUniformLocation(this.program, 'uPortalPos'),
    };

    // Procedural Textures
    this.wallTex = this._uploadTexture(createWallTextureCanvas(256));
    this.floorTex = this._uploadTexture(createFloorTextureCanvas(256));
    this.ceilTex = this._uploadTexture(createCeilingTextureCanvas(256));

    // Static Maze Buffers
    this.wallMesh = null;
    this.floorMesh = null;
    this.ceilMesh = null;

    // Reusable Dynamic Prop Meshes
    this.crystalMesh = this._createOctahedronMesh(0.14, 0.22);
    this.ringMesh = this._createRingMesh(0.32, 0.25, 0.04, 24);
    this.pillarMesh = this._createOctahedronMesh(0.11, 0.44);
    this.orbMesh = this._createOctahedronMesh(0.065, 0.065);

    this.identity = mat4Identity();
    this.projMatrix = mat4Identity();
    this.resize();
  }

  _compileShader(type, src) {
    const gl = this.gl;
    const shader = gl.createShader(type);
    gl.shaderSource(shader, src);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const err = gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      throw new Error('Shader compile error: ' + err);
    }
    return shader;
  }

  _createProgram(vsSrc, fsSrc) {
    const gl = this.gl;
    const vs = this._compileShader(gl.VERTEX_SHADER, vsSrc);
    const fs = this._compileShader(gl.FRAGMENT_SHADER, fsSrc);
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      throw new Error('Program link error: ' + gl.getProgramInfoLog(prog));
    }
    return prog;
  }

  _uploadTexture(canvas) {
    const gl = this.gl;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    return tex;
  }

  _createMesh(interleavedData) {
    const gl = this.gl;
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(interleavedData), gl.STATIC_DRAW);
    return {
      buffer: buf,
      vertexCount: interleavedData.length / 8, // 3 pos + 3 normal + 2 uv
    };
  }

  _deleteMesh(mesh) {
    if (mesh && mesh.buffer) {
      this.gl.deleteBuffer(mesh.buffer);
    }
  }

  _pushQuad(arr, p0, p1, p2, p3, n, uv0, uv1, uv2, uv3) {
    // Tri 1: p0, p1, p2
    arr.push(...p0, ...n, ...uv0);
    arr.push(...p1, ...n, ...uv1);
    arr.push(...p2, ...n, ...uv2);
    // Tri 2: p0, p2, p3
    arr.push(...p0, ...n, ...uv0);
    arr.push(...p2, ...n, ...uv2);
    arr.push(...p3, ...n, ...uv3);
  }

  /** Build static geometry for walls, floor, and ceiling from the maze grid */
  buildMazeGeometry(maze) {
    this._deleteMesh(this.wallMesh);
    this._deleteMesh(this.floorMesh);
    this._deleteMesh(this.ceilMesh);

    const { grid, size: n } = maze;
    const walls = [];
    const floors = [];
    const ceils = [];
    const H = WALL_HEIGHT;

    for (let z = 0; z < n; z++) {
      for (let x = 0; x < n; x++) {
        if (grid[z][x] !== 0) continue;

        // Floor quad (y = 0, normal +Y)
        this._pushQuad(
          floors,
          [x, 0, z],
          [x + 1, 0, z],
          [x + 1, 0, z + 1],
          [x, 0, z + 1],
          [0, 1, 0],
          [0, 0], [1, 0], [1, 1], [0, 1]
        );

        // Ceiling quad (y = H, normal -Y)
        this._pushQuad(
          ceils,
          [x, H, z + 1],
          [x + 1, H, z + 1],
          [x + 1, H, z],
          [x, H, z],
          [0, -1, 0],
          [0, 0], [1, 0], [1, 1], [0, 1]
        );

        // North wall (z - 1 is solid) -> faces +Z
        if (z === 0 || grid[z - 1][x] === 1) {
          this._pushQuad(
            walls,
            [x, H, z],
            [x + 1, H, z],
            [x + 1, 0, z],
            [x, 0, z],
            [0, 0, 1],
            [0, 0], [1, 0], [1, 1], [0, 1]
          );
        }

        // South wall (z + 1 is solid) -> faces -Z
        if (z === n - 1 || grid[z + 1][x] === 1) {
          this._pushQuad(
            walls,
            [x + 1, H, z + 1],
            [x, H, z + 1],
            [x, 0, z + 1],
            [x + 1, 0, z + 1],
            [0, 0, -1],
            [0, 0], [1, 0], [1, 1], [0, 1]
          );
        }

        // West wall (x - 1 is solid) -> faces +X
        if (x === 0 || grid[z][x - 1] === 1) {
          this._pushQuad(
            walls,
            [x, H, z + 1],
            [x, H, z],
            [x, 0, z],
            [x, 0, z + 1],
            [1, 0, 0],
            [0, 0], [1, 0], [1, 1], [0, 1]
          );
        }

        // East wall (x + 1 is solid) -> faces -X
        if (x === n - 1 || grid[z][x + 1] === 1) {
          this._pushQuad(
            walls,
            [x + 1, H, z],
            [x + 1, H, z + 1],
            [x + 1, 0, z + 1],
            [x + 1, 0, z],
            [-1, 0, 0],
            [0, 0], [1, 0], [1, 1], [0, 1]
          );
        }
      }
    }

    this.wallMesh = this._createMesh(walls);
    this.floorMesh = this._createMesh(floors);
    this.ceilMesh = this._createMesh(ceils);
  }

  _createOctahedronMesh(radius, halfH) {
    const top = [0, halfH, 0];
    const bot = [0, -halfH, 0];
    const ring = [
      [radius, 0, 0],
      [0, 0, radius],
      [-radius, 0, 0],
      [0, 0, -radius],
    ];
    const data = [];
    const pushTri = (a, b, c) => {
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
      const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      let nx = uy * vz - uz * vy;
      let ny = uz * vx - ux * vz;
      let nz = ux * vy - uy * vx;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len; ny /= len; nz /= len;
      data.push(...a, nx, ny, nz, 0, 0);
      data.push(...b, nx, ny, nz, 1, 0);
      data.push(...c, nx, ny, nz, 0.5, 1);
    };

    for (let i = 0; i < 4; i++) {
      const next = (i + 1) % 4;
      pushTri(top, ring[next], ring[i]);
      pushTri(bot, ring[i], ring[next]);
    }
    return this._createMesh(data);
  }

  _createRingMesh(outerR, innerR, halfThick, segments = 24) {
    const data = [];
    for (let i = 0; i < segments; i++) {
      const a0 = (i / segments) * Math.PI * 2;
      const a1 = ((i + 1) / segments) * Math.PI * 2;
      const c0 = Math.cos(a0), s0 = Math.sin(a0);
      const c1 = Math.cos(a1), s1 = Math.sin(a1);

      // Front face (+Z)
      this._pushQuad(
        data,
        [c0 * outerR, s0 * outerR, halfThick],
        [c1 * outerR, s1 * outerR, halfThick],
        [c1 * innerR, s1 * innerR, halfThick],
        [c0 * innerR, s0 * innerR, halfThick],
        [0, 0, 1],
        [0, 0], [1, 0], [1, 1], [0, 1]
      );
      // Back face (-Z)
      this._pushQuad(
        data,
        [c1 * outerR, s1 * outerR, -halfThick],
        [c0 * outerR, s0 * outerR, -halfThick],
        [c0 * innerR, s0 * innerR, -halfThick],
        [c1 * innerR, s1 * innerR, -halfThick],
        [0, 0, -1],
        [0, 0], [1, 0], [1, 1], [0, 1]
      );
    }
    return this._createMesh(data);
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(1, Math.floor(this.canvas.clientWidth * dpr));
    const height = Math.max(1, Math.floor(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    this.gl.viewport(0, 0, width, height);
    const aspect = width / height;
    // Slightly wider vertical FOV on portrait phones so corridors feel spacious
    const fovDeg = aspect < 1 ? 74 : 64;
    this.projMatrix = mat4Perspective((fovDeg * Math.PI) / 180, aspect, 0.06, 26.0);
  }

  _drawMesh(mesh, modelMatrix, tex, solidColor, emissive) {
    if (!mesh || mesh.vertexCount === 0) return;
    const gl = this.gl;
    const loc = this.loc;

    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.buffer);
    const stride = 8 * 4;
    gl.enableVertexAttribArray(loc.aPos);
    gl.vertexAttribPointer(loc.aPos, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(loc.aNormal);
    gl.vertexAttribPointer(loc.aNormal, 3, gl.FLOAT, false, stride, 3 * 4);
    gl.enableVertexAttribArray(loc.aUv);
    gl.vertexAttribPointer(loc.aUv, 2, gl.FLOAT, false, stride, 6 * 4);

    gl.uniformMatrix4fv(loc.uModel, false, modelMatrix);
    gl.uniform1f(loc.uEmissive, emissive);

    if (tex) {
      gl.uniform1i(loc.uUseTex, 1);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform1i(loc.uTex, 0);
    } else {
      gl.uniform1i(loc.uUseTex, 0);
      gl.uniform3fv(loc.uSolidColor, solidColor);
    }

    gl.drawArrays(gl.TRIANGLES, 0, mesh.vertexCount);
  }

  render(state, timeSec) {
    const gl = this.gl;
    const loc = this.loc;
    const { player, maze, hintPath, hintTimer } = state;

    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.program);

    const eyeY = 0.56 + player.bobOffset;
    const viewMatrix = mat4View(player.x, eyeY, player.z, player.yaw, player.pitch);

    gl.uniformMatrix4fv(loc.uProj, false, this.projMatrix);
    gl.uniformMatrix4fv(loc.uView, false, viewMatrix);

    // Subtle organic torch flicker
    const flicker =
      1.72 +
      Math.sin(timeSec * 7.3) * 0.06 +
      Math.sin(timeSec * 15.7) * 0.035;

    const fwdX = Math.sin(player.yaw);
    const fwdZ = -Math.cos(player.yaw);
    const torchX = player.x + fwdX * 0.14;
    const torchY = eyeY + 0.05;
    const torchZ = player.z + fwdZ * 0.14;

    const exitX = maze.exit.x + 0.5;
    const exitZ = maze.exit.z + 0.5;

    gl.uniform3f(loc.uCameraPos, player.x, eyeY, player.z);
    gl.uniform3f(loc.uTorchPos, torchX, torchY, torchZ);
    gl.uniform1f(loc.uTorchIntensity, flicker);
    gl.uniform3f(loc.uPortalPos, exitX, 0.62, exitZ);

    // 1. Static Maze Geometry
    this._drawMesh(this.wallMesh, this.identity, this.wallTex, null, 0.0);
    this._drawMesh(this.floorMesh, this.identity, this.floorTex, null, 0.0);
    this._drawMesh(this.ceilMesh, this.identity, this.ceilTex, null, 0.0);

    // 2. Collectible Relics (Floating Golden-Amber Crystals)
    const relicColor = [0.98, 0.78, 0.34];
    for (let i = 0; i < maze.relics.length; i++) {
      const r = maze.relics[i];
      if (r.collected) continue;
      const rx = r.x + 0.5;
      const rz = r.z + 0.5;
      const ry = 0.48 + Math.sin(timeSec * 2.6 + i * 1.7) * 0.07;
      const model = mat4TRS(rx, ry, rz, timeSec * 1.4 + i, 0.25, 1, 1, 1);
      this._drawMesh(this.crystalMesh, model, null, relicColor, 0.85);
    }

    // 3. Exit Portal (Spinning Dual Golden Rings + Emerald-Teal Energy Core)
    const portalCoreColor = [0.28, 0.92, 0.84];
    const portalRingColor = [0.92, 0.72, 0.36];
    const coreY = 0.62 + Math.sin(timeSec * 2.0) * 0.04;

    const coreModel = mat4TRS(exitX, coreY, exitZ, -timeSec * 1.2, 0, 1.0, 1.0, 1.0);
    this._drawMesh(this.pillarMesh, coreModel, null, portalCoreColor, 0.95);

    const outerRingModel = mat4TRS(exitX, 0.62, exitZ, timeSec * 0.95, 0.2, 1.05, 1.05, 1.05);
    this._drawMesh(this.ringMesh, outerRingModel, null, portalRingColor, 0.72);

    const innerRingModel = mat4TRS(exitX, 0.62, exitZ, -timeSec * 1.45, Math.PI * 0.35, 0.76, 0.76, 0.76);
    this._drawMesh(this.ringMesh, innerRingModel, null, portalCoreColor, 0.85);

    // 4. Hint Firefly Trail (Floating golden orbs along next few BFS steps)
    if (hintTimer > 0 && hintPath.length > 1) {
      const maxSteps = Math.min(hintPath.length, 7);
      const pulse = 0.8 + Math.sin(timeSec * 6.0) * 0.2;
      const orbColor = [1.0 * pulse, 0.86 * pulse, 0.44 * pulse];
      for (let i = 1; i < maxSteps; i++) {
        const cell = hintPath[i];
        const fx = cell.x + 0.5;
        const fz = cell.z + 0.5;
        const fy = 0.36 + Math.sin(timeSec * 4.0 - i * 0.65) * 0.07;
        const scale = Math.max(0.55, 1.0 - i * 0.08);
        const model = mat4TRS(fx, fy, fz, timeSec * 2.2 + i, 0, scale, scale, scale);
        this._drawMesh(this.orbMesh, model, null, orbColor, 0.95);
      }
    }
  }
}
