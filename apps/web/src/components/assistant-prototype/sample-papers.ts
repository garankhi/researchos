// Synthetic evidence for Storybook. IDs stay stable when the selection changes.
export const papers = [
  {
    id: 1,
    title: 'Thermal screening of photovoltaic modules',
    year: 2025,
    page: 4,
    quote:
      'A drone collected 840 infrared images across two solar farms. Regions above the local thermal baseline were flagged for inspection.',
    en: 'Thermal imaging flags hotter regions in 840 aerial images. This is useful for screening entire sites.',
    vi: 'Nhóm dùng 840 ảnh nhiệt chụp từ trên cao để tìm điểm nóng tại hai trang trại điện mặt trời.',
  },
  {
    id: 2,
    title: 'Cell-level crack detection with electroluminescence',
    year: 2024,
    page: 7,
    quote:
      'We used 1,200 electroluminescence images acquired in a laboratory to trace microcracks at the cell level.',
    en: 'Electroluminescence reveals microcracks in individual cells using 1,200 laboratory images.',
    vi: 'Nhóm dùng 1.200 ảnh điện phát quang trong phòng thí nghiệm để tìm vết nứt ở từng tế bào pin.',
  },
  {
    id: 3,
    title: 'Visual inspection of panel surfaces in the field',
    year: 2026,
    page: 3,
    quote:
      'An RGB camera captured 560 panel surfaces in daylight. We annotated surface scratches and soil deposits.',
    en: 'Daylight RGB photos show scratches and dirt on 560 panel surfaces.',
    vi: 'Ảnh RGB ban ngày giúp phát hiện vết xước và bụi bẩn trên 560 bề mặt tấm pin.',
  },
];

export type Paper = (typeof papers)[number];

export const labels = {
  en: {
    name: 'Research Assistant',
    demo: 'Sample data',
    history: 'Conversations',
    create: 'New conversation',
    sources: 'Sources',
    selected: 'selected',
    all: 'All sample papers',
    view: 'View evidence',
    close: 'Close',
    title: 'How do the inspection methods differ?',
    ask: 'Compare the selected papers on solar panel inspection.',
    home: 'What would you like to explore?',
    hint: 'Choose sample papers or try a question about solar panel inspection.',
    placeholder: 'Ask about these papers…',
    send: 'Send',
    stop: 'Stop',
    select: 'Select papers',
    compare: 'Compare methods',
    page: 'Page',
    same: 'The studies use different datasets. These examples do not establish which method is most accurate.',
    one: 'Only one paper is selected. Select another to compare methods.',
    unknown:
      'This demo covers solar panel inspection only. Try comparing methods in the sample papers.',
    newTitle: 'New conversation',
    topic: 'Solar panel inspection',
    source: 'Source',
    sample: 'Simulated answers · Session only',
  },
  vi: {
    name: 'Trợ lý nghiên cứu',
    demo: 'Dữ liệu mẫu',
    history: 'Hội thoại',
    create: 'Hội thoại mới',
    sources: 'Nguồn',
    selected: 'đã chọn',
    all: 'Tất cả bài mẫu',
    view: 'Xem bằng chứng',
    close: 'Đóng',
    title: 'Các phương pháp kiểm tra khác nhau thế nào?',
    ask: 'So sánh các bài đã chọn về kiểm tra tấm pin mặt trời.',
    home: 'Bạn muốn tìm hiểu điều gì?',
    hint: 'Chọn bài mẫu hoặc thử hỏi về cách kiểm tra tấm pin mặt trời.',
    placeholder: 'Hỏi về các bài báo…',
    send: 'Gửi',
    stop: 'Dừng',
    select: 'Chọn bài báo',
    compare: 'So sánh phương pháp',
    page: 'Trang',
    same: 'Các nghiên cứu dùng bộ dữ liệu khác nhau. Chưa đủ cơ sở để kết luận phương pháp nào chính xác nhất.',
    one: 'Bạn đang chọn một bài. Hãy chọn thêm bài để so sánh phương pháp.',
    unknown:
      'Bản demo chỉ có ví dụ kiểm tra tấm pin mặt trời. Bạn có thể thử so sánh phương pháp trong các bài mẫu.',
    newTitle: 'Hội thoại mới',
    topic: 'Kiểm tra tấm pin',
    source: 'Nguồn',
    sample: 'Trả lời mô phỏng · Chỉ lưu trong phiên',
  },
};

export function comparison(ids: number[], language: keyof typeof labels) {
  const matches = papers.filter(
    (paper) => ids.length === 0 || ids.includes(paper.id),
  );
  const copy = labels[language];
  return [
    copy.title,
    ...matches.map((paper) => paper[language] + ' [' + paper.id + ']'),
    matches.length === 1 ? copy.one : copy.same,
  ];
}
