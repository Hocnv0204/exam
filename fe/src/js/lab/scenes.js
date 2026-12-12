import { cellVoltage, copperMass, maxCharge } from './electro.js'

const num = (n, digits = 2) => n.toFixed(digits).replace('.', ',')
const svg = (body, width = 360, height = 235) =>
  `<svg viewBox="0 0 ${width} ${height}" aria-hidden="true" fill="none" stroke-linejoin="round" stroke-linecap="round">${body}</svg>`
const text = (x, y, label, color = 'currentColor') =>
  `<text x="${x}" y="${y}" text-anchor="middle" fill="${color}" font-weight="800" font-size="14">${label}</text>`
const rect = (x,y,w,h,color,r = 4) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${color}"/>`
const path = (d, color = 'currentColor', size = 3) => `<path d="${d}" stroke="${color}" stroke-width="${size}"/>`
const dot = (x,y,r,color) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${color}"/>`
const many = (n, fn) => Array.from({ length: n }, (_, i) => fn(i)).join('')
const mix = (a,b,p) => `color-mix(in srgb, ${a} ${100*(1-p)}%, ${b})`
const glass = (x,w,color) =>
  rect(x,83,w,119,'#badeff40',12) + rect(x+3,125,w-6,74,color,8) +
  path(`M${x-4} 83h4v106q0 13 13 13h${w-26}q13 0 13-13V83h4`,'#7297b9') +
  path(`M${x+10} 94v92`,'#ffffffaa',4) +
  many(5,i => path(`M${x+w-15} ${102+17*i}h12`,'#6082a2',2))
const bubbles = (x,t) => many(7,i => dot(x+Math.sin(i*7)*12,181-(t*40+i*11)%66,2+i%3,'#ffffffda'))
const metal = { Zn:'#859aaf', Fe:'#536479', Cu:'#c97347' }

export function pin(s) {
  const [a,b] = s.pair.split(' – ')
  const fruit = s.id === '12-16'
  const simple = fruit || s.id === '12-33'
  const flow = s.bridge && s.connected && s.running
  const p = s.active / s.duration
  const v = simple ? (a === 'Zn' ? 0.84 : 0.46) - s.medium*0.06 : cellVoltage(s.pair)
  const volt = `${s.reverse ? '−' : ''}${num(v)} V`
  const ion = { Zn:'#c8e6f9', Cu:'#55b9ef', Fe:'#a1d9b3' }
  const wire = path('M80 104V28H140','#657792',4) + path('M220 28H280V104','#d65a65',4)
  const base = fruit
    ? `<ellipse cx="180" cy="148" rx="145" ry="57" fill="${['#f8d45b','#ff9832','#f6e596'][s.medium]}" stroke="#bf8327" stroke-width="3"/>` +
      text(180,171,['Chanh','Cam','Chuối'][s.medium],'#593a12')
    : simple ? glass(30,300,'#a2d9ed') + text(180,164,['Nước muối','Nước chanh'][s.medium],'#183451')
    : glass(15,148,ion[a])+glass(197,148,mix(ion[b],'#edf7ff',p*0.7))
  const bridge = !simple && s.bridge ? path('M130 152V95Q130 78 147 78H213Q230 78 230 95V152','#728ead',22) +
    path('M130 152V95Q130 78 147 78H213Q230 78 230 95V152','#ddf5ee',16) +
    text(180,60,'Cầu muối') + text(180,83,'← −     + →','#214844') +
    (flow && !s.reduced ? many(3,i => {
      const d = (s.active*29 + i*30)%90
      return dot(180-Math.min(50,d),78+Math.max(0,d-50),3,'#aa3980') +
        dot(180+Math.min(50,d),78+Math.max(0,d-50),3,'#087555')
    }) : '') : ''
  return svg(base + bridge + wire + rect(134,9,92,37,'#213453',10) +
    text(180,33,s.bridge ? (simple ? volt : 'E° '+volt) : '—','#9affa8') +
    rect(67+6*p,72,26-12*p,109,metal[a]) +
    rect(267,72,26,109,metal[b]) +
    (!simple ? rect(267-6*p,126,26+12*p,56,metal[b]) : '') +
    text(45,62,`− ${a}`)+text(315,62,`${b} +`) +
    (flow ? (s.reduced ? '' : many(4,i => {
      const x = 82+(s.active*50+i*49)%196
      return x < 132 || x > 228 ? dot(x,28,4,'#dd518b') : ''
    }))+text(105,20,'e⁻ →') : '') +
    text(87,225,simple ? 'Anode' : `${a} → ${a}²⁺ + 2e⁻`) +
    text(273,225,simple ? 'Cathode' : `${b}²⁺ + 2e⁻ → ${b}`)) +
    `<p>${!s.bridge ? 'Thiếu cầu muối · I ≈ 0' : !s.connected ? 'Mạch hở · I = 0' : s.started ? `Electron: ${a} → ${b} qua tải` : 'Mạch sẵn sàng'} · ${simple ? 'Điện áp minh họa' : 'E° tham chiếu ở 25 °C'}</p>`
}

export function bath(s, copper) {
  const coat = s.id === '12-37'
  const p = coat ? s.q / 2000 : s.q / maxCharge
  const moving = s.running && s.connected && !s.reduced
  const scale = copper ? 0 : p
  return svg(glass(29,302,mix('#40b5fa','#e1f4ff',scale)) +
    path('M90 96V26H140','#d65a65',4) + path('M220 26H270V96','#657792',4) +
    rect(133,7,94,38,'#213453',9)+text(180,31,`${s.connected ? s.current : 0} A`,'#98ffd7') +
    text(90,61,`+ ${copper ? 'Cu' : 'Graphite'}`)+text(270,61,`${coat ? 'Fe' : 'Cu'} −`) +
    rect(75+7*p*Number(copper),72,30-14*p*Number(copper),110,copper ? metal.Cu : '#39445e') +
    rect(258,72,24,110,coat ? metal.Fe : metal.Cu) +
    (p ? rect(257-11*p,126,26+22*p,57,metal.Cu) : '') +
    (moving && !copper ? bubbles(111,s.time/8) : '') +
    (moving ? many(4,i => dot(132+(s.q*1.8+i*28)%112,156+i%2*18,4,'#195999')) : '') +
    text(180,143,'Cu²⁺ →','#153e67') + text(90,225,copper ? 'Cu tan' : 'O₂ ↑') + text(270,225,'Cu bám')) +
    `<p>${copper ? 'Anode đồng · màu ổn định' : p === 1 ? 'Đã hết Cu²⁺' : 'Anode trơ · Cu²⁺ giảm'}<br>
      <b>Cu bám: ${num(copperMass(s.q)*1000, 2)} mg</b>${copper ? ` · Cu tan: ${num(copperMass(s.q)*1000)} mg` : ''}</p>`
}

export function gases(s) {
  const water = s.id === '12-40'
  const salt = s.id === '12-17'
  const p = s.active / s.duration
  const tube = (x,h) => path(`M${x-22} 181V87a22 22 0 0 1 44 0V181`,'#6082a2') + rect(x-20,84,40,h,'#fff')
  return svg(glass(28,304,salt ? '#f5bf81' : '#89cced') +
    path('M90 181V205H10V24H350V205H270V181','#727c98',3) +
    rect(119,6,122,36,'#213453',8)+text(180,30,'+    Nguồn    −','#fff') +
    (water ? tube(90,41+26*p)+tube(270,41+52*p) : '') +
    rect(83,166,14,34,'#3c4763')+rect(263,166,14,34,'#3c4763') +
    (s.running && s.connected && !s.reduced ? bubbles(90,s.active)+(salt ? '' : bubbles(270,s.active)) : '') +
    (salt ? dot(270,165,14*p,'#dadfe8') : '') +
    text(90,56,water ? 'O₂' : 'Cl₂')+text(270,56,salt ? 'Na' : 'H₂') +
    text(180,146,water ? 'H₂O' : '← Cl⁻   Na⁺ →','#203659') +
    text(90,227,'Anode (+)')+text(270,227,'Cathode (−)')) +
    `<p>${water ? `Thể tích tương đối · O₂: ${num(p)} · H₂: ${num(2*p)}` : salt ? 'NaCl nóng chảy · không có nước' : 'Dung dịch NaCl đậm đặc · sản phẩm ban đầu'}</p>`
}

function titration(id,p,t,start) {
  const volume = p*12
  const iron = id === '12-30'
  const titrant = iron ? '#793e93' : '#bde5fd'
  const liquid = volume <= 10 ? start : volume <= 10.05 ? '#ffcade' : mix('#ffcade','#eb4895',(volume-10.05)/1.95)
  const y = 20+volume*7
  return svg(
    path('M33 242h263M55 242V15M55 12h110','#8493ab',7) +
    rect(139,8,22,122,'#91aec3') + rect(142,11,16,116,'#f4f9fe') + rect(142,y,16,127-y,titrant,0) +
    many(25,i=>path(`M142 ${20+i*3.5}h${i%4===0?9:4}`,'#415574',1)) +
    many(7,i=>text(118,25+i*14,2*i)) +
    path('M150 130v21M135 139h30','#6881a0',5)+dot(151,139,6,'#ed9061') +
    (p>0 && p<1 && Math.abs(volume-10.05)>0.001 ? dot(150,154+(t*48)%55,3,titrant) : '') +
    path('M134 165h6v22l-32 45h84l-32-45v-22h6','#7e9eb6',3) +
    `<path d="M114 229H186L${174-volume*0.85} ${211-volume}H${126+volume*0.85}Z" fill="${liquid}"/>`+
    path(`M167 ${y}h28`,'currentColor',1.5)+text(246,y+5,`${num(volume)} mL`) +
    text(248,129,iron?'KMnO₄':'NaOH')+text(260,213,iron?'Fe²⁺, H⁺':'HCl + chỉ thị') +
    text(150,263,'Bình tam giác'),330,275)
}

const fraction = (value,from,to) => Math.max(0,Math.min(1,(value-from)/(to-from)))

function testTube(id,effect,start,end,p,t,label='') {
  const copper = ['12-03','12-05','12-12','11-25'].includes(id) || (id==='12-32' && effect==='dissolve')
  const reaction = fraction(p, copper || id==='12-32' ? 0.5 : 0.26,0.95)
  const level = 128-12*fraction(p,0.1,0.3)-(copper?30*fraction(p,0.46,0.6):0)
  const dropper = p < 0.43 || (copper && p<0.64)
  const initial = ['11-25','12-32'].includes(id) ? '#adddf9' : copper || id === '12-07' ? '#e4f4ff' : start
  let liquid = effect === 'precip' || effect === 'silver' ? initial : mix(initial,end,reaction)
  if (id==='12-11' || (id==='11-27' && effect==='precip')) liquid = mix('#d88727','#e4f4ff',reaction)
  if (id==='12-28') liquid = mix(initial,'#b7dffe',reaction)
  if (id==='12-07' && label==='Hồ tinh bột') liquid = mix(initial,end,fraction(p,0.26,0.61))
  const dropColor = id === '12-07' ? '#bb7124' : copper && p<0.43 ? '#4895eb' : '#96cdee'
  let drawing = `<path d="M70 53V174a30 30 0 0 0 60 0V53" fill="#bde4f83d" stroke="#7396b2" stroke-width="3"/>
    <path d="M73 ${level}V174a27 27 0 0 0 54 0V${level}Z" fill="${liquid}"/>` +
    path(`M73 ${level}q27 5 54 0`,'#789bb5',1.6) + path('M66 53h68','#7396b2',5)
  if (dropper) drawing += `<g transform="rotate(26 100 45)">`+
    rect(93,4,14,35,'#a2bad2')+rect(96,10,8,28,dropColor)+rect(89,0,22,13,'#435874')+
    path('M100 39v7','#6b849e',4)+'</g>'+(p?dot(100,49+(t*65)%(level-49),4,dropColor):'')
  const amount = id==='12-28' ? (label.startsWith('(1)') ? fraction(p,0.72,1) : fraction(p,0.25,0.45))
    : copper ? fraction(p,0.18,0.3)*(effect === 'precip'?1:1-reaction)
    : effect === 'precip' ? fraction(p,0.23,0.6)
    : effect === 'dissolve' ? 1-reaction : 0
  if (amount>0) {
    const pigment = copper ? '#54acf2' : effect==='dissolve' ? start : end
    const settling = copper ? 0.67 : fraction(p,0.6,1)
    drawing += many(Math.ceil(70*amount),i=>dot(81+i*17%39,
      189-((i*19+t*12)%54)*(1-0.8*settling),2.6+i%3,pigment))
  }
  if (effect === 'silver') drawing += path('M76 123V174a24 24 0 0 0 48 0V123',end,0.1+reaction*8)
  if (['11-18','11-19'].includes(id)) {
    drawing += path('M38 20H96Q110 20 110 34V168','#8aa8bf',7)
    if (p>0.15 && p<1) drawing += bubbles(109,t)
  }
  if (id==='11-16' || id==='11-22' || (id==='11-17' && effect!=='flame')) {
    drawing += rect(73,level-30,54,30,'#f9f7e2',0)
  }
  if (id==='12-29' && effect==='bubbles') {
    drawing += many(Math.ceil(60*(1-reaction)),i=>dot(80+i*17%40,177+i*7%14,4,'white'))
  }
  if (id==='12-22' || (id==='11-31' && label.includes('Mg'))) {
    drawing += many(4,i=>dot(85+i*10,186-i%2*7,6-(effect==='bubbles'?reaction*4:0),label==='Cu'?metal.Cu:metal.Zn))
  }
  if (effect === 'bubbles' && p>0.3) drawing += bubbles(100,t)
  if (effect === 'layers') drawing += rect(73,level,54,id==='11-20'?35:fraction(p,0.6,1)*35,end,0)
  if (effect === 'foam') drawing += rect(73,level-55*p,54,57*p,end)
  return drawing+path('M80 63v110','#ffffff94',4)
}

function nail(id,label,p,t) {
  const protectedIron = id==='12-25' && label.startsWith('(2)')
  const rust = protectedIron || label==='Ban đầu' ? 0 : fraction(p,0.35,1)
  const level = 185-120*fraction(p,0.1,0.3)
  return path('M66 30v143a34 34 0 0 0 68 0V30M61 30h78','#7997ac',3)+
    `<path d="M69 ${level}V173a31 31 0 0 0 62 0V${level}Z" fill="#a1d6f799"/>` +
    rect(93,87,14,85,metal.Fe)+rect(84,80,32,9,metal.Fe)+
    `<path d="M93 170l7 12 7-12" fill="${metal.Fe}"/>` +
    (protectedIron?many(6,i=>path(`M87 ${94+i*12}l26 7`,'#94a3b8',6-2*p)):'')+
    many(Math.floor(rust*38),i=>dot(94+i*5%13,89+i*19%82,2+i%3,'#ba542d'))+
    many(Math.floor(rust*22),i=>dot(81+i*17%39,192-(t+i*23)%9,3,'#a44826'))
}

function temperatureTube(label,id,start,end,p,t) {
  const gas = id==='11-01'
  const cold = label.startsWith('(2)')
  const immersed = !label.startsWith('(1)') && p>=0.3
  const color = mix(start,end,fraction(p,0.33,0.92))
  const bath = !immersed ? '' : glass(18,164,cold?'#a1dfff':'#f9ccac') +
    (cold ? rect(29,126,24,18,'#f1fbff')+rect(143,126,21,22,'#f1fbff') :
      path('M44 110q-10-8 0-18t0-17M151 110q-10-8 0-18t0-17','#d97742'))
  return bath+path('M72 32V157a28 28 0 0 0 56 0V32','#7492af',3)+
    `<path d="M75 ${gas?44:109}V157a25 25 0 0 0 50 0V${gas?44:109}Z" fill="${color}"/>`+
    (gas ? rect(68,26,64,21,'#546278')+many(16,i=>dot(83+i*11%35,56+(t*14+i*13)%101,2,'#fff5')) : '')+
    path('M82 54v102','#ffffff77',4)
}

function conduction(label,end,p,t) {
  const dry = label==='NaCl rắn'
  const salt = label==='Dung dịch NaCl'
  const lit = salt && p>=0.6
  const lift = 54*(1-fraction(p,0.15,0.3))
  return glass(32,136,dry?'#f5f6fc':'#bde5fc')+
    (dry || salt ? many(12,i=>{
      const x=50+(i%4)*32+(lit?(i%2?1:-1)*Math.sin(t*3)*7:0)
      const y=141+Math.floor(i/4)*21
      return dot(x,y,9,i%2?'#1879a8':'#c0524d')+text(x,y+5,i%2?'−':'+','#fff')
    }):'')+
    path(`M58 ${167-lift}V52H142V${167-lift}`,'#687d99',6)+
    rect(41,30,31,24,'#405775')+text(56,47,'+ −','#fff')+
    dot(103,51,25,'#7587a0')+dot(103,51,21,lit?end:'#b5bbca')+
    (lit?path('M103 17V7M131 29l7-7M76 29l-7-7','#ffb52c',4):'')
}

export function sample([label,start,end,effect,result], p, t, id) {
  const color = mix(start,end,p)
  const final = p >= 0.9999
  let drawing
  if (effect === 'titrate') {
    return `<figure class="cl-titration">${titration(id,p,t,start)}<figcaption>${p*12<=10?'Chưa đến điểm cuối':p*12<=10.05?'Điểm cuối · hồng nhạt':'Dư thuốc thử'}</figcaption></figure>`
  } else if (id==='11-11') {
    drawing = glass(42,116,'#ffffff55')+
      rect(49,192-(32+(effect==='foam'?p*125:0)),102,32+(effect==='foam'?p*125:0),color)+
      (effect==='foam'?many(28,i=>dot(55+i*17%88,169-p*(i*13%105),4,color)):'')
  } else if (id==='12-24' || id==='12-25') {
    drawing = nail(id,label,p,t)
  } else if (id==='12-09') {
    const remaining = effect==='dissolve'?1-fraction(p,0.4,1):1
    drawing = glass(30,140,effect==='dissolve'?end:start)+
      many(Math.ceil(18*remaining),i=>dot(76+i*7%52,74+fraction(p,0,0.3)*78+i*13%24,9,'white'))+
      path(`M${100+Math.sin(t*4)*20} 166L143 42`,'#95b7cd',6)
  } else if (effect === 'solid' || effect === 'crystals') {
    drawing = `<ellipse cx="100" cy="158" rx="83" ry="31" fill="#ecf4fa" stroke="#829bb7" stroke-width="3"/>`+
      many(120,i=>dot(100+Math.sin(i)*i%65,157+Math.cos(i*9)*i%21,5,i/120 < p ? end : start))
  } else if (['11-01','11-02'].includes(id)) {
    drawing = temperatureTube(label,id,start,end,p,t)
  } else if (id==='11-07') {
    drawing = testTube(id,'liquid','#e4f4ff','#e4f4ff',Math.max(0.5,p),t)+
      rect(81,8,38,78,'#fffee7')+rect(85,20,30,62,mix(start,end,fraction(p,0.47,1)))+
      (start!==end && p>0.4 ? many(4,i=>dot(86+i*9,116-(i*18+t*10)%45,3,'#81a7ce')):'')
  } else if (['11-31','12-10'].includes(id) && effect==='liquid') {
    drawing = rect(35,88,130,54,start)+dot(100,115,22,mix(start,end,fraction(p,0.2,0.4)))
  } else if (id==='11-28' || (id==='11-32' && effect==='liquid') || (id==='12-04' && effect!=='liquid')) {
    drawing = (p>=0.6?glass(19,162,'#aad9ec'):'')+
      testTube(id,effect,start,end,fraction(p,0.46,1),t)
  } else if (effect === 'flower') {
    drawing = many(8,i => dot(100+34*Math.cos(i*Math.PI/4),133+34*Math.sin(i*Math.PI/4),25,color))+dot(100,133,18,'#ecaa40')
  } else if (effect === 'flame') {
    drawing = (id==='11-24' ? '<path d="M32 144q68 98 136 0Z" fill="white" stroke="#8fa5bc" stroke-width="3"/>' :
      rect(65,165,70,37,'#8198b2') + rect(90,142,20,28,'#45536b')) +
      (p>0.1?`<path d="M100 148 Q40 142 100 ${105-p*66+Math.sin(t*6)*6} Q160 142 100 148" fill="${color}"/>`:'')+
      (id==='12-27' ? path(`M${172-62*fraction(p,0,0.35)} 108L194 80`,'#8797b2',4):'')
  } else if (effect === 'lamp') {
    drawing = conduction(label,end,p,t)
  } else if (['12-14','12-15','12-23'].includes(id)) {
    const reaction = effect==='silver'
    const iron = reaction && id!=='12-14'
    const shift = id==='12-23' ? 63*(1-fraction(p,0,0.3)+fraction(p,0.82,1)) : 0
    const deposit = fraction(p,0.3,0.82)
    drawing = glass(45,110,mix(start,iron ? '#b7e7c3' : '#e6eef6',reaction?deposit:0)) +
      `<g transform="translate(0 ${-shift})">`+
      (iron?rect(92,76,16,103,metal.Fe)+rect(83,71,34,8,metal.Fe):rect(87,68,26,114,reaction?'#7890a4':metal.Cu))+
      (reaction?rect(iron?90:83,179-deposit*54,iron?20:34,deposit*54,end):'')+'</g>'
  } else if (id === '12-26') {
    const intensity = ['Li','Na','K'].indexOf(label)+1
    drawing = glass(45,110,start)+dot(100,125,11-3*intensity*p,'#758597')+
      (p?many(intensity,i=>bubbles(100+i*12,t*intensity+i)):'')
  } else drawing = testTube(id,effect,start,end,p,t,label)
  return `<figure>${svg(drawing,200,211)}<figcaption><b>${label}</b>${final ? `<br>${result}` : ''}</figcaption></figure>`
}
