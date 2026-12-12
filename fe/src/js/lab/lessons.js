// Tra cứu theo mục hoạt động của sách. Mỗi mốc là một trạng thái có thể dừng để quan sát.
export const lessons = {
  '12-04': {
    source:'hoat-dong-thi-nghiem-1-trang-22',
    steps:[
      ['Chia mẫu','Ba phép thử riêng biệt với glucose. Chọn từng ống bên dưới để quan sát rõ hơn.'],
      ['Thuốc thử','Ống Tollens chứa phức bạc. Phép thử Cu(II) dùng môi trường kiềm. Ống còn lại có nước bromine.'],
      ['So phản ứng','Hai phép thử đầu được làm nóng. Riêng nước bromine bị mất màu ở nhiệt độ thường.'],
      ['Kết luận','Bạc bám thành ống, Cu₂O đỏ gạch và sự mất màu bromine là ba dấu hiệu khác nhau của tính khử.']
    ]
  },
  '12-05': {
    source:'hoat-dong-thi-nghiem-trang-26',
    steps:[
      ['NaOH','Bắt đầu với dung dịch NaOH. Mẫu glucose là đối chứng mở rộng từ bài trước.'],
      ['Thêm CuSO₄','Lắc nhẹ để quan sát kết tủa Cu(OH)₂ màu xanh nhạt.'],
      ['Thêm đường','Ống thử nhận dung dịch saccharose 5%. So sánh với glucose ở nhiệt độ thường.'],
      ['Kết luận','Cả hai hòa tan kết tủa. Không thể dựa riêng vào màu xanh đậm để phân biệt hai đường.']
    ]
  },
  '12-09': {
    source:'hoat-dong-thi-nghiem-trang-31',
    steps:[
      ['Dung môi','Cốc thử chứa nước Schweizer màu xanh đậm. Nước cất là mẫu đối chứng bổ sung.'],
      ['Thêm bông','Bông chứa cellulose. Quan sát sợi trắng trong hai cốc.'],
      ['Khuấy đều','Sợi bông trong nước Schweizer nhỏ dần. Chú ý sợi bông thay vì chỉ nhìn màu dung dịch.'],
      ['Kết luận','Cellulose tan trong nước Schweizer, không tan trong nước cất.']
    ]
  },
  '12-10': {
    source:'hoat-dong-thi-nghiem-trang-38',
    steps:[
      ['Chọn phép thử','Đối chiếu một số tính chất của methylamine với quỳ tím, Fe³⁺ và Cu²⁺.'],
      ['Thử chỉ thị','Giọt methylamine làm giấy quỳ chuyển xanh do dung dịch có tính base.'],
      ['Thử với ion','Quan sát kết tủa ở hai mẫu ion kim loại và theo dõi sự thay đổi khi amine dư.'],
      ['Kết luận','Fe(OH)₃ nâu đỏ không tan trong amine dư, trong khi Cu²⁺ cho phức xanh đậm.']
    ]
  },
  '12-11': {
    source:'hoat-dong-thi-nghiem-trang-39',
    steps:[
      ['Nước bromine','Quan sát màu nước bromine ban đầu. Phép so sánh với phenol được bổ sung từ Hóa 11.'],
      ['Thêm mẫu','Mẫu thử là dung dịch aniline loãng.'],
      ['Theo dõi','Màu bromine nhạt dần, đồng thời xuất hiện kết tủa trắng.'],
      ['Kết luận','Aniline và phenol đều tạo kết tủa trắng trong phép thử này.']
    ]
  },
  '12-13': {
    source:'hoat-dong-thi-nghiem-trang-47',
    steps:[
      ['Hai mẫu','Hai ống chứa cùng lượng dung dịch lòng trắng trứng.'],
      ['Đổi điều kiện','Ống (1) chịu tác động của nhiệt. Ống (2) minh họa phản ứng màu với nitric acid.'],
      ['Quan sát','Phân biệt sự đông tụ trắng với hiện tượng chuyển vàng.'],
      ['Kết luận','Nhiệt làm protein biến tính và kết tụ. Màu vàng ở ống (2) liên quan đến gốc amino acid thơm.']
    ]
  },
  '12-22': {
    source:'hoat-dong-thi-nghiem-trang-92',
    steps:[
      ['Hạt kẽm','Ống thử chứa các hạt Zn. Mg và Cu là hai mẫu so sánh bổ sung.'],
      ['Thêm acid','Trong bài này dùng dung dịch H₂SO₄ loãng.'],
      ['Theo dõi','Quan sát các bọt khí xuất hiện trên bề mặt kim loại.'],
      ['Giải thích','Zn và Mg khử H⁺ thành H₂, còn Cu không phản ứng trong điều kiện này.']
    ]
  },
  '12-23': {
    source:'hoat-dong-thi-nghiem-trang-93',
    steps:[
      ['Đinh sắt','So màu bề mặt đinh sắt với dung dịch CuSO₄ màu xanh.'],
      ['Ngâm đinh','Phần đinh nằm dưới mặt dung dịch tiếp xúc với ion Cu²⁺.'],
      ['Chờ phản ứng','Theo dõi lớp đồng bám trên bề mặt sắt. Màu dung dịch nhạt dần.'],
      ['Lấy đinh ra','Sau khoảng 5 phút, phần đinh đã ngâm có lớp đồng màu đỏ. Mẫu thứ hai là đối chứng bổ sung.']
    ],
    equations:['Fe + CuSO₄ → FeSO₄ + Cu']
  },
  '12-24': {
    source:'hoat-dong-thi-nghiem-trang-103',
    steps:[
      ['Đinh sắt','Quan sát đinh sắt trước khi ngâm. Ống đầu giữ hình ảnh lúc bắt đầu để so sánh.'],
      ['Thêm nước','Ống nghiệm chứa đinh sắt và khoảng 3 mL nước, tiếp xúc không khí.'],
      ['Tua nhanh','Oxygen hòa tan trong nước tham gia quá trình ăn mòn. Thời gian thực khoảng ba ngày.'],
      ['Sau ba ngày','Đinh có gỉ và có chất rắn nâu đỏ lắng dưới đáy ống.']
    ]
  },
  '12-25': {
    source:'hoat-dong-thi-nghiem-trang-104',
    steps:[
      ['Chuẩn bị đinh','Ống (1) có đinh sắt trần. Đinh ở ống (2) được quấn dây kẽm tiếp xúc trực tiếp với sắt.'],
      ['Ngập nước','Hai ống được thêm nước máy đến ngập đinh rồi đặt trong cùng môi trường.'],
      ['Tua nhanh','Trong cặp Zn–Fe, kẽm bị oxi hóa ưu tiên. Quan sát sự khác biệt trên bề mặt hai đinh.'],
      ['Sau ba ngày','Đinh được quấn Zn ít bị ăn mòn hơn đinh không được bảo vệ.']
    ]
  },
  '12-27': {
    source:'hoat-dong-trang-112',
    steps:[
      ['Ba muối','So sánh ba mẫu muối chứa Li⁺, Na⁺ và K⁺.'],
      ['Ngọn lửa','Quan sát màu phát xạ của từng mẫu trên nền ngọn lửa.'],
      ['So màu','Phân biệt màu đỏ tía của lithium với tím nhạt của potassium.'],
      ['Nhận biết','Li⁺: đỏ tía. Na⁺: vàng. K⁺: tím nhạt.']
    ]
  },
  '12-28': {
    source:'hoat-dong-thi-nghiem-trang-120',
    steps:[
      ['Hai ống','Ống (1) chứa CaCl₂, ống (2) chứa BaCl₂, mỗi ống khoảng 2 mL.'],
      ['Thêm sulfate','Cùng nhỏ từng giọt CuSO₄. So sánh thời điểm bắt đầu xuất hiện kết tủa.'],
      ['Tủa đầu tiên','BaSO₄ trắng xuất hiện trước. Tại thời điểm này, mẫu Ca²⁺ chưa xuất hiện kết tủa.'],
      ['Tiếp tục nhỏ','CaSO₄ kết tủa muộn hơn. Chính thứ tự xuất hiện giúp so sánh độ tan của hai muối.']
    ]
  },
  '12-32': {
    source:'hoat-dong-thi-nghiem-trang-139',
    steps:[
      ['Hai ống','Ban đầu cả hai ống đều chứa dung dịch CuSO₄ màu xanh.'],
      ['Ống thứ nhất','Trong ống (1), NaOH tạo kết tủa Cu(OH)₂. Ống (2) vẫn là dung dịch ban đầu.'],
      ['Đổi phối tử','Ống (1) có NH₃ dư, kết tủa tan dần. Ống (2) có nồng độ Cl⁻ tăng dần.'],
      ['So màu','Ống (1) xanh đậm do phức ammine; ống (2) đổi màu do tạo phức chloride.']
    ]
  },
  '11-01': {
    source:'thi-nghiem-1-trang-10',
    steps:[
      ['Ba ống kín','Ba ống kín cùng chứa hỗn hợp NO₂ và N₂O₄ ở trạng thái cân bằng. So màu ban đầu.'],
      ['Đổi nhiệt độ','Giữ nguyên ống (1). Ống (2) được làm lạnh trong nước đá, ống (3) được làm ấm trong nước nóng.'],
      ['Theo dõi','So màu khí bên trong ống, không so màu nước bên ngoài. NO₂ nâu đỏ, N₂O₄ không màu.'],
      ['Kết luận','So với ống (1), ống lạnh nhạt hơn vì tỉ lệ NO₂ giảm; ống nóng đậm hơn vì tỉ lệ NO₂ tăng.']
    ]
  },
  '11-02': {
    source:'thi-nghiem-2-trang-11',
    steps:[
      ['Chia mẫu','Chia dung dịch sodium acetate có phenolphthalein thành ba phần. Cả ba đều hồng nhạt.'],
      ['Đổi nhiệt độ','Giữ ống (1) ở nhiệt độ phòng, đặt ống (2) trong nước đá và ống (3) trong nước nóng.'],
      ['So màu','Dùng ống (1) làm chuẩn để nhận ra sự thay đổi màu hồng trong hai ống còn lại.'],
      ['Kết luận','Màu hồng nhạt đi khi làm lạnh và đậm lên khi làm ấm. Chiều thủy phân là chiều thu nhiệt.']
    ]
  },
  '11-03': {
    source:'hoat-dong-trang-12',
    steps:[
      ['Chia mẫu','Cả ba ống chứa dung dịch CH₃COONa và phenolphthalein với thể tích gần bằng nhau.'],
      ['Đổi nồng độ','Giữ ống (1) làm chuẩn. Thêm tinh thể CH₃COONa vào ống (2), thêm CH₃COOH vào ống (3).'],
      ['So màu','Dùng màu phenolphthalein để so sánh sự thay đổi nồng độ OH⁻ trong các mẫu.'],
      ['Kết luận','Màu hồng đậm lên ở ống (2) và nhạt đi ở ống (3). Hai tác động làm cân bằng dịch chuyển theo hai chiều ngược nhau.']
    ]
  },
  '11-04': {
    source:'hoat-dong-trang-16',
    steps:[
      ['Kiểm tra mạch','Mỗi mạch có nguồn, bóng đèn và hai điện cực. Mẫu nước đường là đối chứng mở rộng.'],
      ['Đặt điện cực','So sánh các mẫu ở cùng điều kiện. Phân biệt tinh thể muối với dung dịch muối.'],
      ['Đóng mạch','Quan sát bóng đèn và chuyển động của các hạt mang điện.'],
      ['Kết luận','Ion trong tinh thể bị giữ ở nút mạng. Dung dịch NaCl có ion chuyển động tự do nên đèn sáng rõ.']
    ]
  },
  '11-07': {
    source:'thi-nghiem-trang-36',
    steps:[
      ['Mẫu phân đạm','Ống (1) là dung dịch KNO₃, ống (2) là dung dịch NH₄Cl.'],
      ['Thêm kiềm','Hai mẫu cùng được thử bằng dung dịch kiềm. Quan sát giấy quỳ tím ẩm ở miệng ống.'],
      ['Quan sát quỳ','Khí NH₃ từ mẫu chứa NH₄⁺ làm đổi màu giấy quỳ ẩm.'],
      ['Kết luận','Quỳ ở ống (1) vẫn tím; quỳ ở ống (2) chuyển xanh. Đây là màu của giấy quỳ, không phải màu dung dịch.']
    ]
  },
  '11-12': {
    source:'thi-nghiem-trang-53',
    steps:[
      ['Chuẩn bị','Ống thử chứa khoảng 1 mL dung dịch Na₂SO₄. Mẫu chloride dùng để đối chiếu thêm.'],
      ['Thêm BaCl₂','Nhỏ vài giọt dung dịch BaCl₂ vào từng mẫu.'],
      ['Lắc nhẹ','Quan sát hạt rắn màu trắng xuất hiện ở ống chứa ion sulfate.'],
      ['Kết luận','BaSO₄ trắng rất ít tan. Mẫu chloride không xuất hiện kết tủa.']
    ]
  },
  '11-25': {
    source:'hoat-dong-trang-125', suffix:'-1',
    steps:[
      ['Hai ống','Hai ống ban đầu chứa cùng lượng dung dịch CuSO₄.'],
      ['Tạo kết tủa','Thêm dung dịch NaOH, lắc nhẹ. Cả hai mẫu đều có Cu(OH)₂ xanh nhạt.'],
      ['Thêm alcohol','Ống (1) nhận ethanol, ống (2) nhận glycerol. Lắc đều để so khả năng hòa tan kết tủa.'],
      ['Kết luận','Ống ethanol còn tủa; ống glycerol tạo dung dịch phức màu xanh lam đậm.']
    ]
  },
  '11-28': {
    source:'hoat-dong-trang-140',
    steps:[
      ['Thuốc thử','Ống thử chứa thuốc thử Tollens. Mẫu acetone là đối chứng bổ sung.'],
      ['Thêm mẫu','So sánh ống có ethanal và ống có acetone.'],
      ['Cách thủy','Quan sát thành ống trong bể nước nóng 70–80 °C.'],
      ['Gương bạc','Bạc kim loại phủ mặt trong ống ethanal. Không có lớp bạc tương tự ở ống acetone.']
    ]
  },
  '11-31': {
    source:'hoat-dong-trang-149', suffix:'-3',
    steps:[
      ['Ba phép thử','Quan sát lần lượt giấy quỳ, kim loại Mg và muối Na₂CO₃ khi tiếp xúc acetic acid.'],
      ['Thử chỉ thị','Một giọt dung dịch acetic acid làm quỳ tím chuyển đỏ.'],
      ['So bọt khí','Cả ống Mg và ống carbonate đều có bọt khí. Chỉ nhìn bọt khí chưa đủ để xác định chất khí.'],
      ['Phân biệt','Với Mg, khí sinh ra là H₂. Với Na₂CO₃, khí sinh ra là CO₂.']
    ],
    equations:['Mg + 2CH₃COOH → (CH₃COO)₂Mg + H₂↑']
  },
  '12-01': {
    source: 'hoat-dong-trang-8',
    steps: [
      ['Cho ester', 'Hai ống nghiệm (1) và (2) đều chứa khoảng 1 mL ethyl acetate.'],
      ['Thêm dung dịch', 'Thêm 2 mL H₂SO₄ 20% vào ống (1), 2 mL NaOH 30% vào ống (2). Cả hai tách lớp: ester ít tan và nhẹ hơn dung dịch nước nên nổi trên.'],
      ['Đun cách thủy', 'Đặt hai ống trong cùng bể nước 60–70 °C. Theo dõi ranh giới giữa lớp ester phía trên và dung dịch phía dưới.'],
      ['So sánh', 'Ống (1) còn hai lớp, lớp ester mỏng đi. Ống (2) chỉ còn một pha lỏng đồng nhất. Ester đã phản ứng, không phải cả lớp chất lỏng bay hơi.']
    ],
    note: 'Các chất lỏng đều không màu. Màu vàng và xanh chỉ dùng để phân biệt pha; độ dày lớp không biểu thị hiệu suất.',
    equations: ['(1) CH₃COOC₂H₅ + H₂O ⇌ CH₃COOH + C₂H₅OH (H⁺, t°)', '(2) CH₃COOC₂H₅ + NaOH → CH₃COONa + C₂H₅OH (t°)']
  },
  '12-02': {
    source:'hoat-dong-trang-16',
    steps:[
      ['Bát sứ','Chất béo và dung dịch NaOH trong bát sứ. Phía bên phải là cốc dung dịch NaCl bão hòa.'],
      ['Khuấy, đun','Đũa thủy tinh khuấy hỗn hợp trong lúc đun. Chất béo bị thủy phân, tạo glycerol và muối của acid béo.'],
      ['Tách sản phẩm','Chuyển hỗn hợp sang cốc nước muối bão hòa, khuấy nhẹ rồi để nguội.'],
      ['Quan sát','Xà phòng ít tan trong nước muối đậm đặc, tách thành khối nổi trên mặt.']
    ]
  },
  '12-03': {
    source:'hoat-dong-thi-nghiem-trang-22',
    steps:[
      ['Kiềm','Ống nghiệm chứa khoảng 2 mL NaOH 10%. Ống nước đối chứng là phần so sánh bổ sung.'],
      ['Tạo kết tủa','Thêm khoảng 0,5 mL CuSO₄ 5% và lắc nhẹ. Xuất hiện kết tủa Cu(OH)₂ xanh nhạt.'],
      ['Thêm glucose','Thêm khoảng 3 mL glucose 2% vào ống thử, lắc đều ở nhiệt độ thường. So sánh với mẫu chỉ thêm nước.'],
      ['Quan sát','Tủa trong ống glucose tan tạo dung dịch xanh đậm. Mẫu đối chứng vẫn còn tủa.']
    ],
    equations:['Cu²⁺ + 2OH⁻ → Cu(OH)₂↓']
  },
  '12-07': {
    source:'hoat-dong-thi-nghiem-2-trang-29',
    steps:[
      ['Chuẩn bị','Ống thử chứa 2 mL hồ tinh bột 1%. Mẫu glucose là đối chứng bổ sung.'],
      ['Nhỏ iodine','Quan sát giọt dung dịch iodine trong KI đi vào từng ống nghiệm.'],
      ['Lắc đều','Màu xanh tím lan ra trong hồ tinh bột.'],
      ['Nhận biết','Mẫu glucose không xuất hiện màu xanh tím đặc trưng của tinh bột.']
    ]
  },
  '12-12': {
    source:'hoat-dong-thi-nghiem-trang-45',
    steps:[
      ['Kiềm','Ban đầu ống thử chứa dung dịch NaOH. Mẫu dipeptide là đối chứng bổ sung.'],
      ['Tạo kết tủa','Vài giọt CuSO₄ trong môi trường kiềm tạo kết tủa xanh của Cu(OH)₂.'],
      ['Thêm mẫu','Mẫu SGK dùng dung dịch lòng trắng trứng. Quan sát sự thay đổi khi lắc đều.'],
      ['Phản ứng màu','Protein trong lòng trắng trứng cho màu tím. Dipeptide chỉ có một liên kết peptide nên không cho màu tím.']
    ]
  },
  '12-31': {
    source:'hoat-dong-thi-nghiem-trang-133',
    steps:[
      ['Hai dung dịch','Ống (1) chứa 2 mL FeCl₃ 1 M; ống (2) chứa 2 mL CuSO₄ 1 M.'],
      ['Nhỏ NaOH','Thêm 2–3 giọt NaOH 1 M vào mỗi ống. Chú ý vùng tiếp xúc của giọt với dung dịch.'],
      ['Lắc nhẹ','Hai hydroxide không tan xuất hiện dưới dạng các hạt phân tán.'],
      ['Phân biệt','Tủa Fe(OH)₃ nâu đỏ ở ống (1); tủa Cu(OH)₂ xanh lam ở ống (2).']
    ]
  },
  '11-13': {
    source:'thi-nghiem-trang-64',
    steps:[
      ['Lắp dụng cụ','Hỗn hợp ethanol và nước ở bình cầu có nhánh. Bầu nhiệt kế nằm gần lối hơi đi vào ống sinh hàn.'],
      ['Hóa hơi','Hơi từ bình cầu đi qua nhánh bên. Nhiệt kế đo nhiệt độ của hơi.'],
      ['Ngưng tụ','Nước làm mát đi vào đầu thấp và ra ở đầu cao của vỏ sinh hàn, tách biệt với dòng hơi bên trong.'],
      ['Thu phần cất','Giọt lỏng chảy vào bình hứng. Phần cất đầu giàu ethanol hơn hỗn hợp loãng ban đầu.']
    ]
  },
  '11-14': {
    source:'thi-nghiem-trang-66',
    steps:[
      ['Hai pha','Phễu chiết chứa nước ép cà rốt ở dưới và hexane không màu ở trên.'],
      ['Lắc','Hai pha phân tán thành giọt nhỏ. β-carotene chuyển dần từ nước ép vào hexane.'],
      ['Để yên','Lớp hexane phía trên có màu cam đậm. Phần nước phía dưới nhạt màu hơn.'],
      ['Mở khóa','Pha nước chảy xuống bình hứng. Đóng khóa khi ranh giới hai pha chạm khóa để giữ lại lớp hexane màu cam.']
    ]
  },
  '11-06': {
    source:'thuc-hanh-trang-25',
    steps:[
      ['Đọc vạch đầu','Burette chứa NaOH. Bình tam giác chứa 10,00 mL HCl 0,1 M và phenolphthalein.'],
      ['Nhỏ từ từ','Khi acid còn dư, màu hồng ở vị trí giọt rơi biến mất sau khi lắc.'],
      ['Điểm cuối','Mô phỏng dừng khi dung dịch vừa hồng nhạt bền khoảng 10 giây. Đọc thể tích NaOH đã dùng. Bấm tiếp tục để xem khi quá điểm cuối.'],
      ['Quá điểm cuối','Nếu tiếp tục nhỏ, màu đậm hơn. Dùng thanh thể tích để tìm lại điểm cuối.']
    ]
  },
  '12-30': {
    source:'hoat-dong-thi-nghiem-trang-132',
    steps:[
      ['Đọc vạch đầu','Burette chứa dung dịch KMnO₄. Bình tam giác chứa dung dịch Fe²⁺ trong môi trường acid.'],
      ['Nhỏ từ từ','Khi còn Fe²⁺, màu tím của giọt MnO₄⁻ biến mất sau khi lắc.'],
      ['Điểm cuối','Màu hồng nhạt bền báo hiệu thuốc tím vừa dư. Ghi thể tích trên burette. Bấm tiếp tục để xem khi quá điểm cuối.'],
      ['Quá điểm cuối','Dư thêm thuốc tím làm màu đậm lên. Thử kéo thanh thể tích trở về điểm cuối.']
    ]
  }
}

// Với phép thử so sánh: cảnh ban đầu, tác động, hiện tượng và cách đọc kết quả.
const comparisons = {
  '11-05':['hoat-dong-trang-23','Chỉ thị từ bắp cải tím. Ba môi trường đại diện: giấm ăn, nước muối và nước rửa bát có tính base.','So cùng một chỉ thị trong ba mẫu.','Quan sát sự khác nhau giữa đỏ tím, tím và xanh.','Dùng màu để phân loại môi trường, không suy pH chính xác chỉ từ hình minh họa.'],
  '11-08':['thi-nghiem-trang-44','Hỗn hợp ban đầu có hạt sắt và sulfur riêng biệt.','Mẫu thứ hai minh họa biến đổi khi được cung cấp nhiệt.','Hỗn hợp chuyển dần sang màu sẫm.','Chất rắn màu đen là FeS, khác hỗn hợp ban đầu.'],
  '11-09':['thi-nghiem-trang-45','So sánh hai môi trường: không khí và oxygen.','Quan sát ngọn lửa của sulfur.','Chú ý độ sáng và màu xanh của ngọn lửa.','Trong oxygen sự cháy mạnh hơn trong không khí.'],
  '11-10':['thi-nghiem-trang-51','Mẫu đồng trong acid loãng là đối chứng bổ sung.','So sánh hiện tượng với acid đặc nóng trong cảnh minh họa.','Mẫu phản ứng có khí thoát ra và đồng bị oxi hóa.','Màu xanh trên hình biểu diễn ion Cu²⁺ ở dung dịch sau pha loãng.'],
  '11-11':['thi-nghiem-trang-51:1','So sánh đường ban đầu và đường chịu tác động của acid đặc.','Đường chuyển sẫm màu.','Khối carbon xốp dâng lên trong cốc.','Phân biệt sự than hóa với hiện tượng khối chất rắn trương lên do khí và hơi.'],
  '11-15':['hoat-dong-trang-68','Minh họa từ câu hỏi tinh chế đường đỏ.','Quan sát sự hình thành tinh thể trong dung dịch.','Tinh thể sáng màu tách dần khỏi dung dịch mẹ.','Tạp chất màu chủ yếu còn trong dung dịch mẹ.'],
  '11-16':['hoat-dong-trang-86','Hexane và nước bromine ban đầu tách hai lớp.','Đối chiếu mẫu có ánh sáng với mẫu trong tối.','Quan sát sự thay đổi màu bromine.','Ánh sáng thích hợp khơi mào phản ứng thế nên mẫu được chiếu sáng nhạt màu nhanh hơn.'],
  '11-17':['hoat-dong-trang-88:1','Hai cảnh riêng: phép thử với thuốc tím và sự cháy.','Đối chiếu hai điều kiện oxi hóa.','Ở điều kiện thường thuốc tím vẫn giữ màu.','Không phản ứng với thuốc tím loãng không có nghĩa là hexane không cháy.'],
  '11-18':['hoat-dong-1-trang-99','Minh họa phần thử khí ethylene. Ethane là mẫu đối chứng bổ sung.','So hai khí tiếp xúc với nước bromine trong tối.','Màu bromine ở ống có ethylene nhạt dần.','Liên kết đôi tham gia phản ứng cộng; ethane không có liên kết đôi.'],
  '11-19':['hoat-dong-2-trang-99','Minh họa phần thử acetylene, so sánh thêm với ethylene.','Quan sát hai mẫu nước bromine khi khí không no đi qua.','Cả hai mẫu cùng nhạt màu.','Chỉ dựa vào sự mất màu không phân biệt được liên kết đôi và ba.'],
  '11-20':['hoat-dong-trang-105','So hai hệ trước và sau phản ứng ở giai đoạn phân lớp với nước.','Xác định pha hữu cơ trong mỗi hệ.','Pha hữu cơ ban đầu ở trên; sản phẩm hữu cơ ở dưới.','Đây là hai hệ khác nhau, không phải hai lớp tự đổi chỗ trong cùng một ống.'],
  '11-21':['hoat-dong-trang-106:1','Quan sát trạng thái chất ban đầu.','Mẫu bên phải minh họa kết quả cộng vào vòng thơm.','Chất rắn xuất hiện.','Phân biệt phản ứng cộng làm mất tính thơm với phản ứng thế giữ vòng thơm.'],
  '11-22':['hoat-dong-trang-107:2','Hai ống đều có thuốc tím.','So sánh toluene và benzene khi đun nóng.','Ở ống toluene, màu tím biến mất và có chất rắn nâu.','Toluene có nhóm methyl bị oxi hóa; benzene không có nhóm này.'],
  '11-23':['hoat-dong-trang-114:1','So hai mẫu thử ion bromide trước và sau khi thủy phân.','Mẫu sau phản ứng được xử lí trước khi thử bằng ion bạc.','Kết tủa vàng nhạt xuất hiện ở mẫu sau thủy phân.','Br⁻ tự do tạo AgBr. Bromine liên kết cộng hóa trị không trực tiếp cho hiện tượng này.'],
  '11-24':['hoat-dong-trang-124','Quan sát ethanol cháy trong bát sứ. Mẫu thiếu oxygen là minh họa mở rộng.','So màu lửa ở hai điều kiện cung cấp oxygen.','Quan sát vùng lửa xanh và vùng lửa vàng.','Khi cháy hoàn toàn ethanol tạo CO₂ và nước.'],
  '11-26':['hoat-dong-trang-131','Hai mẫu phenol trong nước ban đầu vẩn đục.','So tác động của NaOH và Na₂CO₃.','Hai mẫu trong dần do tạo muối tan.','Trong điều kiện của bài, cả hai ống đều trở nên trong suốt.'],
  '11-27':['hoat-dong-trang-131:1','So với mẫu nước bromine đối chứng bổ sung.','Quan sát mẫu có phenol.','Nước bromine mất màu và đồng thời xuất hiện kết tủa trắng.','Hai dấu hiệu cần được mô tả cùng nhau.'],
  '11-29':['hoat-dong-trang-141:1','Ban đầu Cu(OH)₂ có màu xanh.','Đối chiếu phép thử aldehyde trong kiềm khi đun nóng với mẫu không có aldehyde.','Màu đỏ gạch xuất hiện ở mẫu có aldehyde.','Chất rắn là Cu₂O chứa đồng ở số oxi hóa +1.'],
  '11-30':['hoat-dong-trang-142:2','Phép thử iodoform với acetone. Pentan-3-one là mẫu bổ sung.','Tìm sự xuất hiện chất rắn trong hai mẫu.','Mẫu acetone xuất hiện tủa vàng.','Kết tủa vàng là CHI₃.'],
  '11-32':['hoat-dong-trang-150:4','Ống đầu là hỗn hợp ethanol và acetic acid.','Phản ứng ester hóa diễn ra trong bể cách thủy.','Sau khi để nguội, hỗn hợp được chuyển sang ống có nước muối bão hòa.','Lớp trên giàu ethyl acetate. Nước muối giúp giảm độ tan của ester.'],
  '12-06':['hoat-dong-thi-nghiem-1-trang-29','Theo dõi hồ tinh bột trước và sau thủy phân. Hai phép thử iodine là phần đối chiếu thêm.','Sản phẩm thủy phân được làm nguội và trung hòa trước khi thử tính khử.','Quan sát màu khi thử với Cu(II) trong kiềm nóng.','Cu₂O đỏ gạch chứng tỏ có sản phẩm có tính khử.'],
  '12-08':['hoat-dong-thi-nghiem-1-trang-30','So sánh khả năng khử trước và sau khi cellulose bị thủy phân.','Mẫu sau thủy phân đã được trung hòa trước phép thử.','Quan sát ống có sản phẩm thủy phân khi thử với Cu(II) trong kiềm nóng.','Sự xuất hiện Cu₂O đỏ gạch phù hợp với sự tạo thành glucose.'],
  '12-14':['hoat-dong-trang-67','So thanh kẽm trong CuSO₄ với mẫu đồng trong ZnSO₄ bổ sung.','Quan sát phần kim loại ngập trong dung dịch.','Ở thanh kẽm có lớp đỏ bám và màu xanh dung dịch nhạt đi.','Electron trao đổi tại bề mặt kẽm. Chưa có hai bán pin riêng biệt.'],
  '12-15':['hoat-dong-trang-72','Mô phỏng vận dụng quy tắc thế khử chuẩn trong bài cho cặp Fe và Cu.','So hai chiều phản ứng giữa kim loại và ion.','Quan sát đồng bám lên sắt, trong khi chiều ngược lại không có phản ứng.','So thế khử chuẩn để giải thích chiều phản ứng tự diễn biến.'],
  '12-20':['hoat-dong-thi-nghiem-trang-81','Hai cánh hoa có màu ban đầu như nhau.','So sánh nước muối ban đầu với dung dịch chứa hypochlorite sau điện phân.','Theo dõi độ đậm của sắc tố cánh hoa.','Cánh hoa nhạt đi do chất màu bị oxi hóa.'],
  '12-21':['hoat-dong-thi-nghiem-trang-91','Minh họa phần magnesium với oxygen. Đồng là mẫu so sánh mở rộng.','So hai bề mặt kim loại trước và sau oxi hóa.','Mẫu Mg tạo chất rắn trắng. Mẫu Cu có lớp oxide đen.','Hai oxide có màu khác nhau, dù kim loại đều bị oxi hóa.'],
  '12-26':['hoat-dong-trang-111','So sánh định tính phần phản ứng với nước của ba kim loại nhóm IA.','Đặt ba cảnh cạnh nhau để quan sát mức độ phản ứng.','Chú ý sự thoát khí và kích thước mẫu kim loại còn lại.','Mức độ phản ứng tăng từ Li đến Na và K.'],
  '12-29':['hoat-dong-thi-nghiem-trang-122','Minh họa phần phân biệt carbonate với sulfate qua hai kết tủa trắng.','Quan sát hai mẫu khi tiếp xúc acid loãng.','Tủa carbonate tan kèm theo bọt khí; mẫu BaSO₄ còn tủa.','Khí CO₂ là dấu hiệu của carbonate trong cặp mẫu này.']
}
for (const [id,[key,...captions]] of Object.entries(comparisons)) {
  const [source,suffix] = key.split(':')
  lessons[id] = {
    source, suffix: suffix ? `-${suffix}` : '',
    steps: ['Ban đầu','Tác động','Quan sát','Kết luận'].map((title,i)=>[title,captions[i]])
  }
}

const circuitSources = {
  '12-16':'hoat-dong-thi-nghiem-trang-75', '12-17':'hoat-dong-trang-78',
  '12-18':'hoat-dong-thi-nghiem-trang-80', '12-19':'hoat-dong-trang-80',
  '12-33':'thi-nghiem-trang-79', '12-34':'thao-luan-3-trang-65', '12-37':'bai-tap-4-trang-74'
}
export function sourceUrl(id) {
  const grade = id.slice(0,2)
  const source = lessons[id]?.source || circuitSources[id]
  const book = id==='12-33' ? 'cd' : ['12-34','12-37'].includes(id) ? 'ct' : 'kn'
  return source ? `https://vietjack.com/hoa-hoc-${grade}-${book}/${source}-hoa-hoc-${grade}${lessons[id]?.suffix || ''}.jsp` : ''
}

export function milestones(id) {
  return ['11-06','12-30'].includes(id) ? [0,0.5,10.05/12,1] : [0,0.3,0.6,1]
}

export function stepAt(id,p) {
  const marks = milestones(id)
  return marks.findLastIndex(value => p+1e-8 >= value)
}
