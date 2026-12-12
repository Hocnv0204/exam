import { clear, blue, white, pink, violet, amber, red, green, liquid, solid, control, gas, flame, complex, silver, titration } from './samples.js'

export default {
  '11-01': ['So sánh hai bình kín ở hai nhiệt độ.', 'Bình nào có màu nâu đậm hơn?', 'Bình ấm', 'Bình lạnh', '2NO₂ ⇌ N₂O₄. Chiều tạo N₂O₄ tỏa nhiệt. Làm ấm tăng tỉ lệ NO₂ màu nâu.', [
    ['(1) Đối chứng',amber,amber,'gas','Nâu ban đầu'], ['(2) Nước đá',amber,'#f8e1b9','gas','Nâu nhạt'], ['(3) Nước nóng',amber,'#954321','gas','Nâu đậm']
  ]],
  '11-02': ['So sánh màu phenolphthalein trong hai mẫu acetate.', 'Khi tăng nhiệt độ, màu hồng thay đổi thế nào?', 'Đậm hơn', 'Biến mất', 'CH₃COO⁻ + H₂O ⇌ CH₃COOH + OH⁻. Trong thí nghiệm này, làm ấm thuận lợi cho chiều thủy phân.', [
    control('(1) Đối chứng','Hồng nhạt','#ffe1ec'), liquid('(2) Nước đá',clear,'Nhạt hơn','#ffe1ec'), liquid('(3) Nước nóng',pink,'Hồng đậm hơn','#ffe1ec')
  ]],
  '11-03': ['Theo dõi cân bằng acetate khi thay đổi thành phần.', 'Thêm acetic acid làm nồng độ OH⁻ thay đổi thế nào?', 'Giảm', 'Tăng', 'CH₃COO⁻ + H₂O ⇌ CH₃COOH + OH⁻. Tăng lượng acid làm cân bằng chuyển dịch theo chiều nghịch.', [
    control('(1) Đối chứng','Hồng nhạt','#ffe1ec'), liquid('(2) Thêm muối',pink,'Hồng đậm hơn','#ffe1ec'), liquid('(3) Thêm acid',clear,'Mất màu chỉ thị','#ffe1ec')
  ]],
  '11-04': ['So độ sáng của đèn trong cùng một mạch.', 'Mẫu nào làm đèn sáng rõ?', 'Dung dịch muối', 'Muối rắn', 'NaCl tan tạo Na⁺ và Cl⁻ chuyển động tự do. Trong tinh thể các ion bị giữ tại nút mạng; đường không phân li thành ion.', [
    ...['Nước cất','NaCl rắn','Nước đường'].map(x=>[x,'#64748b','#64748b','lamp','Đèn không sáng rõ']),
    ['Dung dịch NaCl','#64748b','#ffde55','lamp','Đèn sáng']
  ]],
  '11-05': ['Đọc thang màu bắp cải tím.', 'Môi trường nào làm chỉ thị chuyển đỏ hồng?', 'Acid', 'Base', 'Cấu trúc và màu của anthocyanin phụ thuộc pH. Màu là dấu hiệu định tính, không cho pH chính xác.', [
    liquid('Giấm ăn',pink,'Đỏ hồng',violet), control('Nước muối','Tím',violet), liquid('Nước rửa bát',green,'Xanh lục',violet)
  ]],
  '11-06': ['Đọc thể tích khi phenolphthalein vừa hồng nhạt bền.', 'Dừng ở dấu hiệu nào?', 'Hồng nhạt bền', 'Hồng đậm', 'H⁺ + OH⁻ → H₂O. Gần tương đương: C₁V₁ ≈ C₂V₂. Dùng quá nhiều NaOH làm nồng độ NaOH tính từ thể tích đo được thấp đi.', titration(clear)],
  '11-07': ['So màu quỳ tím ẩm trong pha khí.', 'Quỳ ẩm chuyển màu gì khi có NH₃?', 'Xanh', 'Đỏ', 'NH₄⁺ + OH⁻ → NH₃ + H₂O. NH₃ hòa tan trong nước trên giấy quỳ tạo môi trường base.', [
    control('(1) KNO₃','Quỳ vẫn tím',violet), liquid('(2) NH₄Cl',blue,'Quỳ ẩm hóa xanh',violet)
  ]],
  '11-08': ['Phân biệt hỗn hợp và sản phẩm.', 'Sau phản ứng tạo chất nào?', 'FeS', 'FeSO₄', 'Fe + S → FeS. Chất mới có màu và tính chất khác sắt và sulfur ban đầu.', [
    ['Hỗn hợp','#d9b546','#748594','solid','Còn các hạt riêng'], ['Sau phản ứng','#d9b546','#26303a','solid','FeS đen']
  ]],
  '11-09': ['Quan sát màu lửa của sulfur.', 'Sulfur cháy chủ yếu tạo khí gì?', 'SO₂', 'SO₃', 'S + O₂ → SO₂. Trong oxygen, sự cháy mạnh hơn trong không khí.', [
    flame('Không khí','#98bbf9','Xanh nhạt'), flame('Oxygen',blue,'Xanh rõ hơn')
  ]],
  '11-10': ['So sánh đồng trong hai môi trường acid.', 'Màu xanh sau pha loãng liên quan ion nào?', 'Cu²⁺', 'SO₄²⁻', 'Đồng bị oxi hóa thành Cu²⁺, còn sulfur ở mức +6 bị khử xuống +4 trong SO₂. Acid loãng không oxi hóa được Cu trong mô hình này.', [
    control('Acid loãng','Không có khí'), ['Acid đặc, nóng',clear,blue,'bubbles','Có khí; màu xanh biểu diễn sau pha loãng']
  ]],
  '11-11': ['Theo dõi màu và thể tích khối đường.', 'Chất nào tạo màu đen?', 'Carbon', 'Nước', 'Sulfuric acid đặc có tính háo nước. Đường bị than hóa, khí và hơi làm khối carbon xốp trương lên.', [
    control('Đường ban đầu','Trắng',white), ['Sau biến đổi',white,'#2b2531','foam','Khối đen xốp trương lên']
  ]],
  '11-12': ['Tìm mẫu tạo kết tủa với Ba²⁺.', 'BaSO₄ có màu gì?', 'Trắng', 'Xanh', 'Ba²⁺ + SO₄²⁻ → BaSO₄↓. Kết tủa trắng rất ít tan trong nước.', [
    solid('Muối sulfate',white,'BaSO₄ trắng'), control('Muối chloride','Không kết tủa')
  ]],
  '11-13': ['So sánh thành phần phần cất và phần còn lại.', 'Phần cất ban đầu giàu chất nào hơn hỗn hợp loãng?', 'Ethanol', 'Nước', 'Ethanol dễ bay hơi hơn nước trong hỗn hợp loãng. Hơi ngưng tụ cho phần cất giàu ethanol hơn, chưa phải ethanol tinh khiết.'],
  '11-14': ['Quan sát sự phân bố sắc tố giữa hai pha.', 'β-carotene ưu tiên tan ở đâu?', 'Pha hữu cơ ít phân cực', 'Pha nước', 'β-carotene ít phân cực nên tập trung ở pha hữu cơ. Ở đây pha hữu cơ nhẹ hơn nước.'],
  '11-15': ['Tìm nơi tập trung tạp chất màu.', 'Tạp chất màu chủ yếu còn ở đâu?', 'Dung dịch mẹ', 'Tinh thể đường', 'Khi kết tinh, phần lớn tạp chất màu không đi vào mạng tinh thể saccharose.', [
    control('Dung dịch đường','Nâu',amber), ['Kết tinh',amber,white,'crystals','Tinh thể sáng màu, dịch mẹ còn màu']
  ]],
  '11-16': ['Đánh giá tác động của ánh sáng.', 'Mẫu nào nhạt màu nhanh hơn?', 'Có ánh sáng thích hợp', 'Trong tối', 'Ánh sáng khơi mào phản ứng thế gốc tự do của alkane, làm giảm lượng bromine.', [
    control('Trong tối','Màu thay đổi chậm',amber), liquid('Có ánh sáng',clear,'Nhạt dần',amber)
  ]],
  '11-17': ['Phân biệt cháy với oxi hóa bằng thuốc tím.', 'Hexane có làm mất màu thuốc tím ở điều kiện thường?', 'Không', 'Có', 'Hexane là hydrocarbon no, không phản ứng với KMnO₄ loãng ở điều kiện thường nhưng cháy trong oxygen.', [
    control('Thuốc tím','Giữ màu tím',violet), flame('Sự cháy','#ffb744','Tỏa nhiệt, phát sáng')
  ]],
  '11-18': ['Nhận biết liên kết đôi qua phản ứng cộng.', 'Mẫu nào làm mất màu nước bromine trong tối?', 'Ethylene', 'Ethane', 'Liên kết π của ethylene tham gia phản ứng cộng, làm giảm nồng độ Br₂.', [
    liquid('Ethylene',clear,'Mất màu',amber), control('Ethane','Còn màu',amber)
  ]],
  '11-19': ['Đánh giá khả năng phân biệt hai khí không no.', 'Nước bromine có phân biệt được hai khí này chỉ qua mất màu?', 'Không', 'Có', 'Cả liên kết đôi và ba đều có thể cộng bromine. Khi hai khí đều dư, cả hai mẫu đều mất màu.', [
    liquid('Acetylene',clear,'Mất màu',amber), liquid('Ethylene',clear,'Mất màu',amber)
  ]],
  '11-20': ['Nhận ra sự thay đổi pha hữu cơ.', 'Biến đổi trên vòng là phản ứng gì?', 'Thế', 'Cộng', 'Một H trên vòng benzene được thay bằng nhóm nitro. Sản phẩm ít tan và nặng hơn nước.', [
    ['Benzene và nước','#a3d9f5',clear,'layers','Pha hữu cơ ở trên'], ['Sản phẩm và nước','#f1d381',clear,'layers','Pha hữu cơ ở dưới']
  ]],
  '11-21': ['Theo dõi trạng thái sản phẩm.', 'Phản ứng cộng có bảo toàn tính thơm không?', 'Không', 'Có', 'Phản ứng cộng làm mất hệ liên kết π liên hợp của vòng thơm. Sản phẩm là chất rắn.', [
    control('Ban đầu','Chất lỏng'), solid('Sau phản ứng',white,'Xuất hiện chất rắn')
  ]],
  '11-22': ['So độ bền của vòng và mạch nhánh.', 'Mẫu nào làm nhạt màu thuốc tím khi đun?', 'Toluene', 'Benzene', 'Nhóm methyl gắn vòng bị oxi hóa. Benzene không có mạch nhánh tương ứng.', [
    liquid('Toluene','#885231','Mất màu tím, có MnO₂ nâu',violet), control('Benzene','Vẫn tím',violet)
  ]],
  '11-23': ['Tìm ion bromide tự do qua phép thử bạc.', 'Màu kết tủa AgBr là gì?', 'Vàng nhạt', 'Xanh lam', 'C₂H₅Br + OH⁻ → C₂H₅OH + Br⁻. Trong mẫu đã xử lí phù hợp: Ag⁺ + Br⁻ → AgBr↓.', [
    control('Chưa thủy phân','Không có Br⁻ tự do'), solid('Sau thủy phân','#fbe7a5','Kết tủa vàng nhạt')
  ]],
  '11-24': ['So sánh ngọn lửa ở hai mức cung cấp oxygen.', 'Ethanol cháy hoàn toàn tạo gì?', 'CO₂ và H₂O', 'Chỉ tạo CO', 'C₂H₅OH + 3O₂ → 2CO₂ + 3H₂O. Thiếu oxygen có thể gây cháy không hoàn toàn.', [
    flame('Đủ oxygen','#46aafa','Xanh nhạt'), flame('Thiếu oxygen','#ffc353','Có thể có vùng vàng')
  ]],
  '11-25': ['So sánh alcohol đơn chức và đa chức.', 'Mẫu nào hòa tan Cu(OH)₂?', 'Glycerol', 'Ethanol', 'Glycerol có các nhóm OH liền kề tạo phức tan màu xanh lam đậm với Cu²⁺.', [
    solid('(1) Ethanol','#84c3fb','Kết tủa xanh còn lại'), complex('(2) Glycerol')
  ]],
  '11-26': ['Quan sát độ trong khi tạo muối phenolate.', 'Mẫu nào trong hơn?', 'Có NaOH', 'Chỉ có nước', 'C₆H₅OH + OH⁻ → C₆H₅O⁻ + H₂O. Muối sodium phenolate dễ tan hơn phenol.', [
    control('Phenol dư trong nước','Vẩn đục',white), liquid('Có NaOH',clear,'Trong hơn',white), liquid('Có Na₂CO₃',clear,'Trong hơn',white)
  ]],
  '11-27': ['Phân biệt phản ứng thế với sự mất màu đơn thuần.', 'Dấu hiệu nào đi kèm mất màu?', 'Kết tủa trắng', 'Có khí màu nâu', 'Nhóm OH hoạt hóa vòng thơm. Sản phẩm tribromophenol ít tan tạo kết tủa trắng.', [
    solid('Phenol',white,'Mất màu bromine, tủa trắng'), control('Mẫu trắng','Còn màu bromine',amber)
  ]],
  '11-28': ['So sánh aldehyde với ketone đơn giản.', 'Mẫu nào tạo gương bạc?', 'Ethanal', 'Acetone', 'Nhóm CHO bị oxi hóa thành carboxylate, ion bạc trong phức bị khử thành Ag.', [
    silver('Ethanal'), control('Acetone','Không tạo bạc')
  ]],
  '11-29': ['Theo dõi sự khử Cu(II) trong kiềm khi đun.', 'Chất rắn đỏ gạch là gì?', 'Cu₂O', 'CuO', 'Aldehyde khử Cu(II) thành Cu(I) trong Cu₂O. CuO có màu đen.', [
    solid('Ethanal',red,'Cu₂O đỏ gạch'), control('Mẫu đối chứng','Không có tủa đỏ',blue)
  ]],
  '11-30': ['So sánh hai ketone trong phép thử iodoform.', 'Acetone cho kết tủa màu gì?', 'Vàng', 'Trắng', 'Acetone có nhóm CH₃CO–, cho CHI₃ vàng. Pentan-3-one không có nhóm này.', [
    solid('Acetone','#ffd635','CHI₃ vàng'), control('Pentan-3-one','Không có tủa vàng')
  ]],
  '11-31': ['Nhận biết acid qua chỉ thị và carbonate.', 'Khí thoát ra từ carbonate là gì?', 'CO₂', 'H₂', '2CH₃COOH + CO₃²⁻ → 2CH₃COO⁻ + CO₂ + H₂O. Dung dịch acid làm đỏ quỳ tím.', [
    liquid('Quỳ tím','#dc445d','Quỳ hóa đỏ',violet), gas('(1) Mg','Bọt H₂'), gas('(2) Na₂CO₃','Bọt CO₂')
  ]],
  '11-32': ['Nhận biết lớp ester sau khi tách.', 'Có thể suy ngay hiệu suất từ độ dày lớp hữu cơ?', 'Không', 'Có', 'CH₃COOH + C₂H₅OH ⇌ CH₃COOC₂H₅ + H₂O. Lớp hữu cơ có thể còn lẫn các chất khác.', [
    control('Hỗn hợp đầu','Đồng nhất'), ['Sau tách','#98c9e8','#f9f6da','layers','Lớp trên giàu ethyl acetate']
  ]]
}
