/**
 * Shared browser-side PixiJS v8 scene drawing helpers used by both
 * the export RenderWorker and the offline loopback preview server (BR-M4-006).
 */
export const SHARED_PIXI_STAGE_HELPERS = `
function parseHexColor(input, fallback) {
  if (typeof input === 'number' && Number.isFinite(input)) return input;
  if (typeof input !== 'string') return fallback;
  const trimmed = input.trim();
  if (trimmed.startsWith('#')) {
    const n = Number.parseInt(trimmed.slice(1, 7), 16);
    return Number.isFinite(n) ? n : fallback;
  }
  return fallback;
}

function drawMouthIndicator(layer, actor, x, y, scale) {
  const mouth = actor.mouth;
  if (!mouth || mouth === 'rest') return;
  const g = new PIXI.Graphics();
  const mx = x;
  const my = y - 165 * scale;
  if (mouth === 'open') {
    g.ellipse(mx, my, 12 * scale, 10 * scale).fill(0x0f172a);
  } else if (mouth === 'wide') {
    g.ellipse(mx, my, 16 * scale, 7 * scale).fill(0x0f172a);
  } else if (mouth === 'rounded') {
    g.circle(mx, my, 9 * scale).fill(0x0f172a);
  } else if (mouth === 'narrow') {
    g.roundRect(mx - 10 * scale, my - 4 * scale, 20 * scale, 8 * scale, 4 * scale).fill(0x0f172a);
  } else if (mouth === 'teeth') {
    g.roundRect(mx - 11 * scale, my - 5 * scale, 22 * scale, 10 * scale, 3 * scale).fill(0xf8fafc);
  } else if (mouth === 'tongue') {
    g.ellipse(mx, my, 11 * scale, 8 * scale).fill(0xe11d48);
  } else {
    g.moveTo(mx - 10 * scale, my).lineTo(mx + 10 * scale, my).stroke({ width: 3, color: 0x0f172a });
  }
  layer.addChild(g);
}

// Cache the subtextures by their loaded page, so eviction also releases the frame cache.
const cutoutFrames = new WeakMap();
function drawCutout(PIXI, layer, textures, parts) {
  let pendingCuff;
  for (const part of parts) {
    const sheet = textures.get(part.texture);
    if (!sheet) throw new Error('Missing cutout texture ' + part.texture);
    let frames = cutoutFrames.get(sheet);
    if (!frames) {
      frames = new Map();
      sheet.source.autoGenerateMipmaps = true;
      sheet.source.mipmapFilter = 'linear';
      cutoutFrames.set(sheet, frames);
    }
    const [, x, y, w, h, left, top, width, height] = part.rect;
    function strip(key, from, to, offset, matrix) {
      let frame = frames.get(key);
      if (!frame) {
        frame = new PIXI.Texture({source: sheet.source, frame: new PIXI.Rectangle(x, y + from, w, to - from)});
        frames.set(key, frame);
      }
      const sprite = new PIXI.Sprite(frame);
      sprite.anchor.set(-left / width, -offset * h / ((to - from) * height));
      sprite.setFromMatrix(new PIXI.Matrix(...matrix));
      sprite.scale.x *= (part.flipX ? -1 : 1) * width / w;
      sprite.scale.y *= height / h;
      layer.addChild(sprite);
    }
    if (part.cuff) {
      const {matrix, seam, color} = part.cuff;
      const elbow = new PIXI.Graphics();
      elbow.circle(0, 109, 32).fill(color).stroke({width: 1.5, color: 0x122139});
      elbow.setFromMatrix(new PIXI.Matrix(...part.matrix));
      layer.addChild(elbow);
      strip('sleeve', 0, seam, top, part.matrix);
      // Draw the cuff after the skin, keeping its opening aligned to the forearm.
      const roll = seam + Math.round(4 * h / height);
      pendingCuff = () => strip('cuff', roll, h, top + roll * height / h - 120, matrix);
    } else if (pendingCuff && part.attachment === 'arm-lower') {
      strip('forearm', Math.round(-top * h / height), h, 0, part.matrix);
      pendingCuff();
      pendingCuff = undefined;
    } else {
      strip(part.attachment, 0, h, top, part.matrix);
    }
  }
}

// One shared, resolution-independent lighting plate per browser context.
let stageLight;
function lightBackdrop(PIXI, layer, width, height) {
  if (!stageLight) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 512;
    const ctx = canvas.getContext('2d');
    const key = ctx.createRadialGradient(180, 108, 0, 230, 175, 420);
    key.addColorStop(0, 'rgba(255,211,147,0.19)');
    key.addColorStop(0.56, 'rgba(129,174,235,0.05)');
    key.addColorStop(1, 'rgba(5,13,42,0.4)');
    ctx.fillStyle = key;
    ctx.fillRect(0, 0, 512, 512);
    stageLight = PIXI.Texture.from(canvas);
  }
  const light = new PIXI.Sprite(stageLight);
  light.width = width;
  light.height = height;
  layer.addChild(light);
}

function groundPresenter(PIXI, layer, actor) {
  const shadow = new PIXI.Graphics();
  const {x, y, scale} = actor;
  shadow.position.set(x, y);
  shadow.scale.set(scale);
  for (let i = 1; i <= 8; i++) {
    shadow.ellipse(20, -3, 92 + 13 * i, 4 + 2 * i).fill({color: 0x071124, alpha: 0.055});
  }
  for (const foot of actor.parts) {
    if (foot.attachment !== 'foot') continue;
    const lift = Math.max(0, (y - foot.matrix[5]) / scale - 24);
    const weight = Math.max(0, 1 - lift / 36);
    shadow.ellipse((foot.matrix[4] - x) / scale, -2, 54, 6)
      .fill({color: 0x050c20, alpha: 0.48 * weight});
  }
  layer.addChild(shadow);
}

function buildLockedSceneContainer(PIXI, sceneState, textures, width, height, showCaptions) {
  const root = new PIXI.Container();
  const bgLayer = new PIXI.Container();
  const worldLayer = new PIXI.Container();
  const overlayLayer = new PIXI.Container();

  // Camera transform applied to worldLayer around viewport center.
  const cam = sceneState.camera || { centerX: width / 2, centerY: height / 2, zoom: 1 };
  worldLayer.pivot.set(cam.centerX, cam.centerY);
  worldLayer.position.set(width / 2, height / 2);
  worldLayer.scale.set(cam.zoom);

  const actorMap = new Map();
  for (const a of (sceneState.actors || [])) {
    actorMap.set(a.id, a);
  }

  let hasBackgroundPrimitive = false;
  for (const p of (sceneState.primitives || [])) {
    if (p.kind === 'background') {
      hasBackgroundPrimitive = true;
      const tex = textures.get(p.assetRef);
      if (tex) {
        const sp = new PIXI.Sprite(tex);
        sp.width = width;
        sp.height = height;
        bgLayer.addChild(sp);
      } else {
        const r = new PIXI.Graphics();
        r.rect(0, 0, width, height).fill(0x0f172a);
        bgLayer.addChild(r);
      }
      continue;
    }

    if (p.kind === 'prop') {
      const texture = textures.get(p.assetRef);
      if (!texture) throw new Error('Missing prop texture ' + p.assetRef);
      const sprite = new PIXI.Sprite(texture);
      sprite.anchor.set(p.anchor.x, p.anchor.y);
      sprite.position.set(p.x, p.y);
      sprite.width = p.width;
      sprite.height = p.height;
      sprite.angle = p.rotation;
      sprite.alpha = p.opacity;
      const shade = new PIXI.Sprite(texture);
      shade.anchor.copyFrom(sprite.anchor);
      shade.scale.copyFrom(sprite.scale);
      shade.angle = sprite.angle;
      const offset = Math.min(p.width, p.height) * 0.035;
      shade.position.set(p.x + offset, p.y + offset * 1.6);
      shade.tint = 0x0a1732;
      shade.alpha = 0.34 * p.opacity;
      worldLayer.addChild(shade);
      worldLayer.addChild(sprite);
      continue;
    }

    if (p.kind === 'actor') {
      const actorState = actorMap.get(p.actorId);
      if (actorState?.parts) {
        groundPresenter(PIXI, worldLayer, actorState);
        drawCutout(PIXI, worldLayer, textures, actorState.parts);
        continue;
      }
      const tex = textures.get(p.assetRef);
      const ax = actorState ? actorState.x : p.x;
      const ay = (actorState ? actorState.y : p.y) + (actorState ? actorState.bobY : 0);
      const ascale = actorState ? actorState.scale : p.scale;
      if (tex) {
        const sp = new PIXI.Sprite(tex);
        sp.anchor.set(0.5, 1.0);
        sp.x = ax;
        sp.y = ay;
        sp.scale.set(ascale);
        worldLayer.addChild(sp);
      } else {
        const placeholder = new PIXI.Graphics();
        placeholder.roundRect(ax - 70 * ascale, ay - 260 * ascale, 140 * ascale, 260 * ascale, 24).fill(0x334155);
        worldLayer.addChild(placeholder);
      }
      if (actorState) {
        drawMouthIndicator(worldLayer, actorState, ax, ay, ascale);
      }
      continue;
    }

    if (p.kind === 'rect') {
      const g = new PIXI.Graphics();
      const fill = parseHexColor(p.fill, 0x1e293b);
      const radius = typeof p.radius === 'number' ? p.radius : 0;
      const shape = radius > 0
        ? g.roundRect(p.x, p.y, p.width, p.height, radius)
        : g.rect(p.x, p.y, p.width, p.height);
      const alpha = (typeof p.fill === 'string' && p.fill.length === 9)
        ? Number.parseInt(p.fill.slice(7, 9), 16) / 255
        : 1;
      shape.fill({ color: fill, alpha });
      if (p.stroke) {
        shape.stroke({ width: 2, color: parseHexColor(p.stroke, 0x475569) });
      }
      worldLayer.addChild(g);
      continue;
    }

    if (p.kind === 'circle') {
      const g = new PIXI.Graphics();
      const fill = parseHexColor(p.fill, 0x38bdf8);
      const shape = g.circle(p.cx, p.cy, p.radius).fill(fill);
      if (p.stroke) {
        shape.stroke({ width: 2, color: parseHexColor(p.stroke, 0xf8fafc) });
      }
      worldLayer.addChild(g);
      continue;
    }

    if (p.kind === 'line') {
      const g = new PIXI.Graphics();
      g.moveTo(p.x1, p.y1)
        .lineTo(p.x2, p.y2)
        .stroke({ width: p.strokeWidth || 2, color: parseHexColor(p.stroke, 0x94a3b8) });
      worldLayer.addChild(g);
      continue;
    }

    if (p.kind === 'text') {
      const t = new PIXI.Text({
        text: String(p.text ?? ''),
        style: {
          fontFamily: 'system-ui, -apple-system, sans-serif',
          fontSize: p.fontSize || 32,
          fontWeight: p.weight === 'bold' ? '700' : '400',
          fill: parseHexColor(p.color, 0xf8fafc),
          align: p.align || 'left',
          wordWrap: true,
          wordWrapWidth: Math.max(40, p.maxWidth || (width * 0.8)),
        },
      });
      if (p.align === 'center') {
        t.anchor.set(0.5, 0);
        t.x = p.x + (p.maxWidth || 0) / 2;
      } else if (p.align === 'right') {
        t.anchor.set(1, 0);
        t.x = p.x + (p.maxWidth || 0);
      } else {
        t.x = p.x;
      }
      t.y = p.y;
      worldLayer.addChild(t);
    }
  }

  if (!hasBackgroundPrimitive) {
    const tex = textures.get(sceneState.backgroundRef);
    if (tex) {
      const sp = new PIXI.Sprite(tex);
      sp.width = width;
      sp.height = height;
      bgLayer.addChild(sp);
    } else {
      const r = new PIXI.Graphics();
      r.rect(0, 0, width, height).fill(0x0f172a);
      bgLayer.addChild(r);
    }
  }

  if (sceneState.actors?.length || sceneState.primitives?.some(p => p.kind === 'prop')) {
    lightBackdrop(PIXI, bgLayer, width, height);
  }

  if (showCaptions && sceneState.caption) {
    const marginY = Math.round(height * 0.05);
    const capW = Math.round(width * 0.78);
    const capH = 84;
    const capX = Math.round((width - capW) / 2);
    const capY = height - marginY - capH;
    const bg = new PIXI.Graphics();
    bg.roundRect(capX, capY, capW, capH, 14)
      .fill({ color: 0x020617, alpha: 0.86 })
      .stroke({ width: 1.5, color: 0x475569 });
    overlayLayer.addChild(bg);

    const capText = new PIXI.Text({
      text: sceneState.caption,
      style: {
        fontFamily: 'system-ui, -apple-system, sans-serif',
        fontSize: Math.round(32 * (height / 1080)),
        fontWeight: '600',
        fill: 0xf8fafc,
        align: 'center',
        wordWrap: true,
        wordWrapWidth: capW - 48,
      },
    });
    capText.anchor.set(0.5, 0.5);
    capText.x = width / 2;
    capText.y = capY + capH / 2;
    overlayLayer.addChild(capText);
  }

  root.addChild(bgLayer);
  root.addChild(worldLayer);
  root.addChild(overlayLayer);
  return root;
}

function renderLockedFrameToStage(PIXI, app, prevLayer, currLayer, state, textures, showCaptions) {
  prevLayer.removeChildren().forEach((c) => c.destroy({ children: true }));
  currLayer.removeChildren().forEach((c) => c.destroy({ children: true }));
  prevLayer.mask = null;
  currLayer.mask = null;

  const tr = state.transition || { active: false, kind: 'cut', currentAlpha: 1, previousAlpha: 0, currentOffsetX: 0, previousOffsetX: 0, wipeClipWidth: state.width };

  if (state.previous && tr.active) {
    const prevNode = buildLockedSceneContainer(PIXI, state.previous, textures, state.width, state.height, showCaptions);
    prevLayer.addChild(prevNode);
    prevLayer.alpha = tr.previousAlpha;
    prevLayer.x = tr.previousOffsetX;
  } else {
    prevLayer.alpha = 0;
    prevLayer.x = 0;
  }

  const currNode = buildLockedSceneContainer(PIXI, state.current, textures, state.width, state.height, showCaptions);
  currLayer.addChild(currNode);
  currLayer.alpha = tr.currentAlpha;
  currLayer.x = tr.currentOffsetX;

  if (tr.active && tr.kind === 'wipe') {
    const maskG = new PIXI.Graphics();
    maskG.rect(0, 0, Math.max(0, tr.wipeClipWidth), state.height).fill(0xffffff);
    currLayer.addChild(maskG);
    currLayer.mask = maskG;
  }

  app.renderer.render(app.stage);
}
`;
