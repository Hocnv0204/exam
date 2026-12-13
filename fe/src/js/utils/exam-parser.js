/**
 * Exam Markdown Parser and Math Rendering Utility (KaTeX + mhchem)
 * Supports Vietnamese Ministry of Education (MOET 2025) Format:
 * - Part I: Multiple Choice ABCD (1 correct option with *)
 * - Part II: True / False (4 statements a, b, c, d with * for true)
 * - Part III: Short Answer (numeric fill-in with tolerance)
 * - Part IV: Essay (tự luận, multiline text, chờ giáo viên chấm)
 * - Optional Constant taxonomy tag: [DẠNG BÀI: Tên dạng bài]
 */

/**
 * Điểm mặc định theo loại câu. ESSAY dùng 1.0 điểm nếu không có `points` tường minh.
 * Lưu ý: UI luôn ưu tiên `q.points` trước khi dùng fallback này.
 */
export function getDefaultQuestionPoints(questionType) {
  const type = String(questionType || '').toUpperCase()
  if (type === 'TRUE_FALSE' || type === 'TF') return 1.0
  if (type === 'SHORT_ANSWER' || type === 'SA') return 0.5
  if (type === 'ESSAY' || type === 'TL') return 1.0
  return 0.25
}

export const MATH_TEMPLATE = `# TEMPLATE ĐỀ THI MÔN TOÁN HỌC (CHUẨN BỘ GD&ĐT)

=== PHẦN I: TRẮC NGHIỆM NHIỀU LỰA CHỌN (A, B, C, D) ===

[Câu 1]
Cho hàm số $y = f(x)$ liên tục trên $\\mathbb{R}$ và có đồ thị như hình vẽ bên dưới:
[Ảnh]
Điểm cực đại của đồ thị hàm số đã cho có tọa độ là:
A. $(1; -2)$
*B. $(-1; 2)$
C. $x = -1$
D. $y = 2$
[Lời giải]
Dựa vào đồ thị hàm số, điểm cực đại của đồ thị có tọa độ là $(-1; 2)$. Điểm cực đại của hàm số là $x = -1$, giá trị cực đại là $y = 2$.

[Câu 2]
Cho hàm số $y = \\frac{2x + 1}{x - 1}$. Tiệm cận ngang của đồ thị hàm số là đường thẳng:
A. $x = 1$
B. $y = 1$
*C. $y = 2$
D. $x = 2$
[Lời giải]
Ta có $\\lim_{x \\to \\pm \\infty} \\frac{2x + 1}{x - 1} = 2$, suy ra đường tiệm cận ngang của đồ thị hàm số là $y = 2$.

[Câu 3]
Cho hình lập phương $ABCD.A'B'C'D'$ có cạnh bằng $a$.
[Ảnh]
Góc giữa hai đường thẳng $A'B$ và $B'C$ bằng:
A. $30^\\circ$
*B. $60^\\circ$
C. $90^\\circ$
D. $45^\\circ$
[Lời giải]
Vì $A'B \\parallel D'C$ nên góc giữa $A'B$ và $B'C$ chính là góc giữa $D'C$ và $B'C$, tức là $\\widehat{BCD'}$. Tam giác $BD'C$ đều nên góc bằng $60^\\circ$.

[Câu 4]
Tập nghiệm của bất phương trình $\\log_2(x - 1) < 3$ là:
A. $(-\\infty; 9)$
*B. $(1; 9)$
C. $(1; 8)$
D. $(1; 10)$
[Lời giải]
Điều kiện: $x > 1$. Bất phương trình $\\Leftrightarrow x - 1 < 2^3 = 8 \\Leftrightarrow x < 9$. Kết hợp suy ra $x \\in (1; 9)$.


=== PHẦN II: TRẮC NGHIỆM ĐÚNG / SAI (4 Ý a, b, c, d) ===

[Câu 5] [TF]
Cho hình chóp $S.ABCD$ có đáy $ABCD$ là hình vuông cạnh $a$. Cạnh bên $SA \\perp (ABCD)$ và $SA = a\\sqrt{3}$.
[Ảnh]
Xét tính Đúng / Sai của các khẳng định sau:
*a) Đường thẳng $SA$ vuông góc với mặt phẳng $(ABCD)$.
*b) Góc giữa đường thẳng $SB$ và mặt phẳng $(ABCD)$ bằng $60^\\circ$.
c) Thể tích khối chóp $S.ABCD$ bằng $a^3\\sqrt{3}$.
*d) Khoảng cách từ điểm $A$ đến mặt phẳng $(SBD)$ bằng $\\frac{a\\sqrt{21}}{7}$.
[Lời giải]
- Ý a ĐÚNG: Do $SA \\perp (ABCD)$.
- Ý b ĐÚNG: Góc giữa $SB$ và $(ABCD)$ là $\\widehat{SBA}$. $\\tan \\widehat{SBA} = \\frac{SA}{AB} = \\sqrt{3} \\Rightarrow \\widehat{SBA} = 60^\\circ$.
- Ý c SAI: $V = \\frac{1}{3} S_{ABCD} \\cdot SA = \\frac{a^3\\sqrt{3}}{3}$.
- Ý d ĐÚNG: Khoảng cách từ $A$ đến $(SBD)$ bằng $\\frac{a\\sqrt{21}}{7}$.

[Câu 6] [TF]
Cho hàm số bậc ba $y = f(x) = ax^3 + bx^2 + cx + d$ có bảng biến thiên như sau:
[Ảnh]
Xét tính Đúng / Sai của các mệnh đề sau:
*a) Hàm số đồng biến trên khoảng $(-\\infty; 0)$ và $(2; +\\infty)$.
b) Giá trị cực tiểu của hàm số bằng $2$.
*c) Phương trình $f(x) - 1 = 0$ có đúng $3$ nghiệm thực phân biệt.
d) Hệ số $a < 0$.
[Lời giải]
- Ý a ĐÚNG: Đạo hàm $f'(x) > 0$ trên $(-\\infty; 0)$ và $(2; +\\infty)$.
- Ý b SAI: Giá trị cực tiểu là $y_{CT} = -2$ tại $x = 2$.
- Ý c ĐÚNG: Đường thẳng $y = 1$ cắt đồ thị tại 3 điểm phân biệt.
- Ý d SAI: Nhánh phải đi lên nên $a > 0$.


=== PHẦN III: TRẮC NGHIỆM TRẢ LỜI NGẮN (ĐIỀN SỐ) ===

[Câu 7] [SA]
Tính diện tích hình phẳng giới hạn bởi đồ thị hàm số $y = x^2 - 2x$, trục hoành $Ox$ và hai đường thẳng $x = 0$, $x = 3$. (Làm tròn đến chữ số thập phân thứ hai).
[Đáp án: 2.67]
[Dung sai: 0.05]
[Lời giải]
$S = \\int_0^3 |x^2 - 2x| dx = \\frac{8}{3} \\approx 2,67$.

[Câu 8] [SA]
Một con lắc đơn có chiều dài dây treo $l = 1\\text{ m}$ dao động tại nơi có gia tốc trọng trường $g = \\pi^2 \\approx 9,8\\text{ m/s}^2$. Tính chu kỳ dao động riêng của con lắc (theo giây).
[Đáp án: 2]
[Dung sai: 0.1]
[Lời giải]
$T = 2\\pi \\sqrt{\\frac{l}{g}} = 2\\pi \\sqrt{\\frac{1}{\\pi^2}} = 2\\text{ giây}$.
`

export const CHEM_TEMPLATE = `# TEMPLATE ĐỀ THI MÔN HÓA HỌC (CHUẨN BỘ GD&ĐT)

=== PHẦN I: TRẮC NGHIỆM NHIỀU LỰA CHỌN (A, B, C, D) ===

[Câu 1]
Cho luồng khí $\\ce{CO}$ dư đi qua ống sứ nung nóng chứa $16\\text{ g}$ bột $\\ce{Fe2O3}$. Sau khi phản ứng xảy ra hoàn toàn, thu được chất rắn $X$ và khí $Y$. Dẫn toàn bộ khí $Y$ vào dung dịch $\\ce{Ca(OH)2}$ dư thu được $m\\text{ g}$ kết tủa trắng. Giá trị của $m$ là:
A. $10\\text{ g}$
B. $20\\text{ g}$
*C. $30\\text{ g}$
D. $40\\text{ g}$
[Lời giải]
Phương trình phản ứng:
$$\\ce{Fe2O3 + 3CO ->[t^o] 2Fe + 3CO2 ^}$$
$$\\ce{CO2 + Ca(OH)2 -> CaCO3 v + H2O}$$
$n_{\\ce{Fe2O3}} = 0,1\\text{ mol} \\Rightarrow n_{\\ce{CO2}} = 0,3\\text{ mol} \\Rightarrow m_{\\ce{CaCO3}} = 0,3 \\times 100 = 30\\text{ g}$.

[Câu 2]
Kim loại nào sau đây có tính khử mạnh nhất trong dãy hoạt động hóa học?
A. $\\ce{Fe}$
B. $\\ce{Cu}$
*C. $\\ce{Al}$
D. $\\ce{Ag}$
[Lời giải]
Theo dãy điện hóa kim loại: $\\ce{Al > Fe > Cu > Ag}$. Kim loại $\\ce{Al}$ có tính khử mạnh nhất trong các kim loại trên.

[Câu 3]
Cho dung dịch chứa các ion: $\\ce{Na+}$, $\\ce{Ba^{2+}}$, $\\ce{Cl-}$, $\\ce{NO3-}$. Dung dịch nào sau đây khi cho vào có thể tạo kết tủa trắng?
A. $\\ce{HCl}$
*B. $\\ce{H2SO4}$
C. $\\ce{NaOH}$
D. $\\ce{KNO3}$
[Lời giải]
Phản ứng tạo kết tủa: $\\ce{Ba^{2+} + SO4^{2-} -> BaSO4 v}$ (kết tủa trắng không tan trong axit).

[Câu 4]
Chất nào sau đây thuộc loại este no, đơn chức, mạch hở?
*A. $\\ce{CH3COOC2H5}$
B. $\\ce{CH2=CHCOOCH3}$
C. $\\ce{HCOOCH=CH2}$
D. $\\ce{CH3COOCH2C6H5}$
[Lời giải]
$\\ce{CH3COOC2H5}$ có CTPT là $\\ce{C4H8O2}$, phù hợp công thức $\\ce{C_nH_{2n}O2}$ ($n \\ge 2$).


=== PHẦN II: TRẮC NGHIỆM ĐÚNG / SAI (4 Ý a, b, c, d) ===

[Câu 5] [TF]
Tiến hành thí nghiệm điều chế và thu khí chlorine ($\\ce{Cl2}$) trong phòng thí nghiệm theo sơ đồ hình vẽ:
[Ảnh]
Biết bình (1) chứa dung dịch $\\ce{NaCl}$ bão hòa, bình (2) chứa dung dịch $\\ce{H2SO4}$ đặc.
*a) Khí $\\ce{Cl2}$ thu được trong bình tam giác được làm khô bằng dung dịch $\\ce{H2SO4}$ đặc ở bình (2).
b) Bình (1) có tác dụng giữ lại khí $\\ce{Cl2}$ và cho khí $\\ce{HCl}$ đi qua.
*c) Miếng bông tẩm dung dịch $\\ce{NaOH}$ ở miệng bình thu khí có tác dụng ngăn cản khí $\\ce{Cl2}$ độc hại thoát ra môi trường.
d) Có thể thay thế $\\ce{MnO2}$ bằng $\\ce{KMnO4}$ nhưng bắt buộc phải đun nóng bình cầu.
[Lời giải]
- Ý a ĐÚNG: $\\ce{H2SO4}$ đặc dùng để làm khô các khí ẩm như $\\ce{Cl2}$.
- Ý b SAI: Bình $\\ce{NaCl}$ bão hòa dùng để giữ lại hơi $\\ce{HCl}$, khí $\\ce{Cl2}$ ít tan trong $\\ce{NaCl}$ bão hòa nên đi qua.
- Ý c ĐÚNG: $\\ce{Cl2 + 2NaOH -> NaCl + NaClO + H2O}$ giữ khí clo độc hại.
- Ý d SAI: $\\ce{KMnO4}$ phản ứng với $\\ce{HCl}$ đặc ngay ở nhiệt độ thường không cần đun nóng.

[Câu 6] [TF]
Thực hiện phản ứng tổng hợp amoniac trong công nghiệp:
$$\\ce{N2 (k) + 3H2 (k) <=>[xt, t^o, p] 2NH3 (k)} \\quad \\Delta_r H^\\circ_{298} = -92\\text{ kJ}$$
Xét tính Đúng / Sai của các biện pháp sau nhằm làm chuyển dịch cân bằng theo chiều thuận:
*a) Tăng áp suất chung của hệ phản ứng.
b) Tăng nhiệt độ của hệ phản ứng lên cao.
*c) Liên tục hóa lỏng và tách $\\ce{NH3}$ ra khỏi hỗn hợp phản ứng.
*d) Sử dụng chất xúc tác bột sắt ($\\ce{Fe}$) nhằm làm tăng tốc độ đạt tới trạng thái cân bằng.
[Lời giải]
- Ý a ĐÚNG: Tăng áp suất cân bằng chuyển dịch theo chiều giảm số mol khí (chiều thuận).
- Ý b SAI: Phản ứng tỏa nhiệt, tăng nhiệt độ làm chuyển dịch theo chiều nghịch.
- Ý c ĐÚNG: Giảm nồng độ sản phẩm làm chuyển dịch theo chiều thuận.
- Ý d ĐÚNG: Xúc tác bột sắt làm phản ứng nhanh đạt cân bằng hơn.


=== PHẦN III: TRẮC NGHIỆM TRẢ LỜI NGẮN (ĐIỀN SỐ) ===

[Câu 7] [SA]
Đốt cháy hoàn toàn $4,4\\text{ g}$ một alkane thể khí ở điều kiện thường, thu được $6,72\\text{ lít}$ khí $\\ce{CO2}$ (đktc). Tính khối lượng nước $\\ce{H2O}$ (theo gam) tạo thành sau phản ứng.
[Đáp án: 7.2]
[Dung sai: 0.1]
[Lời giải]
$n_{\\ce{CO2}} = 0,3\\text{ mol} \\Rightarrow m_{\\text{C}} = 3,6\\text{ g}$.
$m_{\\text{H}} = 4,4 - 3,6 = 0,8\\text{ g} \\Rightarrow n_{\\ce{H2O}} = 0,4\\text{ mol} \\Rightarrow m_{\\ce{H2O}} = 0,4 \\times 18 = 7,2\\text{ g}$.

[Câu 8] [SA]
Tiến hành chuẩn độ $20\\text{ mL}$ dung dịch $\\ce{HCl}$ chưa biết nồng độ bằng dung dịch chuẩn $\\ce{NaOH}\\ 0,1\\text{ M}$. Thể tích $\\ce{NaOH}$ tiêu tốn trung bình là $25\\text{ mL}$. Tính nồng độ mol của dung dịch $\\ce{HCl}$ ban đầu.
[Đáp án: 0.125]
[Dung sai: 0.01]
[Lời giải]
$n_{\\ce{HCl}} = n_{\\ce{NaOH}} = 0,025 \\times 0,1 = 0,0025\\text{ mol} \\Rightarrow C_{\\text{M (HCl)}} = \\frac{0,0025}{0,02} = 0,125\\text{ M}$.
`

/**
 * Triggers KaTeX math and chemistry rendering on a DOM container
 */
export function renderMath(container) {
  if (!container) return

  const executeRender = () => {
    if (typeof window.renderMathInElement === 'function') {
      try {
        window.renderMathInElement(container, {
          delimiters: [
            { left: '$$', right: '$$', display: true },
            { left: '$', right: '$', display: false },
            { left: '\\(', right: '\\)', display: false },
            { left: '\\[', right: '\\]', display: true }
          ],
          throwOnError: false,
          errorColor: '#dc2626',
          strict: false,
          trust: false
        })
      } catch (err) {
        console.warn('[renderMath] Error rendering KaTeX:', err)
      }
    }
  }

  if (typeof window.renderMathInElement === 'function') {
    executeRender()
  } else {
    // Retry shortly if KaTeX script deferral hasn't executed yet
    setTimeout(executeRender, 200)
    setTimeout(executeRender, 600)
  }
}

/**
 * Parses Markdown syntax into safe HTML while preserving KaTeX Math ($...$, $$...$$, \ce{...})
 */
import { compileDiagramToSVG, validateDiagramsInText } from './diagram-renderer.js'
import { inlineSmilesPattern, scanDiagramFences } from './diagrams/fence.js'

/**
 * Che khu vực các khối hình (```bbt / ```graph / ```geo3d / ```smiles / ```ctct) trước khi
 * xử lý toán $...$ để ký hiệu trong khối không bị bóc nhầm.
 * Khối chưa đóng fence vẫn được che lại (kèm cảnh báo) để không "nuốt" câu hỏi.
 */
function shieldDiagramBlocks(str) {
  const { blocks } = scanDiagramFences(str)
  if (!blocks.length) return { text: str, tokens: [] }
  const tokens = []
  const lines = str.split('\n')
  const out = []
  let i = 0
  let bi = 0
  while (i < lines.length) {
    const block = blocks[bi]
    if (block && block.startLine - 1 === i) {
      const placeholder = `@@DIAGRAMXTOKENX${tokens.length}XTOKENXDIAGRAM@@`
      tokens.push({
        type: block.type,
        code: block.code,
        closed: block.closed,
        startLine: block.startLine
      })
      out.push(placeholder)
      i = block.endLine
      bi++
      continue
    }
    out.push(lines[i])
    i++
  }
  return { text: out.join('\n'), tokens }
}

export function renderMarkdown(text, options = {}) {
  if (!text) return ''
  let str = String(text).replace(/\r\n/g, '\n')

  // 1A. Shield các khối vẽ hình (bbt, graph, geo3d, smiles) TRƯỚC khi shield math,
  // để ký hiệu $...$ bên trong code hình không bị bóc nhầm.
  const shielded = shieldDiagramBlocks(str)
  str = shielded.text
  const diagramTokens = shielded.tokens
  // Thẻ inline [SMILES: ...]
  str = str.replace(inlineSmilesPattern(), (match, smilesCode) => {
    const placeholder = `@@DIAGRAMXTOKENX${diagramTokens.length}XTOKENXDIAGRAM@@`
    diagramTokens.push({ type: 'smiles', code: (smilesCode || '').trim(), closed: true, inline: true })
    return placeholder
  })

  // 1. Shield math blocks and chemistry formulas
  const mathTokens = []
  const shieldMath = (match) => {
    const placeholder = `@@MATHXTOKENX${mathTokens.length}XTOKENXMATH@@`
    mathTokens.push(match)
    return placeholder
  }

  // Display math $$...$$ and \[...\]
  str = str.replace(/\$\$[\s\S]*?\$\$/g, shieldMath)
  str = str.replace(/\\\[[\s\S]*?\\\]/g, shieldMath)
  
  // Inline math $...$ (avoid matching across newlines) and \(...\)
  str = str.replace(/\$(?!\s)[^$\n]+(?<!\s)\$/g, shieldMath)
  str = str.replace(/\\\([\s\S]*?\\\)/g, shieldMath)

  // Chemistry formula \ce{...} (standalone outside math) -> wrap in $...$ and shield
  str = str.replace(/\\ce\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\}/g, (m) => shieldMath(`$${m}$`))

  // 2. Escape standard HTML entities
  str = str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

  // 3. Tables (GitHub Flavored Markdown format)
  const tableRegex = /((?:^\s*\|[^\n]+\|\s*(?:\r?\n|$))+)/gm
  str = str.replace(tableRegex, (tableBlock) => {
    const rows = tableBlock.trim().split(/\r?\n/).map(r => r.trim()).filter(Boolean)
    if (rows.length < 2) return tableBlock
    
    // Check if second row is markdown separator row: |:---|:---:|---:|
    if (!/^\|(?:\s*:?-+:?\s*\|)+$/.test(rows[1])) {
      return tableBlock
    }

    const aligns = rows[1].split('|').slice(1, -1).map(col => {
      const c = col.trim()
      if (c.startsWith(':') && c.endsWith(':')) return 'center'
      if (c.endsWith(':')) return 'right'
      if (c.startsWith(':')) return 'left'
      return 'left'
    })

    let tableHtml = '<div class="table-responsive"><table class="md-table">'
    
    // Header row
    const headerCells = rows[0].split('|').slice(1, -1)
    tableHtml += '<thead><tr>'
    headerCells.forEach((cell, idx) => {
      const align = aligns[idx] || 'left'
      tableHtml += `<th style="text-align:${align};">${cell.trim()}</th>`
    })
    tableHtml += '</tr></thead><tbody>'

    // Body rows
    for (let r = 2; r < rows.length; r++) {
      const cells = rows[r].split('|').slice(1, -1)
      tableHtml += '<tr>'
      cells.forEach((cell, idx) => {
        const align = aligns[idx] || 'left'
        tableHtml += `<td style="text-align:${align};">${cell.trim()}</td>`
      })
      tableHtml += '</tr>'
    }
    tableHtml += '</tbody></table></div>'
    return tableHtml
  })

  // 4. Images: ![alt](url)
  str = str.replace(/!\[(.*?)\]\((https?:\/\/[^\s)]+)\)/g, '<img src="$2" alt="$1" class="md-img" />')

  // 5. Links: [text](url)
  str = str.replace(/\[(.*?)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer" class="md-link">$1</a>')

  // 6. Headings: ###, ##, #
  str = str.replace(/^### (.*$)/gim, '<h4 class="md-h4">$1</h4>')
  str = str.replace(/^## (.*$)/gim, '<h3 class="md-h3">$1</h3>')
  str = str.replace(/^# (.*$)/gim, '<h2 class="md-h2">$1</h2>')

  // 7. Bold & Italic
  str = str.replace(/\*\*\*(.*?)\*\*\*/g, '<strong><em>$1</em></strong>')
  str = str.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
  str = str.replace(/__([\s\S]*?)__/g, '<strong>$1</strong>')
  str = str.replace(/\*(.*?)\*/g, '<em>$1</em>')
  str = str.replace(/(?<!\w)_([^_\n]+)_(?!\w)/g, '<em>$1</em>')

  // 8. Inline code: `code`
  str = str.replace(/`([^`]+)`/g, '<code class="md-code">$1</code>')

  // 9. Blockquotes: &gt; quote
  str = str.replace(/^&gt; (.*$)/gim, '<blockquote class="md-quote">$1</blockquote>')

  // 10. Markdown lists: lines starting with - or *
  str = str.replace(/^\s*[-*]\s+(.*)$/gim, '<li class="md-li">$1</li>')
  str = str.replace(/((?:<li[\s\S]*?<\/li>\s*)+)/g, '<ul class="md-ul">$1</ul>')

  // 11. Convert double linebreaks to spacing, single linebreaks to <br>
  str = str.replace(/\r?\n\r?\n/g, '<div class="md-spacer"></div>')
  str = str.replace(/\r?\n/g, '<br>')

  // Clean redundant <br> tags adjacent to block elements
  str = str.replace(/<br>\s*(<(?:div|table|thead|tbody|tr|th|td|ul|ol|li|blockquote|h[1-6]))/gi, '$1')
  str = str.replace(/(<\/(?:div|table|thead|tbody|tr|th|td|ul|ol|li|blockquote|h[1-6])>)\s*<br>/gi, '$1')

  // 4A. Unshield Diagram Blocks thành <svg> (nhãn $...$ bên trong để renderMath biên dịch sau)
  str = str.replace(/@@DIAGRAMXTOKENX(\d+)XTOKENXDIAGRAM@@/g, (match, index) => {
    const item = diagramTokens[Number(index)]
    if (!item) return ''
    if (!item.closed) {
      return `<div style="padding:8px 10px;font-size:12px;color:#b91c1c;border:1px solid #fecaca;border-radius:8px;background:#fef2f2;">` +
        `<strong>Lỗi khối hình "${item.type}"</strong> — khối mở ở dòng ${item.startLine} nhưng thiếu dấu \`\`\` đóng.</div>`
    }
    return compileDiagramToSVG(item.type, item.code, {
      inline: item.inline, storeChemDiagram: options?.storeChemDiagram,
    })
  })

  // Math is text for KaTeX. A raw inequality such as $0<x$ otherwise
  // consumes the following closing tag when the browser parses the HTML.
  for (let i = mathTokens.length - 1; i >= 0; i--) {
    const math = options.escapeMath ? options.escapeMath(mathTokens[i]) : mathTokens[i]
    str = str.replace(`@@MATHXTOKENX${i}XTOKENXMATH@@`, () => math)
  }

  return str
}

/**
 * Compresses an image File or Blob to an optimized WebP/JPEG data URL
 * Max dimensions: 900x900, quality: 0.82
 */
export function compressImage(fileOrBlob, maxWidth = 900, quality = 0.82) {
  return new Promise((resolve, reject) => {
    if (!fileOrBlob || !fileOrBlob.type.startsWith('image/')) {
      return reject(new Error('Tệp không phải là hình ảnh hợp lệ!'))
    }

    const reader = new FileReader()
    reader.onload = (e) => {
      const img = new Image()
      img.onload = () => {
        let width = img.width
        let height = img.height

        if (width > maxWidth || height > maxWidth) {
          if (width > height) {
            height = Math.round((height * maxWidth) / width)
            width = maxWidth
          } else {
            width = Math.round((width * maxWidth) / height)
            height = maxWidth
          }
        }

        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = height
        const ctx = canvas.getContext('2d')
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(0, 0, width, height)
        ctx.drawImage(img, 0, 0, width, height)

        let dataUrl = ''
        try {
          dataUrl = canvas.toDataURL('image/webp', quality)
          if (!dataUrl.startsWith('data:image/webp')) {
            dataUrl = canvas.toDataURL('image/jpeg', quality)
          }
        } catch (err) {
          dataUrl = canvas.toDataURL('image/jpeg', quality)
        }
        resolve(dataUrl)
      }
      img.onerror = () => reject(new Error('Không thể tải dữ liệu ảnh'))
      img.src = e.target.result
    }
    reader.onerror = () => reject(new Error('Lỗi đọc file hình ảnh'))
    reader.readAsDataURL(fileOrBlob)
  })
}

/**
 * Bóc các thẻ metadata / loại câu / mức độ ở đầu một dòng (hoặc đầu header câu hỏi)
 * và ghi vào `target`. Hỗ trợ: [LỚP]/[KHỐI], [MÔN]/[MÔN HỌC], [CHƯƠNG], [BÀI HỌC]/[BÀI],
 * [DẠNG BÀI] (+ biến thể không dấu, QB_TYPE/QUESTION_TYPE), [TF]/[SA]/[MC], [NB]/[TH]/[VD]/[VDC].
 * Trả về { rest, matchedAny }: `rest` là phần còn lại sau khi bóc hết thẻ ở đầu dòng.
 * Hàm này KHÔNG tự quyết thẻ thuộc câu nào — caller quyết target (câu hiện tại hay pending).
 */
export function parseMetadataTags(textStr, target) {
  let restStr = String(textStr || '').trim()
  let matchedAny = false
  while (restStr) {
    const tagMatch = restStr.match(/^\[([^\]]+)\]\s*(.*)$/)
    if (!tagMatch) break

    const rawContent = tagMatch[1].trim()
    const rawUpper = rawContent.toUpperCase()

    const taxonomyMatch = rawContent.match(/^(?:DẠNG\s*BÀI|DANG\s*BAI|DẠNG|DANG|QB_TYPE|QUESTION_TYPE)\s*[:=]\s*(.+)$/i)
    const classMatch = rawContent.match(/^(?:LỚP|LOP|KHỐI|KHOI|CLASS|GRADE)\s*[:=]\s*(.+)$/i)
    const subjectMatch = rawContent.match(/^(?:MÔN\s*HỌC|MON\s*HOC|MÔN|MON|SUBJECT)\s*[:=]\s*(.+)$/i)
    const chapterMatch = rawContent.match(/^(?:CHƯƠNG|CHUONG|CHAPTER)\s*[:=]\s*(.+)$/i)
    const lessonMatch = rawContent.match(/^(?:BÀI\s*HỌC|BAI\s*HOC|BÀI|BAI|LESSON)\s*[:=]\s*(.+)$/i)

    if (taxonomyMatch) {
      const taxonomyKey = rawContent.split(/[:=]/)[0].replace(/\s+/g, ' ').trim().toUpperCase()
      const taxonomyValue = taxonomyMatch[1].trim()
      // QUESTION_TYPE: TL/ESSAY là loại câu (không phải Dạng bài Constant).
      // Các biến thể DẠNG BÀI/QB_TYPE vẫn giữ nguyên hành vi cũ.
      if (taxonomyKey === 'QUESTION_TYPE' && /^(TL|ESSAY)$/i.test(taxonomyValue)) {
        target.questionType = 'ESSAY'
      } else {
        target.questionTypeTag = taxonomyValue
      }
      restStr = tagMatch[2].trim()
      matchedAny = true
    } else if (classMatch) {
      target.classTag = classMatch[1].trim()
      target.gradeTag = classMatch[1].trim()
      restStr = tagMatch[2].trim()
      matchedAny = true
    } else if (subjectMatch) {
      target.subjectTag = subjectMatch[1].trim()
      restStr = tagMatch[2].trim()
      matchedAny = true
    } else if (chapterMatch) {
      target.chapterTag = chapterMatch[1].trim()
      restStr = tagMatch[2].trim()
      matchedAny = true
    } else if (lessonMatch) {
      target.lessonTag = lessonMatch[1].trim()
      restStr = tagMatch[2].trim()
      matchedAny = true
    } else if (rawUpper === 'TF' || rawUpper === 'ĐS' || rawUpper === 'TRUE_FALSE') {
      target.questionType = 'TRUE_FALSE'
      restStr = tagMatch[2].trim()
      matchedAny = true
    } else if (rawUpper === 'SA' || rawUpper === 'TLN' || rawUpper === 'SHORT_ANSWER') {
      target.questionType = 'SHORT_ANSWER'
      restStr = tagMatch[2].trim()
      matchedAny = true
    } else if (rawUpper === 'TL' || rawUpper === 'ESSAY' || rawUpper === 'TỰ LUẬN' || rawUpper === 'TU_LUAN') {
      target.questionType = 'ESSAY'
      restStr = tagMatch[2].trim()
      matchedAny = true
    } else if (rawUpper === 'MC' || rawUpper === 'MULTIPLE_CHOICE') {
      target.questionType = 'MULTIPLE_CHOICE'
      restStr = tagMatch[2].trim()
      matchedAny = true
    } else if (rawUpper === 'NHAN_BIET' || rawUpper === 'NB' || rawUpper === 'NHẬN BIẾT') {
      target.difficulty = 'NHAN_BIET'
      restStr = tagMatch[2].trim()
      matchedAny = true
    } else if (rawUpper === 'THONG_HIEU' || rawUpper === 'TH' || rawUpper === 'THÔNG HIỂU') {
      target.difficulty = 'THONG_HIEU'
      restStr = tagMatch[2].trim()
      matchedAny = true
    } else if (rawUpper === 'VAN_DUNG' || rawUpper === 'VD' || rawUpper === 'VẬN DỤNG') {
      target.difficulty = 'VAN_DUNG'
      restStr = tagMatch[2].trim()
      matchedAny = true
    } else if (rawUpper === 'VAN_DUNG_CAO' || rawUpper === 'VDC' || rawUpper === 'VẬN DỤNG CAO') {
      target.difficulty = 'VAN_DUNG_CAO'
      restStr = tagMatch[2].trim()
      matchedAny = true
    } else {
      break
    }
  }
  return { rest: restStr, matchedAny }
}

/** Target rỗng để bóc thử thẻ metadata (dùng cho dòng tag đứng riêng chưa rõ thuộc câu nào). */
function createEmptyMetaTarget() {
  return {
    questionType: null,
    questionTypeTag: null,
    classTag: null,
    gradeTag: null,
    subjectTag: null,
    chapterTag: null,
    lessonTag: null,
    difficulty: null
  }
}

const META_FIELDS = ['questionType', 'questionTypeTag', 'classTag', 'gradeTag', 'subjectTag', 'chapterTag', 'lessonTag', 'difficulty']

/** Chép các field metadata khác null từ `src` sang `target` (ghi đè — dùng khi áp pending vào header mới, trước khi bóc thẻ inline). */
function applyMetaFields(target, src) {
  if (!src) return
  for (const key of META_FIELDS) {
    if (src[key] !== null && src[key] !== undefined) target[key] = src[key]
  }
}

/** Chép các field metadata còn trống của `target` từ `src` (không ghi đè — dùng khi áp pending cuối file vào câu cuối). */
function fillMissingMetaFields(target, src) {
  if (!src) return
  for (const key of META_FIELDS) {
    if (key === 'questionType') continue // loại câu đã chốt từ section/header, pending cuối file không được đổi
    if ((target[key] === null || target[key] === undefined) && src[key] !== null && src[key] !== undefined) target[key] = src[key]
  }
}

/**
 * Parse an entire Exam Markdown document into structured questions
 */
export function parseExamMarkdown(rawText, imageMapOrSection = {}, defaultSectionType = 'MULTIPLE_CHOICE') {
  if (!rawText || typeof rawText !== 'string') {
    return { questions: [], error: 'Nội dung đề thi trống!' }
  }

  // Tương thích ngược: tham số 2 cũ là defaultSectionType (string)
  let imageMap = {}
  if (typeof imageMapOrSection === 'string') {
    defaultSectionType = imageMapOrSection
  } else if (imageMapOrSection && typeof imageMapOrSection === 'object') {
    imageMap = { ...imageMapOrSection }
  }

  // Bước 0: quét định nghĩa ảnh Reference ở cuối file: [id]: <url|data|blob>
  // và loại các dòng này khỏi luồng parse chính.
  const rawLines = rawText.replace(/\r\n/g, '\n').split('\n')
  const lines = []
  const IMAGE_REF_DEF_REGEX = /^\[([^\]]+)\]:\s*(data:image\/[^\s]+|https?:\/\/[^\s]+|blob:[^\s]+)\s*$/i
  for (const rl of rawLines) {
    const refMatch = rl.trim().match(IMAGE_REF_DEF_REGEX)
    if (refMatch) {
      imageMap[refMatch[1].trim()] = refMatch[2].trim()
    } else {
      lines.push(rl)
    }
  }

  const questions = []
  const diagnostics = []

  let currentSectionType = defaultSectionType
  let currentQ = null
  let currentMode = 'PROMPT' // 'PROMPT' | 'EXPLANATION'
  let currentOption = null   // phương án/ý đang mở (hỗ trợ phương án nhiều dòng)
  let fence = null           // { type, lines:[], startLine }
  // Metadata đứng riêng chưa gắn câu nào (dòng tag trước [Câu N] đầu tiên, hoặc sau
  // phương án của câu trước): GIỮ LẠI cho câu hỏi KẾ TIẾP, không nuốt mất và không
  // áp lan ra cả file. Không có khái niệm metadata "phạm vi file" ngầm định: muốn mặc
  // định cho cả file thì dùng dropdown đích ở modal import (manual target), không phải
  // ghi một dòng tag rồi để mọi câu kế tiếp tự kế thừa.
  let pendingMeta = null
  let pendingPromptLines = []

  /** Ghi nội dung vào đúng nơi đang nhận (đề / phương án / lời giải). */
  const appendText = (text) => {
    if (!currentQ) return
    if (currentMode === 'EXPLANATION') {
      currentQ.explanationLines.push(text)
    } else if (currentOption) {
      currentOption.text = currentOption.text ? `${currentOption.text}\n${text}` : text
    } else {
      currentQ.promptLines.push(text)
    }
  }

  /** Ghi một khối hình (nhiều dòng) vào đúng nơi đang nhận. */
  const appendBlock = (lines) => {
    if (!currentQ) return
    appendText(lines.join('\n'))
  }

  const flushCurrentQuestion = () => {
    if (!currentQ) return

    // Clean up prompt text: trim leading/trailing newlines
    currentQ.promptText = currentQ.promptLines.join('\n').trim()
    currentQ.explanation = currentQ.explanationLines.join('\n').trim()
    // Dọn phương án (bỏ khoảng trắng thừa ở đầu/cuối, giữ nguyên dòng bên trong)
    currentQ.options.forEach(o => { o.text = String(o.text || '').trim() })

    currentQ.metadata = {
      classTag: currentQ.classTag || currentQ.gradeTag || null,
      gradeTag: currentQ.gradeTag || currentQ.classTag || null,
      subjectTag: currentQ.subjectTag || null,
      chapterTag: currentQ.chapterTag || null,
      lessonTag: currentQ.lessonTag || null,
      questionTypeTag: currentQ.questionTypeTag || null
    }

    // Clean up options
    if (currentQ.questionType === 'MULTIPLE_CHOICE') {
      if (currentQ.options.length === 0) {
        // Provide standard ABCD options if none extracted
        currentQ.options = [
          { id: 'A', text: '' },
          { id: 'B', text: '' },
          { id: 'C', text: '' },
          { id: 'D', text: '' }
        ]
      }
      if (!currentQ.mcAnswer && currentQ.options.length > 0) {
        currentQ.mcAnswer = currentQ.options[0].id
      }
    } else if (currentQ.questionType === 'TRUE_FALSE') {
      if (currentQ.options.length === 0) {
        currentQ.options = [
          { id: 'a', text: '' },
          { id: 'b', text: '' },
          { id: 'c', text: '' },
          { id: 'd', text: '' }
        ]
      }
      // Ensure all a, b, c, d keys exist
      ['a', 'b', 'c', 'd'].forEach(k => {
        if (currentQ.tfAnswers[k] === undefined) {
          currentQ.tfAnswers[k] = false
        }
      })
    } else if (currentQ.questionType === 'SHORT_ANSWER') {
      currentQ.saAnswer = currentQ.saAnswer !== undefined ? String(currentQ.saAnswer).trim() : ''
    } else if (currentQ.questionType === 'ESSAY') {
      // ESSAY không bắt buộc đáp án; chỉ chuẩn hóa guidance/answer nếu tác giả có nhập.
      currentQ.essayGuidance = String(currentQ.essayGuidance || '').trim()
      currentQ.essayAnswer = String(currentQ.essayAnswer || '').trim()
    }

    questions.push(currentQ)
    currentQ = null
    currentOption = null
  }

  const FENCE_OPEN = /^```\s*(bbt|graph|geo3d|axes3d|sphere3d|smiles|ctct)\s*$/i
  const FENCE_CLOSE = /^```\s*$/
  const isQuestionHeader = (text) => /^\[(?:Câu|Bài)\s*\d+\]/i.test(text) || /^(?:Câu|Bài)\s*\d+/.test(text)

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const trimmed = line.trim()

    /* ---------------------------------------------------------------
     * Khối hình: giữ nguyên từng dòng, đúng nơi đang nhận
     * (đề / phương án / lời giải) — không đưa hình lời giải sang đề.
     * --------------------------------------------------------------- */
    if (!fence && FENCE_OPEN.test(trimmed)) {
      fence = { type: trimmed.match(FENCE_OPEN)[1].toLowerCase(), lines: [line], startLine: i + 1 }
      continue
    }
    if (fence) {
      if (FENCE_CLOSE.test(trimmed)) {
        fence.lines.push(line)
        appendBlock(fence.lines)
        fence = null
        continue
      }
      if (isQuestionHeader(trimmed)) {
        // Fence chưa đóng: KHÔNG nuốt câu hỏi tiếp theo — báo lỗi và chuyển context
        const diag = {
          severity: 'error',
          code: 'FENCE_NOT_CLOSED',
          field: null,
          line: fence.startLine,
          question: currentQ ? currentQ.questionNumber : null,
          message: `Khối hình "${fence.type}" mở ở dòng ${fence.startLine} nhưng thiếu dấu \`\`\` đóng (đóng ngay trước câu hỏi kế tiếp).`
        }
        diagnostics.push(diag)
        if (currentQ) currentQ.diagnostics = (currentQ.diagnostics || []).concat([diag])
        appendBlock(fence.lines)
        fence = null
        // rơi xuống để xử lý dòng hiện tại như một câu hỏi mới
      } else {
        fence.lines.push(line)
        continue
      }
    }

    // Check Section Headers
    if (/^===\s*PHẦN\s*I\b/i.test(trimmed) || /^#+\s*PHẦN\s*I\b/i.test(trimmed)) {
      flushCurrentQuestion()
      currentSectionType = 'MULTIPLE_CHOICE'
      continue
    }
    if (/^===\s*PHẦN\s*II\b/i.test(trimmed) || /^#+\s*PHẦN\s*II\b/i.test(trimmed)) {
      flushCurrentQuestion()
      currentSectionType = 'TRUE_FALSE'
      continue
    }
    if (/^===\s*PHẦN\s*III\b/i.test(trimmed) || /^#+\s*PHẦN\s*III\b/i.test(trimmed)) {
      flushCurrentQuestion()
      currentSectionType = 'SHORT_ANSWER'
      continue
    }
    if (/^===\s*PHẦN\s*IV\b/i.test(trimmed) || /^#+\s*PHẦN\s*IV\b/i.test(trimmed)) {
      flushCurrentQuestion()
      currentSectionType = 'ESSAY'
      continue
    }

    // Check Question Start: [Câu 1], [Câu 1] [TF] [THONG_HIEU], [Câu 1] [NB], Câu 1:, Câu 1.
    const qMatch = trimmed.match(/^\[(?:Câu|Bài)\s*(\d+)\](.*)$/i) ||
                   trimmed.match(/^(?:Câu|Bài)\s*(\d+)(.*)$/i)
    if (qMatch && !trimmed.startsWith('[Lời giải') && !trimmed.startsWith('[Đáp án') && !trimmed.startsWith('[Dung sai') && !trimmed.startsWith('[Hướng dẫn giải') && !trimmed.startsWith('[Giải chi tiết')) {
      flushCurrentQuestion()

      const qNum = parseInt(qMatch[1], 10)
      let rest = (qMatch[2] || '').trim()

      let qType = currentSectionType
      let qDiff = null

      currentQ = {
        questionNumber: qNum,
        questionType: qType,
        questionTypeTag: null,
        classTag: null,
        gradeTag: null,
        subjectTag: null,
        chapterTag: null,
        lessonTag: null,
        qbQuestionTypeId: null,
        qbLessonId: null,
        qbChapterId: null,
        qbClassId: null,
        difficulty: qDiff,
        promptLines: [],
        options: [],
        mcAnswer: null,
        tfAnswers: {},
        saAnswer: '',
        saTolerance: 0,
        essayGuidance: '',
        essayAnswer: '',
        explanationLines: [],
        hasImagePlaceholder: false,
        imageUrl: '',
        diagnostics: [],
        points: getDefaultQuestionPoints(qType)
      }

      // Áp metadata pending (dòng tag đứng riêng trước header này) trước, rồi thẻ
      // inline trên chính dòng header ghi đè khi trùng field — thẻ inline thắng.
      if (pendingMeta) {
        applyMetaFields(currentQ, pendingMeta)
        if (pendingPromptLines.length > 0) {
          currentQ.promptLines.push(...pendingPromptLines)
          pendingPromptLines = []
        }
        pendingMeta = null
      }
      const headerTagsRes = parseMetadataTags(rest, currentQ)
      rest = headerTagsRes.rest

      // Recalculate default points if questionType changed from tags
      currentQ.points = getDefaultQuestionPoints(currentQ.questionType)

      // Strip leading punctuation (: . -) before prompt
      const sameLinePrompt = rest.replace(/^[:.-]\s*/, '').trim()
      if (sameLinePrompt) {
        currentQ.promptLines.push(sameLinePrompt)
      }

      currentMode = 'PROMPT'
      continue
    }

    // Chưa có câu hỏi nào: dòng tag đứng riêng KHÔNG được nuốt mất — giữ vào pending
    // để gắn cho câu hỏi kế tiếp. Dòng thường (tiêu đề file, ghi chú...) vẫn bỏ qua.
    if (!currentQ) {
      if (trimmed.startsWith('[') && !/^\[(?:Lời giải|Hướng dẫn giải|Giải chi tiết|Đáp án|ĐA|KQ|Dung sai|Ảnh|Hình ảnh|Hình vẽ|Sơ đồ|SMILES)/i.test(trimmed)) {
        const tmp = createEmptyMetaTarget()
        const preRes = parseMetadataTags(trimmed, tmp)
        if (preRes.matchedAny) {
          if (!pendingMeta) pendingMeta = createEmptyMetaTarget()
          applyMetaFields(pendingMeta, tmp)
          const restPrompt = preRes.rest.replace(/^[:.-]\s*/, '').trim()
          if (restPrompt) pendingPromptLines.push(restPrompt)
        }
      }
      continue
    }

    // Check Explanation tag [Lời giải] or [Hướng dẫn giải]
    if (/^\[(?:Lời giải|Hướng dẫn giải|Giải chi tiết)\]/i.test(trimmed) || /^(?:Lời giải|Hướng dẫn giải):/i.test(trimmed)) {
      currentMode = 'EXPLANATION'
      currentOption = null
      continue
    }

    // Check Image placeholder: [Ảnh], [Ảnh: key], ![alt](src), ![[file]]
    if (/^\[(?:Ảnh|Hình ảnh|Hình vẽ|Sơ đồ)\]/i.test(trimmed) || trimmed === '[Ảnh]') {
      currentQ.hasImagePlaceholder = true
      continue
    }
    {
      const imgTagMatch = trimmed.match(/^\[(?:Ảnh|Hình ảnh|Hình vẽ|Sơ đồ)\s*:\s*([^\]]+)\]$/i) ||
        trimmed.match(/^!\[.*?\]\(([^)]+)\)$/) ||
        trimmed.match(/^!\[\[([^\]]+)\]\]$/)
      if (imgTagMatch) {
        const rawKey = (imgTagMatch[1] || '').trim()
        currentQ.hasImagePlaceholder = true
        if (rawKey) {
          const fileNameOnly = rawKey.split('/').pop()
          if (imageMap[rawKey]) {
            currentQ.imageUrl = imageMap[rawKey]
          } else if (imageMap[fileNameOnly]) {
            currentQ.imageUrl = imageMap[fileNameOnly]
          } else if (/^(https?:\/\/|data:image\/|blob:)/i.test(rawKey)) {
            currentQ.imageUrl = rawKey
          }
        }
        continue
      }
    }

    // If currently reading explanation lines
    if (currentMode === 'EXPLANATION') {
      currentQ.explanationLines.push(line)
      continue
    }

    // In PROMPT mode: Check for Short Answer tags
    if (currentQ.questionType === 'SHORT_ANSWER') {
      const ansMatch = trimmed.match(/^\[(?:Đáp án|ĐA|KQ)[:\s]*([^\]]+)\]/i)
      if (ansMatch) {
        currentQ.saAnswer = ansMatch[1].trim()
        continue
      }
      const tolMatch = trimmed.match(/^\[(?:Dung sai)[:\s]*([^\]]+)\]/i)
      if (tolMatch) {
        currentQ.saTolerance = parseFloat(tolMatch[1].trim()) || 0
        continue
      }
    }

    // In PROMPT mode: ESSAY là câu tự luận nhiều dòng. [Hướng dẫn nhập đáp án: ...]
    // là guidance/metadata (không phải nội dung đề) và không bắt buộc [Đáp án].
    if (currentQ.questionType === 'ESSAY') {
      const guideMatch = trimmed.match(/^\[Hướng dẫn nhập đáp án(?:\s*[:：]\s*([^\]]*))?\]/i)
      if (guideMatch) {
        const guideText = (guideMatch[1] || '').trim()
        if (guideText) {
          currentQ.essayGuidance = currentQ.essayGuidance
            ? `${currentQ.essayGuidance}\n${guideText}`
            : guideText
        }
        continue
      }
      const essayAnsMatch = trimmed.match(/^\[(?:Đáp án|ĐA|KQ)[:\s]*([^\]]*)\]/i)
      if (essayAnsMatch) {
        currentQ.essayAnswer = essayAnsMatch[1].trim()
        continue
      }
    }

    // Dòng tag metadata đứng riêng: NHẬN DIỆN TRƯỚC KHI append vào phương án.
    // - Chưa mở phương án nào (vùng header/đề): tag thuộc câu hiện tại.
    // - Đã mở phương án: tag KHÔNG thuộc phương án đang mở — giữ vào pending cho
    //   câu kế tiếp, tuyệt đối không nối vào option text.
    // Dòng bắt đầu bằng '[' nhưng không phải thẻ đã biết sẽ rơi xuống nhánh dưới
    // (nối phương án / đề bài) như cũ, nên nội dung phương án dạng "[x, y]" vẫn an toàn.
    if (trimmed.startsWith('[') && !/^\[(?:Lời giải|Hướng dẫn giải|Giải chi tiết|Đáp án|ĐA|KQ|Dung sai|Ảnh|Hình ảnh|Hình vẽ|Sơ đồ|SMILES)/i.test(trimmed)) {
      if (!currentOption) {
        const lineTagRes = parseMetadataTags(trimmed, currentQ)
        if (lineTagRes.matchedAny) {
          currentQ.points = getDefaultQuestionPoints(currentQ.questionType)
          const restLinePrompt = lineTagRes.rest.replace(/^[:.-]\s*/, '').trim()
          if (restLinePrompt) {
            currentQ.promptLines.push(restLinePrompt)
          }
          continue
        }
      } else {
        const tmp = createEmptyMetaTarget()
        const lineTagRes = parseMetadataTags(trimmed, tmp)
        if (lineTagRes.matchedAny) {
          if (!pendingMeta) pendingMeta = createEmptyMetaTarget()
          applyMetaFields(pendingMeta, tmp)
          const restLinePrompt = lineTagRes.rest.replace(/^[:.-]\s*/, '').trim()
          if (restLinePrompt) pendingPromptLines.push(restLinePrompt)
          continue
        }
      }
    }

    // In PROMPT mode: Check for Multiple Choice options (A, B, C, D)
    if (currentQ.questionType === 'MULTIPLE_CHOICE') {
      const mcOptMatch = trimmed.match(/^(\*)?\s*([A-D])\s*[.:)]\s*(.*)$/i)
      if (mcOptMatch) {
        const isCorrect = !!mcOptMatch[1]
        const optId = mcOptMatch[2].toUpperCase()
        const optText = mcOptMatch[3].trim()

        const option = { id: optId, text: optText }
        currentQ.options.push(option)
        currentOption = option
        if (isCorrect) {
          currentQ.mcAnswer = optId
        }
        continue
      }
    }

    // In PROMPT mode: Check for True / False statement options (a, b, c, d)
    if (currentQ.questionType === 'TRUE_FALSE') {
      const tfOptMatch = trimmed.match(/^(\*)?\s*([a-d])\s*[.:)]\s*(.*)$/i)
      if (tfOptMatch) {
        const isTrue = !!tfOptMatch[1]
        const subId = tfOptMatch[2].toLowerCase()
        const optText = tfOptMatch[3].trim()

        const option = { id: subId, text: optText }
        currentQ.options.push(option)
        currentOption = option
        currentQ.tfAnswers[subId] = isTrue
        continue
      }
    }

    // Dòng tiếp theo: thuộc phương án đang mở (phương án nhiều dòng) hoặc phần đề.
    // (Dòng tag đã được chặn ở khối phía trên nên không bao giờ rơi xuống đây.)
    if (currentOption) {
      currentOption.text = currentOption.text ? `${currentOption.text}\n${line}` : line
      continue
    }

    currentQ.promptLines.push(line)
  }

  // Metadata pending còn sót cuối file (tag sau phương án của câu cuối, không còn
  // câu kế tiếp): áp vào chính câu cuối, chỉ điền field còn trống — không nuốt mất.
  if (pendingMeta && currentQ) {
    fillMissingMetaFields(currentQ, pendingMeta)
    if (pendingPromptLines.length > 0) {
      currentQ.promptLines.push(...pendingPromptLines)
      pendingPromptLines = []
    }
    pendingMeta = null
  }

  flushCurrentQuestion()

  // Validate and ensure 1-based sequential numbering (1..N) without duplicates or gaps.
  // Standard Vietnamese MOET exams often restart numbering at [Câu 1] in each section (Phần I, II, III).
  // A homework in the database requires unique question_number across the entire exam.
  const seenNumbers = new Set()
  let needsRenumbering = false
  for (let i = 0; i < questions.length; i++) {
    const num = questions[i].questionNumber
    if (!num || isNaN(num) || num < 1 || seenNumbers.has(num)) {
      needsRenumbering = true
      break
    }
    seenNumbers.add(num)
  }

  if (needsRenumbering) {
    questions.forEach((q, idx) => {
      q.questionNumber = idx + 1
    })
  }

  return { questions, diagnostics }
}

/**
 * Kiểm tra lỗi khối hình trong một đoạn văn bản Markdown (đề / phương án / lời giải).
 * Dùng để chặn lưu đề có hình lỗi và hiển thị cảnh báo trong xem trước.
 */
export function validateQuestionDiagrams(question) {
  const errors = []
  const warnings = []
  const infos = []
  const add = (text, where) => {
    if (!text) return
    const res = validateDiagramsInText(text)
    res.errors.forEach(d => errors.push({ ...d, where }))
    res.warnings.forEach(d => warnings.push({ ...d, where }))
    res.infos.forEach(d => infos.push({ ...d, where }))
  }
  add(question.promptText, 'đề bài')
  ;(question.options || []).forEach(o => add(o.text, `phương án ${String(o.id).toUpperCase()}`))
  add(question.explanation, 'lời giải')
  return { errors, warnings, infos, hasError: errors.length > 0 }
}

/**
 * Formats a single structured question object back into standard Markdown
 */
export function formatQuestionToMarkdown(q) {
  if (!q) return ''

  const qNum = q.questionNumber || 1
  const rawType = (q.questionType || q.question_type || 'MULTIPLE_CHOICE').toUpperCase()
  const isTf = rawType === 'TRUE_FALSE' || rawType === 'TF'
  const isSa = rawType === 'SHORT_ANSWER' || rawType === 'SA'
  const isEssay = rawType === 'ESSAY' || rawType === 'TL'
  const isMc = !isTf && !isSa && !isEssay

  let diffTag = ''
  const rawDiff = (q.difficulty || '').toUpperCase()
  if (rawDiff === 'NHAN_BIET' || rawDiff === 'NB') diffTag = ' [NHAN_BIET]'
  else if (rawDiff === 'THONG_HIEU' || rawDiff === 'TH') diffTag = ' [THONG_HIEU]'
  else if (rawDiff === 'VAN_DUNG' || rawDiff === 'VD') diffTag = ' [VAN_DUNG]'
  else if (rawDiff === 'VAN_DUNG_CAO' || rawDiff === 'VDC') diffTag = ' [VAN_DUNG_CAO]'

  let headerTag = `[Câu ${qNum}]`
  if (isTf) headerTag = `[Câu ${qNum}] [TF]${diffTag}`
  else if (isSa) headerTag = `[Câu ${qNum}] [SA]${diffTag}`
  else if (isEssay) headerTag = `[Câu ${qNum}] [TL]${diffTag}`
  else headerTag = `[Câu ${qNum}]${diffTag}`

  const classTag = q.classTag || q.gradeTag || q.metadata?.classTag
  if (classTag) headerTag += ` [LỚP: ${String(classTag).trim()}]`

  const subjectTag = q.subjectTag || q.metadata?.subjectTag
  if (subjectTag) headerTag += ` [MÔN: ${String(subjectTag).trim()}]`

  const chapterTag = q.chapterTag || q.metadata?.chapterTag
  if (chapterTag) headerTag += ` [CHƯƠNG: ${String(chapterTag).trim()}]`

  const lessonTag = q.lessonTag || q.metadata?.lessonTag
  if (lessonTag) headerTag += ` [BÀI HỌC: ${String(lessonTag).trim()}]`

  const questionTypeTag = q.questionTypeTag || q.qbQuestionTypeName || q.qb_question_type_name || q.metadata?.questionTypeTag
  if (questionTypeTag) headerTag += ` [DẠNG BÀI: ${String(questionTypeTag).trim()}]`

  const lines = [headerTag]

  // Prompt text
  let promptText = (q.promptText || q.content || q.text || '').trim()
  if (!promptText && typeof q.prompt === 'string') {
    if (q.prompt.startsWith('{')) {
      try {
        const parsed = JSON.parse(q.prompt)
        promptText = (parsed.text || parsed.content || '').trim()
      } catch (e) {}
    } else {
      promptText = q.prompt.trim()
    }
  }

  if (promptText) {
    lines.push(promptText)
  }

  // Image placeholder
  if (q.imageUrl || q.hasImagePlaceholder) {
    lines.push('[Ảnh]')
  }

  // Options / Statements / Answers
  if (isMc) {
    let opts = q.options || []
    if ((!opts || opts.length === 0) && typeof q.prompt === 'string' && q.prompt.startsWith('{')) {
      try {
        const pObj = JSON.parse(q.prompt)
        if (pObj.options && pObj.options.length > 0) opts = pObj.options
      } catch (e) {}
    }
    if (Array.isArray(opts) && opts.length > 0) {
      opts.forEach((opt, idx) => {
        const optId = (typeof opt === 'object' && opt ? (opt.id || opt.key) : ['A', 'B', 'C', 'D'][idx] || String(idx + 1)).toUpperCase()
        const optText = (typeof opt === 'object' && opt ? (opt.text || '') : String(opt || '')).trim()
        const isCorrect = q.mcAnswer === optId || q.answerKey?.mc_answer === optId || opt.isCorrect === true
        lines.push(`${isCorrect ? '*' : ''}${optId}. ${optText}`)
      })
    } else {
      ['A', 'B', 'C', 'D'].forEach(optId => {
        const isCorrect = q.mcAnswer === optId
        lines.push(`${isCorrect ? '*' : ''}${optId}. `)
      })
    }
  } else if (isTf) {
    let statements = q.options || q.statements || []
    if ((!statements || statements.length === 0) && typeof q.prompt === 'string' && q.prompt.startsWith('{')) {
      try {
        const pObj = JSON.parse(q.prompt)
        if (pObj.statements && pObj.statements.length > 0) statements = pObj.statements
        else if (pObj.options && pObj.options.length > 0) statements = pObj.options
      } catch (e) {}
    }
    const tfAnswers = q.tfAnswers || q.answerKey?.tf_answers || {}
    const defaultKeys = ['a', 'b', 'c', 'd']

    if (Array.isArray(statements) && statements.length > 0) {
      statements.forEach((stmt, idx) => {
        const subId = (typeof stmt === 'object' && stmt ? (stmt.id || stmt.key) : defaultKeys[idx] || String(idx + 1)).toLowerCase()
        let stmtText = (typeof stmt === 'object' && stmt ? (stmt.text || stmt.content || '') : String(stmt || '')).trim()
        stmtText = stmtText.replace(/^[a-d]\s*[\)\.:]\s*/i, '').trim()
        const isTrue = tfAnswers[subId] === true || tfAnswers[subId] === 'true' || tfAnswers[subId] === 1 || stmt.isTrue === true
        lines.push(`${isTrue ? '*' : ''}${subId}) ${stmtText}`)
      })
    } else {
      defaultKeys.forEach(k => {
        const isTrue = tfAnswers[k] === true || tfAnswers[k] === 'true'
        lines.push(`${isTrue ? '*' : ''}${k}) `)
      })
    }
  } else if (isSa) {
    const saAnswer = q.saAnswer !== undefined && q.saAnswer !== null ? String(q.saAnswer).trim() : (q.answerKey?.sa_answer !== undefined ? String(q.answerKey.sa_answer).trim() : '')
    lines.push(`[Đáp án: ${saAnswer}]`)
    const tolerance = Number(q.saTolerance !== undefined ? q.saTolerance : (q.answerKey?.sa_tolerance || 0))
    if (tolerance > 0) {
      lines.push(`[Dung sai: ${tolerance}]`)
    }
  }
  // ESSAY: không emit [Đáp án:] và không emit đáp án số. Đáp án tự luận (nếu có)
  // chỉ là dữ liệu tham khảo, việc chấm do giáo viên thực hiện.

  // Explanation
  let explanation = (q.explanation || '').trim()
  if (!explanation && typeof q.prompt === 'string' && q.prompt.startsWith('{')) {
    try {
      const pObj = JSON.parse(q.prompt)
      explanation = (pObj.explanation || '').trim()
    } catch (e) {}
  }
  if (explanation) {
    lines.push('[Lời giải]')
    lines.push(explanation)
  }

  return lines.join('\n')
}

/**
 * Formats a full list of questions into partitioned MOET Exam Markdown
 */
export function formatExamToMarkdown(questions) {
  if (!questions || !Array.isArray(questions) || questions.length === 0) return ''

  const mc = questions.filter(q => {
    const t = (q.questionType || q.question_type || 'MULTIPLE_CHOICE').toUpperCase()
    return t === 'MULTIPLE_CHOICE' || t === 'MC'
  })
  const tf = questions.filter(q => {
    const t = (q.questionType || q.question_type || '').toUpperCase()
    return t === 'TRUE_FALSE' || t === 'TF'
  })
  const sa = questions.filter(q => {
    const t = (q.questionType || q.question_type || '').toUpperCase()
    return t === 'SHORT_ANSWER' || t === 'SA'
  })
  const essay = questions.filter(q => {
    const t = (q.questionType || q.question_type || '').toUpperCase()
    return t === 'ESSAY' || t === 'TL'
  })

  const sections = []

  if (mc.length > 0) {
    sections.push('=== PHẦN I: TRẮC NGHIỆM NHIỀU LỰA CHỌN (A, B, C, D) ===\n\n' + mc.map(formatQuestionToMarkdown).join('\n\n'))
  }
  if (tf.length > 0) {
    sections.push('=== PHẦN II: TRẮC NGHIỆM ĐÚNG / SAI (4 Ý a, b, c, d) ===\n\n' + tf.map(formatQuestionToMarkdown).join('\n\n'))
  }
  if (sa.length > 0) {
    sections.push('=== PHẦN III: TRẮC NGHIỆM TRẢ LỜI NGẮN (ĐIỀN SỐ) ===\n\n' + sa.map(formatQuestionToMarkdown).join('\n\n'))
  }
  if (essay.length > 0) {
    sections.push('=== PHẦN IV: TỰ LUẬN (ESSAY) ===\n\n' + essay.map(formatQuestionToMarkdown).join('\n\n'))
  }

  return sections.join('\n\n\n')
}
