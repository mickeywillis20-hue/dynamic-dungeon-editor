// Construction des éléments de la carte (createItem) et du personnage (createCharacter).
import * as THREE from 'three';
import { ITEM_TYPES, geo, add, rockGeometry, addBeamDefs } from './builders.js';

export function createItem(type, M) {
  const g = new THREE.Group();
  g.userData.type = type;
  g.userData.radius = ITEM_TYPES[type].radius;

  switch (type) {
    case 'arbre': {
      const trunk = geo('trunk', () => {
        const t = new THREE.CylinderGeometry(0.26, 0.46, 4.0, 8, 4);
        t.translate(0, 2.0, 0);
        const uv = t.attributes.uv;
        for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2, uv.getY(i) * 2.5);
        t.setAttribute('uv2', t.attributes.uv.clone());
        return t;
      });
      add(g, trunk, M.bark);
      const branch = geo('branch', () => { const b = new THREE.CylinderGeometry(0.09, 0.18, 1.9, 6); b.translate(0, 0.95, 0); return b; });
      add(g, branch, M.bark, 0.45, 3.0, 0.1, 0, 0, -0.75);
      add(g, branch, M.bark, -0.5, 3.2, -0.15, 0.2, 0.5, 0.8);
      const blobA = geo('blobA', () => { const b = new THREE.IcosahedronGeometry(1.75, 1); b.setAttribute('uv2', b.attributes.uv.clone()); return b; });
      const blobB = geo('blobB', () => { const b = new THREE.IcosahedronGeometry(1.25, 1); b.setAttribute('uv2', b.attributes.uv.clone()); return b; });
      const mats = [M.leaves, M.leavesGold, M.leavesDeep];
      const lm = mats[Math.floor((g.id * 0.618) % 1 * 3) % 3];
      add(g, blobA, lm, 0, 5.4, 0, 0, 0, 0, 1.0, 0.9, 1.0);
      add(g, blobB, lm, 1.25, 4.5, 0.5, 0.4, 0.5, 0, 1, 0.9, 1);
      add(g, blobB, lm, -1.1, 4.7, -0.7, 0.2, 1.2, 0.3, 1.05, 0.95, 1);
      add(g, blobB, lm, 0.1, 6.5, -0.2, 0.6, 0.2, 0.2, 0.9, 0.8, 0.9);
      break;
    }
    case 'sapin': {
      const trunk = geo('pineTrunk', () => { const t = new THREE.CylinderGeometry(0.2, 0.34, 2.4, 7); t.translate(0, 1.2, 0); t.setAttribute('uv2', t.attributes.uv.clone()); return t; });
      add(g, trunk, M.bark);
      const cone = geo('cone', () => { const c = new THREE.ConeGeometry(1.65, 2.6, 9, 1); c.setAttribute('uv2', c.attributes.uv.clone()); return c; });
      add(g, cone, M.leavesDeep, 0, 2.7, 0, 0, 0, 0, 1.0, 1.0, 1.0);
      add(g, cone, M.leavesDeep, 0, 4.0, 0, 0, 0.4, 0, 0.8, 0.95, 0.8);
      add(g, cone, M.leavesDeep, 0, 5.2, 0, 0, 0.8, 0, 0.58, 0.9, 0.58);
      add(g, cone, M.leaves, 0, 6.2, 0, 0, 0.2, 0, 0.36, 0.8, 0.36);
      break;
    }
    case 'rocher': {
      const r1 = geo('rock1', () => rockGeometry(1.7, 1));
      const r2 = geo('rock2', () => rockGeometry(5.3, 0));
      add(g, r1, M.rock, 0, 0.85, 0, 0, 0.4, 0);
      add(g, r2, M.rock, 1.1, 0.4, 0.5, 0, 1.3, 0, 0.62, 0.7, 0.62);
      add(g, r2, M.rock, -0.9, 0.3, -0.6, 0, 2.1, 0, 0.45, 0.55, 0.45);
      break;
    }
    case 'buisson': {
      const b = geo('bush', () => { const s = new THREE.IcosahedronGeometry(0.62, 1); s.setAttribute('uv2', s.attributes.uv.clone()); return s; });
      add(g, b, M.leaves, 0, 0.42, 0, 0, 0, 0, 1.1, 0.85, 1.1);
      add(g, b, M.leavesDeep, 0.5, 0.3, 0.2, 0.3, 0.7, 0, 0.78, 0.7, 0.78);
      add(g, b, M.leavesGold, -0.42, 0.3, -0.25, 0.2, 1.4, 0, 0.72, 0.66, 0.72);
      break;
    }
    case 'mur': {
      const wall = geo('wall', () => {
        const b = new THREE.BoxGeometry(6, 3.0, 1.15);
        b.translate(0, 1.5, 0);
        scaleBoxUV(b, 0.55, 0.55);
        return b;
      });
      add(g, wall, M.stone);
      const merlon = geo('merlon', () => { const b = new THREE.BoxGeometry(0.75, 0.7, 1.15); b.translate(0, 0.35, 0); scaleBoxUV(b, 0.55, 0.55); return b; });
      for (let i = -2; i <= 2; i++) add(g, merlon, M.stone, i * 1.3, 3.0, 0);
      break;
    }
    case 'tour': {
      const body = geo('towerBody', () => { const c = new THREE.CylinderGeometry(2.4, 2.75, 11, 14, 6, false); c.translate(0, 5.5, 0); scaleCylUV(c, 3, 4); return c; });
      add(g, body, M.stone);
      const rim = geo('towerRim', () => { const c = new THREE.CylinderGeometry(2.95, 2.6, 1.0, 14, 1); c.translate(0, 11.4, 0); scaleCylUV(c, 3, 1); return c; });
      add(g, rim, M.stone);
      const merlon = geo('towerMerlon', () => { const b = new THREE.BoxGeometry(0.75, 0.85, 0.5); b.translate(0, 0.42, 0); scaleBoxUV(b, 0.6, 0.6); return b; });
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        add(g, merlon, M.stone, Math.sin(a) * 2.72, 11.9, Math.cos(a) * 2.72, 0, a, 0);
      }
      const roof = geo('towerRoof', () => { const c = new THREE.ConeGeometry(2.45, 3.4, 14, 1); c.translate(0, 1.7, 0); scaleCylUV(c, 4, 2); return c; });
      add(g, roof, M.roof, 0, 12.1, 0);
      const slit = geo('slit', () => new THREE.BoxGeometry(0.42, 1.1, 0.2));
      add(g, slit, M.lampGlow, 0, 5.0, 2.72, 0, 0, 0);
      add(g, slit, M.lampGlow, 2.2, 8.2, 0.9, 0, Math.PI / 2 + 0.4, 0);
      add(g, slit, M.lampGlow, -2.1, 3.2, -1.2, 0, -Math.PI / 2 - 0.5, 0);
      break;
    }
    case 'donjon': {
      const keep = geo('keep', () => { const b = new THREE.BoxGeometry(8.5, 11, 6.5); b.translate(0, 5.5, 0); scaleBoxUV(b, 0.55, 0.55); return b; });
      add(g, keep, M.stone);
      const roof = geo('keepRoof', () => { const c = new THREE.ConeGeometry(6.4, 5.2, 4, 1); c.rotateY(Math.PI / 4); c.translate(0, 2.6, 0); scaleCylUV(c, 3, 2); return c; });
      add(g, roof, M.roof, 0, 11.0, 0, 0, 0, 0, 1.02, 1.0, 0.82);
      const turret = geo('turret', () => { const c = new THREE.CylinderGeometry(1.5, 1.65, 13.5, 12, 4); c.translate(0, 6.75, 0); scaleCylUV(c, 2.5, 4); return c; });
      add(g, turret, M.stone, -4.4, 0, 1.4);
      add(g, turret, M.stone, 4.4, 0, 1.4);
      const tRoof = geo('turretRoof', () => { const c = new THREE.ConeGeometry(1.9, 3.4, 12, 1); c.translate(0, 1.7, 0); scaleCylUV(c, 3, 2); return c; });
      add(g, tRoof, M.roof, -4.4, 13.5, 1.4);
      add(g, tRoof, M.roof, 4.4, 13.5, 1.4);
      const win = geo('keepWin', () => new THREE.BoxGeometry(0.8, 1.6, 0.2));
      add(g, win, M.lampGlow, -2.2, 6.0, 3.3);
      add(g, win, M.lampGlow, 2.2, 6.0, 3.3);
      add(g, win, M.lampGlow, 0, 8.6, 3.3);
      // vitrail du donjon (translucide, à contre-jour)
      const glass = geo('keepGlass', () => { const p = new THREE.PlaneGeometry(2.2, 2.8); p.setAttribute('uv2', p.attributes.uv.clone()); return p; });
      const gm = add(g, glass, M.glass, 0, 4.4, 3.28);
      gm.castShadow = false; gm.receiveShadow = false;
      // porterie
      const door = geo('keepDoor', () => new THREE.BoxGeometry(2.0, 3.2, 0.3));
      add(g, door, M.wood, 0, 1.6, 3.25);
      addBeamDefs(g, [{ kind: 'sun', pos: [0, 4.4, 3.6], radiusTop: 0.9, radiusBottom: 2.6, length: 11, color: [1.0, 0.6, 0.32], intensity: 0.42 }]);
      break;
    }
    case 'portail': {
      const pillar = geo('gatePillar', () => { const b = new THREE.BoxGeometry(1.6, 6.4, 1.8); b.translate(0, 3.2, 0); scaleBoxUV(b, 0.5, 0.5); return b; });
      add(g, pillar, M.stone, -2.5, 0, 0);
      add(g, pillar, M.stone, 2.5, 0, 0);
      const lintel = geo('gateLintel', () => { const b = new THREE.BoxGeometry(7.0, 1.5, 2.1); b.translate(0, 0.75, 0); scaleBoxUV(b, 0.5, 0.5); return b; });
      add(g, lintel, M.stone, 0, 6.4, 0);
      const arch = geo('gateArch', () => { const t = new THREE.TorusGeometry(1.85, 0.42, 6, 14, Math.PI); t.setAttribute('uv2', t.attributes.uv.clone()); return t; });
      add(g, arch, M.stoneDark, 0, 4.4, 0, 0, 0, 0);
      const merlon = geo('gateMerlon', () => { const b = new THREE.BoxGeometry(0.8, 0.75, 2.1); b.translate(0, 0.37, 0); scaleBoxUV(b, 0.5, 0.5); return b; });
      for (let i = -2; i <= 2; i++) add(g, merlon, M.stone, i * 1.4, 7.9, 0);
      const door = geo('gateDoor', () => new THREE.BoxGeometry(3.4, 4.6, 0.25));
      add(g, door, M.wood, 0, 2.3, -0.35);
      // grille dorée
      for (let i = -3; i <= 3; i++) add(g, geo('bar', () => new THREE.CylinderGeometry(0.07, 0.07, 4.4, 6)), M.darkMetal, i * 0.48, 2.3, 0.4);
      break;
    }
    case 'vitrail': {
      const frame = geo('glassFrame', () => { const b = new THREE.BoxGeometry(4.4, 0.42, 0.5); b.translate(0, 0.21, 0); scaleBoxUV(b, 0.6, 0.6); return b; });
      const post = geo('glassPost', () => { const b = new THREE.BoxGeometry(0.46, 5.6, 0.5); b.translate(0, 2.8, 0); scaleBoxUV(b, 0.6, 0.6); return b; });
      add(g, frame, M.stoneDark, 0, 0, 0);
      add(g, frame, M.stoneDark, 0, 5.4, 0, 0, 0, 0, 0.9, 1.0, 1.0);
      add(g, post, M.stoneDark, -2.0, 0, 0);
      add(g, post, M.stoneDark, 2.0, 0, 0);
      const pane = geo('glassPane', () => { const p = new THREE.PlaneGeometry(3.6, 5.0); p.translate(0, 2.7, 0); p.setAttribute('uv2', p.attributes.uv.clone()); return p; });
      const pane2 = add(g, pane, M.glass, 0, 0, 0);
      pane2.castShadow = false; pane2.receiveShadow = false;
      // cadre de plomb derrière
      add(g, geo('glassBack', () => { const p = new THREE.BoxGeometry(3.6, 0.12, 0.12); return p; }), M.darkMetal, 0, 2.7, -0.05);
      addBeamDefs(g, [{ kind: 'sun', pos: [0, 2.8, 0.15], radiusTop: 1.15, radiusBottom: 3.1, length: 13, color: [1.0, 0.62, 0.34], intensity: 0.5 }]);
      break;
    }
    case 'phare': {
      const band = geo('lhBand', () => { const c = new THREE.CylinderGeometry(1.75, 2.15, 2.3, 14, 1); c.translate(0, 1.15, 0); scaleCylUV(c, 4, 1); return c; });
      const mats = [M.white, M.red];
      for (let i = 0; i < 5; i++) add(g, band, mats[i % 2], 0, i * 2.3, 0, 0, 0, 0, 1 - i * 0.075, 1, 1 - i * 0.075);
      add(g, geo('lhBase', () => { const c = new THREE.CylinderGeometry(2.7, 3.0, 0.8, 14); c.translate(0, 0.4, 0); scaleCylUV(c, 4, 1); return c; }), M.stone, 0, 0, 0);
      add(g, geo('lhGallery', () => { const c = new THREE.CylinderGeometry(1.9, 1.6, 0.35, 14); c.translate(0, 0.17, 0); return c; }), M.darkMetal, 0, 11.8, 0);
      const lamp = add(g, geo('lhLamp', () => new THREE.CylinderGeometry(1.0, 1.0, 1.7, 8)), M.lampGlow, 0, 12.9, 0);
      lamp.castShadow = false;
      add(g, geo('lhCap', () => { const c = new THREE.ConeGeometry(1.45, 1.6, 10); c.translate(0, 0.8, 0); return c; }), M.darkMetal, 0, 13.75, 0);
      add(g, geo('lhBall', () => new THREE.SphereGeometry(0.22, 8, 6)), M.gold, 0, 15.4, 0);
      addBeamDefs(g, [{ kind: 'lighthouse', pos: [0, 12.9, 0], length: 38, radiusTop: 0.7, radiusBottom: 6.0, color: [1.0, 0.85, 0.55], intensity: 0.34 }]);
      break;
    }
    case 'dragon': {
      const hide = ((g.id * 0.371) % 1) > 0.5 ? M.dragonGreen : M.dragon;
      const bodyGeo = geo('dragonBody', () => new THREE.SphereGeometry(1, 14, 10));
      add(g, bodyGeo, hide, 0, 2.1, 0, 0, 0, 0, 0.95, 0.9, 2.2);
      add(g, bodyGeo, M.dragonBelly, 0, 1.75, 0.2, 0, 0, 0, 0.72, 0.55, 1.85);
      // cou et tête
      add(g, bodyGeo, hide, 0, 2.75, 1.45, 0, 0, 0, 0.55, 0.6, 0.8);
      add(g, bodyGeo, hide, 0, 3.45, 2.0, 0, 0, 0, 0.48, 0.55, 0.72);
      add(g, geo('dragonHead', () => { const b = new THREE.BoxGeometry(0.72, 0.62, 1.25); b.translate(0, 0, 0.3); return b; }), hide, 0, 3.95, 2.5, -0.18, 0, 0);
      add(g, bodyGeo, M.dragonBelly, 0, 3.85, 3.0, 0, 0, 0, 0.34, 0.26, 0.52);
      add(g, geo('horn', () => { const c = new THREE.ConeGeometry(0.1, 0.7, 6); c.translate(0, 0.35, 0); return c; }), M.gold, -0.24, 4.28, 2.5, 0.55, 0, 0.25);
      add(g, geo('horn', () => { const c = new THREE.ConeGeometry(0.1, 0.7, 6); c.translate(0, 0.35, 0); return c; }), M.gold, 0.24, 4.28, 2.5, 0.55, 0, -0.25);
      add(g, geo('eye', () => new THREE.SphereGeometry(0.075, 8, 6)), M.eye, -0.33, 4.05, 3.05);
      add(g, geo('eye', () => new THREE.SphereGeometry(0.075, 8, 6)), M.eye, 0.33, 4.05, 3.05);
      // queue
      add(g, bodyGeo, hide, 0, 1.8, -2.2, 0.3, 0, 0, 0.55, 0.55, 1.1);
      add(g, bodyGeo, hide, 0, 1.35, -3.3, 0.45, 0, 0, 0.36, 0.36, 0.9);
      add(g, geo('tailTip', () => { const c = new THREE.ConeGeometry(0.26, 1.3, 6); c.translate(0, 0.65, 0); return c; }), hide, 0, 1.0, -4.1, 1.15, 0, 0);
      // pattes
      const leg = geo('dragonLeg', () => { const c = new THREE.CylinderGeometry(0.2, 0.26, 1.3, 7); c.translate(0, 0.65, 0); return c; });
      add(g, leg, hide, -0.7, 0.05, 1.15, 0.12, 0, -0.18);
      add(g, leg, hide, 0.7, 0.05, 1.15, 0.12, 0, 0.18);
      add(g, leg, hide, -0.75, 0.05, -1.25, -0.2, 0, -2.95);
      add(g, leg, hide, 0.75, 0.05, -1.25, -0.2, 0, 2.95);
      // ailes
      const wingGeo = geo('wing', () => {
        const s = new THREE.Shape();
        s.moveTo(0, 0); s.lineTo(2.9, 1.5); s.lineTo(4.4, 0.6); s.lineTo(3.7, -0.5); s.lineTo(2.4, -1.0); s.lineTo(1.6, -1.6); s.lineTo(0, -0.6); s.closePath();
        const eg = new THREE.ExtrudeGeometry(s, { depth: 0.07, bevelEnabled: false });
        eg.setAttribute('uv2', eg.attributes.uv.clone());
        return eg;
      });
      const wingL = new THREE.Group(); wingL.position.set(-0.62, 2.72, 0.65); g.add(wingL);
      add(wingL, wingGeo, hide, 0, 0, 0, 0.2, -Math.PI / 2 + 0.25, 0.35, 0.72, 0.68, 0.72);
      const wingR = new THREE.Group(); wingR.position.set(0.62, 2.72, 0.65); g.add(wingR);
      add(wingR, wingGeo, hide, 0, 0, 0, 0.2, Math.PI / 2 - 0.25, -0.35, 0.72, 0.68, 0.72);
      g.userData.anim = { wingL, wingR, phase: (g.id || 0) * 1.7 };
      g.userData.hover = 0;
      break;
    }
    case 'lanterne': {
      add(g, geo('post', () => { const c = new THREE.CylinderGeometry(0.1, 0.14, 3.2, 8); c.translate(0, 1.6, 0); return c; }), M.darkMetal);
      add(g, geo('arm', () => { const b = new THREE.BoxGeometry(0.9, 0.1, 0.1); b.translate(0.38, 0, 0); return b; }), M.darkMetal, 0, 3.15, 0);
      add(g, geo('lamp', () => new THREE.BoxGeometry(0.42, 0.55, 0.42)), M.lampGlow, 0.72, 2.85, 0);
      add(g, geo('lampCap', () => { const c = new THREE.ConeGeometry(0.4, 0.3, 4); c.rotateY(Math.PI / 4); c.translate(0, 0.15, 0); return c; }), M.darkMetal, 0.72, 3.12, 0);
      break;
    }
    case 'statue': {
      add(g, geo('pedestal', () => { const b = new THREE.BoxGeometry(1.9, 1.2, 1.9); b.translate(0, 0.6, 0); scaleBoxUV(b, 0.7, 0.7); return b; }), M.stoneDark);
      const cap = geo('cb', () => new THREE.CapsuleGeometry(0.32, 0.7, 4, 8));
      add(g, cap, M.chrome, 0, 2.25, 0);
      add(g, geo('sph', () => new THREE.SphereGeometry(0.3, 12, 10)), M.chrome, 0, 3.25, 0);
      add(g, cap, M.chrome, -0.5, 2.3, 0.1, 0, 0, 0.3);
      add(g, cap, M.chrome, 0.5, 2.3, 0.1, 0, 0, -0.3);
      add(g, cap, M.steel, -0.22, 1.55, 0, 0, 0, 0.06, 0.85, 0.9, 0.85);
      add(g, cap, M.steel, 0.22, 1.55, 0, 0, 0, -0.06, 0.85, 0.9, 0.85);
      // épée levée
      add(g, geo('blade', () => { const b = new THREE.BoxGeometry(0.12, 2.0, 0.05); b.translate(0, 1.0, 0); return b; }), M.chrome, 0.68, 2.7, 0.35, 0, 0, -0.2);
      add(g, geo('guard', () => new THREE.BoxGeometry(0.6, 0.1, 0.12)), M.gold, 0.68, 2.7, 0.35, 0, 0, -0.2);
      break;
    }
  }

  // ombres et AO : tout reçoit les ombres, la sélection sera gérée par un anneau à part
  g.traverse(o => {
    if (o.isMesh) {
      if (o.material === M.glass) { o.castShadow = false; o.receiveShadow = false; }
      if (o.geometry && !o.geometry.attributes.uv2 && o.geometry.attributes.uv) {
        o.geometry.setAttribute('uv2', o.geometry.attributes.uv.clone());
      }
    }
  });
  return g;
}

// Adapte les UV d'une boîte pour que la pierre ne soit pas étirée
function scaleBoxUV(box, sx, sy) {
  const uv = box.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * sx * 2, uv.getY(i) * sy * 2);
  box.setAttribute('uv2', box.attributes.uv.clone());
  return box;
}
function scaleCylUV(cyl, su, sv) {
  const uv = cyl.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
  cyl.setAttribute('uv2', cyl.attributes.uv.clone());
  return cyl;
}

// ---------------- PERSONNAGE (chevalier à l'armure chrome) ----------------
export function createCharacter(M) {
  const g = new THREE.Group();
  const rig = new THREE.Group(); g.add(rig);

  // jambes
  const legGeo = () => new THREE.CapsuleGeometry(0.16, 0.62, 4, 8);
  const bootGeo = () => new THREE.BoxGeometry(0.26, 0.2, 0.42);
  const legL = new THREE.Group(); legL.position.set(-0.2, 0.92, 0); rig.add(legL);
  const legR = new THREE.Group(); legR.position.set(0.2, 0.92, 0); rig.add(legR);
  add(legL, legGeo(), M.steel, 0, -0.38, 0); add(legL, bootGeo(), M.darkMetal, 0, -0.82, 0.07);
  add(legR, legGeo(), M.steel, 0, -0.38, 0); add(legR, bootGeo(), M.darkMetal, 0, -0.82, 0.07);

  // torse en armure chrome
  add(rig, new THREE.CapsuleGeometry(0.32, 0.5, 4, 10), M.chrome, 0, 1.52, 0, 0, 0, 0, 1.05, 1, 0.8);
  add(rig, new THREE.CylinderGeometry(0.34, 0.38, 0.22, 10), M.steel, 0, 1.02, 0, 0, 0, 0, 1, 1, 0.82);
  add(rig, new THREE.SphereGeometry(0.3, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), M.chrome, -0.4, 1.82, 0, 0, 0, 0.25, 1, 0.85, 1);
  add(rig, new THREE.SphereGeometry(0.3, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), M.chrome, 0.4, 1.82, 0, 0, 0, -0.25, 1, 0.85, 1);

  // bras
  const armGeo = () => new THREE.CapsuleGeometry(0.11, 0.52, 4, 8);
  const armL = new THREE.Group(); armL.position.set(-0.46, 1.78, 0); rig.add(armL);
  const armR = new THREE.Group(); armR.position.set(0.46, 1.78, 0); rig.add(armR);
  add(armL, armGeo(), M.steel, 0, -0.36, 0); add(armL, new THREE.SphereGeometry(0.11, 8, 6), M.chrome, 0, -0.68, 0.02);
  add(armR, armGeo(), M.steel, 0, -0.36, 0); add(armR, new THREE.SphereGeometry(0.11, 8, 6), M.chrome, 0, -0.68, 0.02);

  // tête + heaume chrome
  add(rig, new THREE.SphereGeometry(0.22, 14, 10), M.skin, 0, 2.12, 0);
  add(rig, new THREE.SphereGeometry(0.27, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.62), M.chrome, 0, 2.16, 0);
  add(rig, new THREE.BoxGeometry(0.36, 0.07, 0.1), M.darkMetal, 0, 2.14, 0.24);
  add(rig, new THREE.ConeGeometry(0.07, 0.3, 6), M.gold, 0, 2.44, -0.02);

  // cape
  const cape = add(rig, new THREE.PlaneGeometry(0.7, 1.08, 1, 4), M.cloth, 0, 1.5, -0.33, 0.16, 0, 0, 1, 1, 1);
  cape.material = M.cloth.clone(); cape.material.side = THREE.DoubleSide;

  // épée au côté
  add(rig, new THREE.CylinderGeometry(0.035, 0.045, 1.0, 6), M.chrome, 0.56, 1.05, -0.12, 0.25, 0, 0.12);
  add(rig, new THREE.BoxGeometry(0.24, 0.05, 0.07), M.gold, 0.59, 1.5, -0.02, 0.25, 0, 0.12);

  g.userData.rig = rig;
  g.userData.legL = legL; g.userData.legR = legR;
  g.userData.armL = armL; g.userData.armR = armR;
  g.userData.phase = 0;
  g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}
