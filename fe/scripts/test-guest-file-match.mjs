import test from 'node:test'
import assert from 'node:assert/strict'
import { matchPdf, titleKey } from '../src/js/utils/guest-file-match.js'

const ch = (id, name, lessons = []) => ({
  id,
  name,
  order: 1,
  lessons: lessons.map(([lessonId, lessonName], i) => ({ id: lessonId, name: lessonName, order: i + 1 }))
})

// Trích danh mục lớp thật từ site khách
const CLASSES = [
  {
    id: 'c21cf799-774a-43d0-b7be-1c5d4ddfa069',
    grade: 12,
    subject: 'Toán',
    chapters: [
      ch('241a6626-6b86-4d33-853a-d5b32ff5eda0', 'Nguyên hàm và tích phân', [
        ['def20e86-731f-46df-b0e2-b93afbe0f62c', 'Nguyên hàm'],
        ['50ab8f56-59a9-4a63-811a-43447f425905', 'Tích phân'],
        ['1acdf1d5-7cbb-448d-82d3-950478521c6a', 'Ứng dụng hình học của tích phân']
      ]),
      ch('7065811a-6421-4e52-bd75-c838b1fc622e', 'Giữa kì I', [['b4439805-c1d3-4ab9-9ca1-0a43e75a4a12', 'Đề thi']]),
      ch('9da66790-089a-4925-bd3b-fa703d3d356a', 'Cuối kì I', [['430fe0a0-4992-41ef-a079-76ad936124f7', 'Đề thi']]),
      ch('464f9f00-7ffa-45da-b924-65335c08512a', 'Giữa kì II'),
      ch('8b228879-5799-4343-9e28-1a893519dc93', 'Cuối kì II'),
      ch('89cc7dc4-7153-47b3-bca4-596637f6e894', 'Đề thi thử')
    ]
  },
  {
    id: '024bb1d8-6a04-4fb0-8ace-04f8916bdc8f',
    grade: 12,
    subject: 'Hóa',
    chapters: [
      ch('ca20b6d2-19a4-4bfb-98d5-2e29636142fc', 'Ester – Lipid', [
        ['bcf54f6f-ee6e-467a-b110-08356c190977', 'Ester – Lipid'],
        ['14e4a97a-0896-41a5-839c-49c780dce4b2', 'Xà phòng và chất giặt rửa']
      ]),
      ch('7893d84b-48bf-48f3-aa95-0854b80fc5e0', 'Carbohydrate', [
        ['85099bba-bfcc-481b-8da5-d279747b1e00', 'Giới thiệu về carbohydrate. Glucose và fructose'],
        ['671304ad-4fc4-49dd-be9e-608ae92d0767', 'Saccharose và maltose'],
        ['031b36cb-1d03-4961-ba63-653cbe044b97', 'Tinh bột và cellulose']
      ]),
      ch('21cf52f4-525b-4fbe-beb3-18363a759ff4', 'Hợp chất chứa nitrogen', [
        ['1fe97ab1-847e-4d95-bcc1-7d57260b8936', 'Amine'],
        ['f088abfb-7482-4364-857e-abb57cb63ec3', 'Amino acid và peptide'],
        ['74599710-aee2-42c9-aa36-28b692435912', 'Protein và enzyme']
      ]),
      ch('8ed25b63-23fb-483d-ba6e-36ddc786ef17', 'Giữa kì I', [['d14990d2-bc1f-4e6a-b7e9-a0d19833a949', 'Đề thi']]),
      ch('ded93198-ea3c-4a49-81a5-6394164871fc', 'Cuối kì I', [['1792bde3-afe5-4a8b-8a5a-a489a516ff95', 'Đề thi']]),
      ch('7659fc9c-89e0-461b-85bc-21d545fb5396', 'Giữa kì II'),
      ch('14c7aa46-8feb-437c-b079-206bc976bb94', 'Cuối kì II'),
      ch('cfa024bd-0deb-4dfa-9aff-cd1f34b531ff', 'Đề thi thử')
    ]
  },
  {
    id: 'f976d2be-c679-4b18-98ba-c2d522e9cefe',
    grade: 11,
    subject: 'Toán',
    chapters: [
      ch('d98050d9-692d-4146-a6cb-82d875341186', 'Giới hạn. Hàm số liên tục', [
        ['1a899a6b-f8e4-4d0d-9f27-857f973b9665', 'Giới hạn của dãy số'],
        ['089ae363-e75f-4617-8a53-083181abfdde', 'Giới hạn của hàm số'],
        ['44b0ea61-6121-4b88-82d2-c3940f700863', 'Hàm số liên tục']
      ]),
      ch('bd563561-09d9-400c-bd55-aca274a3a226', 'Đạo hàm', [
        ['93d5b2ad-7628-4574-81da-3cf17762dfe5', 'Định nghĩa và ý nghĩa của đạo hàm'],
        ['f1df2847-f943-4f41-b020-0b73d652303a', 'Các quy tắc tính đạo hàm'],
        ['b6aa023b-dcc0-4bc0-8602-b14d35ea3524', 'Đạo hàm cấp hai']
      ]),
      ch('92efe7aa-3da1-46af-87cf-0f4402c38dad', 'Giữa kì I', [['3ff88252-961d-476d-8eb8-f3137c9e0bb8', 'Đề thi']]),
      ch('7560bdfc-7a9e-4c68-939f-e749531121df', 'Cuối kì I', [['9bd18394-5100-4800-b2b1-ff4903afcf1d', 'Đề thi']]),
      ch('d72b321c-4616-4eb0-aacc-e7d16fc7c4b1', 'Giữa kì II'),
      ch('389a6ca6-6406-4845-94ad-57710940706c', 'Cuối kì II')
    ]
  },
  {
    id: '2f40af3c-cdfb-45ee-82b2-b4179b3b4ed0',
    grade: 11,
    subject: 'Hóa',
    chapters: [
      ch('10f435d8-5398-48b3-b5e3-b377c8f71cf4', 'Dẫn xuất halogen – Alcohol – Phenol', [
        ['3fb00804-f7b3-4324-8f90-188a7ea65b54', 'Dẫn xuất halogen'],
        ['36c609c7-d2cc-405c-aee8-87785b00cd62', 'Alcohol'],
        ['b014784e-8150-403a-9ae4-45b21fb30b96', 'Phenol']
      ]),
      ch('b5bd9820-b4ec-4ad3-a7ad-834e56fa12e2', 'Giữa kì I', [['15bfdac8-98aa-40ed-986f-bb36e2c3e883', 'Đề thi giữa kì I']]),
      ch('eeb813ce-d1ef-4197-ac65-c906fa6ba384', 'Cuối kì I', [['65b00d08-db73-44d4-b24c-34cd8f2f4468', 'Đề thi cuối kì I']]),
      ch('3f303031-7a17-4670-ba9e-ce21e73a9b06', 'Giữa kì II'),
      ch('4e170f5c-6e1f-4e5b-87d1-75653d885aaf', 'Cuối kì II')
    ]
  }
]

const TRACKS = [
  {
    id: 'track-hsa',
    code: 'HSA',
    name: 'HSA',
    chapters: [
      ch('hsa-math', 'Toán học và xử lí số liệu', [['hsa-math-dethi', 'Đề thi thử']]),
      ch('hsa-lit', 'Văn học – Ngôn ngữ', [['hsa-lit-dethi', 'Đề thi thử']]),
      ch('hsa-chem', 'Khoa học, chủ đề Hóa học', [['hsa-chem-dethi', 'Đề thi thử']]),
      ch('hsa-en', 'Tiếng Anh', [['hsa-en-dethi', 'Đề thi thử']])
    ]
  },
  {
    id: 'track-tsa',
    code: 'TSA',
    name: 'TSA',
    chapters: [
      ch('tsa-math', 'Tư duy Toán học', [['tsa-math-dethi', 'Đề thi thử']]),
      ch('tsa-read', 'Tư duy Đọc hiểu', [['tsa-read-dethi', 'Đề thi thử']]),
      ch('tsa-sci', 'Tư duy Khoa học, phần Hóa học', [['tsa-sci-dethi', 'Đề thi thử']])
    ]
  },
  {
    id: 'track-qda',
    code: 'QDA',
    name: 'QDA',
    chapters: [
      ch('qda-math', 'Toán học và tư duy định lượng', [['qda-math-dethi', 'Đề thi thử']]),
      ch('qda-chem', 'Khoa học, chủ đề Hóa học', [['qda-chem-dethi', 'Đề thi thử']])
    ]
  },
  {
    id: 'track-vact',
    code: 'VACT',
    name: 'V-ACT',
    chapters: [
      ch('vact-math', 'Toán học', [['vact-math-dethi', 'Đề thi thử']]),
      ch('vact-sci', 'Tư duy khoa học, chủ đề Hóa học', [['vact-sci-dethi', 'Đề thi thử']])
    ]
  },
  {
    id: 'track-bca',
    code: 'BCA',
    name: 'Bộ Công an',
    chapters: [
      ch('bca-math', 'Toán', [['bca-math-dethi', 'Đề thi thử']]),
      ch('bca-chem', 'Môn tự chọn: Hóa học', [['bca-chem-dethi', 'Đề thi thử']])
    ]
  }
]

const CATALOG = { classes: CLASSES, tracks: TRACKS }
const T12 = 'c21cf799-774a-43d0-b7be-1c5d4ddfa069'
const H12 = '024bb1d8-6a04-4fb0-8ace-04f8916bdc8f'
const T11 = 'f976d2be-c679-4b18-98ba-c2d522e9cefe'
const H11 = '2f40af3c-cdfb-45ee-82b2-b4179b3b4ed0'

test('titleKey bỏ dấu, tách chữ/số, camelCase và phân biệt 1.1 với 11', () => {
  assert.equal(titleKey('Đề 1.1'), 'de 1 1')
  assert.equal(titleKey('Đề 1-1'), titleKey('Đề 1.1'))
  assert.notEqual(titleKey('Đề 1.1'), titleKey('Đề 11'))
  assert.equal(titleKey('Toan12'), 'toan 12')
  assert.equal(titleKey('DaoHam'), 'dao ham')
  assert.equal(titleKey('HoaHoc11'), 'hoa hoc 11')
  assert.equal(titleKey('  Hóa_Học  '), 'hoa hoc')
  assert.equal(titleKey(null), '')
})

test('Tên gợi ý: bỏ .pdf, đổi _ thành khoảng trắng, gộp khoảng trắng, tối đa 120 ký tự', () => {
  assert.equal(matchPdf('Đề_thi__1.1.PDF', CATALOG).title, 'Đề thi 1.1')
  assert.equal(matchPdf('  a___b   c.pdf  ', CATALOG).title, 'a b c')
  assert.equal(matchPdf(`${'x'.repeat(200)}.pdf`, CATALOG).title.length, 120)
  assert.equal(matchPdf('', CATALOG).title, '')
})

const CASES = [
  // Tên ở màn 10
  ['Hoa12_Ester-Lipid_Bai2_BT_TN5.pdf', H12, 'ca20b6d2-19a4-4bfb-98d5-2e29636142fc', '14e4a97a-0896-41a5-839c-49c780dce4b2', 'EXERCISE', 'ready'],
  ['Hoa12_Carbohydrate_Bai3_LT.pdf', H12, '7893d84b-48bf-48f3-aa95-0854b80fc5e0', '031b36cb-1d03-4961-ba63-653cbe044b97', 'THEORY', 'ready'],
  ['Toan11_DaoHam_Bai1_LT.pdf', T11, 'bd563561-09d9-400c-bd55-aca274a3a226', '93d5b2ad-7628-4574-81da-3cf17762dfe5', 'THEORY', 'ready'],
  ['HSA2026_Toan_De4.pdf', 'track-hsa', 'hsa-math', 'hsa-math-dethi', 'REVIEW', 'ready'],
  ['Hoa12_CK1_NguyenKhuyen.pdf', H12, 'ded93198-ea3c-4a49-81a5-6394164871fc', null, 'REVIEW', 'ready'],
  ['scan_0412.pdf', null, null, null, 'EXERCISE', 'needs-chapter'],

  // Lớp, viết tắt kì, I và II không lẫn
  ['Hoa_11_BaiTap.pdf', H11, null, null, 'EXERCISE', 'needs-chapter'],
  ['Toan12_GK1_HaNoi.pdf', T12, '7065811a-6421-4e52-bd75-c838b1fc622e', null, 'REVIEW', 'ready'],
  ['Toan12_GHK1_HaNoi.pdf', T12, '7065811a-6421-4e52-bd75-c838b1fc622e', null, 'REVIEW', 'ready'],
  ['Toan12_GKI_HaNoi.pdf', T12, '7065811a-6421-4e52-bd75-c838b1fc622e', null, 'REVIEW', 'ready'],
  ['Hoa12_GK2_HaNoi.pdf', H12, '7659fc9c-89e0-461b-85bc-21d545fb5396', null, 'REVIEW', 'ready'],
  ['Toan12_GKII_HaNoi.pdf', T12, '464f9f00-7ffa-45da-b924-65335c08512a', null, 'REVIEW', 'ready'],
  ['Toan12_CK1_HaNoi.pdf', T12, '9da66790-089a-4925-bd3b-fa703d3d356a', null, 'REVIEW', 'ready'],
  ['Hoa12_CK2_HaNoi.pdf', H12, '14c7aa46-8feb-437c-b079-206bc976bb94', null, 'REVIEW', 'ready'],
  ['Toan12_GiuaKi1_HaNoi.pdf', T12, '7065811a-6421-4e52-bd75-c838b1fc622e', null, 'REVIEW', 'ready'],
  ['Hoa12_Giữa_kì_2_HaNoi.pdf', H12, '7659fc9c-89e0-461b-85bc-21d545fb5396', null, 'REVIEW', 'ready'],
  ['Toan11_GiuaKiII_HaNoi.pdf', T11, 'd72b321c-4616-4eb0-aacc-e7d16fc7c4b1', null, 'REVIEW', 'ready'],
  ['Toan12_CuoiKiI_HaNoi.pdf', T12, '9da66790-089a-4925-bd3b-fa703d3d356a', null, 'REVIEW', 'ready'],
  ['Hoa12_CuoiKi1_HaNoi.pdf', H12, 'ded93198-ea3c-4a49-81a5-6394164871fc', null, 'REVIEW', 'ready'],

  // Bài theo thứ tự, tên bài, loại và "Cả chương"
  ['Hoa12_Ester-Lipid_Bai1_BT.pdf', H12, 'ca20b6d2-19a4-4bfb-98d5-2e29636142fc', 'bcf54f6f-ee6e-467a-b110-08356c190977', 'EXERCISE', 'ready'],
  ['Hoa12_Ester-Lipid_Bai2_De1.pdf', H12, 'ca20b6d2-19a4-4bfb-98d5-2e29636142fc', '14e4a97a-0896-41a5-839c-49c780dce4b2', 'REVIEW', 'ready'],
  ['Hoa12_Ester-Lipid_Bai1_OnTap.pdf', H12, 'ca20b6d2-19a4-4bfb-98d5-2e29636142fc', 'bcf54f6f-ee6e-467a-b110-08356c190977', 'REVIEW', 'ready'],
  ['Hoa12_Ester-Lipid_CaChuong.pdf', H12, 'ca20b6d2-19a4-4bfb-98d5-2e29636142fc', null, 'EXERCISE', 'ready'],
  ['Hoa12_Ester-Lipid_Bai5.pdf', H12, 'ca20b6d2-19a4-4bfb-98d5-2e29636142fc', null, 'EXERCISE', 'ready'],
  ['Hoa11_DanXuatHalogen_Alcohol_Phenol.pdf', H11, '10f435d8-5398-48b3-b5e3-b377c8f71cf4', null, 'EXERCISE', 'ready'],
  ['Hoa11_DanXuatHalogen_Bai21_Phenol.pdf', H11, '10f435d8-5398-48b3-b5e3-b377c8f71cf4', 'b014784e-8150-403a-9ae4-45b21fb30b96', 'EXERCISE', 'ready'],
  ['Toan12_NguyenHamVaTichPhan_Bai11_NguyenHam_LT.pdf', T12, '241a6626-6b86-4d33-853a-d5b32ff5eda0', 'def20e86-731f-46df-b0e2-b93afbe0f62c', 'THEORY', 'ready'],
  ['Toan12_NguyenHamVaTichPhan_Bai2_BT.pdf', T12, '241a6626-6b86-4d33-853a-d5b32ff5eda0', '50ab8f56-59a9-4a63-811a-43447f425905', 'EXERCISE', 'ready'],
  ['Hoa12_Carbohydrate_Bai1_LyThuyet.pdf', H12, '7893d84b-48bf-48f3-aa95-0854b80fc5e0', '85099bba-bfcc-481b-8da5-d279747b1e00', 'THEORY', 'ready'],
  ['Hoa12_Carbohydrate_Bai1_TN.pdf', H12, '7893d84b-48bf-48f3-aa95-0854b80fc5e0', '85099bba-bfcc-481b-8da5-d279747b1e00', 'EXERCISE', 'ready'],
  ['Hoa12_Carbohydrate_Bai1_LyThuyet_BaiTap.pdf', H12, '7893d84b-48bf-48f3-aa95-0854b80fc5e0', '85099bba-bfcc-481b-8da5-d279747b1e00', 'EXERCISE', 'ready'],
  ['Hoa12_Carbohydrate_Bai1.pdf', H12, '7893d84b-48bf-48f3-aa95-0854b80fc5e0', '85099bba-bfcc-481b-8da5-d279747b1e00', 'EXERCISE', 'ready'],
  ['ThiThu_TN_Toan12.pdf', T12, null, null, 'REVIEW', 'needs-chapter'],

  // Kì thi riêng: ưu tiên kì thi hơn lớp, môn chọn phần thi, De -> Đề thi thử
  ['TSA_Toan_De1.pdf', 'track-tsa', 'tsa-math', 'tsa-math-dethi', 'REVIEW', 'ready'],
  ['TSA_Hoa_De2.pdf', 'track-tsa', 'tsa-sci', 'tsa-sci-dethi', 'REVIEW', 'ready'],
  ['VACT_Toan_De1.pdf', 'track-vact', 'vact-math', 'vact-math-dethi', 'REVIEW', 'ready'],
  ['V-ACT_Hoa_De1.pdf', 'track-vact', 'vact-sci', 'vact-sci-dethi', 'REVIEW', 'ready'],
  ['BoCongAn_Toan_De3.pdf', 'track-bca', 'bca-math', 'bca-math-dethi', 'REVIEW', 'ready'],
  ['BCA_Hoa_De1.pdf', 'track-bca', 'bca-chem', 'bca-chem-dethi', 'REVIEW', 'ready'],
  ['QDA_Toan_De1.pdf', 'track-qda', 'qda-math', 'qda-math-dethi', 'REVIEW', 'ready'],
  ['HSA2026_Toan12_De4.pdf', 'track-hsa', 'hsa-math', 'hsa-math-dethi', 'REVIEW', 'ready'],
  ['HSA2026_De4.pdf', 'track-hsa', null, null, 'REVIEW', 'needs-chapter'],
  ['HSA_TSA_Toan_De1.pdf', null, null, null, 'REVIEW', 'needs-chapter'],

  // Tên thật trong site khách
  ['Hóa 12 - Chương 1 - Ester – Lipid - Bài 2 - Xà phòng và chất giặt rửa - Bài tập TN-2', H12, 'ca20b6d2-19a4-4bfb-98d5-2e29636142fc', '14e4a97a-0896-41a5-839c-49c780dce4b2', 'EXERCISE', 'ready'],
  ['Toán 12 - Cuối kì I 2026-2027 - Sở GD&ĐT Khánh Hòa - Mã đề 1201', T12, '9da66790-089a-4925-bd3b-fa703d3d356a', null, 'REVIEW', 'ready'],
  ['Đề thi thử tốt nghiệp THPT Hóa 12 - Cụm Phú Thọ lần 1 mã 025', H12, 'cfa024bd-0deb-4dfa-9aff-cd1f34b531ff', null, 'REVIEW', 'ready'],
  ['Hóa 11 - Chương 5 - Dẫn xuất halogen – Alcohol – Phenol - Bài 21 - Phenol - Lý thuyết LT1A', H11, '10f435d8-5398-48b3-b5e3-b377c8f71cf4', 'b014784e-8150-403a-9ae4-45b21fb30b96', 'THEORY', 'ready'],
  ['Toán 11 - Chương V - Giới hạn. Hàm số liên tục - Bài 16 - Giới hạn của hàm số - Lý thuyết LT1A', T11, 'd98050d9-692d-4146-a6cb-82d875341186', '089ae363-e75f-4617-8a53-083181abfdde', 'THEORY', 'ready'],
  ['Hóa 12 - Chương 2 - Carbohydrate - Cả chương - Bài tập CHƯƠNG 2-CARBOHYDRATE (BUỔI 1-HLTĐ)-ĐỀ', H12, '7893d84b-48bf-48f3-aa95-0854b80fc5e0', null, 'EXERCISE', 'ready'],
  ['Toán 12 - Ôn tập cuối kì I 2026-2027 - THPT Gia Định TP.HCM - Đề số 01', T12, '9da66790-089a-4925-bd3b-fa703d3d356a', null, 'REVIEW', 'ready'],
  ['Hóa 11 - Giữa kì I 2026-2027 - THPT Huỳnh Thúc Kháng Gia Lai - Mã đề 3001', H11, 'b5bd9820-b4ec-4ad3-a7ad-834e56fa12e2', null, 'REVIEW', 'ready'],
  ['Toán 12 - Giữa kì II 2025-2026 - THPT Nguyễn Đức Đà Nẵng - Mã đề 101', T12, '464f9f00-7ffa-45da-b924-65335c08512a', null, 'REVIEW', 'ready'],
  ['Toán 12 - Chương IV - Nguyên hàm và tích phân - Bài 11 - Nguyên hàm - Lý thuyết theory-1', T12, '241a6626-6b86-4d33-853a-d5b32ff5eda0', 'def20e86-731f-46df-b0e2-b93afbe0f62c', 'THEORY', 'ready'],

  // Mơ hồ: lớp, kì, chương, bài
  ['Toan12_Toan11_DaoHam.pdf', null, null, null, 'EXERCISE', 'needs-chapter'],
  ['Toan12_GK1_CK1_HaNoi.pdf', T12, null, null, 'REVIEW', 'needs-chapter'],
  ['Hoa12_Ester-Lipid_Bai2_Bai3.pdf', H12, 'ca20b6d2-19a4-4bfb-98d5-2e29636142fc', null, 'EXERCISE', 'ready'],
  ['Toan12_De_Thi_Thu.pdf', T12, '89cc7dc4-7153-47b3-bca4-596637f6e894', null, 'REVIEW', 'ready']
]

test('Bảng tên tệp: lớp, chương, bài, loại và trạng thái', () => {
  assert.ok(CASES.length >= 30)
  for (const [name, classId, chapterId, lessonId, kind, status] of CASES) {
    const result = matchPdf(name, CATALOG)
    assert.deepEqual(
      { classId: result.classId, chapterId: result.chapterId, lessonId: result.lessonId, kind: result.kind, status: result.status },
      { classId, chapterId, lessonId, kind, status },
      name
    )
  }
})

test('Tên lạ, rỗng hoặc rất dài không ném lỗi', () => {
  for (const input of [null, undefined, '', '((((', 'De', 'a'.repeat(50000), 'Hoa_'.repeat(5000)]) {
    const result = matchPdf(input, CATALOG)
    assert.equal(typeof result.title, 'string')
    assert.equal(result.lessonId, null)
    assert.ok(['ready', 'needs-chapter'].includes(result.status))
    assert.ok(['THEORY', 'EXERCISE', 'REVIEW'].includes(result.kind))
  }
  assert.deepEqual(
    { ...matchPdf('Hoa12_Ester-Lipid.pdf', null), title: 'x' },
    { title: 'x', classId: null, chapterId: null, lessonId: null, kind: 'EXERCISE', status: 'needs-chapter' }
  )
  assert.equal(matchPdf('Hoa12.pdf', {}).status, 'needs-chapter')
  assert.equal(matchPdf('Hoa12.pdf', { classes: [{ grade: 12, subject: 'Hóa', chapters: null }] }).classId, null)
})
