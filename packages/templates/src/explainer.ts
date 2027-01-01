import type { PropSource, SceneSource } from '@video-ai-engine/contracts';

type Slot = readonly [subject: string, x: number, y: number, size: number, angle?: number];
type Recipe = readonly [background: string, heading: string, cues: string, hosts: string, ...slots: Slot[]];

// Slot order is reveal order. Coordinates target the 1920 × 1080 authoring profile.
export const explainerTemplates = {
  'ai-pipeline': ['robotics-lab','AI học từ dữ liệu','trí tuệ nhân tạo|ai|máy học','engineer',
    ['network',890,510,210],['arrow',1100,510,120],['chip',1300,510,200],['robot',1560,510,240]],
  'access-control': ['data-center','Ai có quyền truy cập?','bảo mật|mật khẩu|truy cập','engineer customer',
    ['lock',960,495,370],['key',960,770,160]],
  'signal-path': ['broadcast','Tín hiệu đi đâu?','tín hiệu|wifi|phát sóng','',
    ['camera',510,700,190],['arrow',720,700,120],['wifi',960,640,240],['arrow',1200,700,120],['headset',1410,700,190]],
  'price-pressure': ['exchange','Giá tăng, sức mua giảm','lạm phát|sức mua|giá tăng','analyst',
    ['tag',990,535,210],['rise',1170,480,145],['cash',1400,535,200],['fall',1580,585,145]],
  'savings-goal': ['treasury','Quỹ dự phòng','tiết kiệm|dự phòng','',
    ['safe',960,705,330],['cash',670,750,160],['bag',1250,750,160],['target',960,180,205]],
  'payment-choice': ['checkout','Chọn cách thanh toán','thanh toán|tiền mặt|thẻ ngân hàng','customer analyst',
    ['cash',785,475,245],['card',1135,475,245],['receipt',960,740,200]],
  'orbit': ['observatory','Trái Đất và Mặt Trăng','mặt trăng|quỹ đạo|thiên văn','',
    ['planet',900,725,330],['moon',1200,725,140],['spark',570,605,70],['spark',1370,805,90]],
  'experiment': ['chemistry','Kiểm tra giả thuyết','thí nghiệm|hóa học|giả thuyết','scientist',
    ['flask',1070,495,285],['molecule',1390,465,155],['checklist',1520,600,165]],
  'countdown': ['launchpad','Sẵn sàng cất cánh','tên lửa|phóng|cất cánh','',
    ['rocket',960,710,345],['fire',960,910,115],['moon',1320,195,160]],
  'vital-signs': ['clinic','Theo dõi nhịp tim','nhịp tim|tim mạch','doctor',
    ['heart',1030,520,260],['pulse',1430,520,320]],
  'consultation': ['pharmacy','Hỏi trước khi dùng thuốc','thuốc|dược sĩ','doctor customer',
    ['pill',960,565,290],['question',1090,330,150],['chat',825,300,170]],
  'zoom-in': ['research','Nhìn sâu vào tế bào','tế bào|dna|di truyền','scientist teacher',
    ['microscope',810,580,275],['dna',1130,445,310],['arrow',960,345,95,-35]],
  'growth-cycle': ['forest','Từ mầm đến cây','cây xanh|nảy mầm|trồng cây','',
    ['sprout',640,210,130],['arrow',850,205,130],['tree',1100,185,245],['sun',1450,165,155]],
  'ecosystem': ['coast','Hệ sinh thái biển','biển|đại dương|hệ sinh thái','',
    ['fish',965,186,215],['drop',720,200,155],['leaf',1200,200,155]],
  'energy-mix': ['power-station','Hai nguồn điện sạch','điện gió|mặt trời|năng lượng','farmer engineer',
    ['wind',745,350,245],['solar',1175,350,245],['bolt',960,580,230]],
  'route': ['airport','Lập đường bay','hàng không|đường bay|máy bay','pilot',
    ['pin',925,605,160],['plane',1240,480,220,55],['pin',1570,395,160]],
  'supply-chain': ['harbor','Hành trình đơn hàng','chuỗi cung ứng|giao hàng|vận chuyển','courier',
    ['factory',895,480,190],['truck',1135,520,200],['ship',1390,560,200],['parcel',1620,600,160]],
  'transfer': ['station','Đổi tuyến ở đâu?','tàu|đổi tuyến|ga','',
    ['map',960,185,245],['train',645,180,200],['pin',1275,160,170]],
  'neighborhood': ['village','Một khu phố hình thành','đô thị|khu phố|dân cư','',
    ['house',610,225,165],['shop',920,200,210],['tower',1215,180,250]],
  'history': ['ancient-city','Dấu tích một thời','lịch sử|cổ đại|kim tự tháp','historian',
    ['scroll',1260,510,310],['pyramid',925,535,190],['crown',1570,535,190]],
  'lesson': ['campus','Từ câu hỏi đến lời giải','giáo dục|học sinh|bài học','teacher',
    ['question',935,470,210],['pencil',1220,560,195],['check',1525,470,240]],
  'checkpoints': ['workshop','Ba bước kiểm tra','kiểm tra|quy trình','',
    ['folder',580,650,200],['checklist',960,735,245],['check',1340,820,200],['timeline',960,190,250]],
  'feedback': ['cafe','Lắng nghe khách hàng','phản hồi|khách hàng','customer courier',
    ['chat',960,350,310],['sad',835,630,170],['happy',1085,630,170]],
  'deadline': ['boardroom','Còn bao nhiêu thời gian?','thời hạn|tiến độ|deadline','analyst teacher',
    ['calendar',960,440,335],['hourglass',960,765,225]],
  'breakdown': ['analytics','Tỷ trọng từng nhóm','tỷ trọng|phân tích|thống kê','',
    ['pie',960,715,350],['distribution',570,720,220],['rise',1350,720,220]],
  'conversion': ['strategy','Từ quan tâm đến mua hàng','chuyển đổi|kinh doanh|bán hàng','analyst',
    ['megaphone',910,430,180],['funnel',1260,500,300],['card',1590,605,185]],
  'decision': ['planning','Chọn hướng đi','lựa chọn|quyết định|phương án','',
    ['fork',890,715,340],['target',1190,600,165],['loop',1190,822,165]],
  'emotion-shift': ['mindfulness','Cảm xúc thay đổi','tâm lý|cảm xúc|lo âu','',
    ['sad',615,755,210],['doubt',960,665,245],['happy',1305,755,210]],
  'fact-check': ['newsroom','Tin này có đáng tin?','tin giả|kiểm chứng|tin tức','historian analyst',
    ['alert',960,330,210],['cross',760,635,200],['check',1160,635,200],['question',960,635,130]],
  'recap': ['celebration','Điều cần nhớ','tóm lại|kết luận|tổng kết','',
    ['trophy',960,705,340],['burst',705,635,140],['spark',1215,635,140],['check',960,185,205]],
} as const satisfies Record<string, Recipe>;

export type ExplainerTemplate = keyof typeof explainerTemplates;

function normalize(text: string): string {
  return ' ' + text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
}

/** Prefer the longest whole phrase. Leave unmatched beats to the author. */
export function suggestExplainer(text: string): ExplainerTemplate | undefined {
  const line = normalize(text);
  let best: ExplainerTemplate | undefined;
  let length = 0;
  for (const id of Object.keys(explainerTemplates) as ExplainerTemplate[]) {
    for (const cue of explainerTemplates[id][2].split('|')) {
      if (cue === 'ai' && !/\bAI\b/u.test(text)) continue;
      const phrase = normalize(cue);
      if (phrase.length > length && line.includes(phrase)) {
        best = id;
        length = phrase.length;
      }
    }
  }
  return best;
}

const ref = (name: string) => 'explainer.' + name + '@1.0.0';

export function createExplainerScene(
  template: ExplainerTemplate,
  options: { id?: string; heading?: string; subjects?: readonly string[]; durationFrames?: number; motion?: 'directed' | 'reveal'; cues?: readonly number[] } = {},
): SceneSource {
  const recipe: Recipe = explainerTemplates[template];
  if (!recipe) throw new RangeError('Unknown explainer template');
  const [background, title, , hosts, ...slots] = recipe;
  const durationFrames = options.durationFrames ?? 120;
  if (!Number.isInteger(durationFrames) || durationFrames < 30 || durationFrames > 108000)
    throw new RangeError('Expected 30–108000 frames');
  if (options.subjects && options.subjects.length !== slots.length)
    throw new RangeError('Supply one subject per slot');
  const directed = options.motion !== 'reveal';
  if (options.cues && options.cues.length !== slots.length)
    throw new RangeError('Supply one cue frame per slot');
  const actors = hosts ? hosts.split(' ').map((name,i) => ({
    id: 'host-' + i, asset: ref(name), position: [i ? 1510 : 410, 955] as const,
    scale: 0.82, z: i,
  })) : [];
  const kind = actors.length === 2 ? 'dialogue' : actors.length ? 'presenter' : 'title';
  // Fit illustrated objects inside the presenter panel below its heading.
  const props = slots.map(([name,sx,sy,size,rotation = 0],i): PropSource => {
    const panel = kind === 'presenter';
    const x = panel ? 1340 + (sx - 1250) * 0.88 : sx;
    const y = panel ? 514 + (sy - 510) * 0.88 : sy;
    const subject = options.subjects?.[i] ?? name;
    const frame = options.cues?.[i] ?? Math.floor(durationFrames * (0.08 + i * 0.1));
    const last = durationFrames - 1;
    if (!Number.isInteger(frame) || frame < 1 || frame >= last)
      throw new RangeError('Cue must leave room for the reveal');
    const visible = Math.min(last, frame + Math.min(directed ? 12 : durationFrames, Math.floor(durationFrames * 0.1)));
    const scale = size * (panel ? 0.88 : 1) / 176;
    const keys: NonNullable<PropSource['keyframes']>[number][] = [
      {frame, opacity: 0},
      {frame: visible, position: [x,y], opacity: 1, scale},
    ];
    if (directed && visible < last) {
      const steps = Math.min(254, last-visible, Math.max(4,Math.ceil((last-visible)/12)));
      for (let step=1; step<=steps; step++) {
        const u = step/steps;
        const wave = Math.sin(Math.PI*u);
        const beat = Math.sin(2*Math.PI*u*Math.ceil(steps/5));
        let dx = 0, dy = -9*beat, sizeFactor = 1, turn = 0;
        if (subject === 'loop') turn = 360*u;
        else if (subject === 'heart' || subject === 'alert' || subject === 'spark') sizeFactor += 0.09*Math.max(0,beat);
        else if (subject === 'arrow' || subject === 'truck') dx = 24*wave;
        else if (subject === 'plane') { dx = 86*u; dy = -37*u; }
        else if (subject === 'rocket' || subject === 'fire') dy = -120*u*u;
        else if (subject === 'rise' || subject === 'fall') dy = (subject==='rise'?-1:1)*32*u;
        else if (subject === 'moon' && template === 'orbit') {
          dx = 300*(Math.cos(Math.PI*u)-1);
          dy = 235*wave;
        } else turn = 2*beat;
        keys.push({
          frame: visible + Math.round((last-visible)*u),
          position: [Math.round((x+dx)*100)/100,Math.round((y+dy)*100)/100],
          scale: scale*sizeFactor, rotation: rotation+turn,
        });
      }
    }
    return {
      id: 'slot-' + i, asset: ref(subject), z: i + 5,
      position: [x,y+35], scale: scale * 0.65, opacity: 0, rotation,
      keyframes: keys,
    };
  });
  const view = { center: [960,540] as const, zoom: 1 };
  return {
    id: options.id ?? template, durationFrames, template: kind, background: ref(background),
    actors, props, motions: actors.map(({id},i) => ({
      actor: id, preset: i ? 'starter.listen@1.0.0' : 'starter.talk@1.0.0', startFrame: 0, durationFrames,
    })),
    expressions: [], speech: [],
    camera: { preset: directed ? 'starter.camera-slow-push@1.0.0' : 'starter.camera-static@1.0.0', startFrame: 0, durationFrames, from: view, to: directed ? {...view,zoom:1.035} : view },
    transition: {kind: 'cut', durationFrames: 0},
    content: {kind, heading: options.heading ?? title},
  };
}
