import type { AudioCue, ProjectSource, SceneSource } from '@video-ai-engine/contracts';

// Nearest text prototype by cosine similarity on normalized token frequencies.
const scores = {
  'calm-piano': 'calm quiet sleep rest peace relax ngủ nghỉ yên tĩnh',
  upbeat: 'fun launch celebration party exciting vui ra mắt thắng',
  lofi: 'study work code focus desk học tập trung lập trình',
  documentary: 'history research science discovery lịch sử khoa học nghiên cứu',
  emotional: 'love family loss sad happy yêu thương gia đình buồn',
  suspense: 'danger risk warning crisis emergency nguy hiểm cảnh báo rủi ro',
  corporate: 'business company market investment money kinh doanh thị trường tiền',
  ambient: 'space universe ocean sky nature thiên nhiên vũ trụ biển',
};
const effects = {
  success: 'success win done complete thành công hoàn tất',
  error: 'error failed danger warning lỗi sai thất bại',
  typing: 'typing keyboard code gõ phím nhập liệu',
  click: 'click select button bấm nhấn chọn nút',
  ding: 'idea tip answer insight light bulb ý tưởng đáp án',
  whoosh: 'fast fly speed zoom nhanh bay tốc độ',
  transition: 'next chapter page tiếp theo chương trang',
  pop: 'appear bubble reveal hiện bóng bật',
};
function tokens(text: string) {
  return text.normalize('NFC').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}
function classify(input: string, prototypes: Record<string, string>, fallback: string) {
  const words = tokens(input);
  let best = 0;
  let label = fallback;
  for (const [name, example] of Object.entries(prototypes)) {
    const features = new Set(tokens(example));
    const score = words.filter(w => features.has(w)).length / Math.sqrt(features.size);
    if (score > best) {
      best = score;
      label = name;
    }
  }
  return label;
}
function sceneText(scene: SceneSource) {
  return [JSON.stringify(scene.content), ...scene.speech.map(s => s.text),
    ...scene.props?.map(p => p.asset) ?? []].join(' ');
}
const ref = (name: string) => 'audio.' + name + '@1.0.0';

export function planAudio(project: ProjectSource): AudioCue[] {
  const cues: AudioCue[] = [];
  const fps = project.profile.fps;
  const bed = project.music ?? (project.autoAudio ? {
    asset: ref(classify(project.scenes.map(sceneText).join(' '), scores, 'calm-piano')),
    fadeInFrames: Math.round(fps / 2), fadeOutFrames: fps,
  } : undefined);
  let cursor = 0;
  let previousBed: AudioCue | undefined;
  for (const scene of project.scenes) {
    const durationFrames = scene.durationFrames;
    const music = scene.music ?? bed;
    if (music) {
      if (!scene.music && previousBed) {
        const extended: AudioCue = { ...previousBed, durationFrames: previousBed.durationFrames + durationFrames };
        cues[cues.indexOf(previousBed)] = extended;
        previousBed = extended;
      } else {
        const cue: AudioCue = { ...music, kind: 'music', startFrame: cursor,
          offsetFrames: scene.music ? 0 : cursor, durationFrames };
        cues.push(cue);
        previousBed = scene.music ? undefined : cue;
      }
    }
    let sounds = scene.sfx;
    if (!sounds && project.autoAudio) {
      const prop = scene.props?.[0];
      const name = classify(sceneText(scene), effects, scene.transition.durationFrames ? 'whoosh' : 'pop');
      const speech = scene.speech.find(s => classify(s.text, effects, '') === name);
      const startFrame = speech?.startFrame ?? prop?.keyframes?.find(k => k.opacity)?.frame ??
        scene.motions[0]?.startFrame ?? Math.floor(scene.transition.durationFrames / 2);
      sounds = [{ asset: ref(name), startFrame: Math.min(startFrame, durationFrames - 1) }];
    }
    for (const sound of sounds ?? []) {
      cues.push({ ...sound, kind: 'sfx', offsetFrames: 0, startFrame: cursor + sound.startFrame,
        durationFrames: durationFrames - sound.startFrame });
    }
    cursor += durationFrames;
  }
  return cues;
}
