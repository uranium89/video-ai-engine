// Runs in both loopback browser contexts. Each strip has a local bind space;
// the existing FK matrix supplies its world transform after skinning.
export const DRAGON_SKIN = `
const bindings = new WeakMap();
function bindStrip(frame, sheet, key, rest) {
  const factory = new PixiFactory(null, false);
  const {x, y, width, height} = frame.frame;
  factory.parseTextureAtlasData({name: key, imagePath: key,
    SubTexture: [{name: key, x, y, width, height}]}, sheet);
  const anchors = {
    body: [[-100,-222], [100,-222], [0,-70]],
    sleeve: [[0,0], [0,120], [0,74]],
    forearm: [[0,0]], cuff: [[0,0]],
    thigh: [[0,148]], shin: [[0,0]], knee: [[0,0]],
  }[key];
  const bone = [{name:'base'}];
  const bonePose = [0,1,0,0,1,0,0];
  anchors.forEach(([x,y], i) => {
    bone.push({name:'cloth'+i, parent:'base', transform:{x,y}});
    bonePose.push(i+1,1,0,0,1,x,y);
  });
  const weights = [];
  for (let i=0; i<rest.vertices.length; i+=2) {
    const px = rest.vertices[i], py = rest.vertices[i+1];
    const radius = key === 'body' ? 93 : key === 'cuff' ? 52 : 48;
    const influences = anchors.map(([ax,ay]) =>
      Math.exp(-(((px-ax)/(radius*1.5))**2 + ((py-ay)/radius)**2)));
    const total = influences.reduce((sum,w) => sum+w, 0);
    const scale = 0.94 / Math.max(1, total);
    weights.push(bone.length, 0, 1-scale*total);
    influences.forEach((w,j) => weights.push(j+1,w*scale));
  }
  const mesh = {name:key, type:'mesh', vertices:Array.from(rest.vertices),
    uvs:Array.from(rest.uvs), triangles:Array.from(rest.indices),
    weights, bonePose, slotPose:[1,0,0,1,0,0]};
  factory.parseDragonBonesData({version:'5.5', name:key, frameRate:30,
    armature:[{name:key, bone, slot:[{name:key,parent:'base'}],
      skin:[{name:'default',slot:[{name:key,display:[mesh]}]}]}]});
  const rig = factory.buildArmature(key);
  return {rig, rest, controls:anchors.map((_,i) => rig.getBone('cloth'+i)),
    display:rig.getSlot(key).display};
}

function skinStrip(frame, sheet, key, grid, strain, makeRest) {
  let binding = bindings.get(frame);
  if (!binding) {
    binding = bindStrip(frame, sheet, key, makeRest());
    bindings.set(frame, binding);
  }
  const {rig, rest, controls, display} = binding;
  const {lift, leftLift, bend, compression, lean} = strain;
  function drive(index, x, y, rotation, sx, sy) {
    const bone = controls[index];
    Object.assign(bone.offset, {x,y,rotation,scaleX:sx,scaleY:sy});
    bone.invalidUpdate();
  }
  if (key === 'body') {
    drive(0, -5*leftLift, -7*leftLift, 0.13*leftLift, 1, 1);
    drive(1, 5*lift, -7*lift, -0.13*lift, 1, 1);
    drive(2, 6*lean, 0, 0.06*lean, 1, 1);
  } else if (key === 'sleeve') {
    drive(0, -3*lift, -3*lift, -0.14*lift, 1+0.08*lift, 1);
    drive(1, 0, 0, 0.42*bend, 1, 1);
    drive(2, 4*bend, -5*Math.abs(bend), 0.13*bend, 1+0.13*Math.abs(bend), 1);
  } else if (key === 'forearm' || key === 'cuff') {
    drive(0, 0, 0, (key === 'cuff' ? -0.22 : -0.12)*bend, 1, 1);
  } else {
    drive(0, 2*compression, -4*compression, -0.09*compression,
      1+0.14*compression, 1-0.13*compression);
  }
  rig.advanceTime(0);
  // Copy before the opposite limb reuses this armature in the same frame.
  for (let i=0; i<grid.vertices.length; i++) {
    grid.vertices[i] += display.vertices[i] - rest.vertices[i];
  }
}
`;
