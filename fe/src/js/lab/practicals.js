// Mép trên của mỗi lớp là mốc quan sát. Thể tích và thời gian chỉ mang tính minh họa.
const clamp = value => Math.min(1, Math.max(0, value))
const phase = (p,a,b) => clamp((p-a)/(b-a))
const line = (d,color='#7293af',width=2) => `<path d="${d}" stroke="${color}" stroke-width="${width}"/>`
const box = (x,y,w,h,fill,r=5) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}"/>`
const label = (x,y,str,anchor='middle',size=16,color='currentColor') =>
  `<text x="${x}" y="${y}" text-anchor="${anchor}" fill="${color}" font-size="${size}" font-weight="800">${str}</text>`
const dot = (x,y,r,fill) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`
const diagram = (body,caption) => `<svg class="cl-apparatus" viewBox="0 0 500 305" stroke-linecap="round" stroke-linejoin="round" fill="none" role="img" aria-label="${caption}">${body}</svg>`
const drop = (x,y,c) => `<path d="M${x} ${y}q-10 15 0 15q10 0 0-15" fill="${c}"/>`
const repeats = (n,fn) => Array.from({length:n},(_,i)=>fn(i)).join('')
const blue = '#86d7fa', water = '#bce8fb', esterColor = '#ffdb72', edge = '#7190ad'
export const practicals = { '12-01':ester, '12-02':soap, '11-13':distillation, '11-14':extraction }

export function esterLayers(p) {
  const added = phase(p,0.08,0.28)
  const converted = phase(p,0.60,0.95)
  return { height: 38+76*added, acid:38-22*converted, base:38*(1-converted) }
}

export function ester(p) {
  const { height,acid,base } = esterLayers(p)
  const heating = p >= 0.6
  const added = p >= 0.28
  const top = 234-height
  const tube = (x,thickness,number) => {
    const body = `M${x-29} 61V207a29 29 0 0 0 58 0V61`
    const min = top + thickness
    return `<path d="${body}" fill="#e3f2ff55" stroke="${edge}" stroke-width="3"/>
      ${line(`M${x-34} 61h68`,edge,5)}
      <path d="M${x-26} ${top}V207a26 26 0 0 0 52 0V${top}Z" fill="${added || p>0.08 ? water : esterColor}"/>
      ${height === 38 ? '' : thickness>0 ? box(x-26,top,52,thickness,esterColor,0) +
        line(`M${x-26} ${min}q26 3 52 0`,'#a77a23',2) : ''}
      ${line(`M${x-26} ${top}q26 4 52 0`,'#7190ad')}
      ${line(`M${x-19} 70V205`,'#ffffffb0',5)}
      ${box(x-17,75,34,30,'#314866',10)}${label(x,96,`(${number})`,'middle',16,'white')}
      ${p>0.03 && p<0.28 ? drop(x,61+(p*310)%45,blue) : ''}`
  }
  const leader = (left,y,endY,caption) => {
    const x = left ? 176 : 324
    const dx = left ? -1 : 1
    return line(`M${x} ${y}h${dx*34}L${x+dx*52} ${endY}H${x+dx*67}`,'currentColor',1.5) +
      dot(x,y,3,'#324961') + label(left?102:398,endY+5,caption,left?'end':'start',16)
  }
  const bath = heating ? `
    ${box(122,108,256,147,'#6ecbf532',14)}
    ${line('M113 90h9v151q0 15 16 15h224q16 0 16-15V90h9',edge,3)}
    ${line('M123 109q12-5 24 0t24 0t24 0t24 0t24 0t24 0t24 0t24 0t24 0t24 0t14 0','#3ea8d8')}
    ${box(110,259,280,33,'#42516e',10)}${box(121,259,258,5,'#ff9662')}
    ${label(246,282,'Bể nước 60–70 °C','middle',16,'#fff')}
    ${dot(367,276,6,'#ffae66')}
    ${line('M250 72V210',edge,12)}${line('M250 72V210','#fff',8)}
    ${line('M250 111V210','#e35956',4)}${dot(250,209,7,'#e35956')}
    ${repeats(8,i=>line(`M255 ${88+i*13}h6`,edge))}` :
    box(118,245,264,14,'#8298b3') + box(136,256,228,7,'#577996')
  return diagram(`
    ${added ? label(184,23,'H₂SO₄ 20%')+label(316,23,'NaOH 30%') : label(250,23,'Ethyl acetate')}
    ${label(184,44,added?'2 mL':'1 mL','middle',15)}
    ${label(316,44,added?'2 mL':'1 mL','middle',15)}
    ${bath}${tube(184,acid,1)}${tube(316,base,2)}
    ${leader(true,top+acid/2,135,heating?'Ester còn':'Ester')}
    ${base>0 ? leader(false,top+base/2,135,'Ester') : ''}
    ${added ? leader(true,196,199,'Pha nước')+leader(false,196,199,base>0?'Pha nước':'Một pha') : ''}
    ${!heating ? label(250,286,added?'Hai lớp trong mỗi ống':'Hai mẫu ester như nhau') : ''}`,
  'Hai ống nghiệm so sánh thủy phân ethyl acetate trong acid và trong kiềm')
}

export function extraction(p) {
  const drained = phase(p,0.69,1)
  const y = 103+75*drained
  const mixed = p>=0.21 && p<0.56
  const open = p>0.69 && p<1
  return diagram(`
    ${line('M55 283H225M92 281V28M93 115H225',edge,7)}
    ${line('M218 187V226',edge,8)}${line('M218 187V226','#e9faff',4)}
    <path d="M200 25v18Q98 90 218 190Q338 90 236 43V25Z" stroke="${edge}" stroke-width="3" fill="#c7eaff44"/>
    <path d="M${163+drained*4} ${72+drained*37}Q${151+drained*38} ${120+drained*42} 218 186Q${285-drained*38} ${120+drained*42} ${273-drained*4} ${72+drained*37}Z" fill="${p<0.21?'#f2faff':'#ee933b'}"/>
    ${mixed ? repeats(45,i => dot(190+i*17%60,79+i*7%65,3,'#ffe5a9')) :
      `<path d="M${218-54*(1-drained)} ${y}L218 186L${218+54*(1-drained)} ${y}Z" fill="${p<0.21?'#ee8735':'#ffe6bc'}"/>`}
    ${box(196,19,44,11,'#65809e')}
    ${box(201,194,34,9,'#486b8e')}${line(open?'M218 188v24':'M196 198h44','#d5614e',6)}
    ${open?drop(218,226+p*180%30,blue):''}
    ${line('M175 236v47h86v-47',edge,3)}${box(178,280-36*drained,80,36*drained,'#ffe6bc')}
    ${label(320,40,'Phễu chiết','start')}
    ${line(`M245 ${88+drained*37}h67`)}${label(320,93+drained*37,mixed?'Đang phân tán':'Hexane','start')}
    ${!mixed && drained<0.95?line(`M224 ${y+8}H312`)+label(320,y+13,'Pha nước','start'):''}
    ${line('M245 198h67')}${label(320,203,open?'Mở khóa':'Khóa đóng','start')}
    ${label(320,270,'Bình hứng','start')}`, 'Phễu chiết có khóa, giá đỡ và bình hứng')
}

export function distillation(p) {
  const q = phase(p,0.5,1)
  return diagram(`
    ${line('M87 32V125M115 32V76L400 197V228',edge,5)}
    ${line('M115 125V88L390 205V228',edge,4)}
    <path d="M87 122a54 54 0 1 0 28 0" fill="#cbecfd44" stroke="${edge}" stroke-width="3"/>
    <path d="M53 184q48 18 96 0a49 49 0 0 1-96 0" fill="${blue}" transform="translate(0 ${q*38}) scale(1 ${1-q*0.18})"/>
    ${box(42,235,118,26,'#526886')}${box(51,235,100,5,p>0.2?'#ff8152':edge)}
    ${line('M101 12V80','#859cb1',9)}${line('M101 34V80','#dd5252',4)}${dot(101,82,5,'#cf4747')}
    ${label(127,27,'Nhiệt kế','start')}
    ${line('M181 110L349 182','#5badcc',43)}${line('M181 110L349 182','#b9ebfc',38)}
    ${line('M188 112V63M337 179V224','#62b7d5',10)}
    ${line('M179 74l9-11 9 11M328 211l9-11 9 11','#307daa',3)}
    ${line('M165 103L366 189','#e8f7ff',11)}
    ${p>0.27?repeats(7,i=>{const d=(i*31+p*350)%190;return dot(169+d,105+d*0.43,3,'#4e96d9')}):''}
    ${label(188,53,'Nước ra')}${label(345,245,'Nước vào')}
    ${label(350,105,'Ống sinh hàn')}${line('M330 112l-24 25')}
    ${line('M382 225v17l-24 35h74l-24-35v-17',edge,3)}
    ${q>0?`<path d="M365 274h60l-${q*14}-${q*21}h-${60-q*28}Z" fill="${blue}"/>`:''}
    ${q>0&&p<1?drop(395,231+(p*260)%24,'#639cc4'):''}
    ${label(101,287,'Bình cầu')}${label(395,299,'Bình hứng')}`, 'Bộ chưng cất với nhiệt kế, bình cầu và sinh hàn có nước làm mát')
}

export function soap(p) {
  const q = phase(p,0.45,0.6)
  const separated = phase(p,0.68,1)
  const stir = p>0.1 && p<0.45 ? Math.sin(p*52)*18 : 0
  return diagram(`
    ${label(121,29,'Bát sứ')}${label(380,29,'Cốc NaCl bão hòa')}
    ${line('M55 247L69 172H175L189 247','#61798d',6)}
    ${box(96,213,50,34,edge)}
    ${p>=0.15 && p<0.45?'<path d="M120 213q-23-3 0-37q23 34 0 37" fill="#fe9638"/>':''}
    <path d="M34 108q87 133 174 0Z" stroke="${edge}" stroke-width="3" fill="white"/>
    <path d="M47 119q74 97 148 0Z" opacity="${1-q}" fill="${p<0.15?'#f5c25e':'#f3e5b9'}"/>
    ${line(`M${122+stir} 148L${181+stir} 55`,edge,7)}
    ${line('M307 91v149h145V91',edge,4)}
    ${box(311,163-36*q,137,74+36*q,water)}
    ${box(311,127,137,29*separated,'#fff9e0')}
    ${q>0?line('M214 142h79l-13-12m13 12-13 12','#e9a749',5):''}
    ${label(121,275,'Chất béo + NaOH')}${label(380,275,separated?'Xà phòng nổi lên':'Nước muối')}`,
  'Bát sứ trên kiềng và cốc tách xà phòng')
}
