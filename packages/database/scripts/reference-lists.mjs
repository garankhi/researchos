// The curated parts of the reference data: the departments and the
// positions.
//
// The institutions come from the registry, which knows every university in
// the world. The departments and the positions do not: a registry has no
// notion of "Khoa Toan Tin" or "Account Manager", and inventing a source
// for them would be worse than writing them down.
//
// The lists below are therefore maintained by hand. They are the common
// ones, not the exhaustive ones — a department or a post that is missing
// is a row that gets added when somebody needs it.
//
// Every entry carries an internal code. The code is the identity of the
// row: a department that is renamed keeps its code, so the histories that
// point at it stay attached. The code is an internal one and never a
// provider id.

/**
 * The departments of the platform.
 *
 * The first ones are the faculties of the university the platform is built
 * around. The rest are the departments that show up in the shared work of
 * the platform's own researchers.
 *
 * The institution of a department is left unset. The list is shared by the
 * whole platform, and the per-institution mapping is data the platform
 * does not have yet.
 */
export const DEPARTMENTS = [
  {
    internal_code: 'FPTU-KTT',
    name: 'Faculty of Information Technology',
    name_vi: 'Khoa Công nghệ Thông tin',
  },
  {
    internal_code: 'FPTU-KTTT',
    name: 'Faculty of Information Technology (Training and Research)',
    name_vi: 'Khoa Công nghệ Thông tin (Đào tạo và Nghiên cứu)',
  },
  {
    internal_code: 'FPTU-KTOAN',
    name: 'Faculty of Mathematics and Statistics',
    name_vi: 'Khoa Toán học và Thống kê',
  },
  {
    internal_code: 'FPTU-KQT',
    name: 'Faculty of Business Administration',
    name_vi: 'Khoa Quản trị kinh doanh',
  },
  {
    internal_code: 'FPTU-KDL',
    name: 'Faculty of Marketing',
    name_vi: 'Khoa Marketing',
  },
  {
    internal_code: 'FPTU-KTC',
    name: 'Faculty of Communication',
    name_vi: 'Khoa Truyền thông',
  },
  {
    internal_code: 'FPTU-KS',
    name: 'Faculty of Language and Culture',
    name_vi: 'Khoa Ngôn ngữ và Văn hóa',
  },
  {
    internal_code: 'FPTU-KNT',
    name: 'Faculty of Education and Training',
    name_vi: 'Khoa Giáo dục và Đào tạo',
  },
  {
    internal_code: 'FPTU-KDLKT',
    name: 'Faculty of Civil Engineering and Technology',
    name_vi: 'Khoa Xây dựng và Công nghệ',
  },
  {
    internal_code: 'FPTU-KDMT',
    name: 'Faculty of Mechanical Engineering',
    name_vi: 'Khoa Cơ khí',
  },
  {
    internal_code: 'FPTU-KDTV',
    name: 'Faculty of Electrical Engineering',
    name_vi: 'Khoa Điện tử',
  },
  {
    internal_code: 'FPTU-KDDV',
    name: 'Faculty of Environmental and Science',
    name_vi: 'Khoa Môi trường và Khoa học',
  },
  {
    internal_code: 'FPTU-KTHPT',
    name: 'Faculty of Pharmacy',
    name_vi: 'Khoa Dược',
  },
  {
    internal_code: 'FPTU-KYTH',
    name: 'Faculty of Medical Technology',
    name_vi: 'Khoa Y tế kỹ thuật',
  },
  {
    internal_code: 'FPTU-KDL-CT',
    name: 'Faculty of Design and Art',
    name_vi: 'Khoa Thiết kế và Mỹ thuật',
  },
  {
    internal_code: 'FPTU-TT',
    name: 'Research Institute of Information Technology',
    name_vi: 'Viện Nghiên cứu Công nghệ Thông tin',
  },
  {
    internal_code: 'FPTU-TTP',
    name: 'Research Institute of Technology for Posts and Telecommunications',
    name_vi: 'Viện Nghiên cứu Công nghệ Thông tin và Truyền thông',
  },
  {
    internal_code: 'FPTU-TTKHMT',
    name: 'Research Institute of Digital Technology and Artificial Intelligence',
    name_vi: 'Viện Nghiên cứu Công nghệ Số và Trí tuệ nhân tạo',
  },
  {
    internal_code: 'FPTU-QLDA',
    name: 'Research Institute of Business and Finance',
    name_vi: 'Viện Nghiên cứu Quản trị kinh doanh và Tài chính',
  },
  {
    internal_code: 'FPTU-TTTT',
    name: 'Center for Language and Communication',
    name_vi: 'Trung tâm Ngôn ngữ và Truyền thông',
  },
  {
    internal_code: 'FPTU-TTUD',
    name: 'Center for Applied Research',
    name_vi: 'Trung tâm Nghiên cứu Ứng dụng',
  },
];

/**
 * The positions a researcher holds: the job title.
 *
 * These are the academic posts and the industry posts that show up in a
 * work history. They are deliberately not the academic rank — the rank is
 * a conferred distinction with three values and it lives on the account —
 * and they are not the degree level of an education history, which is what
 * was studied rather than what is done.
 */
export const POSITIONS = [
  {
    internal_code: 'GV',
    name: 'Lecturer',
    name_vi: 'Giảng viên',
  },
  {
    internal_code: 'GVC',
    name: 'Senior Lecturer',
    name_vi: 'Giảng viên cấp cao',
  },
  {
    internal_code: 'GVD',
    name: 'Associate Lecturer',
    name_vi: 'Giảng viên dự bị',
  },
  {
    internal_code: 'TK',
    name: 'Assistant Professor',
    name_vi: 'Trợ giảng',
  },
  {
    internal_code: 'GS',
    name: 'Professor',
    name_vi: 'Giáo sư',
  },
  {
    internal_code: 'PGSTT',
    name: 'Research Professor',
    name_vi: 'Giáo sư nghiên cứu',
  },
  {
    internal_code: 'TRUONGKHOA',
    name: 'Head of Department',
    name_vi: 'Trưởng khoa',
  },
  {
    internal_code: 'PTRUONGKHOA',
    name: 'Deputy Head of Department',
    name_vi: 'Phó trưởng khoa',
  },
  {
    internal_code: 'GIAMDOC',
    name: 'Director',
    name_vi: 'Giám đốc',
  },
  {
    internal_code: 'PGIAMDOC',
    name: 'Deputy Director',
    name_vi: 'Phó giám đốc',
  },
  {
    internal_code: 'KT',
    name: 'Researcher',
    name_vi: 'Nghiên cứu viên',
  },
  {
    internal_code: 'KTV',
    name: 'Research Assistant',
    name_vi: 'Trợ lý nghiên cứu',
  },
  {
    internal_code: 'TUTOR',
    name: 'Teaching Assistant',
    name_vi: 'Trợ giảng',
  },
  {
    internal_code: 'NKT',
    name: 'Postdoctoral Researcher',
    name_vi: 'Nghiên cứu viên sau tiến sĩ',
  },
  {
    internal_code: 'GSVI',
    name: 'Visiting Professor',
    name_vi: 'Giáo sư thỉnh giảng',
  },
  {
    internal_code: 'KYT',
    name: 'Engineer',
    name_vi: 'Kỹ sư',
  },
  {
    internal_code: 'KYTML',
    name: 'Software Engineer',
    name_vi: 'Kỹ sư phần mềm',
  },
  {
    internal_code: 'KYTDL',
    name: 'Data Engineer',
    name_vi: 'Kỹ sư dữ liệu',
  },
  {
    internal_code: 'KYTDL-CN',
    name: 'Machine Learning Engineer',
    name_vi: 'Kỹ sư học máy',
  },
  {
    internal_code: 'KYTTS',
    name: 'Site Reliability Engineer',
    name_vi: 'Kỹ sư vận hành hệ thống',
  },
  {
    internal_code: 'PT',
    name: 'Product Manager',
    name_vi: 'Quản lý sản phẩm',
  },
  {
    internal_code: 'QLDA',
    name: 'Project Manager',
    name_vi: 'Quản lý dự án',
  },
  {
    internal_code: 'TT',
    name: 'Account Manager',
    name_vi: 'Quản lý khách hàng',
  },
  {
    internal_code: 'KD',
    name: 'Business Development Manager',
    name_vi: 'Quản lý phát triển kinh doanh',
  },
  {
    internal_code: 'TTM',
    name: 'Marketing Manager',
    name_vi: 'Quản lý marketing',
  },
  {
    internal_code: 'CK',
    name: 'Chief Executive Officer',
    name_vi: 'Tổng giám đốc',
  },
  {
    internal_code: 'CTDH',
    name: 'Chief Technology Officer',
    name_vi: 'Giám đốc công nghệ',
  },
  {
    internal_code: 'CSO',
    name: 'Chief Scientific Officer',
    name_vi: 'Giám đốc khoa học',
  },
  {
    internal_code: 'TTVH',
    name: 'Research Operations Manager',
    name_vi: 'Quản lý vận hành nghiên cứu',
  },
  {
    internal_code: 'TV',
    name: 'Researcher Fellow',
    name_vi: 'Nghiên cứu viên cấp cao',
  },
];
