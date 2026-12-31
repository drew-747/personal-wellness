// The mannequin: stands with muscles tinted by how much they worked, or runs at your real cadence.
import { WebGLRenderer, Scene, PerspectiveCamera, BufferGeometry, Float32BufferAttribute, Uint16BufferAttribute, Bone, Skeleton,
  SkinnedMesh, MeshStandardMaterial, DirectionalLight, HemisphereLight, Quaternion, Vector3, Color } from './vendor/three.js';

let loading;
const load = () => loading ??= fetch('body.json').then(r => r.json());
const X = new Vector3(1, 0, 0), rad = Math.PI / 180;
const tilt = deg => new Quaternion().setFromAxisAngle(X, -deg * rad); // positive swings a hanging limb forward

function region(data,i) {
  const name=data.groups[data.group[i]];
  const side=data.position[3*i]>0?'left':'right';
  if (['biceps','triceps','forearms','shoulders'].includes(name)) return side+'Arm';
  if (['glutes','quads','hamstrings','calves'].includes(name)) return side+'Leg';
  return 'torso';
}
function build(data, levels, regional, selected) {
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(data.position, 3));
  g.setAttribute('skinIndex', new Uint16BufferAttribute(data.skinIndex, 4));
  g.setAttribute('skinWeight', new Float32BufferAttribute(data.skinWeight, 4));
  g.setIndex(data.index);
  g.computeVertexNormals();
  const rest = new Color(levels ? '#7288d8' : '#cdd6f6'), hot = new Color('#fff1c2'), c = new Color(), colors = [];
  data.group.forEach((m, i) => {
    const name=regional?region(data,i):data.groups[m];
    c.copy(rest).lerp(hot,levels ? data.fall[i]*(selected ? Number(selected===name) : (levels[name] || 0)) : 0);
    colors.push(c.r, c.g, c.b);
  });
  g.setAttribute('color', new Float32BufferAttribute(colors, 3));
  const mesh = new SkinnedMesh(g, new MeshStandardMaterial({ vertexColors: true, roughness: .55, metalness: .05 }));
  mesh.frustumCulled = false;
  const bones = data.bones.map(b => Object.assign(new Bone(), { name: b.name }));
  data.bones.forEach((b, i) => {
    const from = b.parent < 0 ? [0, 0, 0] : data.bones[b.parent].head;
    bones[i].position.set(...b.head.map((v, k) => v - from[k]));
    (b.parent < 0 ? mesh : bones[b.parent]).add(bones[i]);
  });
  mesh.updateMatrixWorld(true);
  mesh.bind(new Skeleton(bones));

  const at = n => new Vector3(...data.bones.find(b => b.name === n).head);
  const hang = (from, to, x) => new Quaternion().setFromUnitVectors(at(to).sub(at(from)).normalize(), new Vector3(x, -1, 0).normalize());
  const straight = {};
  for (const [s, k] of [['L', 1], ['R', -1]]) {
    straight['upperarm01.' + s] = hang('upperarm01.' + s, 'lowerarm01.' + s, .16 * k);
    straight['lowerarm01.' + s] = hang('lowerarm01.' + s, 'wrist.' + s, .06 * k);
    straight['upperleg01.' + s] = hang('upperleg01.' + s, 'lowerleg01.' + s, .03 * k);
    straight['lowerleg01.' + s] = hang('lowerleg01.' + s, 'foot.' + s, 0);
  }
  // Takes the direction each limb should face in the world and works out the joint rotations.
  function pose(world) {
    const done = {};
    data.bones.forEach((b, i) => {
      const parent = b.parent < 0 ? new Quaternion() : done[data.bones[b.parent].name];
      const w = done[b.name] = world[b.name] ?? parent.clone();
      bones[i].quaternion.copy(parent.clone().invert().multiply(w));
    });
  }
  const limb = (name, deg) => tilt(deg).multiply(straight[name]);
  const hipHeight = data.bones[0].head[1];
  return {
    mesh,
    stand() {
      const w = {};
      for (const s of 'LR') {
        w['upperarm01.' + s] = limb('upperarm01.' + s, -3); w['lowerarm01.' + s] = limb('lowerarm01.' + s, 12);
        w['foot.' + s] = new Quaternion();
      }
      pose(w);
    },
    run(phase) {
      const w = { root: tilt(-5), spine04: tilt(-8), neck01: tilt(-4), head: tilt(0) };
      for (const [s, t] of [['L', phase], ['R', phase + Math.PI]]) {
        const thigh = 12 + 40 * Math.sin(t), bend = 14 + 80 * Math.pow(.5 + .5 * Math.cos(t - .5), 1.5), arm = -8 - 34 * Math.sin(t);
        w['upperleg01.' + s] = limb('upperleg01.' + s, thigh);
        w['lowerleg01.' + s] = limb('lowerleg01.' + s, thigh - bend);
        w['foot.' + s] = tilt(thigh - bend - 28 * Math.max(0, -Math.sin(t)));
        w['upperarm01.' + s] = limb('upperarm01.' + s, arm);
        w['lowerarm01.' + s] = limb('lowerarm01.' + s, arm + 88);
      }
      pose(w);
      bones[0].position.y = hipHeight + .035 * Math.cos(2 * phase);
    },
  };
}

/** Draws into `box` and returns a function that cleans up. `levels` maps muscle names to 0-1. */
export function figure(box, { levels, running, cadence = 170, regional, selected, view, pick }) {
  let renderer, frame, stopped = false;
  const observer = new ResizeObserver(() => resize());
  let resize = () => {};
  load().then(data => {
    if (stopped) return;
    try { renderer = new WebGLRenderer({ alpha: true, antialias: true }); } catch { box.textContent = '3D view needs WebGL, which this browser has turned off.'; return; }
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.domElement.setAttribute('aria-hidden', 'true');
    box.replaceChildren(renderer.domElement);
    const scene = new Scene(), camera = new PerspectiveCamera(24, 1, .1, 50);
    const key = new DirectionalLight('#fff4d6', 2.4), rim = new DirectionalLight('#8fb0ff', 1.6);
    key.position.set(2.5, 4, 5); rim.position.set(-4, 2, -2);
    scene.add(new HemisphereLight('#e6edff', '#29479e', 1.5), key, rim);
    const both=!running && (!view || view==='Both');
    const people = Array.from({length:both?2:1},()=>build(data,levels,regional,selected));
    people.forEach((p, i) => {
      p.mesh.rotation.y = running ? 72 * rad : (both?(i ? 198 : 15):({Front:0,Back:180,Side:90}[view])) * rad;
      p.mesh.position.x = !both ? 0 : i ? .42 : -.42;
      running ? p.run(.9) : p.stand();
      scene.add(p.mesh);
    });
    if (pick) renderer.domElement.addEventListener('click',e=>{
      const b=renderer.domElement.getBoundingClientRect(), v=new Vector3();
      let nearest=18*18, vertex;
      for (const {mesh} of people) {
        for (let i=0;i<data.group.length;i++) {
          mesh.getVertexPosition(i,v).applyMatrix4(mesh.matrixWorld).project(camera);
          const dx=b.left+(1+v.x)*b.width/2-e.clientX, dy=b.top+(1-v.y)*b.height/2-e.clientY;
          const distance=dx*dx+dy*dy;
          if(distance<nearest){ nearest=distance;vertex=i; }
        }
      }
      if (vertex!=null) pick(regional?region(data,vertex):data.groups[data.group[vertex]]);
    });
    const draw = () => renderer.render(scene, camera);
    resize = () => {
      const { clientWidth: w, clientHeight: h } = box;
      if (!w || !h) return;
      renderer.setSize(w, h);
      camera.aspect = w / h;
      const wide = running ? 1.35 : 1.62, tall = 2.0, half = Math.tan(12 * rad);
      camera.position.set(0, .95, Math.max(tall / 2 / half, wide / 2 / half / camera.aspect));
      camera.lookAt(0, .9, 0);
      camera.updateProjectionMatrix();
      draw();
    };
    observer.observe(box);
    if (running) {
      const step = ms => { people[0].run(ms / 1000 * cadence / 120 * 2 * Math.PI); draw(); frame = requestAnimationFrame(step); };
      const toggle=document.createElement('button');
      toggle.className='btn pause';
      const play=on=>{
        cancelAnimationFrame(frame);
        toggle.textContent=on?'Pause':'Play';
        box.classList.toggle('paused',!on);
        if(on) frame=requestAnimationFrame(step);
      };
      toggle.onclick=()=>play(toggle.textContent==='Play');
      box.append(toggle);
      play(!matchMedia('(prefers-reduced-motion: reduce)').matches);
    }
  }).catch(() => { box.textContent = 'The 3D figure did not load.'; });
  return () => { stopped = true; cancelAnimationFrame(frame); observer.disconnect(); renderer?.dispose(); renderer?.forceContextLoss(); };
}
