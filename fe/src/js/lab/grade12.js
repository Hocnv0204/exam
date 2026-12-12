import { clear, blue, white, pink, violet, amber, red, green, liquid, solid, control, gas, flame, complex, silver, titration } from './samples.js'

export default {
  '12-01': ['So sánh hai ống nghiệm trước và sau khi đun cách thủy.', 'Sau khi đun, ống nào không còn lớp ester riêng biệt?', 'Ống (2) · NaOH', 'Ống (1) · H₂SO₄', 'Trong acid, phản ứng thuận nghịch nên còn một phần ester. Trong kiềm dư, phản ứng gần như một chiều tạo muối và ethanol đều tan trong nước.'],
  '12-02': ['Phân biệt phản ứng xà phòng hóa và tách sản phẩm.', 'Dung dịch muối đậm đặc có vai trò gì?', 'Giảm độ tan của xà phòng', 'Thủy phân chất béo', 'Chất béo phản ứng với kiềm tạo glycerol và muối acid béo. Thêm muối làm xà phòng tách ra.'],
  '12-03': ['Theo dõi Cu(OH)₂ ở nhiệt độ thường.', 'Màu xanh đậm chứng minh trực tiếp tính chất nào?', 'Tạo phức nhờ các nhóm OH kề nhau', 'Khử Cu²⁺ thành Cu⁺', 'Glucose hòa tan Cu(OH)₂ thành phức xanh lam đậm ở nhiệt độ thường, chưa tạo Cu₂O.', [
    complex('Glucose'), solid('Nước','#83cafa','Cu(OH)₂ còn lại')
  ]],
  '12-04': ['Đối chiếu ba phép thử tính khử của glucose.', 'Khi đun với Cu(II) trong kiềm, glucose tạo gì?', 'Cu₂O đỏ gạch', 'CuO đen', 'Dạng mạch hở có nhóm CHO bị oxi hóa. Glucose khử phức bạc, Cu(II) trong kiềm nóng và làm mất màu nước bromine.', [
    silver('Tollens'), solid('Cu(II), kiềm nóng',red,'Tủa đỏ gạch'), liquid('Nước bromine',clear,'Mất màu',amber)
  ]],
  '12-05': ['So sánh hai đường ở nhiệt độ thường.', 'Chỉ dựa vào màu phức có phân biệt được hai đường?', 'Không', 'Có', 'Cả hai đường có nhiều nhóm OH kề nhau. Saccharose chưa thủy phân không có tính khử như glucose.', [
    complex('Saccharose'), complex('Glucose')
  ]],
  '12-06': ['Theo dõi phép thử iodine qua quá trình thủy phân.', 'Khi thủy phân hoàn toàn, màu xanh tím còn không?', 'Không', 'Có', 'Mạch tinh bột bị cắt ngắn, mất cấu trúc xoắn tạo màu với iodine. Glucose tạo thành có tính khử.', [
    liquid('Trước thủy phân','#39327c','Xanh tím',amber), control('Sau thủy phân','Còn màu iodine',amber), solid('Sản phẩm với Cu(II) nóng',red,'Cu₂O đỏ gạch')
  ]],
  '12-07': ['Tìm mẫu có tinh bột bằng iodine.', 'Mẫu nào chuyển xanh tím?', 'Hồ tinh bột', 'Dung dịch glucose', 'Iodine tạo phức màu trong cấu trúc xoắn của amylose. Glucose không có cấu trúc này.', [
    liquid('Hồ tinh bột','#373078','Xanh tím',amber), control('Glucose','Màu vàng nâu',amber)
  ]],
  '12-08': ['Tìm sản phẩm khử sau thủy phân cellulose.', 'Thủy phân hoàn toàn thu được đường nào?', 'Glucose', 'Fructose', 'Cellulose gồm các đơn vị β-glucose. Sau thủy phân và xử lí mẫu thích hợp, glucose khử Cu(II) trong kiềm nóng.', [
    control('Trước thủy phân','Không tạo tủa đỏ',blue), solid('Sau thủy phân',red,'Tủa đỏ gạch')
  ]],
  '12-09': ['So độ tan của cellulose trong hai dung môi.', 'Môi trường nào hòa tan được sợi cellulose?', 'Nước Schweizer', 'Nước cất', 'Phức đồng trong nước Schweizer tương tác với các nhóm OH của cellulose, làm sợi tan dần.', [
    [ 'Nước Schweizer',white,'#254ab4','dissolve','Sợi tan, dung dịch xanh'], solid('Nước cất',white,'Sợi không tan')
  ]],
  '12-10': ['Khảo sát methylamine qua chỉ thị và ion kim loại.', 'Methylamine làm quỳ tím chuyển màu gì?', 'Xanh', 'Đỏ', 'CH₃NH₂ + H₂O ⇌ CH₃NH₃⁺ + OH⁻. Fe³⁺ tạo hydroxide; Cu²⁺ tạo phức khi amine dư.', [
    liquid('Quỳ tím',blue,'Hóa xanh',violet), solid('Fe³⁺',red,'Tủa nâu đỏ'), complex('Cu²⁺, amine dư')
  ]],
  '12-11': ['So sánh phản ứng của aniline và phenol.', 'Tủa trắng có phân biệt riêng hai chất này không?', 'Không', 'Có', 'Cả –NH₂ và –OH đều hoạt hóa vòng thơm. Hai sản phẩm thế bromine đều ít tan.', [
    solid('Aniline',white,'Tủa trắng'), solid('Phenol',white,'Tủa trắng')
  ]],
  '12-12': ['Tìm điều kiện để phản ứng biuret cho màu tím.', 'Cần tối thiểu bao nhiêu liên kết peptide?', 'Hai', 'Một', 'Trong môi trường kiềm, Cu²⁺ tạo phức tím với peptide có ít nhất hai liên kết peptide thích hợp.', [
    liquid('Lòng trắng trứng',violet,'Màu tím',blue), control('Dipeptide','Không cho màu tím',blue)
  ]],
  '12-13': ['Phân biệt đông tụ và phản ứng màu của lòng trắng trứng.', 'Khi đun nóng, hiện tượng chính là gì?', 'Đông tụ', 'Tạo gương bạc', 'Nhiệt làm protein biến tính và kết tụ. Phản ứng màu vàng với nitric acid liên quan đến các gốc amino acid thơm.', [
    solid('Tác động nhiệt',white,'Đông tụ trắng'), solid('Phản ứng màu','#f3cb40','Xuất hiện màu vàng')
  ]],
  '12-21': ['So sánh màu của hai oxide.', 'Magnesium cháy trong oxygen tạo chất gì?', 'MgO', 'MgCl₂', '2Mg + O₂ → 2MgO. Khi đồng bị oxi hóa thành CuO, bề mặt chuyển đen.', [
    ['Mg và oxygen','#85929f',white,'solid','MgO trắng'], ['Cu và oxygen',red,'#202328','solid','CuO đen']
  ]],
  '12-22': ['So phản ứng của các kim loại với H₂SO₄ loãng.', 'Mẫu nào không giải phóng H₂?', 'Cu', 'Zn', 'Zn + 2H⁺ → Zn²⁺ + H₂. Cu đứng sau hydrogen trong dãy hoạt động, không đẩy H₂ khỏi sulfuric acid loãng.', [
    gas('Zn','Có bọt H₂'), gas('Mg','Có bọt H₂'), control('Cu','Không có khí')
  ]],
  '12-23': ['Quan sát đinh sắt trong dung dịch CuSO₄.', 'Chất màu đỏ trên đinh sắt là gì?', 'Cu', 'Fe₂O₃', 'Fe + Cu²⁺ → Fe²⁺ + Cu. Sắt nhường electron, ion đồng nhận electron và tạo đồng kim loại.', [
    ['Đinh sắt và CuSO₄',blue,red,'silver','Đồng bám lên sắt'], control('Cu và FeSO₄','Không có lớp kim loại mới','#acdcbb')
  ]],
  '12-24': ['Theo dõi quá trình gỉ của đinh sắt trong nước.', 'Ở vùng anode, sắt nhường hay nhận electron?', 'Nhường electron', 'Nhận electron', 'Fe → Fe²⁺ + 2e⁻. Tại vùng cathode, oxygen hòa tan nhận electron. Sản phẩm tiếp tục biến đổi thành gỉ.', [
    control('Ban đầu','Đinh chưa gỉ'), solid('Đinh trong nước',red,'Xuất hiện gỉ')
  ]],
  '12-25': ['So sánh sắt có và không có kim loại bảo vệ.', 'Khi nối Zn với Fe trong môi trường điện li, kim loại nào bị tiêu hao trước?', 'Zn', 'Fe', 'Zn hoạt động hơn, đóng vai trò anode hi sinh. Fe là cathode và được bảo vệ khi Zn còn hoạt động.', [
    solid('(1) Đinh sắt',red,'Xuất hiện gỉ'), control('(2) Đinh quấn Zn','Bề mặt Fe ít đổi')
  ]],
  '12-26': ['So sánh định tính mức hoạt động của ba kim loại nhóm IA.', 'Thứ tự tăng dần là gì?', 'Li < Na < K', 'K < Na < Li', 'Từ Li đến K, electron ngoài cùng dễ bị tách hơn. Các khung minh họa mức phản ứng với nước, không biểu diễn tốc độ thực.', [
    gas('Li','Mức 1 · chậm hơn'), gas('Na','Mức 2 · nhanh hơn'), gas('K','Mức 3 · mạnh nhất')
  ]],
  '12-27': ['Ghép màu ngọn lửa với ion kim loại.', 'Màu vàng đặc trưng cho ion nào?', 'Na⁺', 'K⁺', 'Các nguyên tử bị kích thích phát ra ánh sáng đặc trưng khi trở về mức năng lượng thấp hơn.', [
    flame('Li⁺','#dc254a','Đỏ tía'), flame('Na⁺','#ffc61e','Vàng'), flame('K⁺','#bd8bf0','Tím nhạt')
  ]],
  '12-28': ['So lượng tủa ở cùng nồng độ ion ban đầu.', 'Muối nào ít tan hơn?', 'BaSO₄', 'CaSO₄', 'BaSO₄ có độ tan thấp hơn. Ở nồng độ thích hợp, BaSO₄ kết tủa trong khi CaSO₄ chưa đạt bão hòa.', [
    solid('(1) CaCl₂',white,'Tủa trắng xuất hiện sau'), solid('(2) BaCl₂',white,'Tủa trắng xuất hiện trước')
  ]],
  '12-29': ['Phân biệt carbonate và sulfate qua các kết tủa.', 'Mẫu nào sủi khí với acid loãng?', 'CaCO₃', 'BaSO₄', 'CaCO₃ + 2H⁺ → Ca²⁺ + CO₂ + H₂O. BaSO₄ rất ít tan trong acid loãng.', [
    gas('CaCO₃ và acid','Tủa tan, có CO₂'), solid('BaSO₄ và acid',white,'Tủa trắng còn lại')
  ]],
  '12-30': ['Tìm điểm cuối khi chuẩn độ Fe²⁺ trong môi trường acid.', 'Một mol MnO₄⁻ phản ứng với bao nhiêu mol Fe²⁺?', '5 mol', '1 mol', 'MnO₄⁻ + 5Fe²⁺ + 8H⁺ → Mn²⁺ + 5Fe³⁺ + 4H₂O. Giọt thuốc tím dư đầu tiên tạo màu hồng nhạt bền.', titration('#e5f5ce')],
  '12-31': ['Nhận biết hai ion qua màu hydroxide.', 'Kết tủa nâu đỏ ứng với ion nào?', 'Fe³⁺', 'Cu²⁺', 'Fe³⁺ + 3OH⁻ → Fe(OH)₃↓. Cu²⁺ + 2OH⁻ → Cu(OH)₂↓.', [
    solid('(1) FeCl₃',red,'Fe(OH)₃ nâu đỏ','#fdde94'), solid('(2) CuSO₄','#63baff','Cu(OH)₂ xanh lam','#9bdbff')
  ]],
  '12-32': ['So sánh sự tạo phức khi đổi phối tử.', 'NH₃ dư tạo hiện tượng gì với Cu(OH)₂?', 'Tan, tạo màu xanh đậm', 'Tạo kết tủa đỏ', 'NH₃ dư tạo phức ammine của Cu(II). Với nồng độ chloride cao, cân bằng tạo phức chloride làm thay đổi màu dung dịch.', [
    complex('(1) NH₃ dư'), liquid('(2) Cl⁻ nồng độ cao','#8ca849','Dung dịch ngả xanh lục',blue)
  ]]
}
