import * as THREE from 'three';
import { MOVE_SPEED, armReach, clamp, forward, gloveOffset, guardOffset, makeRound, neutralInput, worldPoint } from '../shared/game.js';
import { resolveArm } from '../shared/rig.js';

export const COLORS = [0x44cfb4, 0xff815e];

export function createArena(host) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  const deviceRatio = Math.min(window.devicePixelRatio, 1.65);
  let drawRatio = deviceRatio;
  let frameSum = 0;
  let frameCount = 0;
  renderer.setPixelRatio(drawRatio);
  renderer.setClearColor(0xbde8e8);
  host.append(renderer.domElement);

  const world = new THREE.Scene();
  world.fog = new THREE.Fog(0xc4e7e6, 14, 35);
  const camera = new THREE.PerspectiveCamera(67, 1, 0.025, 70);
  world.add(camera);
  world.add(new THREE.HemisphereLight(0xfff6dc, 0xb691bd, 1.55));
  const key = new THREE.DirectionalLight(0xfff6dc, 1.3);
  key.position.set(-3, 7, -2);
  world.add(key);
  const rim = new THREE.DirectionalLight(0xbbd9ff, 0.55);
  rim.position.set(3, 3, 5);
  world.add(rim);

  const bands = new THREE.DataTexture(new Uint8Array([65, 130, 195, 255]), 4, 1, THREE.RedFormat);
  bands.minFilter = bands.magFilter = THREE.NearestFilter;
  bands.needsUpdate = true;

  function paint(color) {
    return new THREE.MeshToonMaterial({ color, gradientMap: bands });
  }

  const raw = (color) => new THREE.MeshBasicMaterial({ color });
  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const sphere = new THREE.SphereGeometry(1, 18, 12);
  const column = new THREE.CylinderGeometry(1, 1, 1, 16);
  const ringMaterial = paint(0x95dac8);
  const dark = paint(0x465877);
  const black = paint(0x557e9a);
  const chalk = raw(0xfff0cb);
  const teal = paint(COLORS[0]);
  const amber = paint(COLORS[1]);
  const ink = raw(0x22263e);
  const outline = new THREE.MeshBasicMaterial({ color: 0x242842, side: THREE.BackSide });

  function mesh(parent, geometry, material, sx, sy, sz, x = 0, y = 0, z = 0) {
    const model = new THREE.Mesh(geometry, material);
    model.scale.set(sx, sy, sz);
    model.position.set(x, y, z);
    parent.add(model);
    return model;
  }

  function box(parent, material, ...transform) {
    return mesh(parent, unitBox, material, ...transform);
  }

  function orb(parent, material, ...transform) {
    return mesh(parent, sphere, material, ...transform);
  }

  function inkedOrb(parent, material, ...transform) {
    const model = orb(parent, material, ...transform);
    orb(model, outline, 1.065, 1.065, 1.065);
    return model;
  }

  function rod(parent, material, radius, a, b) {
    const from = new THREE.Vector3(...a);
    const to = new THREE.Vector3(...b);
    const displacement = to.clone().sub(from);
    const model = mesh(parent, column, material, radius, displacement.length(), radius);
    model.position.copy(from.addScaledVector(displacement, 0.5));
    model.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), displacement.normalize());
    return model;
  }

  box(world, black, 70, 0.16, 70, 0, -0.64, 0);
  box(world, dark, 7.39, 0.54, 7.39, 0, -0.28, 0);
  box(world, ringMaterial, 7.26, 0.08, 7.26, 0, -0.04, 0);
  const corners = [[-3.42, -3.42], [3.42, -3.42], [3.42, 3.42], [-3.42, 3.42]];
  const ropeMaterial = paint(0xffe2a3);
  for (const [index, [x, z]] of corners.entries()) {
    const [nx, nz] = corners[(index + 1) % corners.length];
    const accent = index % 2 === 0 ? teal : amber;
    box(world, ink, 0.25, 1.66, 0.25, x, 0.81, z);
    box(world, accent, 0.33, 0.93, 0.33, x, 1.04, z);
    box(world, accent, 0.05 + Math.abs(nx - x), 0.032, 0.05 + Math.abs(nz - z), (x + nx) / 2, -0.32, (z + nz) / 2);
    for (const y of [0.53, 0.86, 1.19, 1.49]) {
      const material = y === 1.49 ? accent : ropeMaterial;
      rod(world, ink, 0.035, [x, y, z], [nx, y, nz]);
      rod(world, material, 0.035, [x, y + 0.024, z], [nx, y + 0.024, nz]);
    }
    box(world, chalk, Math.max(0.013, Math.abs(nx - x) - 0.15), 0.002,
      Math.max(0.013, Math.abs(nz - z) - 0.15), (x + nx) / 2 * 0.91, 0.002, (z + nz) / 2 * 0.91);
  }

  const marker = new THREE.Mesh(new THREE.RingGeometry(1.02, 1.036, 40), chalk);
  marker.rotation.x = -Math.PI / 2;
  marker.position.y = 0.003;
  world.add(marker);

  function backdrop() {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#a6d9db';
    ctx.fillRect(0, 0, 1024, 512);
    ctx.fillStyle = '#bcf0df';
    for (let ray = 0; ray < 18; ray += 1) {
      const angle = ray * Math.PI / 9;
      ctx.beginPath();
      ctx.moveTo(510, 350);
      ctx.lineTo(510 + Math.cos(angle) * 1100, 350 + Math.sin(angle) * 1100);
      ctx.lineTo(510 + Math.cos(angle + 0.16) * 1100, 350 + Math.sin(angle + 0.16) * 1100);
      ctx.fill();
    }
    ctx.fillStyle = '#fbe7ac';
    ctx.beginPath();
    ctx.arc(510, 350, 141, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 0.24;
    ctx.fillStyle = '#526b92';
    for (let y = 10; y < 512; y += 15) {
      for (let x = 10; x < 1024; x += 15) {
        ctx.beginPath();
        ctx.arc(x + (y % 2) * 6, y, 1 + y / 255, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshBasicMaterial({ map: texture });
  }

  const wall = backdrop();
  const wallGeometry = new THREE.PlaneGeometry(26, 12);
  const crowd = new THREE.InstancedMesh(sphere, paint(0xffffff), 100);
  const spectator = new THREE.Object3D();
  const fanColors = [0x6385a2, 0x797eb5, 0x458f8d, 0xdb9e8c, 0x90a7c4, 0xdeba8e].map((color) => new THREE.Color(color));
  let fan = 0;
  world.add(crowd);
  for (const sign of [-1, 1]) {
    for (let tier = 0; tier < 3; tier += 1) {
      box(world, dark, 18, 0.25 + tier * 0.29, 0.79, 0, -0.5 + tier * 0.15, sign * (6 + tier * 0.8));
      box(world, chalk, 18, 0.011, 0.022, 0, -0.36 + tier * 0.295, sign * (5.6 + tier * 0.8));
      for (let seat = 0; seat < 16; seat += 1) {
        spectator.position.set((seat - 7.5) * 1.06 + tier * 0.25, 0.22 + tier * 0.33 + Math.sin(seat * 6.2 + tier) * 0.09,
          sign * (6 + tier * 0.8));
        spectator.scale.set(0.31, 0.50, 0.28);
        spectator.updateMatrix();
        crowd.setMatrixAt(fan, spectator.matrix);
        crowd.setColorAt(fan, fanColors[(seat * 7 + tier * 3) % fanColors.length]);
        fan += 1;
      }
    }
    const endWall = mesh(world, wallGeometry, wall, 1, 1, 1, 0, 4.2, sign * 10.9);
    endWall.rotation.y = sign > 0 ? Math.PI : 0;
    const sideWall = mesh(world, wallGeometry, wall, 1, 1, 1, sign * 10.9, 4.2, 0);
    sideWall.rotation.y = sign > 0 ? -Math.PI / 2 : Math.PI / 2;
    for (const x of [-3.8, -1.25, 1.25, 3.8]) {
      box(world, dark, 0.5, 0.22, 1.35, x, 4.7, sign * 2.7);
      box(world, chalk, 0.38, 0.028, 1.18, x, 4.57, sign * 2.7);
    }
    box(world, dark, 10, 0.18, 0.32, 0, 4.84, sign * 2.7);
  }
  crowd.count = fan;

  const skin = paint(0x455478);
  const undersuit = paint(0x2d3558);
  const pink = paint(0xff9e9a);
  const ivory = raw(0xfff4d8);
  const shine = raw(0xffe4a5);
  const shadow = new THREE.MeshBasicMaterial({ color: 0x354770, transparent: true, opacity: 0.19, depthWrite: false });
  const materials = COLORS.map((color) => ({
    main: paint(color),
    stripe: raw(color),
  }));

  function glove(parent, index) {
    const group = new THREE.Group();
    parent.add(group);
    const { main, stripe } = materials[index];
    inkedOrb(group, main, 0.145, 0.137, 0.181, 0, 0.025, -0.05);
    inkedOrb(group, main, 0.072, 0.080, 0.101, 0.095, -0.028, -0.025);
    inkedOrb(group, skin, 0.101, 0.09, 0.105, 0, 0, 0.115);
    orb(group, stripe, 0.102, 0.092, 0.026, 0, 0, 0.126);
    orb(group, shine, 0.051, 0.010, 0.044, -0.040, 0.143, -0.067).rotation.y = 0.31;
    return group;
  }

  function createFighter(index) {
    const group = new THREE.Group();
    world.add(group);
    const { main, stripe } = materials[index];
    orb(group, shadow, 0.44, 0.004, 0.29, 0, 0.009, 0.015);
    inkedOrb(group, undersuit, 0.32, 0.46, 0.20, 0, 1.15);
    inkedOrb(group, main, 0.31, 0.26, 0.13, 0, 1.32, 0.13);
    inkedOrb(group, skin, 0.265, 0.17, 0.21, 0, 0.89);
    orb(group, ivory, 0.13, 0.054, 0.018, 0, 1.33, 0.254);
    box(group, stripe, 0.23, 0.019, 0.012, 0, 1.332, 0.275).rotation.z = -0.19;

    const head = new THREE.Group();
    head.position.set(0, 1.71, 0.035);
    group.add(head);
    inkedOrb(head, main, 0.236, 0.255, 0.201);
    inkedOrb(head, ivory, 0.195, 0.163, 0.066, 0, -0.037, 0.167);
    const eyes = [];
    for (const side of [-1, 1]) {
      inkedOrb(head, main, 0.08, 0.115, 0.079, side * 0.218, -0.038, 0.023);
      const eye = new THREE.Group();
      eye.position.set(side * 0.080, 0.023, 0.228);
      head.add(eye);
      orb(eye, ink, 0.055, 0.067, 0.019);
      orb(eye, ivory, 0.045, 0.054, 0.013, 0, 0.001, 0.012);
      orb(eye, ink, 0.022, 0.032, 0.012, side * -0.006, -0.002, 0.023);
      orb(eye, ivory, 0.007, 0.009, 0.006, -0.009, 0.016, 0.031);
      eyes.push(eye);
      box(head, ink, 0.089, 0.016, 0.020, side * 0.081, 0.109, 0.222).rotation.z = side * 0.22;
      orb(head, pink, 0.042, 0.016, 0.013, side * 0.132, -0.069, 0.216);
    }
    const mouth = orb(head, ink, 0.044, 0.022, 0.013, 0.008, -0.095, 0.229);
    orb(head, ivory, 0.025, 0.010, 0.007, 0.008, -0.087, 0.242);
    const tuft = inkedOrb(head, main, 0.071, 0.039, 0.046, -0.037, 0.246, 0.029);
    tuft.rotation.z = 0.37;
    const arms = [-1, 1].map(() => ({
      glove: glove(group, index),
      upper: inkedOrb(group, undersuit, 0.084, 0.25, 0.084),
      lower: inkedOrb(group, skin, 0.078, 0.24, 0.078),
      pad: inkedOrb(group, main, 0.135, 0.122, 0.137),
    }));
    const legs = [1, -1].map((side) => ({
      side,
      upper: inkedOrb(group, undersuit, 0.11, 0.24, 0.12),
      lower: inkedOrb(group, skin, 0.092, 0.22, 0.10),
      pad: orb(group, main, 0.105, 0.086, 0.10),
      shoe: inkedOrb(group, ivory, 0.134, 0.094, 0.171),
      ankle: new THREE.Vector3(side * 0.15, 0.13, side * 0.06),
    }));
    return { group, arms, head, eyes, mouth, legs, stepPhase: 0 };
  }

  const fighters = COLORS.map((_, index) => createFighter(index));
  const localHands = COLORS.map((_, index) => [-1, 1].map((side) => {
    const hand = glove(camera, index);
    hand.scale.x = -side;
    inkedOrb(hand, skin, 0.084, 0.084, 0.30, 0, -0.049, 0.33);
    return hand;
  }));
  const up = new THREE.Vector3(0, 1, 0);
  const delta = new THREE.Vector3();
  function limb(mesh, from, to) {
    mesh.position.copy(from).lerp(to, 0.5);
    delta.subVectors(to, from);
    mesh.scale.y = delta.length() * 0.59;
    mesh.quaternion.setFromUnitVectors(up, delta.normalize());
  }

  const hip = new THREE.Vector3();
  const knee = new THREE.Vector3();
  const foot = new THREE.Vector3();
  const legDirection = new THREE.Vector3();
  const bendDirection = new THREE.Vector3();
  function drawLegs(model, fighter, dt) {
    const heading = forward(fighter.angle);
    const vx = fighter.velocityX;
    const vz = fighter.velocityZ;
    const lateral = clamp((vx * heading.z - vz * heading.x) / MOVE_SPEED, -1, 1);
    const front = clamp((vx * heading.x + vz * heading.z) / MOVE_SPEED, -1, 1);
    const speed = Math.min(1, Math.hypot(lateral, front));
    if (speed > 0.06) model.stepPhase = (model.stepPhase + dt * (4 + speed * 8)) % (Math.PI * 2);
    const smoothing = 1 - Math.exp(-dt * 19);

    for (const [index, leg] of model.legs.entries()) {
      const phase = model.stepPhase + index * Math.PI;
      const swing = Math.sin(phase);
      const lift = Math.max(0, Math.cos(phase)) * speed;
      const offset = index * 4;
      const pose = fighter.legs;
      const gait = pose ? 0 : 1;
      const spread = (pose?.[offset] ?? 0) * 0.12 + lateral * swing * 0.18 * gait;
      const stride = (pose?.[offset + 1] ?? 0) * 0.23 + front * swing * 0.23 * gait;
      const raised = Math.max((pose?.[offset + 2] ?? 0) * 0.23, lift * 0.10 * gait);
      hip.set(leg.side * 0.146, 0.89, 0);
      foot.set(leg.side * 0.15 + clamp(spread, -0.15, 0.15), 0.13 + raised,
        leg.side * 0.05 + clamp(stride, -0.27, 0.27));
      leg.ankle.lerp(foot, smoothing);
      legDirection.subVectors(leg.ankle, hip);
      const distance = legDirection.length();
      legDirection.divideScalar(distance);
      bendDirection.set(0, 0, 1).addScaledVector(legDirection, -legDirection.z).normalize();
      const bend = Math.sqrt(Math.max(0, 0.41 ** 2 - distance ** 2 / 4));
      knee.copy(hip).lerp(leg.ankle, 0.5)
        .addScaledVector(bendDirection, bend + (pose?.[offset + 3] ?? 0) * 0.035);
      limb(leg.upper, hip, knee);
      limb(leg.lower, knee, leg.ankle);
      leg.pad.position.copy(knee);
      leg.pad.position.z += 0.044;
      leg.shoe.position.copy(leg.ankle);
      leg.shoe.position.y -= 0.023;
      leg.shoe.position.z += 0.054;
      leg.shoe.rotation.y = leg.side * 0.09 + lateral * 0.12;
    }
  }

  function resize() {
    const width = host.clientWidth;
    const height = host.clientHeight;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.fov = width / height < 1 ? 72 : 65;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(host);
  resize();

  const initial = makeRound();
  const noInput = neutralInput();
  const shoulder = new THREE.Vector3();
  const elbow = new THREE.Vector3();
  const wrist = new THREE.Vector3();
  const projectedGlove = new THREE.Vector3();
  const projectedElbow = new THREE.Vector3();
  const gloveAxis = new THREE.Vector3(0, 0, -1);
  const gloveDirection = new THREE.Vector3();
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const star = new THREE.Shape();
  for (let point = 0; point < 10; point += 1) {
    const angle = (point - 2.5) * Math.PI / 5;
    const radius = point % 2 === 0 ? 1 : 0.39;
    if (point === 0) star.moveTo(Math.cos(angle) * radius, Math.sin(angle) * radius);
    else star.lineTo(Math.cos(angle) * radius, Math.sin(angle) * radius);
  }
  star.closePath();
  const starGeometry = new THREE.ShapeGeometry(star);
  const bursts = [0, 1].map(() => {
    const material = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false });
    const group = new THREE.Group();
    group.visible = false;
    world.add(group);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.84, 1, 24), material);
    group.add(ring);
    const sparks = Array.from({ length: 6 }, () => mesh(group, starGeometry, material, 0.025, 0.025, 1));
    return { group, material, ring, sparks, start: -Infinity, kind: null };
  });

  function impact(event, index) {
    const burst = bursts[index];
    burst.start = performance.now() / 1000;
    burst.kind = event.kind;
    burst.strength = event.strength;
    burst.group.position.set(event.x, event.y, event.z);
    burst.material.color.set(event.kind === 'block' ? 0x7eeaff
      : event.kind === 'break' || event.strength === 'heavy' ? 0xffd05d : 0xffb082);
  }

  function clearImpacts() {
    for (const burst of bursts) burst.start = -Infinity;
  }
  let cameraReady = false;
  let previousSlot;
  let previousPreview;

  function draw(local, remote, slot, pose, clock, dt) {
    frameSum += dt;
    frameCount += 1;
    if (frameSum > 1.3) {
      const frameTime = frameSum / frameCount;
      const nextRatio = frameTime > 0.020 ? Math.max(deviceRatio * 0.68, drawRatio - 0.13)
        : frameTime < 0.0175 ? Math.min(deviceRatio, drawRatio + 0.06) : drawRatio;
      if (Math.abs(nextRatio - drawRatio) > 0.01) {
        drawRatio = nextRatio;
        renderer.setPixelRatio(drawRatio);
      }
      frameSum = 0;
      frameCount = 0;
    }
    const localIndex = slot ?? 0;
    const previewing = !local;
    if (previewing) {
      const narrow = camera.aspect < 1.23;
      local = { ...initial.fighters[localIndex], x: -0.8, z: -2.65, angle: narrow ? 0.27 : 0.62 };
      remote = { ...initial.fighters[1 - localIndex], x: 0, z: 0.25, angle: Math.PI + 0.27 };
    }
    pose ??= noInput;
    const heading = forward(local.angle);
    const eye = 1.64;
    const distance = 0.09;
    const x = local.x + heading.x * distance;
    const z = local.z + heading.z * distance;
    const idleY = Math.sin(clock * 2.5) * 0.006;
    if (!cameraReady || previousSlot !== localIndex || previousPreview !== previewing) {
      camera.position.set(x, eye, z);
      cameraReady = true;
    } else {
      const blend = 1 - Math.exp(-dt * 34);
      camera.position.x += (x - camera.position.x) * blend;
      camera.position.z += (z - camera.position.z) * blend;
    }
    previousSlot = localIndex;
    previousPreview = previewing;
    camera.position.y = eye + idleY;
    const contact = bursts[localIndex];
    const impactAge = clock - contact.start;
    const kick = !reduceMotion.matches && impactAge >= 0 && impactAge < 0.18
      ? Math.sin(Math.PI * impactAge / 0.18) * (contact.kind === 'block' ? 0.035 : 0.13) : 0;
    const pitch = previewing && camera.aspect < 0.82 ? 1.35 : 0.32;
    camera.lookAt(camera.position.x + heading.x * 4, eye - pitch + kick, camera.position.z + heading.z * 4);
    camera.updateMatrixWorld();

    for (const burst of bursts) {
      const progress = Math.max(0, clock - burst.start) / 0.22;
      burst.group.visible = progress < 1;
      if (!burst.group.visible) continue;
      burst.group.quaternion.copy(camera.quaternion);
      burst.ring.scale.setScalar(0.075 + progress * (burst.strength === 'heavy' ? 0.43 : 0.32));
      burst.material.opacity = 0.86 * (1 - progress);
      burst.sparks.forEach((spark, index) => {
        const angle = index * Math.PI * 2 / burst.sparks.length;
        const radius = 0.09 + progress * (index % 2 === 0 ? 0.33 : 0.4);
        spark.visible = !reduceMotion.matches;
        spark.position.set(Math.cos(angle) * radius, Math.sin(angle) * radius, 0);
        const size = (index % 2 ? 0.045 : 0.070) * (1 - progress);
        spark.scale.set(size, size, 1);
        spark.rotation.z = angle + progress * 1.9;
      });
    }

    fighters.forEach((model, index) => {
      model.group.visible = index !== localIndex;
      if (!model.group.visible) return;
      model.group.position.set(remote.x, 0, remote.z);
      model.group.rotation.y = remote.angle;
      drawLegs(model, remote, dt);
      const flash = Math.max(0, 1 - (clock - bursts[index].start) / 0.22);
      const blinking = (clock % 4.7) > 4.61;
      model.eyes.forEach((eye) => { eye.scale.y = blinking ? 0.08 : flash > 0.1 ? 0.44 : 1; });
      model.mouth.scale.y = 0.022 + flash * 0.027 + (remote.hand ? 0.008 : 0);
      model.head.rotation.z = remote.hp === 0 ? -0.32 : flash * 0.18;
      model.head.position.y = 1.71 + (previewing && !reduceMotion.matches ? Math.sin(clock * 3.1) * 0.022 : 0);
      model.arms.forEach((arm, armIndex) => {
        const side = armIndex === 0 ? -1 : 1;
        const hand = armIndex === 0 ? 'left' : 'right';
        const isSwing = remote.hand === hand;
        const animatedSwing = isSwing && !remote.trackedAttack;
        const animatedGuard = remote.guard && !remote.guardTracked;
        const tracked = resolveArm(remote.rig?.[armIndex]);
        const rigDrivesArm = tracked && !animatedSwing && !animatedGuard;
        const extension = animatedSwing ? armReach(remote.age, remote.contactAge, remote.aim, remote.strength) : 0;
        const offset = armIndex * 3;
        const sample = remote.pose;
        if (rigDrivesArm) {
          wrist.copy(tracked.wrist);
          shoulder.copy(tracked.shoulder);
          elbow.copy(tracked.elbow);
        } else if (animatedSwing || animatedGuard) {
          const center = animatedSwing
            ? gloveOffset(hand, remote.age, remote.contactAge, remote.aim, remote.strength) : guardOffset(hand);
          wrist.set(center.x, center.y, center.z);
        } else {
          wrist.set(-side * 0.29 - (sample?.[offset] ?? 0) * 0.09,
            1.43 + (sample?.[offset + 1] ?? 0) * 0.12,
            0.34 + Math.max(0, sample?.[offset + 2] ?? 0) * 0.15);
        }
        arm.glove.position.copy(wrist);
        if (rigDrivesArm) {
          gloveDirection.subVectors(wrist, elbow).normalize();
          arm.glove.quaternion.setFromUnitVectors(gloveAxis, gloveDirection);
        } else {
          arm.glove.rotation.set(0, Math.PI, 0);
          shoulder.set(-side * 0.35, 1.47, 0.01);
          elbow.set(-side * 0.37, Math.min(1.21 + extension * 0.25, wrist.y - 0.14), wrist.z * 0.37);
        }
        arm.pad.position.copy(shoulder);
        limb(arm.upper, shoulder, elbow);
        limb(arm.lower, elbow, wrist);
      });
    });

    localHands.forEach((pair, index) => pair.forEach((hand, armIndex) => {
      hand.visible = index === localIndex && !previewing;
      if (!hand.visible) return;
      const side = armIndex === 0 ? -1 : 1;
      const name = armIndex === 0 ? 'left' : 'right';
      const swinging = local.hand === name;
      const animatedSwing = swinging && !local.trackedAttack;
      const extension = animatedSwing ? armReach(local.age, local.contactAge, local.aim, local.strength) : 0;
      const sample = pose.pose;
      const offset = armIndex * 3;
      const guard = !local.hand && (local.guard || (pose.guard && !local.staggered && !local.guardBroken));
      const animatedGuard = guard && !(pose.guard ? pose.guardTracked : local.guardTracked);
      const tracked = resolveArm(pose.rig?.[armIndex]);
      if (tracked && !animatedSwing && !animatedGuard) {
        const center = worldPoint(local, tracked.wrist);
        const elbow = worldPoint(local, tracked.elbow);
        camera.worldToLocal(projectedGlove.copy(center));
        camera.worldToLocal(projectedElbow.copy(elbow));
        gloveDirection.subVectors(projectedGlove, projectedElbow).normalize();
        hand.position.copy(projectedGlove);
        hand.position.z = Math.min(-0.17, hand.position.z);
        hand.quaternion.setFromUnitVectors(gloveAxis, gloveDirection);
        return;
      }
      const horizontal = sample ? (sample[offset] - side * 0.5) * 0.18 : 0;
      const lift = sample ? sample[offset + 1] * 0.12 : 0;
      const depth = sample ? Math.max(0, sample[offset + 2]) * 0.12 : 0;
      hand.position.set(
        side * (animatedGuard ? 0.22 : 0.35) + horizontal,
        (animatedGuard ? -0.13 : -0.29) + lift + idleY,
        -0.51 - depth,
      );
      if (animatedSwing || animatedGuard) {
        const offset = animatedSwing
          ? gloveOffset(name, local.age, local.contactAge, local.aim, local.strength) : guardOffset(name);
        const center = worldPoint(local, offset);
        camera.worldToLocal(projectedGlove.set(center.x, center.y, center.z));
        const blend = animatedSwing ? Math.min(1, extension * 3.6) : 0.92;
        hand.position.lerp(projectedGlove, blend);
      }
      hand.rotation.set(-0.20 + extension * 0.19, side * -0.13, -side * 0.12);
    }));

    renderer.render(world, camera);
  }

  return { draw, impact, clearImpacts };
}
