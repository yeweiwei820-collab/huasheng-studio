// Clearly-labeled demo dataset for previewing the full studio editor before signing in to Bilibili.

function svgDataUri(label, bg1, bg2) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${bg1}"/><stop offset="100%" stop-color="${bg2}"/></linearGradient></defs>
    <rect width="640" height="360" fill="url(#g)"/>
    <text x="320" y="185" text-anchor="middle" fill="#FAF8F5" font-family="sans-serif" font-size="24" font-weight="600">${label}</text>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export const DEMO_ACCOUNT = {
  mid: 38291044,
  balance: 1480,
  next_expire_days: 42,
  membership: {
    is_vip: true,
    expire_days: 128,
    expire_at: '2027-04-20',
  },
  capabilities: {
    pinned_footage: true,
    material_caption: true,
  },
  batches: [
    { id: 'B-901', title: '花生月度创作包', amount: 1200, remain: 980, expire_at: '2027-01-25', expired: false },
    { id: 'B-876', title: '新用户赠送积分', amount: 500, remain: 500, expire_at: '2027-03-10', expired: false },
  ],
};

export const DEMO_BILL = {
  total: 3,
  records: [
    {
      id: 'R-1003',
      amount: -185,
      kind: 'spending',
      scene: '标准版视频首轮制作',
      pid: '982736451002311',
      title: '西湖步行指南：湖面、长堤与断桥',
      at: '2026-12-13 16:40',
      details: [
        { name: '分镜匹配与剪辑', count: 4, amount: -120 },
        { name: 'AI 配音合成 (磁性男音)', count: 4, amount: -45 },
        { name: 'MG 信息图动效', count: 1, amount: -20 },
      ],
    },
    {
      id: 'R-1002',
      amount: -32,
      kind: 'spending',
      scene: '素材库视频理解',
      pid: null,
      title: 'su-causeway-morning.mp4 (42s)',
      at: '2026-12-13 15:12',
      details: [{ name: '视频画面分析', count: 1, amount: -32 }],
    },
    {
      id: 'R-1001',
      amount: 1200,
      kind: 'income',
      scene: '月度创作包到账',
      pid: null,
      title: '会员周期发放',
      at: '2026-12-01 09:00',
      details: [],
    },
  ],
};

export const DEMO_PROJECTS = [
  {
    pid: '982736451002311',
    name: '西湖步行指南：湖面、长堤与断桥',
    script: '给第一次游西湖的人做一条竖屏步行指南，分三个场景：湖面、长堤、桥。地名要留够时间让人看清。',
    state: 'READY',
    aspect_ratio: '9:16',
    has_plan: true,
    production_started: true,
    is_fast: false,
    clip_count: 4,
    clips_ready: 4,
    created_at: '2026-12-13T15:30:00Z',
    cover: svgDataUri('西湖步行指南 · READY', '#2C4251', '#4C6B7C'),
    project_url: 'https://www.huasheng.cn',
  },
  {
    pid: '982736451008842',
    name: '宋代点茶三十秒速览',
    script: '用 30 秒讲清楚宋代点茶的击拂手法与茶百戏。',
    state: 'PLAN_READY',
    aspect_ratio: '16:9',
    has_plan: true,
    production_started: false,
    is_fast: false,
    clip_count: 0,
    clips_ready: 0,
    created_at: '2026-12-13T17:10:00Z',
    cover: svgDataUri('宋代点茶 · 待确认报价', '#6B4E3D', '#9B755E'),
    project_url: 'https://www.huasheng.cn',
  },
];

export const DEMO_PLAN = {
  pid: '982736451008842',
  confirmed: false,
  requirements: '横屏 16:9 · 节奏紧凑、字幕清晰 · 突出击拂起沫与茶百戏画面',
  scenes: [
    {
      id: 1,
      title: '开场：不只是泡茶，是宋代人的拉花艺术',
      type: 'footage',
      design: '暖光特写茶筅与建盏，迅速建立好奇心',
      shots: [
        { script: '你以为拉花是现代咖啡的专利？一千年前的宋朝人，早就用茶汤画出了山水。', offset: 0 },
      ],
    },
    {
      id: 2,
      title: '核心工序：七汤点茶与击拂起沫',
      type: 'motion',
      design: '实拍加 MG 时间轴标注「注水→击拂→咬盏」三步',
      shots: [
        { script: '先将研细的茶末调膏，再分次注入沸水，用竹制茶筅高速击拂。', offset: 6 },
        { script: '直到雪白茶沫稳稳挂住盏壁，才算真正点出好茶。', offset: 14 },
      ],
    },
    {
      id: 3,
      title: '收尾：茶百戏与现代复刻',
      type: 'footage',
      design: '清水绘花纹特写，留白 1.5 秒结束',
      shots: [
        { script: '最后以茶匙蘸清水勾勒花鸟，这就是风雅极致的宋代茶百戏。', offset: 21 },
      ],
    },
  ],
  cost: {
    estimate: 142,
    awaiting_approval: true,
    items: [
      { type: '分镜画面匹配与剪辑', count: 4, list_point: 100, point: 90 },
      { type: 'AI 配音合成', count: 4, list_point: 40, point: 32 },
      { type: 'MG 信息图动效', count: 1, list_point: 25, point: 20 },
    ],
  },
};

export const DEMO_CLIPS = [
  {
    idx: 1,
    clip_id: '701204111',
    content: '第一次来西湖别急着绕湖暴走，按「湖面、长堤、断桥」这条线走最舒服。',
    lines: ['第一次来西湖别急着绕湖暴走，', '按「湖面、长堤、断桥」这条线走最舒服。'],
    duration_s: 6.4,
    state: 'READY',
    cover: svgDataUri('镜头 1 · 西湖晨雾湖面', '#284B63', '#3C6E71'),
    video_uuid: 'cand-101',
    apply_from: 0,
    pronunciations: [],
  },
  {
    idx: 2,
    clip_id: '701204112',
    content: '先在平湖秋月看湖面，清晨七点游船刚开，水色像一层淡青宣纸。',
    lines: ['先在平湖秋月看湖面，', '清晨七点游船刚开，水色像一层淡青宣纸。'],
    duration_s: 7.2,
    state: 'READY',
    cover: svgDataUri('镜头 2 · 平湖秋月与游船', '#355070', '#6D597A'),
    video_uuid: 'cand-201',
    apply_from: 0,
    pronunciations: [],
  },
  {
    idx: 3,
    clip_id: '701204113',
    content: '接着顺着苏堤向南慢走，六座石桥把柳荫和远山串成一条画廊。',
    lines: ['接着顺着苏堤向南慢走，', '六座石桥把柳荫和远山串成一条画廊。'],
    duration_s: 6.8,
    state: 'READY',
    cover: svgDataUri('镜头 3 · 苏堤春晓柳荫', '#386641', '#6A994E'),
    video_uuid: 'cand-301',
    apply_from: 0,
    pronunciations: [{ text: '苏堤', say: 'su1 di1' }],
  },
  {
    idx: 4,
    clip_id: '701204114',
    content: '傍晚回到断桥收尾，逆光下的桥拱和湖风，刚好留住整趟杭州记忆。',
    lines: ['傍晚回到断桥收尾，', '逆光下的桥拱和湖风，刚好留住整趟杭州记忆。'],
    duration_s: 6.1,
    state: 'READY',
    cover: svgDataUri('镜头 4 · 断桥残雪夕阳', '#8D4925', '#C87D55'),
    video_uuid: 'cand-401',
    apply_from: 0,
    pronunciations: [],
  },
];

export const DEMO_CANDIDATES = [
  {
    uuid: 'cand-201',
    cover: svgDataUri('候选 1 · 湖面游船航拍', '#355070', '#6D597A'),
    duration_s: 9.5,
    width: 1920,
    height: 1080,
    current: true,
    caption: '清晨平静湖面，一艘木质游船缓缓划过远处山影',
  },
  {
    uuid: 'cand-202',
    cover: svgDataUri('候选 2 · 长堤柳树步道', '#2D6A4F', '#52B788'),
    duration_s: 11.2,
    width: 1920,
    height: 1080,
    current: false,
    caption: '石板长堤与垂柳，晨光穿过树叶洒在湖岸',
  },
  {
    uuid: 'cand-203',
    cover: svgDataUri('候选 3 · 湖心亭远景', '#4A5759', '#B0C4B1'),
    duration_s: 8.0,
    width: 1920,
    height: 1080,
    current: false,
    caption: '远景湖心亭与薄雾山水，构图开阔留白',
  },
];

export const DEMO_MG = [
  {
    id: 'mg-5021',
    name: '西湖步行路线三站地图卡片',
    duration_s: 5.5,
    start_clip: 1,
    end_clip: 2,
    visible: true,
    state: 'READY',
    mode: 'overlay',
  },
];

export const DEMO_STYLE = [
  { key: 'aspect', label: '画幅比例', value: '9:16', hint: '16:9 / 9:16' },
  { key: 'voice', label: '配音音色', value: '磁性男音', hint: '更换将重新配音（支持 --estimate 报价）' },
  { key: 'speed', label: '语速倍率', value: '1.1', hint: '1.0 – 2.0' },
  { key: 'subtitle', label: '字幕开关', value: 'on', hint: 'on / off' },
  { key: 'subtitle-size', label: '字幕字号', value: '32', hint: '22 / 32 / 42 / 54' },
  { key: 'subtitle-color', label: '字幕配色', value: '#FFFFFF/#000000', hint: '#文字/#描边' },
  { key: 'bgm', label: '背景音乐', value: '江南轻笛', hint: '曲目名、ID 或 off' },
  { key: 'bgm-volume', label: '音乐音量', value: '28', hint: '1 – 100' },
  { key: 'voice-volume', label: '人声音量', value: '95', hint: '0 – 100' },
  { key: 'auto-dub', label: '改稿自动重配音', value: 'on', hint: 'on / off' },
  { key: 'sync', label: '改稿自动重配画面', value: 'off', hint: 'on / off' },
];

export const DEMO_HISTORY = {
  current_version: 's2',
  can_undo: true,
  can_redo: false,
  snapshots: [
    { version: 's2', message: '将镜头 3 画面更换为苏堤柳荫，微调字幕字号', created_at: '16:52', current: true },
    { version: 's1', message: '完成首轮分镜渲染与 MG 路线卡片合成', created_at: '16:40', current: false },
  ],
};

export const DEMO_MATERIALS = {
  folders: [
    { id: '862', name: '杭州实拍空镜', file_count: 2, created_at: '2026-12-10' },
    { id: '863', name: '科技产品素材', file_count: 1, created_at: '2026-12-12' },
  ],
  materials: [
    {
      id: '16966',
      name: 'su-causeway-morning.mp4',
      kind: 'video',
      status: 'ready',
      status_label: '已理解就绪',
      duration_s: 42.5,
      bytes: 48200000,
      credits_spent: 32,
      created_at: '2026-12-13 15:12',
    },
    {
      id: '16967',
      name: 'westlake-bridge-sunset.jpg',
      kind: 'image',
      status: 'ready',
      status_label: '免费就绪',
      duration_s: 0,
      bytes: 2150000,
      credits_spent: 0,
      created_at: '2026-12-13 15:15',
    },
  ],
};

export const DEMO_PREFS = [
  { id: 'pref-1', name: '克制纪录片风', content: '语言平实克制，多用具体数字与地名，避免夸张营销词，每句旁白控制在 22 字以内。' },
  { id: 'pref-2', name: '快节奏知识口播', content: '前 3 秒抛反常识结论，镜头每 4-6 秒切换，数据出现时配合简洁 MG 图表。' },
];

export const DEMO_VOICES = [
  { id: 'v-101', name: 'magnetic_male', desc: '磁性男音', style: '沉稳解说 · 知识科普', type: 0, is_default: true },
  { id: 'v-102', name: 'warm_female', desc: '温润女声', style: '旅行人文 · 纪录片旁白', type: 0, is_default: false },
  { id: 'v-103', name: 'crisp_news', desc: '干练资讯男声', style: '财经商业 · 节奏明快', type: 0, is_default: false },
  { id: 'v-201', name: 'my_clone', desc: '我的克隆音色', style: '个人专属复刻', type: 2, is_default: false },
];
