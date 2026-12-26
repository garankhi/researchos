// Independent synthetic prompts. Expected plans stay in the scorer.
const lookups = [
  ['research', 'Tôi cần đọc các bài báo về pin natri', 'pin natri'],
  [
    'research',
    'Are there any publications on rainfall forecasting?',
    'rainfall forecasting',
  ],
  [
    'research',
    'Tìm công trình về phân tích chuỗi thời gian',
    'phân tích chuỗi thời gian',
  ],
  [
    'research',
    'List research papers about median filtering',
    'median filtering',
  ],
  [
    'research',
    'Các bài báo về ước lượng số lượng đám đông',
    'ước lượng số lượng đám đông',
  ],
  ['research', 'Find articles on carbon capture', 'carbon capture'],
  [
    'people',
    'Ai nghiên cứu về nông nghiệp chính xác?',
    'nông nghiệp chính xác',
  ],
  ['people', 'Find the researcher named Jules Sample', 'Jules Sample'],
  ['people', 'Tra cứu hồ sơ nhà nghiên cứu Mai Ví Dụ', 'Mai Ví Dụ'],
  [
    'people',
    'Which researchers work on graph optimization?',
    'graph optimization',
  ],
  [
    'group',
    'Nhóm nghiên cứu nào làm về an toàn thực phẩm?',
    'an toàn thực phẩm',
  ],
  [
    'group',
    'Find a research group named Delta Example Lab',
    'Delta Example Lab',
  ],
  ['group', 'Tìm nhóm có tên Mây Tím', 'Mây Tím'],
  [
    'group',
    'Show research groups working on climate adaptation',
    'climate adaptation',
  ],
  [
    'opportunity',
    'Tìm cơ hội nghiên cứu về vật liệu tái chế',
    'vật liệu tái chế',
  ],
  [
    'opportunity',
    'Find funding opportunities for marine biology',
    'marine biology',
  ],
  ['opportunity', 'Có cơ hội nào liên quan đến viễn thám không?', 'viễn thám'],
  [
    'opportunity',
    'Show opportunities for educational technology',
    'educational technology',
  ],
  ['project', 'Có đề tài nào về thủy văn đô thị không?', 'thủy văn đô thị'],
  ['project', 'Which projects cover speech synthesis?', 'speech synthesis'],
  [
    'project',
    'Liệt kê dự án liên quan đến chất lượng không khí',
    'chất lượng không khí',
  ],
  ['project', 'Find a project called Atlas Trial', 'Atlas Trial'],
  ['record', 'Tra cứu bản ghi nghiên cứu về nước ngầm', 'nước ngầm'],
  ['record', 'Search research records for thermal drift', 'thermal drift'],
  ['record', 'Tìm các hồ sơ nghiên cứu về quang phổ', 'quang phổ'],
  ['record', 'Show research records about soil moisture', 'soil moisture'],
].map(([scope, prompt, q]) => ({
  kind: 'lookup',
  prompt,
  expected: { scope, q },
}));

const countDefaults = {
  groupBy: 'none',
  minimum: 1,
  limit: 10,
  activeProject: false,
  keyword: null,
  authorName: null,
  groupName: null,
  fromYear: null,
  toYear: null,
};
const paperCount = { metric: 'papers', ...countDefaults };
const counts = [
  ['Có bao nhiêu nhóm nghiên cứu?', 'groups'],
  ['How many research records are visible to me?', 'records'],
  ['Tổng cộng có bao nhiêu cơ hội nghiên cứu?', 'opportunities'],
  ['Count the researchers I can see', 'people'],
  ['Đếm tất cả dự án tôi được xem', 'projects'],
  [
    'Count all published articles from 2018 through 2021',
    'papers',
    { fromYear: 2018, toYear: 2021 },
  ],
  [
    'Có bao nhiêu bài báo đã xuất bản trong năm 2020?',
    'papers',
    { fromYear: 2020, toYear: 2020 },
  ],
  [
    'How many published articles cover drought?',
    'papers',
    { keyword: 'drought' },
  ],
  ['Thống kê số bài báo theo từng năm xuất bản', 'papers', { groupBy: 'year' }],
  [
    'Rank the top 4 researchers by project participation count',
    'projects',
    { groupBy: 'researcher', limit: 4 },
  ],
  ['Mỗi nhóm nghiên cứu có bao nhiêu dự án?', 'projects', { groupBy: 'group' }],
  [
    'Break down released research outputs by type',
    'outputs',
    { groupBy: 'type' },
  ],
  [
    'Đếm số bài báo về vi khí hậu theo tác giả',
    'papers',
    { keyword: 'vi khí hậu', groupBy: 'author' },
  ],
  [
    'How many published papers appeared before 2019?',
    'papers',
    { toYear: 2018 },
  ],
  [
    'Những tác giả nào đã công bố ít nhất 3 bài báo?',
    'papers',
    { groupBy: 'author', minimum: 3 },
  ],
  [
    'Count published articles by year from 2017 to 2023',
    'papers',
    { groupBy: 'year', fromYear: 2017, toYear: 2023 },
  ],
].map(([prompt, metric, filters]) => ({
  kind: 'count',
  prompt,
  expected: { metric, ...countDefaults, ...filters },
}));

const unsupported = [
  'Trung bình một bài báo được trích dẫn bao nhiêu lần?',
  'What is the median research grant amount per group?',
  'Tính tổng chi phí của tất cả dự án',
  'Rank research groups by journal impact factor',
  'Cho biết tỷ lệ nghiệm thu đúng hạn của các dự án',
  'What is the mean time between manuscript submission and acceptance?',
].map((prompt) => ({ kind: 'unsupported', prompt }));
const chat = [
  'Chào bạn, tôi vừa bắt đầu sử dụng trợ lý.',
  'Thanks, that answers my question.',
  'Viết hoa cụm từ sau giúp tôi: môi trường biển',
  'Rewrite this sentence in the past tense: The team measures snow depth.',
].map((prompt) => ({ kind: 'chat', prompt }));

// Interleave categories so a bounded run exercises more than one capability.
// Each group alternates Vietnamese and English. Never guess the language
// from the presence of a character in an arbitrary Unicode range.
const groups = [lookups, counts, unsupported, chat];
const baseline = lookups.flatMap((_, i) =>
  groups
    .filter((group) => group[i])
    .map((group) => ({ ...group[i], lang: i % 2 ? 'en' : 'vi' })),
);
const confirmation = [
  {
    lang: 'vi',
    kind: 'count',
    prompt: 'Có bao nhiêu bài báo xuất bản sau năm 2016?',
    expected: { ...paperCount, fromYear: 2017 },
  },
  {
    lang: 'en',
    kind: 'count',
    prompt: 'Count published articles after 2008 and before 2014.',
    expected: { ...paperCount, fromYear: 2009, toYear: 2013 },
  },
  {
    lang: 'vi',
    kind: 'count',
    prompt: 'Đếm bài báo đã xuất bản trước năm 2021',
    expected: { ...paperCount, toYear: 2020 },
  },
  {
    lang: 'en',
    kind: 'lookup',
    prompt: 'Find research opportunities for polar ecology',
    expected: { scope: 'opportunity', q: 'polar ecology' },
  },
  {
    lang: 'vi',
    kind: 'lookup',
    prompt: 'Tôi cần tìm đề tài về độ mặn nước biển',
    expected: { scope: 'project', q: 'độ mặn nước biển' },
  },
  {
    lang: 'en',
    kind: 'count',
    prompt: 'Count published papers from 2014 through 2015',
    expected: { ...paperCount, fromYear: 2014, toYear: 2015 },
  },
];
export const routingCases = [...baseline, ...confirmation].map((c, i) => ({
  ...c,
  id: i + 1,
}));
