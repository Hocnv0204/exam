// Thứ tự trong từng lớp là mã cố định của docs/thi-nghiem-hoa-11-12.md.
const rows = {
  11: [
    [1,10,'Cân bằng 2NO₂ ⇌ N₂O₄'], [1,11,'Nhiệt độ và thủy phân acetate'], [1,12,'Nồng độ và thủy phân acetate'],
    [2,16,'Thử tính dẫn điện'], [2,23,'Chỉ thị màu tự nhiên'], [2,25,'Chuẩn độ HCl – NaOH'],
    [5,36,'Nhận biết ion ammonium'], [7,44,'Sulfur và sắt'], [7,45,'Sulfur và oxygen'],
    [8,51,'Đồng và sulfuric acid đặc'], [8,51,'Tính háo nước của sulfuric acid'], [8,53,'Nhận biết sulfate'],
    [11,64,'Chưng cất ethanol – nước'], [11,66,'Chiết β-carotene'], [11,68,'Tinh chế đường'],
    [15,86,'Bromine hóa hexane'], [15,88,'Oxi hóa hexane'], [16,99,'Tính chất ethylene'], [16,99,'Tính chất acetylene'],
    [17,105,'Nitro hóa benzene'], [17,106,'Cộng chlorine vào benzene'], [17,107,'Oxi hóa toluene và benzene'],
    [19,114,'Thủy phân bromoethane'], [20,124,'Phản ứng cháy của alcohol'], [20,125,'Alcohol đa chức và Cu(OH)₂'],
    [21,131,'Phenol và kiềm'], [21,131,'Phenol và nước bromine'], [23,140,'Aldehyde và thuốc thử Tollens'],
    [23,141,'Aldehyde và Cu(II)'], [23,142,'Phản ứng iodoform'], [24,149,'Tính acid của acetic acid'], [24,150,'Ester hóa']
  ],
  12: [
    [1,8,'Thủy phân ester'], [2,16,'Xà phòng hóa'], [4,22,'Glucose và Cu(OH)₂'], [4,22,'Tính chất aldehyde của glucose'],
    [5,26,'Saccharose và Cu(OH)₂'], [6,29,'Thủy phân tinh bột'], [6,29,'Hồ tinh bột và iodine'],
    [6,30,'Thủy phân cellulose'], [6,31,'Cellulose và nước Schweizer'], [8,38,'Tính chất methylamine'],
    [8,39,'Aniline và nước bromine'], [9,45,'Phản ứng màu biuret'], [10,47,'Đông tụ và phản ứng màu protein'],
    [15,67,'Kẽm trong dung dịch CuSO₄'], [15,72,'Chiều phản ứng oxi hóa – khử'], [15,75,'Pin trái cây'],
    [16,78,'Điện phân NaCl nóng chảy'], [16,80,'Điện phân CuSO₄'], [16,80,'Điện phân dung dịch NaCl'], [16,81,'Thử tính tẩy màu'],
    [19,91,'Kim loại và phi kim'], [19,92,'Kim loại và acid loãng'], [19,93,'Kim loại và dung dịch muối'],
    [22,103,'Ăn mòn điện hóa'], [22,104,'Bảo vệ sắt'], [24,111,'So sánh Li, Na, K'], [24,112,'Màu ngọn lửa'],
    [25,120,'Độ tan của muối sulfate'], [25,122,'Phân biệt ion nhóm IIA và anion'], [27,132,'Chuẩn độ Fe²⁺'],
    [27,133,'Nhận biết Cu²⁺ và Fe³⁺'], [29,139,'Phức chất của Cu²⁺'],
    [15,'Cánh Diều · tr. 79','Pin một cốc'], [15,'Chân trời sáng tạo · tr. 65','Pin Daniell Zn – Cu'],
    [15,'Mở rộng','Vai trò của cầu muối'], [15,'Mở rộng','Chọn cặp bán pin'],
    [16,'Chân trời sáng tạo · tr. 74','Mạ đồng lên sắt'], [16,'Mở rộng','Anode trơ và anode đồng'],
    [16,'Mở rộng','Định luật Faraday'], [16,'Mở rộng','Điện phân nước']
  ]
}

export const catalog = Object.entries(rows).flatMap(([grade, items]) =>
  items.map(([lesson, page, title], index) => ({
    grade, lesson, title, id: `${grade}-${String(index + 1).padStart(2, '0')}`,
    source: typeof page === 'number' ? `Kết nối tri thức · tr. ${page}` : page,
    electro: grade === '12' && [15,16].includes(lesson)
  }))
)
