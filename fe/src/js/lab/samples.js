// Màu minh họa, không phải bảng màu định lượng.
export const clear = '#e0f4ff', blue = '#408de4', white = '#ffffff', pink = '#f590bc'
export const violet = '#8a46b5', amber = '#d68637', red = '#bc512e', green = '#70be88'
export const liquid = (label,end,result,start = clear) => [label,start,end,'liquid',result]
export const solid = (label,end,result,start = clear) => [label,start,end,'precip',result]
export const control = (label,result = 'Không đổi màu',color = clear) => liquid(label,color,result,color)
export const gas = (label,result,color = clear) => [label,color,color,'bubbles',result]
export const flame = (label,end,result) => [label,'#a6c4db',end,'flame',result]
export const complex = label => [label,'#8ccbee','#1954bd','dissolve','Kết tủa tan, tạo dung dịch xanh lam đậm']
export const silver = label => [label,clear,'#9caab8','silver','Bạc bám thành ống']
export const titration = start => [
  ['Điểm cuối',start,'#ffcade','titrate','Hồng nhạt bền'],
  ['Quá điểm cuối',start,'#eb4895','titrate','Hồng đậm hơn, dư thuốc thử']
]
