import { renderSidebar, bindSidebarEvents } from '../components/sidebar.js'
import { renderNavbar } from '../components/navbar.js'
import { showToast } from '../components/toast.js'
import { autoBankSyncToastMessage } from '../utils/bank-sync-toast.js'
import { openModal, closeModal } from '../components/modal.js'
import { exportExamPdf, renderExamPdfBlob } from '../utils/exam-print.js'
import { toSafeAsciiFileName } from '../utils/homework-auto-pdf.js'
import { state } from '../state.js'
import { api } from '../api.js'
import { renderPdfViewer } from '../components/pdf-viewer.js'
import { renderMath, renderMarkdown, parseExamMarkdown, formatQuestionToMarkdown, formatExamToMarkdown, compressImage, validateQuestionDiagrams, MATH_TEMPLATE, CHEM_TEMPLATE, getDefaultQuestionPoints } from '../utils/exam-parser.js'
import { calculateExamRawMax, applyExamPreset, EXAM_PRESETS } from '../utils/scoring-engine.js'
import { isAdminProUI } from '../ui-flag.js'

if (typeof document !== 'undefined' && document.head) {
  import('../../css/admin-pro/pages/homework.css')
}

// In-memory state for building the answer matrix
let currentConfig = {
  mcCount: 12,  // Trắc nghiệm ABCD
  tfCount: 4,   // Trắc nghiệm Đúng/Sai (4 ý)
  saCount: 6   // Trả lời ngắn
}

// Interactive Exam State
let currentMode = 'INTERACTIVE' // 'INTERACTIVE' | 'PDF'
let interactiveMarkdown = MATH_TEMPLATE
let interactiveQuestions = []
let interactivePdfFile = null
let interactivePdfUrl = ''
let interactivePdfName = ''
let isInteractivePdfRemoved = false

// Initialize default parsed questions from MATH_TEMPLATE
try {
  interactiveQuestions = parseExamMarkdown(MATH_TEMPLATE).questions || []
} catch (e) {
  interactiveQuestions = []
}

// Store chosen answers relative to their sections:
// mcAnswers: { 1: 'A', 2: 'B', ... }
// tfAnswers: { 1: { a: true, b: false, ... }, ... }
// saAnswers: { 1: '9.8', ... }
let mcAnswers = {}
let tfAnswers = {}
let saAnswers = {}

function initAnswersState() {
  mcAnswers = {}
  tfAnswers = {}
  saAnswers = {}
}

// Initial call
initAnswersState()

export function resetCreateForm() {
  currentConfig.editingHomeworkId = null
  currentConfig.mcCount = 12
  currentConfig.tfCount = 4
  currentConfig.saCount = 6
  currentMode = 'INTERACTIVE'
  interactiveMarkdown = MATH_TEMPLATE
  interactiveQuestions = parseExamMarkdown(MATH_TEMPLATE).questions || []
  if (interactivePdfUrl && interactivePdfUrl.startsWith('blob:')) {
    URL.revokeObjectURL(interactivePdfUrl)
  }
  interactivePdfFile = null
  interactivePdfUrl = ''
  interactivePdfName = ''
  isInteractivePdfRemoved = false
  initAnswersState()
}

function escapeHtml(str) {
  if (!str) return ''
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;')
}

/* ==========================================================================
 * CUỘN VÙNG NỘI DUNG MÀN TẠO BÀI TẬP (interactive creator / sơ đồ câu hỏi)
 * - Xác định đúng vùng cuộn (scroll container) có overflow-y auto/scroll thật sự
 *   gần nhất chứa câu hỏi (thường là .interactive-creator-wrapper).
 * - Fallback null -> caller cuộn window (layout full trang).
 * - Cuộn tới câu tương ứng với offset hợp lý (tránh kẹt vào mép trên của container).
 * ========================================================================== */
const HW_QUESTION_SCROLL_OFFSET = 16

function prefersReducedMotion() {
  try {
    return Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  } catch (e) {
    return false
  }
}

function getInteractiveScrollContainer(target) {
  let scrollHost = target?.parentElement || null
  while (scrollHost) {
    const style = typeof window.getComputedStyle === 'function' ? window.getComputedStyle(scrollHost) : null
    const overflowY = (style && style.overflowY) || (scrollHost.style && scrollHost.style.overflowY) || ''
    const isScrollHost = overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay'
    const measurable = typeof scrollHost.scrollHeight === 'number' && typeof scrollHost.clientHeight === 'number'
    const canScroll = !measurable || scrollHost.scrollHeight > scrollHost.clientHeight + 1
    if (isScrollHost && canScroll) return scrollHost
    if (scrollHost === document.body || scrollHost === document.documentElement) break
    scrollHost = scrollHost.parentElement || null
  }
  return null
}

/**
 * Cuộn câu hỏi tương ứng vào đúng vùng cuộn nội dung của màn tạo bài.
 * Trả về scroll container đã dùng (hoặc null khi fallback window).
 */
function scrollToInteractiveQuestion(target) {
  const behavior = prefersReducedMotion() ? 'auto' : 'smooth'
  const scrollContainer = getInteractiveScrollContainer(target)

  if (scrollContainer) {
    const cRect = typeof scrollContainer.getBoundingClientRect === 'function' ? scrollContainer.getBoundingClientRect() : { top: 0 }
    const tRect = typeof target.getBoundingClientRect === 'function' ? target.getBoundingClientRect() : { top: 0 }
    const topOffset = (tRect.top || 0) - (cRect.top || 0) + (scrollContainer.scrollTop || 0) - HW_QUESTION_SCROLL_OFFSET
    const top = Math.max(0, topOffset)
    if (typeof scrollContainer.scrollTo === 'function') scrollContainer.scrollTo({ top, behavior })
    else scrollContainer.scrollTop = top
    return scrollContainer
  }

  const tRect = typeof target.getBoundingClientRect === 'function' ? target.getBoundingClientRect() : { top: 0 }
  const topOffset = (tRect.top || 0) + (window.pageYOffset || window.scrollY || 0) - HW_QUESTION_SCROLL_OFFSET
  if (typeof window.scrollTo === 'function') window.scrollTo({ top: Math.max(0, topOffset), behavior })
}

function showAutoBankSyncToast(summary) {
  const msg = autoBankSyncToastMessage(summary)
  if (!msg) return
  // Cảnh báo thường dài và trang chuyển sang danh sách bài tập ngay sau khi lưu: giữ lâu hơn để kịp đọc.
  showToast(msg.text, msg.type, msg.type === 'warning' ? { duration: 12000 } : {})
}

/* ==========================================================================
 * KIỂM TRA LỖI KHỐI HÌNH (bbt / graph / geo3d)
 * - Lỗi  ⇒ không cho lưu đề (hình sai/không vẽ được).
 * - Cảnh báo ⇒ hiển thị để giáo viên tự kiểm tra.
 * ========================================================================== */

/**
 * Gom lỗi/cảnh báo của khối hình theo từng câu hỏi.
 * @returns {Array<{questionNumber:number, index:number, errors:Array, warnings:Array, infos:Array}>}
 */
function collectDiagramIssues(questions) {
  const list = []
  ;(questions || []).forEach((q, idx) => {
    const res = validateQuestionDiagrams(q)
    if (!res.errors.length && !res.warnings.length && !res.infos.length) return
    list.push({
      questionNumber: q.questionNumber || (idx + 1),
      index: idx,
      errors: res.errors,
      warnings: res.warnings,
      infos: res.infos
    })
  })
  return list
}

/** Kiểm tra toàn bộ đề trước khi lưu: trả về danh sách lỗi (nếu có). */
function getBlockingDiagramErrors(questions) {
  return collectDiagramIssues(questions).filter(item => item.errors.length > 0)
}

/** HTML hiển thị chẩn đoán khối hình cho một câu hỏi. */
function renderDiagramIssuesHtml(q, idx) {
  const res = validateQuestionDiagrams(q)
  if (!res.errors.length && !res.warnings.length && !res.infos.length) return ''
  const item = (d, sev) => `
    <li style="margin:2px 0;">
      <span style="font-weight:700;">${escapeHtml(d.code || '')}</span>
      ${d.where ? `<span style="color:#64748b;">(${escapeHtml(d.where)})</span> ` : ''}
      ${escapeHtml(d.message || '')}
      ${d.line ? `<span style="color:#64748b;">— dòng ${d.line}</span>` : ''}
    </li>`
  const box = (title, items, color, bg, border) => `
    <div style="margin:6px 0;padding:6px 9px;border-radius:6px;background:${bg};border:1px solid ${border};">
      <div style="font-weight:700;font-size:11.5px;color:${color};margin-bottom:2px;">${title}</div>
      <ul style="margin:0;padding-left:16px;font-size:11.5px;color:#334155;">${items.join('')}</ul>
    </div>`
  let html = ''
  if (res.errors.length) {
    html += box(`Lỗi khối hình (${res.errors.length}) — không thể lưu đề khi còn lỗi`,
      res.errors.map(d => item(d, 'error')), '#b91c1c', '#fef2f2', '#fecaca')
  }
  if (res.warnings.length) {
    html += box(`Cảnh báo khối hình (${res.warnings.length}) — nên kiểm tra lại`,
      res.warnings.map(d => item(d, 'warning')), '#b45309', '#fffbeb', '#fde68a')
  }
  if (res.infos.length) {
    html += box(`Thông tin khối hình (${res.infos.length})`,
      res.infos.map(d => item(d, 'info')), '#0369a1', '#f0f9ff', '#bae6fd')
  }
  return `<div class="interactive-q-diagram-issues" data-qindex="${idx}">${html}</div>`
}

function renderInteractiveCardsHtml() {
  if (!interactiveQuestions || interactiveQuestions.length === 0) {
    return `
      <div style="background:#ffffff; border:1px dashed #cbd5e1; border-radius:10px; padding:30px; text-align:center; color:#64748b;">
        <i class="fa-solid fa-file-lines" style="font-size:36px; color:#cbd5e1; margin-bottom:10px; display:block;"></i>
        <div style="font-weight:600; font-size:14px; margin-bottom:4px;">Chưa có câu hỏi nào được bóc tách</div>
        <div style="font-size:12px;">${isAdminProUI() ? 'Dán đề hoặc tải file .md ở khung "Nội dung Markdown" bên phải — đề sẽ được phân tích và hiện ở đây.' : 'Nhập nội dung vào khung soạn thảo ở trên và bấm "Phân tích & Xem trước", hoặc bấm "Mẫu Toán" / "Mẫu Hóa".'}</div>
      </div>
    `
  }

  const rawMax = calculateExamRawMax(interactiveQuestions)
  const isStandard10 = Math.abs(rawMax - 10.0) < 1e-4

  return `
    <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:10px; padding:12px 14px; margin-bottom:12px;">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px; flex-wrap:wrap; gap:8px;">
        <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
          <span style="font-weight:700; font-size:13.5px; color:#0f172a;">
            <i class="fa-solid fa-list-check" style="color:#10b981;"></i> Danh sách câu hỏi (${interactiveQuestions.length} câu)
          </span>
          <span id="raw-max-points-badge" class="badge" style="background:${isStandard10 ? '#dcfce7' : '#eff6ff'}; color:${isStandard10 ? '#16a34a' : '#0284c7'}; border:1px solid ${isStandard10 ? '#bbf7d0' : '#bfdbfe'}; font-weight:700; font-size:12px; padding:3px 8px; border-radius:6px;">
            <i class="fa-solid ${isStandard10 ? 'fa-circle-check' : 'fa-calculator'}"></i> Tổng điểm thô: <strong>${rawMax}đ</strong> ${isStandard10 ? '(Chuẩn 10.0đ)' : '→ Tự động quy đổi thang 10'}
          </span>
        </div>
        <span style="font-size:11.5px; color:#0284c7; background:#e0f2fe; padding:3px 10px; border-radius:10px; font-weight:600;">
          <i class="fa-solid fa-paste"></i> Mẹo: Bấm nút "Sửa MD" để sửa từng câu, hoặc dán ảnh vào câu hỏi
        </span>
      </div>

      <!-- Quick Point Presets Toolbar -->
      <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap; font-size:12px; border-top:1px dashed #cbd5e1; padding-top:8px;">
        <span style="font-weight:600; color:#64748b; margin-right:4px;">
          <i class="fa-solid fa-wand-magic-sparkles" style="color:#8b5cf6;"></i> Mẫu phân bổ điểm:
        </span>
        <button type="button" class="btn-apply-preset" data-preset="THPT_TOAN" style="padding:3px 8px; border-radius:5px; background:#ffffff; border:1px solid #cbd5e1; font-size:11.5px; font-weight:600; color:#334155; cursor:pointer; display:inline-flex; align-items:center; gap:4px;" title="12 Trắc nghiệm (0.25đ) + 4 Đúng/Sai (1.0đ) + 6 Điền khuyết (0.5đ) = 10đ">
          THPT Toán (12-4-6)
        </button>
        <button type="button" class="btn-apply-preset" data-preset="THPT_KHTN" style="padding:3px 8px; border-radius:5px; background:#ffffff; border:1px solid #cbd5e1; font-size:11.5px; font-weight:600; color:#334155; cursor:pointer; display:inline-flex; align-items:center; gap:4px;" title="18 Trắc nghiệm (0.25đ) + 4 Đúng/Sai (1.0đ) + 6 Điền khuyết (0.25đ) = 10đ">
          THPT KHTN (18-4-6)
        </button>
        <button type="button" class="btn-apply-preset" data-preset="EQUAL_10" style="padding:3px 8px; border-radius:5px; background:#ffffff; border:1px solid #cbd5e1; font-size:11.5px; font-weight:600; color:#334155; cursor:pointer; display:inline-flex; align-items:center; gap:4px;" title="Chia đều 10 điểm cho toàn bộ số câu trong đề">
          Chia đều 10đ
        </button>
        <button type="button" class="btn-apply-preset" data-preset="EQUAL_1" style="padding:3px 8px; border-radius:5px; background:#ffffff; border:1px solid #cbd5e1; font-size:11.5px; font-weight:600; color:#334155; cursor:pointer; display:inline-flex; align-items:center; gap:4px;" title="Mỗi câu 1 điểm (Hệ thống tự động quy đổi thang 10 khi nộp)">
          1.0đ / câu
        </button>
      </div>
    </div>

    ${interactiveQuestions.map((q, idx) => {
      const qIndex = idx
      const qNum = q.questionNumber || (idx + 1)
      const typeLabel = q.questionType === 'MULTIPLE_CHOICE'
        ? 'Phần I: Trắc nghiệm ABCD'
        : (q.questionType === 'TRUE_FALSE' ? 'Phần II: Đúng / Sai' : (q.questionType === 'ESSAY' ? 'Phần IV: Tự luận' : 'Phần III: Trả lời ngắn'))
      const typeColor = q.questionType === 'MULTIPLE_CHOICE'
        ? '#0066cc'
        : (q.questionType === 'TRUE_FALSE' ? '#0284c7' : (q.questionType === 'ESSAY' ? '#9333ea' : '#4f46e5'))

      return `
        <div class="interactive-q-card" data-qindex="${qIndex}" data-qnum="${qNum}" tabindex="0">
          <div class="interactive-q-header">
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              <span class="badge" style="background:${typeColor}15; color:${typeColor}; font-weight:700; font-size:12px;">
                ${typeLabel}
              </span>
              <span style="font-weight:700; font-size:14px; color:#0f172a;">Câu ${qNum}</span>
            </div>
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              <button type="button" class="btn-edit-q-md btn-secondary" data-qindex="${qIndex}" data-qnum="${qNum}" title="Chỉnh sửa cú pháp Markdown của Câu ${qNum}" style="padding:4px 10px; font-size:12px; font-weight:600; border-radius:6px; background:#eff6ff; color:#0284c7; border:1px solid #bfdbfe; cursor:pointer; display:inline-flex; align-items:center; gap:4px; transition:all 0.15s ease;">
                <i class="fa-solid fa-pen-to-square"></i> Sửa MD
              </button>
              <div style="font-size:12px; color:#64748b; display:flex; align-items:center; gap:5px;">
                <span>Điểm:</span>
                <input type="number" step="0.25" min="0" value="${q.points || getDefaultQuestionPoints(q.questionType)}" data-qindex="${qIndex}" data-qnum="${qNum}" class="q-points-input" style="width:55px; padding:2px 6px; font-size:12px; border:1px solid #cbd5e1; border-radius:4px;">
              </div>
            </div>
          </div>

          <!-- Prompt Text with KaTeX & Markdown -->
          <div class="interactive-q-prompt">${renderMarkdown(q.promptText || '')}</div>

          <!-- Chẩn đoán khối hình (lỗi / cảnh báo / thông tin) -->
          ${renderDiagramIssuesHtml(q, qIndex)}

          <!-- Image Area (Dropzone or Attached Image) -->
          <div style="margin:10px 0 14px 0;">
            ${q.imageUrl ? `
              <div style="position:relative; display:inline-block; max-width:100%;">
                <img src="${q.imageUrl}" alt="Câu ${qNum}" class="interactive-q-image" style="margin:0;">
                <button type="button" class="btn-remove-q-image" data-qindex="${qIndex}" data-qnum="${qNum}" style="position:absolute; top:8px; right:8px; background:rgba(239,68,68,0.9); color:#ffffff; border:none; border-radius:6px; padding:4px 8px; font-size:11px; cursor:pointer; font-weight:600; display:inline-flex; align-items:center; gap:4px; box-shadow:0 2px 6px rgba(0,0,0,0.2);">
                  <i class="fa-solid fa-trash"></i> Xóa ảnh
                </button>
              </div>
            ` : `
              <div class="image-paste-zone" data-qindex="${qIndex}" data-qnum="${qNum}" tabindex="0" title="Nhấp vào đây và bấm Ctrl+V để dán ảnh chụp màn hình, hoặc bấm để tải ảnh từ máy">
                <input type="file" accept="image/*" class="q-image-file-input" data-qindex="${qIndex}" data-qnum="${qNum}" style="display:none;">
                <i class="fa-regular fa-image" style="font-size:22px; color:#94a3b8; margin-bottom:4px; display:block;"></i>
                <div style="font-size:12px; font-weight:600; color:#334155; margin-bottom:2px;">
                  Chèn hình ảnh cho Câu ${qNum}
                </div>
                <div style="font-size:11px; color:#64748b;">
                  Kéo thả ảnh vào đây, hoặc <span style="color:#0066cc; font-weight:600; text-decoration:underline;">chọn từ máy</span>, hoặc bấm <strong>Ctrl + V</strong> để dán ảnh chụp
                </div>
              </div>
            `}
          </div>

          <!-- Options Preview -->
          ${q.questionType === 'MULTIPLE_CHOICE' ? `
            <div class="exam-options-grid grid-2col">
              ${(q.options || []).map(opt => {
                const isCorrect = q.mcAnswer === opt.id
                return `
                  <div class="exam-option-card ${isCorrect ? 'selected' : ''}" data-qindex="${qIndex}" data-qnum="${qNum}" data-optid="${opt.id}" style="${isCorrect ? 'border-color:#16a34a; background:#f0fdf4; color:#15803d;' : ''}">
                    <div class="exam-opt-badge" style="${isCorrect ? 'background:#16a34a; color:#ffffff;' : ''}">${opt.id}</div>
                    <div style="flex:1 1 auto; line-height:1.5;">${renderMarkdown(opt.text || '')}</div>
                    ${isCorrect ? '<i class="fa-solid fa-circle-check" style="color:#16a34a; font-size:16px;"></i>' : ''}
                  </div>
                `
              }).join('')}
            </div>
          ` : (q.questionType === 'TRUE_FALSE' ? `
            <div style="display:flex; flex-direction:column; gap:6px; margin-bottom:10px;">
              ${(q.options || []).map(sub => {
                const isTrue = q.tfAnswers && q.tfAnswers[sub.id] === true
                return `
                  <div class="tf-statement-row" data-qindex="${qIndex}" data-subid="${sub.id}">
                    <div class="tf-statement-text" style="line-height:1.5;">
                      <strong>${sub.id})</strong> ${renderMarkdown(sub.text || '')}
                    </div>
                    <div class="tf-toggle-btns">
                      <span class="badge" style="${isTrue ? 'background:#16a34a; color:#ffffff;' : 'background:#dc2626; color:#ffffff;'} font-weight:700; padding:3px 10px; font-size:11px;">
                        ${isTrue ? 'ĐÚNG' : 'SAI'}
                      </span>
                    </div>
                  </div>
                `
              }).join('')}
            </div>
          ` : (q.questionType === 'ESSAY' ? `
            <div style="background:#faf5ff; border:1px solid #e9d5ff; border-radius:8px; padding:10px 14px; margin-bottom:10px; color:#6b21a8; font-size:12.5px; font-weight:600; display:flex; align-items:center; gap:8px;">
              <i class="fa-solid fa-pen-to-square"></i> Câu tự luận — học sinh trả lời bằng văn bản, giáo viên chấm thủ công. Không cần đáp án số.
            </div>
          ` : `
            <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:8px; padding:10px 14px; margin-bottom:10px; display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:10px;">
              <div style="font-size:13px; font-weight:600; color:#334155;">
                <i class="fa-solid fa-key" style="color:#4f46e5;"></i> Đáp án đúng: <span style="color:#15803d; font-family:monospace; font-size:14px; background:#dcfce7; padding:2px 8px; border-radius:4px;">${escapeHtml(q.saAnswer || 'Chưa nhập')}</span>
              </div>
              <div style="font-size:12px; color:#64748b;">
                Dung sai cho phép: <strong>&plusmn; ${q.saTolerance || 0}</strong>
              </div>
            </div>
          `))}

          <!-- Explanation (Lời giải) -->
          ${q.explanation ? `
            <div style="background:#f1f5f9; border-left:3px solid #0284c7; border-radius:0 8px 8px 0; padding:8px 12px; margin-top:8px; font-size:12.5px; color:#334155; line-height:1.5;">
              <strong style="color:#0284c7; display:flex; align-items:center; gap:4px; margin-bottom:3px;">
                <i class="fa-solid fa-lightbulb"></i> Lời giải chi tiết:
              </strong>
              <div>${renderMarkdown(q.explanation)}</div>
            </div>
          ` : ''}
        </div>
      `
    }).join('')}
  `
}

function renderInteractivePdfAttachmentHtml() {
  const hasFile = !!(interactivePdfFile || interactivePdfUrl)
  const fileName = interactivePdfFile ? interactivePdfFile.name : (interactivePdfName || 'Tep_Dinh_Kem.pdf')
  const fileSizeText = interactivePdfFile ? ` (${(interactivePdfFile.size / (1024 * 1024)).toFixed(2)} MB)` : ''

  return `
    <div class="interactive-pdf-attachment-bar" style="background:#ffffff; border:1px solid ${hasFile ? '#bfdbfe' : '#e2e8f0'}; border-radius:10px; padding:10px 14px; margin-bottom:12px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; box-shadow:0 2px 6px rgba(0,0,0,0.02);">
      <input type="file" id="hw-interactive-pdf-input" accept=".pdf" style="display:none;">
      
      <div style="display:flex; align-items:center; gap:10px; min-width:0; flex:1 1 auto; overflow:hidden;">
        <div style="width:36px; height:36px; border-radius:8px; background:${hasFile ? '#eff6ff' : '#f8fafc'}; color:${hasFile ? '#ef4444' : '#94a3b8'}; display:flex; align-items:center; justify-content:center; font-size:18px; flex-shrink:0; border:1px solid ${hasFile ? '#dbeafe' : '#e2e8f0'};">
          <i class="fa-solid fa-file-pdf"></i>
        </div>
        <div style="min-width:0; overflow:hidden;">
          ${hasFile ? `
            <div style="font-weight:700; font-size:13px; color:#0f172a; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${escapeHtml(fileName)}">
              ${escapeHtml(fileName)}<span style="font-size:11.5px; font-weight:normal; color:#64748b;">${fileSizeText}</span>
            </div>
            <div style="font-size:11px; color:#059669; display:flex; align-items:center; gap:4px; margin-top:2px;">
              <i class="fa-solid fa-circle-check"></i> ${interactivePdfFile ? 'Đã chọn file từ máy (sẽ upload khi lưu bài tập)' : 'File PDF đính kèm của bài tập'}
            </div>
          ` : `
            <div style="font-weight:600; font-size:13px; color:#334155;">
              Đính kèm file PDF đề bài (Tùy chọn)
            </div>
            <div style="font-size:11px; color:#64748b; margin-top:1px;">
              Giúp học sinh có thể xem hoặc tải file PDF đề bài gốc về máy trong lúc làm bài
            </div>
          `}
        </div>
      </div>

      <div style="display:flex; align-items:center; gap:8px; flex-shrink:0; flex-wrap:nowrap;">
        ${hasFile ? `
          <button type="button" class="btn-secondary" id="btn-preview-interactive-pdf" style="padding:6px 12px; font-size:12px; font-weight:600; border-radius:6px; background:#eff6ff; color:#0066cc; border:1px solid #bfdbfe; cursor:pointer; display:inline-flex; align-items:center; gap:5px;" title="Xem trước file PDF">
            <i class="fa-solid fa-eye"></i> Xem preview
          </button>
          <button type="button" class="btn-secondary" id="btn-change-interactive-pdf" style="padding:6px 10px; font-size:12px; font-weight:600; border-radius:6px; cursor:pointer; display:inline-flex; align-items:center; gap:5px;" title="Chọn file PDF khác">
            <i class="fa-solid fa-arrow-rotate-right"></i> Đổi file
          </button>
          <button type="button" class="btn-secondary" id="btn-remove-interactive-pdf" style="padding:6px 10px; font-size:12px; font-weight:600; border-radius:6px; color:#dc2626; border-color:#fca5a5; background:#fff1f2; cursor:pointer; display:inline-flex; align-items:center; gap:5px;" title="Xóa file PDF đính kèm">
            <i class="fa-solid fa-trash"></i> Xóa
          </button>
        ` : `
          <button type="button" class="btn-secondary" id="btn-select-interactive-pdf" style="padding:6px 14px; font-size:12.5px; font-weight:600; border-radius:6px; background:#f0f9ff; color:#0284c7; border:1px solid #bae6fd; cursor:pointer; display:inline-flex; align-items:center; gap:6px;">
            <i class="fa-solid fa-cloud-arrow-up"></i> Tải file PDF
          </button>
        `}
      </div>
    </div>
  `
}

function openPdfPreviewModal(pdfUrl, fileName) {
  if (!pdfUrl) {
    showToast('Chưa có file PDF nào để xem trước!', 'warning')
    return
  }

  const modalBodyHtml = `
    <div style="display:flex; flex-direction:column; height:72vh; width:100%; box-sizing:border-box;">
      <div id="interactive-pdf-modal-container" class="pdf-viewer-container" style="flex:1; display:flex; flex-direction:column; border:1px solid #cbd5e1; border-radius:10px; overflow:hidden; background:#f8fafc; position:relative; box-shadow:0 4px 12px rgba(0,0,0,0.05);">
        <div class="pdf-toolbar" style="display:flex; justify-content:space-between; align-items:center; padding:8px 14px; background:#f1f5f9; border-bottom:1px solid #cbd5e1; flex-shrink:0; flex-wrap:nowrap; gap:10px;">
          <div style="font-weight:700; font-size:13px; color:#0f172a; display:flex; align-items:center; gap:8px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; min-width:0; flex:1 1 auto;">
            <i class="fa-solid fa-file-pdf" style="color:#ef4444; font-size:16px; flex-shrink:0;"></i>
            <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${escapeHtml(fileName || 'Xem_Truoc_De_Bai.pdf')}">${escapeHtml(fileName || 'Xem_Truoc_De_Bai.pdf')}</span>
          </div>
          <div style="display:flex; align-items:center; gap:8px; flex-shrink:0; flex-wrap:nowrap;">
            <div class="pdf-controls-slot" style="display:flex; align-items:center; flex-shrink:0;"></div>
            <a href="${pdfUrl}" download="${escapeHtml(fileName || 'De_Bai.pdf')}" target="_blank" rel="noopener noreferrer" class="btn-secondary" style="padding:5px 12px; font-size:12px; font-weight:600; border-radius:6px; background:#eff6ff; color:#0066cc; border:1px solid #bfdbfe; cursor:pointer; display:inline-flex; align-items:center; gap:5px; text-decoration:none;" title="Tải file về máy">
              <i class="fa-solid fa-download"></i> Tải về
            </a>
          </div>
        </div>
        <div id="interactive-modal-pdf-viewport" class="pdf-iframe-wrapper" style="flex:1; width:100%; height:100%; min-height:0; position:relative; overflow:hidden; background:#334155; display:flex; justify-content:center; align-items:center;"></div>
      </div>
    </div>
  `

  openModal(`Xem trước File PDF Đề bài`, modalBodyHtml, null)
  const mc = document.querySelector('#modal-container .modal-content')
  if (mc) mc.style.maxWidth = '920px'

  setTimeout(() => {
    const viewport = document.getElementById('interactive-modal-pdf-viewport')
    if (viewport) {
      renderPdfViewer(viewport, pdfUrl)
    }
  }, 60)
}

function bindInteractivePdfEvents() {
  const fileInput = document.getElementById('hw-interactive-pdf-input')
  const selectBtn = document.getElementById('btn-select-interactive-pdf')
  const changeBtn = document.getElementById('btn-change-interactive-pdf')
  const removeBtn = document.getElementById('btn-remove-interactive-pdf')
  const previewBtn = document.getElementById('btn-preview-interactive-pdf')

  selectBtn?.addEventListener('click', () => fileInput?.click())
  changeBtn?.addEventListener('click', () => fileInput?.click())

  fileInput?.addEventListener('change', (e) => {
    const file = e.target.files?.[0]
    if (file && file.type === 'application/pdf') {
      interactivePdfFile = file
      interactivePdfName = file.name
      isInteractivePdfRemoved = false
      if (interactivePdfUrl && interactivePdfUrl.startsWith('blob:')) {
        URL.revokeObjectURL(interactivePdfUrl)
      }
      interactivePdfUrl = URL.createObjectURL(file)
      
      const container = document.getElementById('interactive-pdf-attachment-container')
      if (container) {
        container.innerHTML = renderInteractivePdfAttachmentHtml()
        bindInteractivePdfEvents()
      }
      showToast(`Đã chọn file PDF: ${file.name}`, 'success')
    }
  })

  removeBtn?.addEventListener('click', () => {
    if (interactivePdfUrl && interactivePdfUrl.startsWith('blob:')) {
      URL.revokeObjectURL(interactivePdfUrl)
    }
    interactivePdfFile = null
    interactivePdfUrl = ''
    interactivePdfName = ''
    isInteractivePdfRemoved = true
    if (fileInput) fileInput.value = ''

    const container = document.getElementById('interactive-pdf-attachment-container')
    if (container) {
      container.innerHTML = renderInteractivePdfAttachmentHtml()
      bindInteractivePdfEvents()
    }
    showToast('Đã gỡ bỏ file PDF đính kèm!', 'info')
  })

  previewBtn?.addEventListener('click', () => {
    if (interactivePdfUrl) {
      openPdfPreviewModal(interactivePdfUrl, interactivePdfName || interactivePdfFile?.name)
    } else {
      showToast('Chưa có file PDF để xem trước!', 'warning')
    }
  })
}

/** Khối xem/tải file PDF đề bài (dùng chung cho giao diện cũ và Pro). */
function renderPdfViewerBlock(hw, isEdit, pdfDownloadUrl, pdfDownloadName) {
  return `
      <!-- PDF VIEWER CONTAINER (ORIGINAL) -->
      <div class="pdf-viewer-container" style="box-shadow: 0 4px 12px rgba(0,0,0,0.05); border:1px solid #cbd5e1; display:flex; flex-direction:column; overflow:hidden;">
        <div class="pdf-toolbar" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:nowrap; gap:10px; margin-bottom:12px; padding:8px 14px; box-sizing:border-box;">
          <div style="font-weight:700; color:#0f172a; display:flex; align-items:center; gap:8px; min-width:0; flex:1 1 auto; overflow:hidden;">
            <i class="fa-solid fa-file-pdf" style="color:#ef4444; font-size:18px; flex-shrink:0;"></i>
            <span id="pdf-viewer-title" style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:13px;" title="${hw?.pdfPath || 'Chưa chọn file PDF'}">${hw?.pdfPath ? (hw.pdfPath.split('/').pop() || hw.pdfPath) : 'Chưa chọn file PDF'}</span>
          </div>
          <div style="display:flex; align-items:center; gap:8px; flex-shrink:0; flex-wrap:nowrap;">
            <div class="pdf-controls-slot" style="display:flex; align-items:center; flex-shrink:0;"></div>
            <input type="file" id="hw-pdf-file" accept=".pdf" style="display:none;">
            <button class="btn-primary" type="button" onclick="document.getElementById('hw-pdf-file').click()" style="width:auto !important; white-space:nowrap; flex-shrink:0; padding:6px 12px; font-size:12px; height:32px; line-height:1; display:inline-flex; align-items:center; gap:5px; cursor:pointer; box-shadow:none; border-radius:6px;">
              <i class="fa-solid fa-upload"></i> Chọn file PDF
            </button>
            <a id="download-hw-pdf-btn" href="${pdfDownloadUrl || '#'}" download="${pdfDownloadName}" target="_blank" rel="noopener noreferrer" style="width:auto !important; white-space:nowrap; flex-shrink:0; padding:6px 12px; font-size:12px; height:32px; box-sizing:border-box; line-height:1; display:inline-flex; align-items:center; gap:5px; text-decoration:none; ${pdfDownloadUrl ? 'background:#eff6ff; color:#0066cc; border:1px solid #bfdbfe; cursor:pointer;' : 'background:#f8fafc; color:#94a3b8; border:1px solid #e2e8f0; cursor:not-allowed; opacity:0.7;'} border-radius:6px; font-weight:600; transition:all 0.2s;" title="${pdfDownloadUrl ? `Tải file PDF: ${pdfDownloadName}` : 'Chưa có file PDF để tải xuống'}">
              <i class="fa-solid fa-download"></i> Tải file PDF
            </a>
          </div>
        </div>

        <div id="pdf-preview-container" class="pdf-iframe-wrapper" style="flex-grow:1; display:flex; height:calc(100vh - 180px); background:#f8fafc; border:1px dashed #cbd5e1; border-radius:8px; justify-content:center; align-items:center; overflow-y:auto; -webkit-overflow-scrolling:touch; touch-action:pan-x pan-y; position:relative;">
          <iframe id="pdf-preview-iframe" src="${isEdit && hw?.pdfUrl ? hw.pdfUrl.replace(/https?:\/\/kong:8000/g, import.meta.env.VITE_SUPABASE_URL || 'http://localhost:54321') : ''}" style="width:100%; height:100%; min-height:100%; border:none; background:#f8fafc; -webkit-overflow-scrolling:touch; ${isEdit && hw?.pdfUrl ? '' : 'display:none;'}"></iframe>
          ${!(isEdit && hw?.pdfUrl) ? `
            <div id="pdf-placeholder" style="color:#64748b; text-align:center; padding:20px;">
              <i class="fa-regular fa-file-pdf" style="font-size:48px; color:#cbd5e1; margin-bottom:12px; display:block;"></i>
              <span style="font-size:13px;">Vui lòng chọn file đề bài PDF để xem trước</span>
            </div>
          ` : ''}
        </div>
      </div>
    `
}

function renderLeftColumn(hw, isEdit, pdfDownloadUrl, pdfDownloadName) {
  return `
    <div style="margin-bottom:12px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
      <div class="exam-mode-switch">
        <button type="button" class="exam-mode-tab ${currentMode === 'INTERACTIVE' ? 'active' : ''}" id="btn-mode-interactive">
          <i class="fa-solid fa-wand-magic-sparkles" style="color:#0284c7;"></i> Đề thi Tương tác (Toán & Hóa)
        </button>
        <button type="button" class="exam-mode-tab ${currentMode === 'PDF' ? 'active' : ''}" id="btn-mode-pdf">
          <i class="fa-solid fa-file-pdf" style="color:#ef4444;"></i> Đề bài qua file PDF
        </button>
      </div>

      ${currentMode === 'INTERACTIVE' ? `
        <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
          <button type="button" class="btn-secondary" id="btn-load-math-tpl" style="padding:5px 10px; font-size:12px; border-radius:6px; cursor:pointer;" title="Nạp nội dung đề mẫu môn Toán">
            <i class="fa-solid fa-square-root-variable" style="color:#0284c7;"></i> Mẫu Toán
          </button>
          <button type="button" class="btn-secondary" id="btn-load-chem-tpl" style="padding:5px 10px; font-size:12px; border-radius:6px; cursor:pointer;" title="Nạp nội dung đề mẫu môn Hóa học">
            <i class="fa-solid fa-flask" style="color:#10b981;"></i> Mẫu Hóa
          </button>
          <button type="button" class="btn-secondary" id="btn-import-md-file" style="padding:5px 10px; font-size:12px; border-radius:6px; cursor:pointer;" title="Nhập 1 file .md soạn theo quy chuẩn (tự nhận câu hỏi, đáp án, hình ảnh)">
            <i class="fa-solid fa-file-arrow-up" style="color:#7c3aed;"></i> Nhập file .md
          </button>
          <input type="file" id="hw-md-file-input" accept=".md,.markdown,.txt" style="display:none;">
          <button type="button" class="btn-primary" id="btn-parse-markdown" style="padding:5px 12px; font-size:12px; border-radius:6px; cursor:pointer; background:linear-gradient(135deg, #0284c7, #0066cc);">
            <i class="fa-solid fa-bolt"></i> Phân tích & Xem trước
          </button>
          <button type="button" class="btn-secondary" id="btn-export-exam-pdf" style="width:auto; padding:5px 10px; font-size:12px; border-radius:6px; cursor:pointer;" title="Xuất đề ra PDF (in qua trình duyệt, chọn Lưu dưới dạng PDF)">
            <i class="fa-solid fa-file-pdf" style="color:#dc2626;"></i> Xuất PDF
          </button>
        </div>
      ` : ''}
    </div>

    ${currentMode === 'INTERACTIVE' ? `
      <!-- INTERACTIVE MARKDOWN & QUESTION PREVIEW -->
      <div class="interactive-creator-wrapper" style="display:flex; flex-direction:column; gap:14px; height:calc(100vh - 180px); overflow-y:auto; padding-right:6px;">
        
        <!-- Attached PDF Section in Interactive Mode -->
        <div id="interactive-pdf-attachment-container">
          ${renderInteractivePdfAttachmentHtml()}
        </div>

        <!-- Collapsible Markdown Input Box -->
        <div class="card" style="margin:0; padding:14px; border:1px solid #cbd5e1; border-radius:10px; background:#ffffff;">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
            <span style="font-weight:700; font-size:13px; color:#1e293b; display:flex; align-items:center; gap:6px;">
              <i class="fa-solid fa-code" style="color:#0284c7;"></i> Nội dung Đề thi Text / Markdown (Toán & Hóa):
            </span>
            <span style="font-size:11px; color:#64748b;">
              Công thức: <code>$...$</code>, Hóa học: <code>$\\ce{...}$</code>, Ảnh: <code>[Ảnh]</code>
            </span>
          </div>
          <textarea id="hw-markdown-input" class="form-input" style="width:100%; height:180px; font-family:monospace; font-size:12px; line-height:1.5; padding:10px; resize:vertical; background:#f8fafc; border:1px solid #cbd5e1; border-radius:8px;">${interactiveMarkdown}</textarea>
        </div>

        <!-- Parsed Questions Cards List -->
        <div id="interactive-preview-container">
          ${renderInteractiveCardsHtml()}
        </div>
      </div>
    ` : renderPdfViewerBlock(hw, isEdit, pdfDownloadUrl, pdfDownloadName)}
  `
}

/* ==========================================================================
 * GIAO DIỆN PRO — BƯỚC 2 "ĐỀ BÀI": Markdown ⇄ Xem trước + Sơ đồ câu + Kiểm tra lỗi
 * ========================================================================== */

// Trạng thái phân tích Markdown (Pro): nội dung đã phân tích gần nhất & thời điểm.
let proLastParsedMarkdown = null
let proLastParsedAt = null
// Lỗi KaTeX phát hiện từ DOM sau khi render: { [qIndex]: string[] }
let proKatexErrors = {}
// Tên file .md vừa tải (chỉ để hiển thị)
let proMdFileName = ''

/** Đếm dấu $ không bị escape (\$) — số lẻ nghĩa là công thức chưa đóng. */
function hasUnbalancedDollar(text) {
  if (!text || typeof text !== 'string') return false
  const stripped = text.replace(/\\\$/g, '')
  const count = (stripped.match(/\$/g) || []).length
  return count % 2 === 1
}

/**
 * Kiểm tra một câu hỏi đã phân tích. Trả về:
 * - errors: lỗi render (công thức hỏng, dấu $ chưa đóng, lỗi khối hình) — tô đỏ.
 * - warnings: thiếu đáp án / phương án / ảnh… — tô vàng.
 * - blocking: lỗi chặn lưu (giữ quy tắc cũ: khối hình lỗi, thiếu đáp án TN/TLN).
 */
function collectQuestionIssues(q, idx) {
  const errors = []
  const warnings = []
  let blocking = false
  const textParts = [q.promptText || '', q.explanation || '', ...((q.options || []).map(o => o?.text || ''))]

  ;(proKatexErrors[idx] || []).forEach(msg => errors.push(`Công thức lỗi: ${msg}`))
  if (textParts.some(hasUnbalancedDollar)) errors.push('Có dấu $ chưa đóng — công thức sẽ hiển thị sai')

  const diag = validateQuestionDiagrams(q)
  diag.errors.forEach(d => { errors.push(`Khối hình: ${d.message || d.code}`); blocking = true })
  diag.warnings.forEach(d => warnings.push(`Khối hình: ${d.message || d.code}`))

  if (!String(q.promptText || '').trim()) warnings.push('Chưa có nội dung câu hỏi')
  if (q.questionType === 'MULTIPLE_CHOICE') {
    const opts = q.options || []
    if (opts.length < 4) warnings.push(`Chỉ có ${opts.length} phương án (cần A–D)`)
    if (!q.mcAnswer) { warnings.push('Chưa đánh dấu đáp án đúng'); blocking = true }
    else if (opts.length && !opts.some(o => o.id === q.mcAnswer)) warnings.push(`Đáp án ${q.mcAnswer} không có trong các phương án`)
  } else if (q.questionType === 'TRUE_FALSE') {
    const opts = q.options || []
    if (opts.length !== 4) warnings.push(`Có ${opts.length} mệnh đề (chuẩn là 4: a–d)`)
  } else if (q.questionType === 'SHORT_ANSWER') {
    if (!String(q.saAnswer ?? '').trim()) { warnings.push('Chưa nhập đáp án trả lời ngắn'); blocking = true }
  }
  if (q.hasImagePlaceholder && !q.imageUrl) warnings.push('Có thẻ [Ảnh] nhưng chưa chèn ảnh')

  return { errors, warnings, blocking }
}

function collectAllQuestionIssues() {
  return (interactiveQuestions || []).map((q, idx) => ({
    idx,
    qNum: q.questionNumber || (idx + 1),
    ...collectQuestionIssues(q, idx)
  }))
}

const PRO_MD_PLACEHOLDER = `Dán hoặc soạn đề theo cú pháp, ví dụ:

=== PHẦN I: TRẮC NGHIỆM ===
[Câu 1]
Giá trị của $\\sin 30^\\circ$ bằng
A. $0$
*B. $\\frac{1}{2}$
C. $1$
D. $2$
[Lời giải]
$\\sin 30^\\circ = \\frac12$.

=== PHẦN II: ĐÚNG / SAI ===
[Câu 2] [TF]
*a) Mệnh đề đúng ...
b) Mệnh đề sai ...

=== PHẦN III: TRẢ LỜI NGẮN ===
[Câu 3] [SA]
Tính ...
[Đáp án: 2.67]`

function renderProSyntaxGuide() {
  return `
    <details class="ap-md-guide">
      <summary><i class="fa-solid fa-circle-question" aria-hidden="true"></i> Cú pháp soạn đề</summary>
      <ul>
        <li><code>=== PHẦN I: TRẮC NGHIỆM ===</code> tách phần (I trắc nghiệm, II đúng/sai, III trả lời ngắn)</li>
        <li><code>[Câu 1]</code> mở đầu mỗi câu; thêm <code>[TF]</code> cho câu Đúng/Sai, <code>[SA]</code> cho câu trả lời ngắn</li>
        <li>Phương án <code>A. B. C. D.</code>, mệnh đề <code>a) b) c) d)</code>; đặt <code>*</code> trước phương án/mệnh đề <strong>đúng</strong></li>
        <li>Trả lời ngắn: <code>[Đáp án: 2.67]</code>, tuỳ chọn <code>[Dung sai: 0.05]</code></li>
        <li>Công thức trong <code>$...$</code> hoặc <code>$$...$$</code>; hoá học <code>\\ce{H2O}</code> đặt trong <code>$...$</code></li>
        <li><code>[Ảnh]</code> để chèn ảnh (dán/kéo ảnh vào thẻ xem trước), <code>[Lời giải]</code> trước phần lời giải</li>
      </ul>
    </details>
  `
}

/** Khung bước 2 của giao diện Pro: chế độ đề + editor Markdown ⇄ xem trước (hoặc PDF). */
function renderProQuestionPane(hw, isEdit, pdfDownloadUrl, pdfDownloadName) {
  const modeSwitch = `
    <div class="ap-q-modes" role="tablist" aria-label="Hình thức đề bài">
      <button type="button" role="tab" aria-selected="${currentMode === 'INTERACTIVE'}" class="ap-q-mode ${currentMode === 'INTERACTIVE' ? 'active' : ''}" id="btn-mode-interactive">
        <i class="fa-solid fa-wand-magic-sparkles" aria-hidden="true"></i> Đề tương tác (Markdown)
      </button>
      <button type="button" role="tab" aria-selected="${currentMode === 'PDF'}" class="ap-q-mode ${currentMode === 'PDF' ? 'active' : ''}" id="btn-mode-pdf">
        <i class="fa-solid fa-file-pdf" aria-hidden="true"></i> Đề file PDF
      </button>
    </div>
  `
  if (currentMode !== 'INTERACTIVE') {
    return `
      ${modeSwitch}
      ${renderPdfViewerBlock(hw, isEdit, pdfDownloadUrl, pdfDownloadName)}
      <div class="card ap-panel-card">
        <div class="ap-card-header">
          <h3 class="ap-card-title"><i class="fa-solid fa-sliders" aria-hidden="true"></i> Số lượng câu theo phần</h3>
          <span class="ap-card-hint">Đề PDF không có nội dung Markdown — nhập đáp án ở bảng bên dưới.</span>
        </div>
        <div class="ap-counts-grid">
          <div class="ap-count-box">
            <label for="cfg-mc-count" class="ap-count-label">Trắc nghiệm ABCD</label>
            <input type="number" id="cfg-mc-count" class="form-input ap-count-input" value="${currentConfig.mcCount}" min="0" max="100">
          </div>
          <div class="ap-count-box">
            <label for="cfg-tf-count" class="ap-count-label">Đúng / Sai</label>
            <input type="number" id="cfg-tf-count" class="form-input ap-count-input" value="${currentConfig.tfCount}" min="0" max="50">
          </div>
          <div class="ap-count-box">
            <label for="cfg-sa-count" class="ap-count-label">Trả lời ngắn</label>
            <input type="number" id="cfg-sa-count" class="form-input ap-count-input" value="${currentConfig.saCount}" min="0" max="50">
          </div>
        </div>
        <button type="button" class="btn-primary ap-btn-update-counts" id="update-config-btn">
          <i class="fa-solid fa-arrows-rotate" aria-hidden="true"></i> Cập nhật bảng đáp án
        </button>
      </div>
      <div id="answer-matrix-container" class="ap-answer-matrix-wrap">
        ${renderAnswerMatrix()}
      </div>
    `
  }
  const mdLines = interactiveMarkdown ? interactiveMarkdown.split('\n').length : 0
  const hasInteractivePdf = !!(interactivePdfFile || interactivePdfUrl)
  const attachedPdfName = interactivePdfFile ? interactivePdfFile.name : (interactivePdfName || 'Tep_Dinh_Kem.pdf')
  const shortPdfName = attachedPdfName.length > 18 ? attachedPdfName.slice(0, 15) + '...' : attachedPdfName

  return `
    <div class="ap-q-toolbar">
      ${modeSwitch}
      <div class="ap-q-toolbar-actions">
        <span id="ap-md-status" class="ap-md-status" aria-live="polite"></span>
        <input type="file" id="hw-md-file-input" accept=".md,.markdown,.txt" hidden>
        <button type="button" class="ap-btn-upload-md" id="btn-import-md-file" title="Tải file .md soạn theo cú pháp — tự phân tích sau khi tải">
          <i class="fa-solid fa-file-arrow-up" aria-hidden="true"></i> Tải file .md
        </button>
        <input type="file" id="hw-pro-pdf-input" accept=".pdf" hidden>
        <button type="button" class="ap-btn-upload-md ap-btn-upload-pdf ${hasInteractivePdf ? 'is-attached' : ''}" id="btn-upload-pdf-file" title="${hasInteractivePdf ? `Đã đính kèm: ${escapeHtml(attachedPdfName)} — Nhấp để xem/đổi/gỡ file` : 'Tải lên file PDF đề bài đính kèm cho bài tập'}">
          <i class="fa-solid ${hasInteractivePdf ? 'fa-file-pdf' : 'fa-file-arrow-up'}" aria-hidden="true" style="${hasInteractivePdf ? 'color:#ef4444;' : ''}"></i>
          <span id="btn-upload-pdf-label">${hasInteractivePdf ? `PDF: ${escapeHtml(shortPdfName)}` : 'Upload PDF'}</span>
        </button>
        <button type="button" class="ap-btn-upload-md ap-btn-gen-pdf" id="btn-generate-exam-pdf" title="Tạo PDF từ luồng đề bài đã có (in/lưu hoặc đính kèm vào bài)">
          <i class="fa-solid fa-file-pdf" aria-hidden="true"></i> Tạo PDF
        </button>
        <button type="button" class="ap-btn-parse" id="btn-parse-markdown" title="Phân tích Markdown và cập nhật xem trước (Ctrl + Enter)">
          <i class="fa-solid fa-bolt" aria-hidden="true"></i> Phân tích & xem trước
        </button>
      </div>
    </div>
    <div class="ap-q-workspace">
      <section class="ap-q-preview-col" aria-label="Xem trước câu hỏi">
        <div id="interactive-preview-container" class="ap-q-preview">
          ${renderInteractiveCardsHtml()}
        </div>
      </section>
      <aside class="ap-q-side" aria-label="Sơ đồ câu hỏi và nội dung Markdown">
        <div id="ap-q-summary" class="ap-q-summary"></div>
        <div class="ap-q-map-card">
          <div class="ap-q-map-head">
            <h3><i class="fa-solid fa-map" aria-hidden="true"></i> Sơ đồ câu hỏi</h3>
            <span class="ap-q-legend">
              <span><i class="ap-dot is-ok"></i> Ổn</span>
              <span><i class="ap-dot is-warn"></i> Cần kiểm tra</span>
              <span><i class="ap-dot is-error"></i> Lỗi hiển thị</span>
            </span>
          </div>
          <div id="hw-question-map" class="ap-q-map"></div>
        </div>
        <div id="ap-q-issues" class="ap-q-issues"></div>
        <details class="ap-q-source" id="ap-md-source" ${interactiveQuestions.length ? '' : 'open'}>
          <summary class="ap-q-source-summary">
            <span class="ap-q-source-title"><i class="fa-solid fa-code" aria-hidden="true"></i> Nội dung Markdown</span>
            <span class="ap-q-source-meta" id="ap-md-meta">${mdLines ? `${mdLines} dòng` : 'Dán đề, kéo-thả hoặc tải file .md'}</span>
            <span class="ap-q-source-toggle" aria-hidden="true"><span class="when-closed">Mở</span><span class="when-open">Thu gọn</span> <i class="fa-solid fa-chevron-down"></i></span>
          </summary>
          <div class="ap-q-source-body">
            ${renderProSyntaxGuide()}
            <textarea id="hw-markdown-input" class="ap-md-input" spellcheck="false" placeholder="${escapeHtml(PRO_MD_PLACEHOLDER)}">${escapeHtml(interactiveMarkdown)}</textarea>
            <p class="ap-q-source-hint"><i class="fa-solid fa-circle-info" aria-hidden="true"></i> Dán (Ctrl + V) là tự phân tích. Kéo-thả file .md vào khung này. Ctrl + Enter để phân tích lại sau khi sửa.</p>
          </div>
        </details>
      </aside>
    </div>
  `
}

function prepareCreateHwViewData() {
  const isEdit = !!state.editHomeworkData
  const hw = isEdit ? state.editHomeworkData.homework : null
  const questions = isEdit ? (state.editHomeworkData.questions || []) : []

  const pdfDownloadUrl = (isEdit && hw?.pdfUrl) ? hw.pdfUrl.replace(/https?:\/\/kong:8000/g, import.meta.env.VITE_SUPABASE_URL || 'http://localhost:54321') : ''
  const pdfDownloadName = (hw?.pdfPath && !hw.pdfPath.startsWith('http')) ? hw.pdfPath : (hw?.pdfPath ? hw.pdfPath.split('/').pop() : 'Homework_Attachment.pdf')

  let deadlineDateVal = ''
  let deadlineHourVal = '23'
  let deadlineMinuteVal = '59'

  if (isEdit && hw && (hw.deadline || hw.deadline_at)) {
    const d = new Date(hw.deadline || hw.deadline_at)
    if (!isNaN(d.getTime())) {
      const year = d.getFullYear()
      const month = String(d.getMonth() + 1).padStart(2, '0')
      const day = String(d.getDate()).padStart(2, '0')
      deadlineDateVal = `${year}-${month}-${day}`
      deadlineHourVal = String(d.getHours()).padStart(2, '0')
      deadlineMinuteVal = String(d.getMinutes()).padStart(2, '0')
    }
  }

  if (isEdit && hw && questions.length > 0) {
    if (currentConfig.editingHomeworkId !== hw.id) {
      currentConfig.editingHomeworkId = hw.id

      // Check if interactive questions
      const hasInteractive = questions.some(q => {
        try {
          const p = typeof q.prompt === 'string' && q.prompt.startsWith('{') ? JSON.parse(q.prompt) : null
          return p && p.isInteractive
        } catch (e) { return false }
      })

      if (hasInteractive) {
        currentMode = 'INTERACTIVE'
        const hasPdf = !!(hw.pdfPath && hw.pdfPath !== 'INTERACTIVE' && hw.pdfPath !== 'Homework_Attachment.pdf' && hw.pdfPath.endsWith('.pdf'))
        if (hasPdf && !isInteractivePdfRemoved) {
          interactivePdfName = hw.pdfPath.startsWith('http') ? (hw.pdfPath.split('/').pop() || hw.pdfPath) : hw.pdfPath
          interactivePdfUrl = hw.pdfUrl ? hw.pdfUrl.replace(/https?:\/\/kong:8000/g, import.meta.env.VITE_SUPABASE_URL || 'http://localhost:54321') : ''
        }
        interactiveQuestions = questions.map(q => {
          let pObj = {}
          try {
            pObj = typeof q.prompt === 'string' && q.prompt.startsWith('{') ? JSON.parse(q.prompt) : {}
          } catch (e) {}
          const qa = q.answerKey || {}
          const qType = q.question_type || q.questionType
          // TRUE_FALSE statements are saved in prompt.statements (and DB column `statements`),
          // NOT in prompt.options (which is [] for TF). Fall back through all sources
          // so edit->save roundtrip never wipes the 4 mệnh đề a/b/c/d.
          const tfStatements = (Array.isArray(pObj.statements) && pObj.statements.length > 0)
            ? pObj.statements
            : (Array.isArray(pObj.options) && pObj.options.length > 0 ? pObj.options : (Array.isArray(q.statements) && q.statements.length > 0 ? q.statements : []))
          const mcOptions = (Array.isArray(pObj.options) && pObj.options.length > 0)
            ? pObj.options
            : (Array.isArray(q.options) && q.options.length > 0 ? q.options : [])
          const metaObj = pObj.metadata && typeof pObj.metadata === 'object' ? pObj.metadata : {}
          return {
            questionNumber: q.question_number || q.questionNumber,
            questionType: qType,
            difficulty: pObj.difficulty || q.difficulty || 'THONG_HIEU',
            points: q.points || (q.question_type === 'TRUE_FALSE' ? 1.0 : (q.question_type === 'SHORT_ANSWER' ? 0.5 : 0.25)),
            promptText: pObj.text || q.content || (typeof q.prompt === 'string' && !q.prompt.startsWith('{') ? q.prompt : ''),
            imageUrl: pObj.imageUrl || '',
            partTitle: pObj.partTitle || '',
            options: qType === 'TRUE_FALSE' ? tfStatements : mcOptions,
            explanation: pObj.explanation || qa.explanation || '',
            mcAnswer: qa.mc_answer || pObj.mcAnswer || 'A',
            tfAnswers: qa.tf_answers || pObj.tfAnswers || { a: true, b: true, c: false, d: true },
            saAnswer: (qa.sa_answer !== undefined && qa.sa_answer !== null ? String(qa.sa_answer) : (pObj.saAnswer !== undefined && pObj.saAnswer !== null ? String(pObj.saAnswer) : '')),
            saTolerance: qa.sa_tolerance ?? pObj.saTolerance ?? 0,
            classTag: metaObj.classTag || pObj.classTag || q.classTag || null,
            gradeTag: metaObj.gradeTag || pObj.gradeTag || q.gradeTag || null,
            subjectTag: metaObj.subjectTag || pObj.subjectTag || q.subjectTag || null,
            chapterTag: metaObj.chapterTag || pObj.chapterTag || q.chapterTag || null,
            lessonTag: metaObj.lessonTag || pObj.lessonTag || q.lessonTag || null,
            questionTypeTag: metaObj.questionTypeTag || pObj.questionTypeTag || q.questionTypeTag || null,
            hasImagePlaceholder: !!pObj.imageUrl
          }
        })
        interactiveMarkdown = formatExamToMarkdown(interactiveQuestions) || MATH_TEMPLATE
      } else {
        currentMode = 'PDF'
      }

      const mcQ = questions.filter(q => q.question_type === 'MULTIPLE_CHOICE')
      const tfQ = questions.filter(q => q.question_type === 'TRUE_FALSE')
      const saQ = questions.filter(q => q.question_type === 'SHORT_ANSWER')

      currentConfig.mcCount = mcQ.length
      currentConfig.tfCount = tfQ.length
      currentConfig.saCount = saQ.length

      mcAnswers = {}
      mcQ.forEach((q, index) => {
        const ans = q.answerKey?.mc_answer || 'A'
        mcAnswers[index + 1] = ans
        if (q.question_number) mcAnswers[q.question_number] = ans
      })

      tfAnswers = {}
      tfQ.forEach((q, index) => {
        const val = q.answerKey?.tf_answers || {}
        const a = val.a !== undefined ? val.a : (val.s1 !== undefined ? val.s1 : true)
        const b = val.b !== undefined ? val.b : (val.s2 !== undefined ? val.s2 : true)
        const c = val.c !== undefined ? val.c : (val.s3 !== undefined ? val.s3 : false)
        const d = val.d !== undefined ? val.d : (val.s4 !== undefined ? val.s4 : true)
        const parsedTf = { a, b, c, d }
        tfAnswers[index + 1] = parsedTf
        if (q.question_number) tfAnswers[q.question_number] = parsedTf
      })

      saAnswers = {}
      saQ.forEach((q, index) => {
        const val = q.answerKey?.sa_answer !== undefined && q.answerKey?.sa_answer !== null ? String(q.answerKey.sa_answer) : ''
        saAnswers[index + 1] = val
        if (q.question_number) saAnswers[q.question_number] = val
      })
    }
  } else if (!isEdit) {
    currentConfig.editingHomeworkId = null
    if (interactiveQuestions.length === 0) {
      interactiveQuestions = parseExamMarkdown(MATH_TEMPLATE).questions || []
    }
  }

  const classOptions = [
    `<option value="">-- Chọn lớp học --</option>`,
    ...(state.classes || []).map(c => {
      const isSel = isEdit && (hw.classId === c.id || hw.class_id === c.id)
      return `<option value="${c.id}" ${isSel ? 'selected' : ''}>${c.name}</option>`
    })
  ].join('')

  let displayTitle = isEdit ? (hw?.title || '') : ''
  if (isEdit && hw?.title) {
    const lTitle = hw.lessonTitle || hw.lesson_title
    if (lTitle && displayTitle.startsWith(`${lTitle} - `)) {
      displayTitle = displayTitle.substring(`${lTitle} - `.length)
    }
  }

  return {
    isEdit,
    hw,
    pdfDownloadUrl,
    pdfDownloadName,
    deadlineDateVal,
    deadlineHourVal,
    deadlineMinuteVal,
    classOptions,
    displayTitle
  }
}

export function renderCreateHwView() {
  if (isAdminProUI()) {
    return renderProCreateHwView()
  }
  return renderClassicCreateHwView()
}

export function renderClassicCreateHwView() {
  const {
    isEdit,
    hw,
    pdfDownloadUrl,
    pdfDownloadName,
    deadlineDateVal,
    deadlineHourVal,
    deadlineMinuteVal,
    classOptions,
    displayTitle
  } = prepareCreateHwViewData()

  return `
    <div class="app-layout">
      ${renderSidebar('create-homework')}
      <div class="main-content">
        ${renderNavbar(isEdit ? 'Quản trị / Sửa bài tập' : 'Quản trị / Tạo bài tập')}
        <div class="content-body" style="padding: 16px 24px;">
          <div class="split-homework-layout">
            
            <!-- LEFT COLUMN: INTERACTIVE OR PDF -->
            <div id="create-hw-left-pane" style="display:flex; flex-direction:column; overflow:hidden;">
              ${renderLeftColumn(hw, isEdit, pdfDownloadUrl, pdfDownloadName)}
            </div>

            <!-- RIGHT COLUMN: CONFIG & ANSWER KEY MATRIX (40%) -->
            <div class="question-column" style="overflow-y:auto; max-height:calc(100vh - 120px); display:flex; flex-direction:column; gap:20px; padding-right:4px;">
              
              <!-- Question Map (Sơ đồ câu hỏi) -->
              <div class="card" style="margin:0; padding:14px 16px;">
                <style>.hw-map-active{ outline:2px solid #0066cc !important; }</style>
                <h3 style="font-family:var(--font-heading); font-size:14px; font-weight:700; margin:0 0 4px 0; display:flex; align-items:center; gap:8px;">
                  <i class="fa-solid fa-map" style="color:#0066cc;"></i> Sơ đồ câu hỏi
                </h3>
                <div style="font-size:11px; color:#64748b; margin-bottom:10px;">Bấm vào ô để nhảy tới câu đó • <span style="color:#16a34a; font-weight:700;">xanh</span>: đã có đáp án • <span style="color:#d97706; font-weight:700;">vàng</span>: thiếu đáp án</div>
                <div id="hw-question-map"></div>
              </div>

              <!-- General Homework Info Card -->
              <div class="card" style="margin:0; padding:16px;">
                <h3 style="font-family:var(--font-heading); font-size:16px; font-weight:700; margin-bottom:12px; display:flex; align-items:center; gap:8px;">
                  <i class="fa-regular fa-clipboard" style="color:#0066cc;"></i> Thông tin bài tập
                </h3>

                <div style="display:flex; flex-direction:column; gap:12px;">
                  <div>
                    <label style="font-size:12px; font-weight:600; display:block; margin-bottom:4px;">Tên bài tập <span style="color:#ef4444;">*</span></label>
                    <input type="text" id="hw-title" class="form-input" placeholder="Ví dụ: TN - 1, Bài tập 1..." value="${displayTitle}" style="padding:8px 12px; font-size:13px;">
                    <div style="font-size:11px; color:#64748b; margin-top:3px;"><i class="fa-solid fa-circle-info" style="color:#0066cc;"></i> Tên bài học sẽ tự động được ghép phía trước khi lưu bài</div>
                  </div>

                  <div style="display:grid; grid-template-columns:1fr 1fr 1fr; gap:10px;">
                    <div>
                      <label style="font-size:12px; font-weight:600; display:block; margin-bottom:4px;">Chọn lớp học <span style="color:#ef4444;">*</span></label>
                      <select id="hw-class-select" class="form-input" style="background:#ffffff; cursor:pointer; padding:8px 12px; font-size:13px;">
                        ${classOptions}
                      </select>
                    </div>
                    <div>
                      <label style="font-size:12px; font-weight:600; display:block; margin-bottom:4px;">Chọn chương <span style="color:#ef4444;">*</span></label>
                      <select id="hw-chapter-select" class="form-input" style="background:#ffffff; cursor:pointer; padding:8px 12px; font-size:13px;">
                        <option value="">${isEdit ? 'Đang tải chương...' : 'Chọn lớp học trước...'}</option>
                      </select>
                    </div>
                    <div>
                      <label style="font-size:12px; font-weight:600; display:block; margin-bottom:4px;">Chọn bài học <span style="color:#ef4444;">*</span></label>
                      <select id="hw-lesson-select" class="form-input" style="background:#ffffff; cursor:pointer; padding:8px 12px; font-size:13px;">
                        <option value="">${isEdit ? 'Đang tải bài học...' : 'Chọn chương trước...'}</option>
                      </select>
                    </div>
                  </div>

                  <input type="hidden" id="hw-max-violations" value="${isEdit && hw.maxViolations !== undefined && hw.maxViolations !== null ? hw.maxViolations : 3}">
                  <div style="display:grid; grid-template-columns:1fr 1fr 1fr; gap:10px;">
                    <div>
                      <label style="font-size:12px; font-weight:600; display:block; margin-bottom:4px;">Loại bài tập <span style="color:#ef4444;">*</span></label>
                      <select id="hw-type" class="form-input" style="background:#ffffff; cursor:pointer; padding:8px 12px; font-size:13px;">
                        <option value="PRACTICE" ${isEdit && hw.type === 'PRACTICE' ? 'selected' : ''}>Luyện tập</option>
                        <option value="EXAM" ${isEdit && hw.type === 'EXAM' ? 'selected' : ''}>Bài thi</option>
                      </select>
                    </div>
                    <div>
                      <label style="font-size:12px; font-weight:600; display:block; margin-bottom:4px;">Thời gian (Phút)</label>
                      <input type="number" id="hw-duration" class="form-input" value="${isEdit ? hw.durationMinutes || 90 : 90}" min="5" style="padding:8px 12px; font-size:13px;">
                    </div>
                    <div>
                      <label style="font-size:12px; font-weight:600; display:block; margin-bottom:4px;">Số lần</label>
                      <input type="number" id="hw-max-attempts" class="form-input" value="${isEdit && hw.maxAttempts !== undefined && hw.maxAttempts !== null ? hw.maxAttempts : (isEdit && hw.max_attempts !== undefined && hw.max_attempts !== null ? hw.max_attempts : 0)}" min="0" style="padding:8px 12px; font-size:13px;">
                    </div>
                  </div>

                  <!-- Deadline Row -->
                  <div>
                    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
                      <label style="font-size:12px; font-weight:600; margin:0;">
                        <i class="fa-regular fa-calendar-days" style="color:#0284c7;"></i> Hạn chót nộp bài (24h)
                      </label>
                      <span style="font-size:11px; color:#64748b;">(Không bắt buộc)</span>
                    </div>
                    <div style="display:flex; gap:6px; align-items:center;">
                      <input type="date" id="hw-deadline-date" class="form-input" value="${deadlineDateVal}" style="flex:1; min-width:140px; padding:8px 10px; font-size:13px; background:#ffffff; border-radius:8px; border:1px solid #cbd5e1;" title="Chọn ngày hết hạn">
                      <div style="display:flex; align-items:center; gap:2px; flex-shrink:0;">
                        <select id="hw-deadline-hour" class="form-input" style="width:64px; padding:8px 4px; font-size:13px; font-weight:600; text-align:center; background:#ffffff; border-radius:8px; border:1px solid #cbd5e1; cursor:pointer;" title="Chọn giờ (00 - 23)">
                          ${Array.from({ length: 24 }, (_, i) => {
                            const val = String(i).padStart(2, '0')
                            return `<option value="${val}" ${val === deadlineHourVal ? 'selected' : ''}>${val}h</option>`
                          }).join('')}
                        </select>
                        <span style="font-weight:700; color:#64748b;">:</span>
                        <select id="hw-deadline-minute" class="form-input" style="width:64px; padding:8px 4px; font-size:13px; font-weight:600; text-align:center; background:#ffffff; border-radius:8px; border:1px solid #cbd5e1; cursor:pointer;" title="Chọn phút (00 - 59)">
                          ${Array.from({ length: 60 }, (_, i) => {
                            const val = String(i).padStart(2, '0')
                            return `<option value="${val}" ${val === deadlineMinuteVal ? 'selected' : ''}>${val}p</option>`
                          }).join('')}
                        </select>
                      </div>
                      <button type="button" id="hw-deadline-clear-btn" title="Xóa hạn chót" style="background:#f1f5f9; border:1px solid #cbd5e1; border-radius:8px; padding:8px 10px; cursor:pointer; color:#64748b; font-size:13px; display:inline-flex; align-items:center; justify-content:center; flex-shrink:0; height:37px; transition:all 0.2s;" onmouseover="this.style.background='#fee2e2'; this.style.color='#ef4444'; this.style.borderColor='#fca5a5';" onmouseout="this.style.background='#f1f5f9'; this.style.color='#64748b'; this.style.borderColor='#cbd5e1';">
                        <i class="fa-solid fa-xmark"></i>
                      </button>
                    </div>
                  </div>

                  <!-- Assign to specific students -->
                  <div style="background:#fffbeb; border:1px solid #fde68a; border-radius:8px; padding:12px 14px;">
                    <label style="font-size:12px; font-weight:700; display:block; margin-bottom:4px; color:#92400e;">
                      <i class="fa-solid fa-user-check"></i> Giao riêng cho học sinh (tùy chọn)
                    </label>
                    <div style="font-size:11px; color:#64748b; margin-bottom:8px;">Không chọn ai = cả lớp đều thấy bài này. Tick chọn để chỉ các em được chọn mới thấy và làm bài.</div>
                    <div style="display:flex; gap:8px; margin-bottom:8px;">
                      <button type="button" id="btn-assign-select-all" style="background:none; border:none; color:#0066cc; font-size:12px; font-weight:600; cursor:pointer; padding:0;">Chọn tất cả</button>
                      <span style="color:#cbd5e1;">|</span>
                      <button type="button" id="btn-assign-deselect-all" style="background:none; border:none; color:#64748b; font-size:12px; font-weight:600; cursor:pointer; padding:0;">Bỏ chọn</button>
                      <span id="assign-selected-count" style="margin-left:auto; font-size:12px; font-weight:700; color:#92400e;"></span>
                    </div>
                    <div id="assign-students-list" style="max-height:160px; overflow-y:auto; border:1px solid #fde68a; border-radius:6px; padding:8px 10px; background:#ffffff; font-size:13px; color:#64748b;">
                      Chọn lớp học ở trên để tải danh sách học sinh...
                    </div>
                  </div>

                  <!-- Save Button Row -->
                  <div style="margin-top:2px;">
                    <button class="btn-primary" id="save-homework-btn" style="width:100%; padding:10px 16px; font-size:14px; font-weight:700; cursor:pointer; min-height:42px; display:inline-flex; align-items:center; justify-content:center; gap:8px; white-space:nowrap; border-radius:10px; box-shadow:0 3px 10px rgba(0,102,204,0.25);">
                      <i class="fa-solid fa-cloud-arrow-up"></i> ${isEdit ? 'Cập nhật bài tập' : 'Lưu bài tập'}
                    </button>
                  </div>

                  <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:8px; padding:10px 14px; margin-top:2px;">
                    <label style="display:flex; align-items:center; gap:10px; cursor:pointer; margin:0;">
                      <input type="checkbox" id="hw-show-solutions" ${isEdit ? (hw?.showSolutions !== false && hw?.show_solutions !== false ? 'checked' : '') : ''} style="width:18px; height:18px; accent-color:#0066cc; cursor:pointer;">
                      <span style="font-size:13px; font-weight:600; color:#1e293b;"><i class="fa-regular fa-eye" style="color:#0066cc; margin-right:4px;"></i> Hiển thị đáp án & giải thích sau khi nộp</span>
                    </label>
                    <div style="font-size:11px; color:#64748b; margin-left:28px; margin-top:3px;">
                      Nếu chọn thì khi nộp bài sẽ hiển thị đáp án và giải thích, nếu ẩn thì chỉ hiển thị là sai, không có đáp án và giải thích.
                    </div>
                  </div>
                </div>
              </div>

              <!-- Config Section: Select Quantities for 3 Question Types -->
              <div class="card" style="border:2px solid #e0f2fe; background:#fafdfm; margin:0; padding:12px 16px;">
                <h3 style="font-family:var(--font-heading); font-size:14px; font-weight:700; color:#0369a1; margin-bottom:10px; display:flex; align-items:center; gap:8px;">
                  <i class="fa-solid fa-sliders"></i> Cấu hình số lượng câu hỏi
                </h3>
                
                <div style="display:grid; grid-template-columns:1fr 1fr 1fr; gap:8px; margin-bottom:12px;">
                  <div style="background:#ffffff; padding:8px; border:1px solid #e2e8f0; border-radius:8px;">
                    <label style="font-size:11px; font-weight:700; color:#0f172a; display:block; margin-bottom:4px; text-align:center;">
                      T.Nghiệm ABCD
                    </label>
                    <input type="number" id="cfg-mc-count" class="form-input" value="${currentConfig.mcCount}" min="0" max="100" style="font-weight:700; text-align:center; padding:4px; font-size:12px;">
                  </div>

                  <div style="background:#ffffff; padding:8px; border:1px solid #e2e8f0; border-radius:8px;">
                    <label style="font-size:11px; font-weight:700; color:#0f172a; display:block; margin-bottom:4px; text-align:center;">
                      Đúng / Sai
                    </label>
                    <input type="number" id="cfg-tf-count" class="form-input" value="${currentConfig.tfCount}" min="0" max="50" style="font-weight:700; text-align:center; padding:4px; font-size:12px;">
                  </div>

                  <div style="background:#ffffff; padding:8px; border:1px solid #e2e8f0; border-radius:8px;">
                    <label style="font-size:11px; font-weight:700; color:#0f172a; display:block; margin-bottom:4px; text-align:center;">
                      Trả lời ngắn
                    </label>
                    <input type="number" id="cfg-sa-count" class="form-input" value="${currentConfig.saCount}" min="0" max="50" style="font-weight:700; text-align:center; padding:4px; font-size:12px;">
                  </div>
                </div>

                <button class="btn-primary" id="update-config-btn" style="width:100%; padding:8px 12px; font-size:12px; background:#0066cc; cursor:pointer;">
                  <i class="fa-solid fa-arrows-rotate"></i> Cập nhật số lượng câu hỏi
                </button>
              </div>

              <!-- JSON Import/Export Answers Card -->
              <div class="card" style="border:2px solid #cbd5e1; background:#f8fafc; margin:0; padding:12px 16px;">
                <h3 style="font-family:var(--font-heading); font-size:14px; font-weight:700; color:#334155; margin-bottom:10px; display:flex; align-items:center; gap:8px;">
                  <i class="fa-solid fa-file-import"></i> Nhập / Xuất đáp án nhanh
                </h3>
                <div style="display:flex; gap:8px; flex-wrap:wrap;">
                  <button class="btn-secondary" id="copy-sample-btn" type="button" style="flex:1 1 130px; padding:8px 10px; font-size:12px; cursor:pointer; display:flex; align-items:center; justify-content:center; gap:5px; border:1px solid #cbd5e1; background:#ffffff; border-radius:8px; font-weight:600; white-space:nowrap;" title="Sao chép cấu trúc JSON mẫu gồm 12 câu TN, 4 câu Đ/S, 6 câu TLN">
                    <i class="fa-regular fa-file-code"></i> Sao chép JSON mẫu
                  </button>
                  <button class="btn-secondary" id="copy-answers-btn" type="button" style="flex:1 1 130px; padding:8px 10px; font-size:12px; cursor:pointer; display:flex; align-items:center; justify-content:center; gap:5px; border:1px solid #0066cc; background:#eff6ff; color:#0066cc; border-radius:8px; font-weight:600; white-space:nowrap;" title="Sao chép toàn bộ đáp án hiện tại của bảng dưới dạng JSON">
                    <i class="fa-regular fa-copy"></i> Sao chép đáp án JSON
                  </button>
                  <button class="btn-primary" id="import-answers-btn" type="button" style="flex:1 1 130px; padding:8px 10px; font-size:12px; cursor:pointer; display:flex; align-items:center; justify-content:center; gap:5px; background:#059669; border-radius:8px; font-weight:600; white-space:nowrap; width:auto;" title="Nhập danh sách đáp án từ chuỗi JSON">
                    <i class="fa-solid fa-keyboard"></i> Nhập đáp án (JSON)
                  </button>
                </div>
              </div>

              <!-- Answer Key Matrix Section -->
              <div id="answer-matrix-container" style="display:flex; flex-direction:column; gap:16px;">
                ${renderAnswerMatrix()}
              </div>
            </div>

          </div>
        </div>
      </div>
    </div>
  `
}

export function renderProCreateHwView() {
  const {
    isEdit,
    hw,
    pdfDownloadUrl,
    pdfDownloadName,
    deadlineDateVal,
    deadlineHourVal,
    deadlineMinuteVal,
    classOptions,
    displayTitle
  } = prepareCreateHwViewData()

  // Giao diện Pro không còn đề mẫu: bài mới bắt đầu với khung Markdown trống.
  if (!isEdit && (interactiveMarkdown === MATH_TEMPLATE || !String(interactiveMarkdown || '').trim())) {
    interactiveMarkdown = ''
    interactiveQuestions = []
  }
  proLastParsedMarkdown = interactiveMarkdown
  proLastParsedAt = null
  proKatexErrors = {}

  return `
    <div class="app-layout ap-create-homework">
      ${renderSidebar('create-homework')}
      <div class="main-content">
        ${renderNavbar(isEdit ? 'Quản trị / Sửa bài tập' : 'Quản trị / Tạo bài tập')}
        <div class="content-body ap-create-hw-body">
          
          <!-- Breadcrumb (Mochi Pro) -->
          <nav aria-label="Đường dẫn" class="ap-hw-breadcrumb">
            <a href="#homework-mgmt" class="ap-breadcrumb-link">Quản lý bài tập</a>
            <span class="ap-breadcrumb-sep">/</span>
            <span class="ap-breadcrumb-curr">${isEdit ? 'Sửa bài tập' : 'Tạo bài tập mới'}</span>
          </nav>

          <!-- Top Hero Card (Mochi Pro) -->
          <section class="ap-create-hw-hero" aria-label="Tiêu đề khởi tạo bài tập">
            <div class="ap-create-hero-info">
              <div class="ap-create-hero-kicker">
                <span class="ap-kicker-badge">3 bước</span>
                <span class="ap-kicker-text">${isEdit ? 'Chế độ chỉnh sửa' : 'Soạn bài mới'}</span>
              </div>
              <h1 class="ap-create-hero-title">${isEdit ? 'Cập nhật bài tập & bài thi' : 'Tạo bài tập & bài thi'}</h1>
              <p class="ap-create-hero-sub">Nhập thông tin → dán đề Markdown và kiểm tra hiển thị → cấu hình thời gian, hạn nộp và giao bài</p>
            </div>
            <div class="ap-create-hero-actions">
              <a href="#homework-mgmt" class="btn-secondary ap-btn-hero-cancel">Hủy bỏ</a>
            </div>
          </section>

          <!-- Stepper 3 bước (Mochi Pro) -->
          <nav aria-label="Các bước tạo bài tập" class="ap-hw-stepper ap-hw-stepper-3" id="hw-stepper-bar">
            <button type="button" class="ap-step-btn active" data-step="1" aria-current="step">
              <span class="ap-step-num">1</span>
              <span class="ap-step-text">
                <span class="ap-step-sub">Bước 1</span>
                <strong class="ap-step-title">Thông tin bài tập</strong>
              </span>
            </button>
            <button type="button" class="ap-step-btn" data-step="2">
              <span class="ap-step-num">2</span>
              <span class="ap-step-text">
                <span class="ap-step-sub">Bước 2</span>
                <strong class="ap-step-title">Đề bài & kiểm tra</strong>
              </span>
            </button>
            <button type="button" class="ap-step-btn" data-step="3">
              <span class="ap-step-num">3</span>
              <span class="ap-step-text">
                <span class="ap-step-sub">Bước 3</span>
                <strong class="ap-step-title">Cấu hình & giao bài</strong>
              </span>
            </button>
          </nav>

          <div class="ap-step-panels-container">

            <!-- BƯỚC 1: THÔNG TIN BÀI TẬP -->
            <div class="ap-step-panel active" data-step-panel="1">
              <div class="ap-step-panel-header">
                <h2 class="ap-step-heading">Bước 1: Thông tin bài tập</h2>
                <p class="ap-step-desc">Đặt tên, chọn phân loại và gắn bài tập vào lớp, chương, bài học</p>
              </div>
              <div class="ap-step1-grid">
                <div class="ap-field-group ap-field-span2">
                  <label for="hw-title" class="ap-label">Tên bài tập <span class="ap-required">*</span></label>
                  <input type="text" id="hw-title" class="form-input ap-input" placeholder="Ví dụ: Kiểm tra 45 phút cực trị hàm số..." value="${escapeHtml(displayTitle)}" autocomplete="off">
                  <span class="ap-field-hint"><i class="fa-solid fa-circle-info"></i> Tên bài học sẽ tự động được ghép phía trước khi lưu bài</span>
                </div>

                <div class="ap-field-group">
                  <label for="hw-type" class="ap-label">Phân loại <span class="ap-required">*</span></label>
                  <select id="hw-type" class="form-input ap-select">
                    <option value="PRACTICE" ${isEdit && hw.type === 'PRACTICE' ? 'selected' : ''}>Luyện tập (tự chấm, làm nhiều lần)</option>
                    <option value="EXAM" ${isEdit && hw.type === 'EXAM' ? 'selected' : ''}>Bài thi (1 lần làm, phòng thi)</option>
                  </select>
                </div>

                <div class="ap-field-group">
                  <label for="hw-class-select" class="ap-label">Lớp học <span class="ap-required">*</span></label>
                  <select id="hw-class-select" class="form-input ap-select">
                    ${classOptions}
                  </select>
                </div>

                <div class="ap-field-group">
                  <label for="hw-chapter-select" class="ap-label">Chương học <span class="ap-required">*</span></label>
                  <select id="hw-chapter-select" class="form-input ap-select">
                    <option value="">${isEdit ? 'Đang tải chương...' : 'Chọn lớp học trước...'}</option>
                  </select>
                </div>

                <div class="ap-field-group">
                  <label for="hw-lesson-select" class="ap-label">Bài học <span class="ap-required">*</span></label>
                  <select id="hw-lesson-select" class="form-input ap-select">
                    <option value="">${isEdit ? 'Đang tải bài học...' : 'Chọn chương trước...'}</option>
                  </select>
                </div>
              </div>
            </div>

            <!-- BƯỚC 2: ĐỀ BÀI & KIỂM TRA -->
            <div class="ap-step-panel" data-step-panel="2">
              <div class="ap-step-panel-header">
                <h2 class="ap-step-heading">Bước 2: Đề bài & kiểm tra hiển thị</h2>
                <p class="ap-step-desc">Dán đề Markdown, bấm "Phân tích & xem trước" rồi dùng sơ đồ để đi tới câu cần sửa. Bấm phương án/mệnh đề trên thẻ để đổi đáp án.</p>
              </div>
              <div id="create-hw-left-pane" class="ap-create-hw-pane ap-q-pane">
                ${renderProQuestionPane(hw, isEdit, pdfDownloadUrl, pdfDownloadName)}
              </div>
            </div>

            <!-- BƯỚC 3: CẤU HÌNH & GIAO BÀI -->
            <div class="ap-step-panel" data-step-panel="3">
              <div class="ap-step-panel-header">
                <h2 class="ap-step-heading">Bước 3: Cấu hình & giao bài</h2>
                <p class="ap-step-desc">Thời gian làm, số lần làm, lời giải, hạn nộp và đối tượng được giao</p>
              </div>

              <div id="ap-hw-review-summary" class="ap-hw-review-summary" aria-live="polite"></div>

              <div class="ap-config-grid">
                <section class="card ap-panel-card" aria-labelledby="ap-cfg-time-title">
                  <div class="ap-card-header">
                    <h3 class="ap-card-title" id="ap-cfg-time-title"><i class="fa-regular fa-clock" aria-hidden="true"></i> Thời gian & lượt làm</h3>
                  </div>
                  <input type="hidden" id="hw-max-violations" value="${isEdit && hw.maxViolations !== undefined && hw.maxViolations !== null ? hw.maxViolations : 3}">
                  <div class="ap-config-fields">
                    <div class="ap-field-group">
                      <label for="hw-duration" class="ap-label">Thời gian làm bài (phút)</label>
                      <input type="number" id="hw-duration" class="form-input ap-input" value="${isEdit ? hw.durationMinutes || 90 : 90}" min="5" inputmode="numeric">
                    </div>
                    <div class="ap-field-group">
                      <label for="hw-max-attempts" class="ap-label">Số lần làm tối đa</label>
                      <input type="number" id="hw-max-attempts" class="form-input ap-input" value="${isEdit && hw.maxAttempts !== undefined && hw.maxAttempts !== null ? hw.maxAttempts : (isEdit && hw.type === 'EXAM' ? 1 : 0)}" min="0" inputmode="numeric">
                      <span class="ap-field-hint" id="hw-attempts-hint">0 = không giới hạn. Bài thi luôn là 1 lần.</span>
                    </div>
                  </div>
                  <label class="ap-switch-row" for="hw-show-solutions">
                    <span class="ap-switch-text">
                      <strong>Hiển thị lời giải sau khi nộp</strong>
                      <small>Bật: học sinh xem đáp án & lời giải chi tiết. Tắt: chỉ biết câu đúng/sai.</small>
                    </span>
                    <input type="checkbox" id="hw-show-solutions" class="ap-switch" role="switch" ${isEdit ? (hw?.showSolutions !== false && hw?.show_solutions !== false ? 'checked' : '') : ''}>
                  </label>
                </section>

                <section class="card ap-panel-card" aria-labelledby="ap-cfg-deadline-title">
                  <div class="ap-card-header">
                    <h3 class="ap-card-title" id="ap-cfg-deadline-title"><i class="fa-regular fa-calendar-days" aria-hidden="true"></i> Hạn nộp</h3>
                    <span class="ap-card-hint">Không bắt buộc</span>
                  </div>
                  <div class="ap-deadline-inputs">
                    <input type="date" id="hw-deadline-date" class="form-input ap-input" value="${deadlineDateVal}" aria-label="Ngày hết hạn">
                    <div class="ap-time-group">
                      <select id="hw-deadline-hour" class="form-input ap-select-time" aria-label="Giờ">
                        ${Array.from({ length: 24 }, (_, i) => {
                          const val = String(i).padStart(2, '0')
                          return `<option value="${val}" ${val === deadlineHourVal ? 'selected' : ''}>${val}h</option>`
                        }).join('')}
                      </select>
                      <span class="ap-time-colon">:</span>
                      <select id="hw-deadline-minute" class="form-input ap-select-time" aria-label="Phút">
                        ${Array.from({ length: 60 }, (_, i) => {
                          const val = String(i).padStart(2, '0')
                          return `<option value="${val}" ${val === deadlineMinuteVal ? 'selected' : ''}>${val}p</option>`
                        }).join('')}
                      </select>
                    </div>
                    <button type="button" id="hw-deadline-clear-btn" class="ap-btn-clear-deadline" title="Xóa hạn nộp" aria-label="Xóa hạn nộp">
                      <i class="fa-solid fa-xmark" aria-hidden="true"></i>
                    </button>
                  </div>
                  <div class="ap-deadline-quick" role="group" aria-label="Chọn nhanh hạn nộp">
                    <button type="button" data-deadline-days="0">Hôm nay</button>
                    <button type="button" data-deadline-days="1">+1 ngày</button>
                    <button type="button" data-deadline-days="3">+3 ngày</button>
                    <button type="button" data-deadline-days="7">+1 tuần</button>
                    <button type="button" data-deadline-days="14">+2 tuần</button>
                  </div>
                  <p class="ap-deadline-preview" id="hw-deadline-preview"></p>
                </section>
              </div>

              <section class="card ap-panel-card ap-assign-card" aria-labelledby="ap-cfg-assign-title">
                <div class="ap-card-header">
                  <h3 class="ap-card-title" id="ap-cfg-assign-title"><i class="fa-solid fa-user-check" aria-hidden="true"></i> Giao bài cho</h3>
                  <span id="assign-selected-count" class="ap-selected-count"></span>
                </div>
                <div class="ap-assign-modes" role="radiogroup" aria-label="Đối tượng được giao">
                  <label class="ap-assign-mode">
                    <input type="radio" name="hw-assign-mode" id="assign-mode-class" value="class" ${isEdit && (hw?.assignedStudentIds || []).length > 0 ? '' : 'checked'}>
                    <span><strong>Cả lớp</strong><small>Mọi học sinh trong lớp đều thấy bài</small></span>
                  </label>
                  <label class="ap-assign-mode">
                    <input type="radio" name="hw-assign-mode" id="assign-mode-select" value="select" ${isEdit && (hw?.assignedStudentIds || []).length > 0 ? 'checked' : ''}>
                    <span><strong>Giao riêng</strong><small>Chỉ học sinh được chọn mới thấy & làm bài</small></span>
                  </label>
                </div>
                <div id="assign-select-wrap" class="ap-assign-select-wrap" ${isEdit && (hw?.assignedStudentIds || []).length > 0 ? '' : 'hidden'}>
                  <div class="ap-assign-tools">
                    <div class="ap-assign-search">
                      <i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i>
                      <input type="search" id="assign-student-search" placeholder="Tìm học sinh..." aria-label="Tìm học sinh">
                    </div>
                    <div class="ap-assign-actions">
                      <button type="button" id="btn-assign-select-all" class="ap-btn-text">Chọn tất cả</button>
                      <span class="ap-sep">|</span>
                      <button type="button" id="btn-assign-deselect-all" class="ap-btn-text">Bỏ chọn</button>
                    </div>
                  </div>
                  <div id="assign-students-list" class="ap-assign-list">
                    Chọn lớp học ở Bước 1 để tải danh sách học sinh...
                  </div>
                </div>
              </section>
            </div>
          </div>

          <!-- Sticky Bottom Footer (Mochi Pro) -->
          <div class="ap-hw-sticky-footer">
            <div class="ap-footer-left">
              <a href="#homework-mgmt" class="btn-secondary ap-btn-footer-cancel">Hủy bỏ</a>
              <button type="button" class="btn-secondary ap-btn-footer-prev" id="btn-hw-prev-step">
                <i class="fa-solid fa-arrow-left"></i> Bước trước
              </button>
            </div>
            <div class="ap-footer-center">
              <span class="ap-step-indicator">Bước <strong id="current-step-display">1</strong> / 3</span>
            </div>
            <div class="ap-footer-right">
              <button type="button" class="btn-primary ap-btn-footer-next" id="btn-hw-next-step">
                Tiếp tục <i class="fa-solid fa-arrow-right"></i>
              </button>
              <button class="btn-primary ap-btn-footer-save" id="save-homework-btn">
                <i class="fa-solid fa-cloud-arrow-up"></i> ${isEdit ? 'Cập nhật bài tập' : 'Lưu bài tập'}
              </button>
            </div>
          </div>

        </div>
      </div>
    </div>
  `
}

function renderAnswerMatrix() {
  return `
    <!-- PART 1: Multiple Choice ABCD -->
    <div class="card" style="margin:0; padding:16px;">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px; padding-bottom:8px; border-bottom:1px solid #f1f5f9;">
        <h3 style="font-family:var(--font-heading); font-size:15px; font-weight:700; color:#0f172a;">
          <span style="background:#0066cc; color:#ffffff; padding:3px 8px; border-radius:6px; font-size:12px; margin-right:6px;">Phần I</span>
          Trắc nghiệm A/B/C/D (${currentConfig.mcCount} Câu)
        </h3>
      </div>

      ${currentConfig.mcCount === 0 ? `
        <div style="font-size:12px; color:#94a3b8; text-align:center; padding:8px;">Không có câu hỏi Trắc nghiệm ABCD.</div>
      ` : `
        <div style="display:flex; flex-direction:column; gap:8px;">
          ${Array.from({ length: currentConfig.mcCount }, (_, i) => i + 1).map(qNum => {
    const selected = mcAnswers[qNum]
    return `
              <div style="display:flex; align-items:center; justify-content:space-between; padding:8px 12px; background:#f8fafc; border:1px solid #e2e8f0; border-radius:10px;">
                <span style="font-weight:700; font-size:13px; color:#334155; width:54px;">Câu ${qNum}</span>
                <div style="display:flex; gap:6px;">
                  ${['A', 'B', 'C', 'D'].map(opt => `
                    <button type="button" class="mc-option-btn ${selected === opt ? 'active' : ''}" data-qnum="${qNum}" data-option="${opt}" style="
                      width:30px; height:30px; border-radius:6px; border:1px solid ${selected === opt ? '#0066cc' : '#cbd5e1'};
                      background:${selected === opt ? '#0066cc' : '#ffffff'};
                      color:${selected === opt ? '#ffffff' : '#334155'};
                      font-weight:700; font-size:12px; cursor:pointer; transition:all 0.15s ease;
                    ">${opt}</button>
                  `).join('')}
                </div>
              </div>
            `
  }).join('')}
        </div>
      `}
    </div>

    <!-- PART 2: True / False -->
    <div class="card" style="margin:0; padding:16px;">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px; padding-bottom:8px; border-bottom:1px solid #f1f5f9;">
        <h3 style="font-family:var(--font-heading); font-size:15px; font-weight:700; color:#0f172a;">
          <span style="background:#0284c7; color:#ffffff; padding:3px 8px; border-radius:6px; font-size:12px; margin-right:6px;">Phần II</span>
          Đúng / Sai (${currentConfig.tfCount} Câu)
        </h3>
      </div>

      ${currentConfig.tfCount === 0 ? `
        <div style="font-size:12px; color:#94a3b8; text-align:center; padding:8px;">Không có câu hỏi Đúng / Sai.</div>
      ` : `
        <div style="display:flex; flex-direction:column; gap:12px;">
          ${Array.from({ length: currentConfig.tfCount }, (_, i) => i + 1).map(index => {
    const actualQNum = currentConfig.mcCount + index
    const tfObj = tfAnswers[index] || {}
    return `
              <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:10px; padding:10px;">
                <div style="font-weight:700; font-size:13px; color:#0f172a; margin-bottom:8px;">Câu ${actualQNum}</div>
                <div style="display:grid; grid-template-columns:1fr 1fr; gap:6px;">
                  ${['a', 'b', 'c', 'd'].map(sub => {
      const isTrue = tfObj[sub] === true
      const isFalse = tfObj[sub] === false
      return `
                      <div style="display:flex; align-items:center; justify-content:space-between; background:#ffffff; padding:4px 8px; border-radius:6px; border:1px solid #e2e8f0; font-size:12px;">
                        <span style="font-weight:700; color:#475569;">${sub})</span>
                        <div style="display:flex; gap:4px;">
                          <button type="button" class="tf-option-btn ${isTrue ? 'active-true' : ''}" data-index="${index}" data-sub="${sub}" data-val="true" style="
                            padding:2px 8px; border-radius:4px; font-weight:700; font-size:11px; cursor:pointer;
                            border:1px solid ${isTrue ? '#16a34a' : '#cbd5e1'};
                            background:${isTrue ? '#16a34a' : '#ffffff'};
                            color:${isTrue ? '#ffffff' : '#475569'};
                          ">Đ</button>
                          <button type="button" class="tf-option-btn ${isFalse ? 'active-false' : ''}" data-index="${index}" data-sub="${sub}" data-val="false" style="
                            padding:2px 8px; border-radius:4px; font-weight:700; font-size:11px; cursor:pointer;
                            border:1px solid ${isFalse ? '#dc2626' : '#cbd5e1'};
                            background:${isFalse ? '#dc2626' : '#ffffff'};
                            color:${isFalse ? '#ffffff' : '#475569'};
                          ">S</button>
                        </div>
                      </div>
                    `
    }).join('')}
                </div>
              </div>
            `
  }).join('')}
        </div>
      `}
    </div>

    <!-- PART 3: Short Answer -->
    <div class="card" style="margin:0; padding:16px;">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px; padding-bottom:8px; border-bottom:1px solid #f1f5f9;">
        <h3 style="font-family:var(--font-heading); font-size:15px; font-weight:700; color:#0f172a;">
          <span style="background:#059669; color:#ffffff; padding:3px 8px; border-radius:6px; font-size:12px; margin-right:6px;">Phần III</span>
          Trả lời ngắn (${currentConfig.saCount} Câu)
        </h3>
      </div>

      ${currentConfig.saCount === 0 ? `
        <div style="font-size:12px; color:#94a3b8; text-align:center; padding:8px;">Không có câu hỏi Trả lời ngắn.</div>
      ` : `
        <div style="display:flex; flex-direction:column; gap:8px;">
          ${Array.from({ length: currentConfig.saCount }, (_, i) => i + 1).map(index => {
    const actualQNum = currentConfig.mcCount + currentConfig.tfCount + index
    const val = saAnswers[index] || ''
    return `
              <div style="display:flex; align-items:center; justify-content:space-between; padding:8px 12px; background:#f8fafc; border:1px solid #e2e8f0; border-radius:10px;">
                <span style="font-weight:700; font-size:13px; color:#334155; width:54px;">Câu ${actualQNum}</span>
                <input type="text" class="form-input sa-input" data-index="${index}" value="${val}" placeholder="Nhập đáp án chuẩn..." style="padding:6px 10px; font-size:13px; background:#ffffff;">
              </div>
            `
  }).join('')}
        </div>
      `}
    </div>
  `
}

export function bindCreateHwEvents() {
  bindSidebarEvents()

  // PDF Preview pre-load if in Edit Mode
  const isEditMode = !!state.editHomeworkData
  const hwData = state.editHomeworkData
  const downloadBtn = document.getElementById('download-hw-pdf-btn')

  // Helper to refresh interactive cards
  const refreshInteractiveCards = () => {
    const previewContainer = document.getElementById('interactive-preview-container')
    if (previewContainer) {
      previewContainer.innerHTML = renderInteractiveCardsHtml()
      bindInteractiveCardEvents()
      renderMath(previewContainer)
    }
    renderHwQuestionMap()
    refreshProReview()
  }

  /* ---------- Pro: tổng quan, danh sách lỗi, trạng thái phân tích ---------- */
  const isPro = isAdminProUI()

  // Quét lỗi KaTeX trong DOM thẻ xem trước (KaTeX có thể nạp trễ → quét lại sau).
  const scanKatexErrors = () => {
    const container = document.getElementById('interactive-preview-container')
    const next = {}
    container?.querySelectorAll('.interactive-q-card').forEach(card => {
      const idx = parseInt(card.getAttribute('data-qindex'), 10)
      const msgs = Array.from(card.querySelectorAll('.katex-error')).map(el => {
        const raw = (el.getAttribute('title') || '').replace(/^ParseError:\s*/i, '').replace(/^KaTeX parse error:\s*/i, '')
        const src = (el.textContent || '').trim()
        return `${raw || 'không đọc được công thức'}${src ? ` — "${src.length > 40 ? src.slice(0, 40) + '…' : src}"` : ''}`
      })
      // KaTeX auto-render bỏ qua công thức lỗi cú pháp và để nguyên "$...$" thô → coi là lỗi hiển thị.
      // Chỉ kiểm khi KaTeX đã nạp (tránh báo nhầm lúc script CDN chưa chạy).
      if (typeof window.renderMathInElement === 'function' && typeof document.createTreeWalker === 'function') {
        const walker = document.createTreeWalker(card, NodeFilter.SHOW_TEXT, {
          acceptNode: (node) => node.parentElement?.closest('.katex, code, pre, textarea, script, style, .diagram-wrap, svg')
            ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT
        })
        let node
        while ((node = walker.nextNode())) {
          const text = (node.nodeValue || '').replace(/\\\$/g, '')
          const m = text.match(/\$\$?[^$]+\$\$?/)
          if (m) {
            const snippet = m[0].length > 40 ? m[0].slice(0, 40) + '…' : m[0]
            msgs.push(`không hiển thị được "${snippet}"`)
          }
        }
      }
      if (msgs.length && !isNaN(idx)) next[idx] = msgs
    })
    const changed = JSON.stringify(next) !== JSON.stringify(proKatexErrors)
    proKatexErrors = next
    return changed
  }

  const updateMdStatus = () => {
    const el = document.getElementById('ap-md-status')
    const textarea = document.getElementById('hw-markdown-input')
    if (!el || !textarea) return
    const dirty = textarea.value !== (proLastParsedMarkdown ?? '')
    el.className = `ap-md-status ${dirty ? 'is-dirty' : 'is-clean'}`
    if (dirty) {
      el.innerHTML = '<i class="fa-solid fa-circle-exclamation" aria-hidden="true"></i> Có thay đổi chưa phân tích'
    } else if (proLastParsedAt) {
      el.innerHTML = `<i class="fa-solid fa-circle-check" aria-hidden="true"></i> Đã phân tích ${interactiveQuestions.length} câu lúc ${proLastParsedAt.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}`
    } else {
      el.innerHTML = interactiveQuestions.length ? `<i class="fa-solid fa-circle-check" aria-hidden="true"></i> ${interactiveQuestions.length} câu đang xem trước` : ''
    }
  }

  const jumpToQuestion = (qIndex) => {
    const target = document.querySelector(`#interactive-preview-container .interactive-q-card[data-qindex="${qIndex}"]`)
    if (!target) return
    scrollToInteractiveQuestion(target)
    target.classList.remove('ap-q-flash')
    void target.offsetWidth
    target.classList.add('ap-q-flash')
    setTimeout(() => target.classList.remove('ap-q-flash'), 1700)
    try { target.focus({ preventScroll: true }) } catch (_) {}
  }

  // Sau khi phân tích thành công: thu gọn khung Markdown, cập nhật mô tả, đưa sơ đồ + xem trước lên màn hình
  const afterProParse = () => {
    const source = document.getElementById('ap-md-source')
    const meta = document.getElementById('ap-md-meta')
    const text = document.getElementById('hw-markdown-input')?.value || ''
    if (meta) meta.textContent = `${text ? text.split('\n').length : 0} dòng${proMdFileName ? ` · ${proMdFileName}` : ''}`
    if (source && interactiveQuestions.length) source.open = false
    const review = document.querySelector('.ap-q-workspace')
    if (review && typeof review.scrollIntoView === 'function') review.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }

  const renderProSummaryAndIssues = () => {
    const summaryEl = document.getElementById('ap-q-summary')
    const issuesEl = document.getElementById('ap-q-issues')
    if (!summaryEl && !issuesEl) return
    const all = collectAllQuestionIssues()
    const errQs = all.filter(i => i.errors.length)
    const warnQs = all.filter(i => !i.errors.length && i.warnings.length)
    const counts = { MULTIPLE_CHOICE: 0, TRUE_FALSE: 0, SHORT_ANSWER: 0, ESSAY: 0 }
    interactiveQuestions.forEach(q => { counts[q.questionType] = (counts[q.questionType] || 0) + 1 })
    const rawMax = interactiveQuestions.length ? calculateExamRawMax(interactiveQuestions) : 0
    if (summaryEl) {
      summaryEl.innerHTML = interactiveQuestions.length ? `
        <div class="ap-q-stat"><strong>${interactiveQuestions.length}</strong><span>câu hỏi</span></div>
        <div class="ap-q-stat"><strong>${counts.MULTIPLE_CHOICE}/${counts.TRUE_FALSE}/${counts.SHORT_ANSWER}</strong><span>TN / Đ-S / TLN</span></div>
        <div class="ap-q-stat"><strong>${rawMax}đ</strong><span>tổng điểm thô</span></div>
        <div class="ap-q-stat ${errQs.length ? 'is-error' : 'is-ok'}"><strong>${errQs.length}</strong><span>câu lỗi hiển thị</span></div>
        <div class="ap-q-stat ${warnQs.length ? 'is-warn' : 'is-ok'}"><strong>${warnQs.length}</strong><span>câu cần kiểm tra</span></div>
      ` : ''
    }
    if (issuesEl) {
      const list = all.filter(i => i.errors.length || i.warnings.length)
      if (!interactiveQuestions.length) {
        issuesEl.innerHTML = ''
      } else if (!list.length) {
        issuesEl.innerHTML = '<div class="ap-q-issues-ok"><i class="fa-solid fa-circle-check" aria-hidden="true"></i> Không phát hiện lỗi hiển thị hay thiếu đáp án.</div>'
      } else {
        issuesEl.innerHTML = `
          <details class="ap-q-issues-box" ${list.length <= 6 ? 'open' : ''}>
            <summary><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> ${list.length} câu cần xem lại <small>(bấm để đi tới câu)</small></summary>
            <ul>
              ${list.map(item => `
                <li>
                  <button type="button" class="ap-q-issue ${item.errors.length ? 'is-error' : 'is-warn'}" data-jump-qindex="${item.idx}">
                    <span class="ap-q-issue-num">Câu ${escapeHtml(item.qNum)}</span>
                    <span class="ap-q-issue-text">${[...item.errors, ...item.warnings].map(m => escapeHtml(m)).join(' · ')}</span>
                  </button>
                </li>
              `).join('')}
            </ul>
          </details>
        `
        issuesEl.querySelectorAll('[data-jump-qindex]').forEach(btn => {
          btn.addEventListener('click', () => jumpToQuestion(parseInt(btn.getAttribute('data-jump-qindex'), 10)))
        })
      }
    }
  }

  function refreshProReview() {
    if (!isPro || currentMode !== 'INTERACTIVE') return
    const mdTa = document.getElementById('hw-markdown-input')
    if (mdTa && mdTa.value === interactiveMarkdown) proLastParsedMarkdown = interactiveMarkdown
    scanKatexErrors()
    renderHwQuestionMap()
    renderProSummaryAndIssues()
    updateMdStatus()
    // KaTeX có thể render trễ (script defer) → quét lại một lần nữa.
    setTimeout(() => {
      if (scanKatexErrors()) {
        renderHwQuestionMap()
        renderProSummaryAndIssues()
      }
    }, 700)
  }
  window.refreshProHwReview = refreshProReview

  // Sơ đồ câu hỏi: nhóm theo loại, bấm ô để cuộn tới câu (như lịch sử bài tập)
  const renderHwQuestionMap = () => {
    const mapEl = document.getElementById('hw-question-map')
    if (!mapEl) return
    if (currentMode !== 'INTERACTIVE') {
      mapEl.innerHTML = `<div style="font-size:12px; color:#94a3b8; font-style:italic;">Sơ đồ chỉ khả dụng ở chế độ đề tương tác.</div>`
      return
    }
    if (!Array.isArray(interactiveQuestions) || interactiveQuestions.length === 0) {
      mapEl.innerHTML = `<div style="font-size:12px; color:#94a3b8; font-style:italic;">Chưa có câu hỏi nào. Thêm câu hỏi để xem sơ đồ.</div>`
      return
    }
    const hasAnswerKey = (q) => {
      if (q.questionType === 'MULTIPLE_CHOICE') return Boolean(q.mcAnswer)
      if (q.questionType === 'TRUE_FALSE') {
        const t = q.tfAnswers || {}
        return ['a', 'b', 'c', 'd'].every(k => t[k] !== undefined)
      }
      if (q.questionType === 'SHORT_ANSWER') return q.saAnswer !== undefined && q.saAnswer !== null && String(q.saAnswer).trim() !== ''
      return false
    }
    const groups = [
      { type: 'MULTIPLE_CHOICE', title: 'Trắc nghiệm' },
      { type: 'TRUE_FALSE', title: 'Đúng / Sai' },
      { type: 'SHORT_ANSWER', title: 'Trả lời ngắn' },
    ]
    if (isAdminProUI()) {
      const issues = collectAllQuestionIssues()
      const proGroups = [...groups, { type: 'ESSAY', title: 'Tự luận' }]
      mapEl.innerHTML = proGroups.map(g => {
        const list = issues.filter(i => interactiveQuestions[i.idx]?.questionType === g.type)
        if (!list.length) return ''
        return `
          <div class="ap-q-map-group">
            <div class="ap-q-map-label"><span>${g.title}</span><span>${list.length} câu</span></div>
            <div class="ap-q-map-grid">
              ${list.map(item => {
                const status = item.errors.length ? 'is-error' : (item.warnings.length ? 'is-warn' : 'is-ok')
                const label = item.errors.length ? 'lỗi hiển thị' : (item.warnings.length ? 'cần kiểm tra' : 'ổn')
                return `<button type="button" class="hw-map-cell ap-q-cell ${status}" data-qindex="${item.idx}" data-qnum="${escapeHtml(item.qNum)}" aria-label="Câu ${escapeHtml(item.qNum)} — ${label}" title="Câu ${escapeHtml(item.qNum)} — ${label}">${escapeHtml(item.qNum)}</button>`
              }).join('')}
            </div>
          </div>`
      }).join('')
      mapEl.querySelectorAll('.ap-q-cell').forEach(cell => {
        cell.addEventListener('click', () => {
          mapEl.querySelectorAll('.ap-q-cell').forEach(c => c.classList.remove('is-active'))
          cell.classList.add('is-active')
          const qIndex = parseInt(cell.getAttribute('data-qindex'), 10)
          const target = document.querySelector(`#interactive-preview-container .interactive-q-card[data-qindex="${qIndex}"]`)
          if (!target) return
          scrollToInteractiveQuestion(target)
          target.classList.remove('ap-q-flash')
          void target.offsetWidth
          target.classList.add('ap-q-flash')
          setTimeout(() => target.classList.remove('ap-q-flash'), 1700)
        })
      })
      return
    }
    mapEl.innerHTML = groups.map(g => {
      const list = interactiveQuestions.filter(q => q.questionType === g.type)
      if (list.length === 0) return ''
      return `
        <div style="margin-bottom:10px;">
          <div style="font-size:11px; font-weight:700; color:#475569; text-transform:uppercase; margin-bottom:6px; display:flex; justify-content:space-between; align-items:center;">
            <span>${g.title}</span>
            <span style="font-size:10px; background:#f1f5f9; color:#64748b; padding:2px 6px; border-radius:4px;">${list.length} câu</span>
          </div>
          <div style="display:grid; grid-template-columns:repeat(auto-fill, minmax(36px, 1fr)); gap:6px;">
            ${list.map(q => {
              const done = hasAnswerKey(q)
              const num = q.questionNumber
              return `
                <div class="hw-map-cell" role="button" tabindex="0" aria-label="Câu ${num} — ${done ? 'đã có đáp án' : 'thiếu đáp án'}" data-qnum="${num}" title="Câu ${num} — ${done ? 'đã có đáp án' : 'thiếu đáp án'}" style="
                  background:${done ? '#dcfce7' : '#fef3c7'};
                  color:${done ? '#16a34a' : '#d97706'};
                  border:1px solid ${done ? '#10b981' : '#f59e0b'};
                  height:34px; border-radius:8px; display:flex; align-items:center; justify-content:center;
                  font-weight:700; font-size:13px; cursor:pointer; user-select:none;">
                  ${num}
                </div>`
            }).join('')}
          </div>
        </div>`
    }).join('')

    mapEl.querySelectorAll('.hw-map-cell').forEach(cell => {
      cell.addEventListener('click', () => {
        const qNum = cell.getAttribute('data-qnum')
        const target = document.querySelector(`#interactive-preview-container .interactive-q-card[data-qnum="${qNum}"]`)
        mapEl.querySelectorAll('.hw-map-cell').forEach(c => c.classList.remove('hw-map-active'))
        cell.classList.add('hw-map-active')
        if (target) {
          scrollToInteractiveQuestion(target)
          const prevOutline = target.style.outline
          const prevBg = target.style.background
          target.style.outline = '2px solid #0066cc'
          target.style.background = '#eff6ff'
          setTimeout(() => {
            target.style.outline = prevOutline
            target.style.background = prevBg
            cell.classList.remove('hw-map-active')
          }, 1600)
        }
      })
      cell.addEventListener('keydown', event => {
        if (event.key !== 'Enter' && event.key !== ' ') return
        event.preventDefault()
        cell.click()
      })
    })
  }
  window.refreshHwQuestionMap = renderHwQuestionMap

  // Synchronize counts and answers with the right column answer matrix
  const syncCountsFromInteractive = () => {
    const mcQ = interactiveQuestions.filter(q => q.questionType === 'MULTIPLE_CHOICE')
    const tfQ = interactiveQuestions.filter(q => q.questionType === 'TRUE_FALSE')
    const saQ = interactiveQuestions.filter(q => q.questionType === 'SHORT_ANSWER')

    currentConfig.mcCount = mcQ.length
    currentConfig.tfCount = tfQ.length
    currentConfig.saCount = saQ.length

    mcAnswers = {}
    mcQ.forEach((q, idx) => {
      mcAnswers[idx + 1] = q.mcAnswer || 'A'
    })

    tfAnswers = {}
    tfQ.forEach((q, idx) => {
      tfAnswers[idx + 1] = q.tfAnswers || { a: true, b: true, c: false, d: true }
    })

    saAnswers = {}
    saQ.forEach((q, idx) => {
      saAnswers[idx + 1] = q.saAnswer !== undefined && q.saAnswer !== null ? String(q.saAnswer) : ''
    })

    const mcInput = document.getElementById('cfg-mc-count')
    const tfInput = document.getElementById('cfg-tf-count')
    const saInput = document.getElementById('cfg-sa-count')
    if (mcInput) mcInput.value = currentConfig.mcCount
    if (tfInput) tfInput.value = currentConfig.tfCount
    if (saInput) saInput.value = currentConfig.saCount

    const matrixContainer = document.getElementById('answer-matrix-container')
    if (matrixContainer) {
      matrixContainer.innerHTML = renderAnswerMatrix()
      bindMatrixEvents()
    }
  }

  // Open dedicated Markdown Editor Modal for a single question
  const openEditSingleQuestionModal = (qIndex) => {
    const q = interactiveQuestions[qIndex]
    if (!q) return

    const qNum = q.questionNumber || (qIndex + 1)
    const typeLabel = q.questionType === 'MULTIPLE_CHOICE'
      ? 'Trắc nghiệm ABCD'
      : (q.questionType === 'TRUE_FALSE' ? 'Đúng / Sai' : 'Trả lời ngắn')
    const initialMd = formatQuestionToMarkdown(q)

    const modalBodyHtml = `
      <div style="display:flex; flex-direction:column; gap:12px;">
        <!-- Guide banner -->
        <div style="background:#f0f9ff; border:1px solid #bae6fd; border-radius:8px; padding:10px 14px; font-size:12px; color:#0369a1; line-height:1.5;">
          <div style="font-weight:700; margin-bottom:4px; display:flex; align-items:center; gap:6px;">
            <i class="fa-solid fa-circle-info"></i> Quy tắc Markdown (${typeLabel}):
          </div>
          <div style="display:flex; flex-direction:column; gap:2px; font-size:11.5px;">
            ${q.questionType === 'MULTIPLE_CHOICE' ? `
              <span>- Đánh dấu <code>*</code> trước phương án đúng (Ví dụ: <code>*B. Tọa độ (-1; 2)</code>).</span>
              <span>- Công thức Toán trong <code>$...$</code> hoặc <code>$$...$$</code>. Hóa học trong <code>$\\ce{...}$</code>.</span>
              <span>- Thêm <code>[Ảnh]</code> nếu có hình minh họa. Nhập <code>[Lời giải]</code> ở cuối nếu có giải thích.</span>
            ` : (q.questionType === 'TRUE_FALSE' ? `
              <span>- Đánh dấu <code>*</code> trước mệnh đề <strong>ĐÚNG</strong> (Ví dụ: <code>*a) Khẳng định 1</code>, <code>b) Khẳng định 2</code>).</span>
              <span>- Công thức Toán trong <code>$...$</code>. Thêm <code>[Ảnh]</code> nếu có hình. <code>[Lời giải]</code> để giải thích chi tiết.</span>
            ` : `
              <span>- Cú pháp: <code>[Đáp án: 2.67]</code>, <code>[Dung sai: 0.05]</code> (tùy chọn).</span>
              <span>- Công thức Toán trong <code>$...$</code>. Thêm <code>[Ảnh]</code> nếu có hình. <code>[Lời giải]</code> để giải thích chi tiết.</span>
            `)}
          </div>
        </div>

        <!-- Quick insert toolbar & Tabs -->
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
          <!-- Quick insert buttons -->
          <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
            <span style="font-size:11px; font-weight:700; color:#64748b;">Chèn nhanh:</span>
            <button type="button" id="btn-insert-math" class="btn-secondary" style="padding:3px 8px; font-size:11px; border-radius:4px; cursor:pointer;" title="Chèn công thức toán LaTeX">$...$</button>
            <button type="button" id="btn-insert-chem" class="btn-secondary" style="padding:3px 8px; font-size:11px; border-radius:4px; cursor:pointer;" title="Chèn công thức hóa học">\\ce{...}</button>
            <button type="button" id="btn-insert-img-tag" class="btn-secondary" style="padding:3px 8px; font-size:11px; border-radius:4px; cursor:pointer;" title="Chèn thẻ ảnh">[Ảnh]</button>
            <button type="button" id="btn-insert-sol-tag" class="btn-secondary" style="padding:3px 8px; font-size:11px; border-radius:4px; cursor:pointer;" title="Chèn thẻ lời giải">[Lời giải]</button>
            ${q.questionType !== 'SHORT_ANSWER' ? `
              <button type="button" id="btn-insert-star" class="btn-secondary" style="padding:3px 8px; font-size:11px; border-radius:4px; cursor:pointer;" title="Chèn dấu sao đánh dấu đáp án đúng">* (Đúng)</button>
            ` : ''}
          </div>

          <!-- Tab Switch -->
          <div style="display:flex; border:1px solid #cbd5e1; border-radius:6px; overflow:hidden; background:#f1f5f9;">
            <button type="button" id="tab-btn-edit-md" style="padding:4px 12px; font-size:12px; font-weight:600; border:none; background:#0066cc; color:#ffffff; cursor:pointer;">
              <i class="fa-solid fa-code"></i> Soạn thảo
            </button>
            <button type="button" id="tab-btn-preview-md" style="padding:4px 12px; font-size:12px; font-weight:600; border:none; background:transparent; color:#64748b; cursor:pointer;">
              <i class="fa-solid fa-eye"></i> Xem trước
            </button>
          </div>
        </div>

        <!-- Editor Pane -->
        <div id="single-q-edit-pane">
          <textarea id="single-q-md-textarea" style="width:100%; height:260px; font-family:'Fira Code', monospace, sans-serif; font-size:13px; line-height:1.6; padding:12px; border:1px solid #cbd5e1; border-radius:8px; background:#f8fafc; color:#1e293b; resize:vertical; box-sizing:border-box; outline:none;">${escapeHtml(initialMd)}</textarea>
          <div style="font-size:11px; color:#64748b; margin-top:4px; display:flex; justify-content:space-between; flex-wrap:wrap; gap:4px;">
            <span><i class="fa-solid fa-paste"></i> Mẹo: Bấm Ctrl+V trong ô này để dán ảnh chụp màn hình</span>
            <span>Cú pháp chuẩn Bộ GD&ĐT 2025</span>
          </div>
        </div>

        <!-- Preview Pane (Hidden by default) -->
        <div id="single-q-preview-pane" style="display:none; min-height:220px; max-height:360px; overflow-y:auto; border:1px solid #e2e8f0; border-radius:8px; padding:14px; background:#ffffff;">
          <div id="single-q-preview-content"></div>
        </div>
      </div>
    `

    openModal(`Sửa Markdown - Câu ${qNum} (${typeLabel})`, modalBodyHtml, async () => {
      const textarea = document.getElementById('single-q-md-textarea')
      const newText = (textarea?.value || '').trim()
      if (!newText) {
        showToast('Nội dung câu hỏi không được để trống!', 'warning')
        return false
      }

      const parsed = parseExamMarkdown(newText, q.questionType)
      if (!parsed.questions || parsed.questions.length === 0) {
        showToast('Không tìm thấy câu hỏi hợp lệ! Vui lòng giữ đúng định dạng [Câu ...]', 'error')
        return false
      }

      const newQ = parsed.questions[0]
      newQ.questionNumber = qIndex + 1
      // Preserve existing image if user didn't supply new one but kept [Ảnh] or old image was attached
      if (newText.includes('[Ảnh]') && !newQ.imageUrl && q.imageUrl) {
        newQ.imageUrl = q.imageUrl
        newQ.hasImagePlaceholder = true
      } else if (!newText.includes('[Ảnh]')) {
        newQ.imageUrl = ''
        newQ.hasImagePlaceholder = false
      }

      // Preserve points
      newQ.points = q.points || newQ.points

      // Update in array
      interactiveQuestions[qIndex] = newQ

      // Sync global markdown
      interactiveMarkdown = formatExamToMarkdown(interactiveQuestions)
      const globalMdTextarea = document.getElementById('hw-markdown-input')
      if (globalMdTextarea) {
        globalMdTextarea.value = interactiveMarkdown
      }
      proLastParsedMarkdown = interactiveMarkdown

      // Re-render cards and sync counts
      refreshInteractiveCards()
      syncCountsFromInteractive()
      const qIssues = validateQuestionDiagrams(newQ)
      if (qIssues.errors.length) {
        showToast(`Câu ${newQ.questionNumber || qNum} còn ${qIssues.errors.length} lỗi khối hình — xem "Chẩn đoán khối hình" bên dưới phần đề.`, 'error')
      } else if (qIssues.warnings.length) {
        showToast(`Đã cập nhật Câu ${newQ.questionNumber || qNum} (${qIssues.warnings.length} cảnh báo khối hình cần kiểm tra).`, 'warning')
      } else {
        showToast(`Đã cập nhật nội dung Câu ${newQ.questionNumber || qNum} thành công!`, 'success')
      }
      return true
    })

    const modalContainer = document.querySelector('#modal-container .modal-content')
    if (modalContainer) modalContainer.style.maxWidth = '780px'

    // Bind toolbar & preview tabs inside modal
    const textarea = document.getElementById('single-q-md-textarea')
    const editPane = document.getElementById('single-q-edit-pane')
    const previewPane = document.getElementById('single-q-preview-pane')
    const editTabBtn = document.getElementById('tab-btn-edit-md')
    const previewTabBtn = document.getElementById('tab-btn-preview-md')

    const insertAtCursor = (text) => {
      if (!textarea) return
      const start = textarea.selectionStart || 0
      const end = textarea.selectionEnd || 0
      const val = textarea.value
      textarea.value = val.substring(0, start) + text + val.substring(end)
      textarea.focus()
      textarea.selectionStart = textarea.selectionEnd = start + text.length
    }

    document.getElementById('btn-insert-math')?.addEventListener('click', () => insertAtCursor('$x^2$'))
    document.getElementById('btn-insert-chem')?.addEventListener('click', () => insertAtCursor('$\\ce{H2SO4}$'))
    document.getElementById('btn-insert-img-tag')?.addEventListener('click', () => insertAtCursor('\n[Ảnh]\n'))
    document.getElementById('btn-insert-sol-tag')?.addEventListener('click', () => insertAtCursor('\n[Lời giải]\n'))
    document.getElementById('btn-insert-star')?.addEventListener('click', () => insertAtCursor('*'))

    // Paste listener for image inside modal textarea
    textarea?.addEventListener('paste', async (e) => {
      const items = (e.clipboardData || window.clipboardData)?.items
      if (!items) return
      for (let i = 0; i < items.length; i++) {
        if (items[i].type.indexOf('image') !== -1) {
          e.preventDefault()
          const blob = items[i].getAsFile()
          try {
            showToast('Đang xử lý ảnh dán...', 'info')
            const dataUrl = await compressImage(blob)
            q.imageUrl = dataUrl
            q.hasImagePlaceholder = true
            if (!textarea.value.includes('[Ảnh]')) {
              insertAtCursor('\n[Ảnh]\n')
            }
            showToast('Đã dán ảnh vào câu hỏi!', 'success')
          } catch (err) {
            showToast(`Lỗi dán ảnh: ${err.message}`, 'error')
          }
          break
        }
      }
    })

    const updatePreview = () => {
      const content = textarea?.value || ''
      const parsed = parseExamMarkdown(content, q.questionType)
      const previewSlot = document.getElementById('single-q-preview-content')
      if (!previewSlot) return
      if (parsed.questions && parsed.questions.length > 0) {
        const pQ = parsed.questions[0]
        if (q.imageUrl && !pQ.imageUrl && content.includes('[Ảnh]')) {
          pQ.imageUrl = q.imageUrl
        }
        previewSlot.innerHTML = `
          <div style="font-weight:700; font-size:14px; margin-bottom:8px; color:#0f172a;">Câu ${pQ.questionNumber || qNum}</div>
          <div class="interactive-q-prompt" style="font-size:14px; margin-bottom:10px;">${renderMarkdown(pQ.promptText || '')}</div>
          ${pQ.imageUrl ? `<img src="${pQ.imageUrl}" style="max-width:100%; max-height:220px; object-fit:contain; border-radius:6px; margin:8px 0; display:block;" />` : ''}
          ${pQ.questionType === 'MULTIPLE_CHOICE' ? `
            <div class="exam-options-grid" style="display:grid; grid-template-columns:1fr 1fr; gap:6px; margin-bottom:8px;">
              ${(pQ.options || []).map(o => `
                <div style="padding:6px 10px; border-radius:6px; font-size:12.5px; border:1px solid ${pQ.mcAnswer === o.id ? '#16a34a' : '#cbd5e1'}; background:${pQ.mcAnswer === o.id ? '#f0fdf4' : '#ffffff'}; font-weight:${pQ.mcAnswer === o.id ? '700' : 'normal'}; color:${pQ.mcAnswer === o.id ? '#15803d' : '#334155'};">
                  <strong>${o.id}.</strong> ${renderMarkdown(o.text || '')}
                </div>
              `).join('')}
            </div>
          ` : (pQ.questionType === 'TRUE_FALSE' ? `
            <div style="display:flex; flex-direction:column; gap:4px; margin-bottom:8px;">
              ${(pQ.options || []).map(s => `
                <div style="padding:4px 8px; border-radius:6px; font-size:12px; background:#f8fafc; border:1px solid #e2e8f0; display:flex; justify-content:space-between; align-items:center;">
                  <span><strong>${s.id})</strong> ${renderMarkdown(s.text || '')}</span>
                  <span class="badge" style="background:${pQ.tfAnswers?.[s.id] ? '#16a34a' : '#dc2626'}; color:#fff; font-size:10.5px; padding:1px 6px;">${pQ.tfAnswers?.[s.id] ? 'ĐÚNG' : 'SAI'}</span>
                </div>
              `).join('')}
            </div>
          ` : `
            <div style="font-size:12.5px; font-weight:600; color:#15803d; background:#dcfce7; padding:6px 10px; border-radius:6px; margin-bottom:8px;">
              Đáp án: <code>${escapeHtml(pQ.saAnswer || 'Chưa nhập')}</code> ${pQ.saTolerance ? `(&plusmn; ${pQ.saTolerance})` : ''}
            </div>
          `)}
          ${pQ.explanation ? `
            <div style="margin-top:8px; padding:6px 10px; background:#f1f5f9; border-left:3px solid #0284c7; font-size:12px; color:#334155;">
              <strong>Lời giải:</strong> ${renderMarkdown(pQ.explanation)}
            </div>
          ` : ''}
        `
        renderMath(previewSlot)
      } else {
        previewSlot.innerHTML = '<div style="color:#ef4444; font-size:12px;">Cú pháp Markdown chưa hợp lệ!</div>'
      }
    }

    editTabBtn?.addEventListener('click', () => {
      editTabBtn.style.background = '#0066cc'
      editTabBtn.style.color = '#ffffff'
      previewTabBtn.style.background = 'transparent'
      previewTabBtn.style.color = '#64748b'
      editPane.style.display = 'block'
      previewPane.style.display = 'none'
    })

    previewTabBtn?.addEventListener('click', () => {
      previewTabBtn.style.background = '#0066cc'
      previewTabBtn.style.color = '#ffffff'
      editTabBtn.style.background = 'transparent'
      editTabBtn.style.color = '#64748b'
      editPane.style.display = 'none'
      previewPane.style.display = 'block'
      updatePreview()
    })
  }

  // Bind events for preview question cards (option click, image paste, upload, drop, edit MD)
  const bindInteractiveCardEvents = () => {
    const previewContainer = document.getElementById('interactive-preview-container')
    if (!previewContainer) return

    // Render KaTeX Math & Chem
    renderMath(previewContainer)

    // Edit MD button click
    previewContainer.querySelectorAll('.btn-edit-q-md').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation()
        const qIndex = parseInt(btn.getAttribute('data-qindex'), 10)
        openEditSingleQuestionModal(qIndex)
      })
    })

    // Option cards click in preview (changes the correct answer)
    previewContainer.querySelectorAll('.exam-option-card').forEach(card => {
      card.addEventListener('click', () => {
        const qIndex = parseInt(card.getAttribute('data-qindex'), 10)
        const optId = card.getAttribute('data-optid')
        const q = interactiveQuestions[qIndex]
        if (q && q.questionType === 'MULTIPLE_CHOICE') {
          q.mcAnswer = optId
          interactiveMarkdown = formatExamToMarkdown(interactiveQuestions)
          const mdInput = document.getElementById('hw-markdown-input')
          if (mdInput) mdInput.value = interactiveMarkdown
          refreshInteractiveCards()
          syncCountsFromInteractive()
        }
      })
    })

    // TF statement rows toggle
    previewContainer.querySelectorAll('.tf-statement-row').forEach(row => {
      row.addEventListener('click', () => {
        const qIndex = parseInt(row.getAttribute('data-qindex'), 10)
        const strong = row.querySelector('strong')
        const subId = row.getAttribute('data-subid') || strong?.textContent?.replace(/[\)\.\:]/g, '').trim().toLowerCase()
        const q = interactiveQuestions[qIndex]
        if (q && q.questionType === 'TRUE_FALSE' && subId) {
          if (!q.tfAnswers) q.tfAnswers = {}
          q.tfAnswers[subId] = !q.tfAnswers[subId]
          interactiveMarkdown = formatExamToMarkdown(interactiveQuestions)
          const mdInput = document.getElementById('hw-markdown-input')
          if (mdInput) mdInput.value = interactiveMarkdown
          refreshInteractiveCards()
          syncCountsFromInteractive()
        }
      })
    })

    // Preset button clicks
    previewContainer.querySelectorAll('.btn-apply-preset').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation()
        const presetKey = btn.getAttribute('data-preset')
        applyExamPreset(interactiveQuestions, presetKey)
        refreshInteractiveCards()
        showToast(`Đã áp dụng mẫu phân bổ điểm: ${btn.textContent.trim()}`, 'success')
      })
    })

    // Points input change & real-time badge update
    previewContainer.querySelectorAll('.q-points-input').forEach(input => {
      const updatePoints = (val) => {
        const qIndex = parseInt(input.getAttribute('data-qindex'), 10)
        const q = interactiveQuestions[qIndex]
        if (q) {
          q.points = Math.max(0, parseFloat(val) || 0)
          const rawMax = calculateExamRawMax(interactiveQuestions)
          const badge = document.getElementById('raw-max-points-badge')
          if (badge) {
            const isStandard10 = Math.abs(rawMax - 10.0) < 1e-4
            badge.style.background = isStandard10 ? '#dcfce7' : '#eff6ff'
            badge.style.color = isStandard10 ? '#16a34a' : '#0284c7'
            badge.style.borderColor = isStandard10 ? '#bbf7d0' : '#bfdbfe'
            badge.innerHTML = `<i class="fa-solid ${isStandard10 ? 'fa-circle-check' : 'fa-calculator'}"></i> Tổng điểm thô: <strong>${rawMax}đ</strong> ${isStandard10 ? '(Chuẩn 10.0đ)' : '→ Tự động quy đổi thang 10'}`
          }
        }
      }

      input.addEventListener('input', (e) => {
        updatePoints(e.target.value)
      })

      input.addEventListener('change', (e) => {
        updatePoints(e.target.value)
      })
    })

    // Remove image button
    previewContainer.querySelectorAll('.btn-remove-q-image').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation()
        const qIndex = parseInt(btn.getAttribute('data-qindex'), 10)
        const q = interactiveQuestions[qIndex]
        if (q) {
          q.imageUrl = ''
          q.hasImagePlaceholder = false
          interactiveMarkdown = formatExamToMarkdown(interactiveQuestions)
          const mdInput = document.getElementById('hw-markdown-input')
          if (mdInput) mdInput.value = interactiveMarkdown
          refreshInteractiveCards()
          showToast(`Đã xóa ảnh của Câu ${q.questionNumber || (qIndex + 1)}`, 'info')
        }
      })
    })

    // File input changes
    previewContainer.querySelectorAll('.q-image-file-input').forEach(input => {
      input.addEventListener('change', async (e) => {
        const file = e.target.files?.[0]
        if (!file) return
        const qIndex = parseInt(input.getAttribute('data-qindex'), 10)
        const q = interactiveQuestions[qIndex]
        if (!q) return
        try {
          showToast(`Đang nén ảnh cho Câu ${q.questionNumber || (qIndex + 1)}...`, 'info')
          const dataUrl = await compressImage(file)
          q.imageUrl = dataUrl
          q.hasImagePlaceholder = true
          interactiveMarkdown = formatExamToMarkdown(interactiveQuestions)
          const mdInput = document.getElementById('hw-markdown-input')
          if (mdInput) mdInput.value = interactiveMarkdown
          refreshInteractiveCards()
          showToast(`Đã chèn ảnh cho Câu ${q.questionNumber || (qIndex + 1)} thành công!`, 'success')
        } catch (err) {
          showToast(`Lỗi: ${err.message}`, 'error')
        }
      })
    })

    // Image paste zones (Click to browse, drag & drop)
    previewContainer.querySelectorAll('.image-paste-zone').forEach(zone => {
      const qIndex = parseInt(zone.getAttribute('data-qindex'), 10)

      zone.addEventListener('click', (e) => {
        if (e.target.closest('.btn-remove-q-image')) return
        const fileInput = zone.querySelector('.q-image-file-input')
        if (fileInput) fileInput.click()
      })

      zone.addEventListener('dragover', (e) => {
        e.preventDefault()
        zone.style.borderColor = '#0066cc'
        zone.style.background = '#eff6ff'
      })
      zone.addEventListener('dragleave', () => {
        zone.style.borderColor = '#cbd5e1'
        zone.style.background = '#f8fafc'
      })
      zone.addEventListener('drop', async (e) => {
        e.preventDefault()
        zone.style.borderColor = '#cbd5e1'
        zone.style.background = '#f8fafc'
        const file = e.dataTransfer?.files?.[0]
        if (file && file.type.startsWith('image/')) {
          const q = interactiveQuestions[qIndex]
          if (!q) return
          try {
            showToast(`Đang nén ảnh cho Câu ${q.questionNumber || (qIndex + 1)}...`, 'info')
            const dataUrl = await compressImage(file)
            q.imageUrl = dataUrl
            q.hasImagePlaceholder = true
            interactiveMarkdown = formatExamToMarkdown(interactiveQuestions)
            const mdInput = document.getElementById('hw-markdown-input')
            if (mdInput) mdInput.value = interactiveMarkdown
            refreshInteractiveCards()
            showToast(`Đã đính kèm ảnh cho Câu ${q.questionNumber || (qIndex + 1)}!`, 'success')
          } catch (err) {
            showToast(`Lỗi: ${err.message}`, 'error')
          }
        }
      })
    })

    // Paste listener (Ctrl + V) on question cards
    previewContainer.querySelectorAll('.interactive-q-card').forEach(card => {
      card.addEventListener('paste', async (e) => {
        const items = (e.clipboardData || window.clipboardData)?.items
        if (!items) return
        for (let i = 0; i < items.length; i++) {
          if (items[i].type.indexOf('image') !== -1) {
            e.preventDefault()
            e.stopPropagation()
            const blob = items[i].getAsFile()
            const qIndex = parseInt(card.getAttribute('data-qindex'), 10)
            const q = interactiveQuestions[qIndex]
            if (!q) return
            try {
              showToast(`Đang dán ảnh chụp màn hình cho Câu ${q.questionNumber || (qIndex + 1)}...`, 'info')
              const dataUrl = await compressImage(blob)
              q.imageUrl = dataUrl
              q.hasImagePlaceholder = true
              interactiveMarkdown = formatExamToMarkdown(interactiveQuestions)
              const mdInput = document.getElementById('hw-markdown-input')
              if (mdInput) mdInput.value = interactiveMarkdown
              refreshInteractiveCards()
              showToast(`Đã dán ảnh cho Câu ${q.questionNumber || (qIndex + 1)} thành công!`, 'success')
            } catch (err) {
              showToast(`Lỗi: ${err.message}`, 'error')
            }
            break
          }
        }
      })
    })
  }

  // Update Left Pane on tab switch
  const updateLeftPane = () => {
    const leftPane = document.getElementById('create-hw-left-pane')
    if (leftPane) {
      leftPane.innerHTML = isAdminProUI()
        ? renderProQuestionPane(hwData?.homework, isEditMode, downloadBtn?.getAttribute('href'), downloadBtn?.getAttribute('download'))
        : renderLeftColumn(hwData?.homework, isEditMode, downloadBtn?.getAttribute('href'), downloadBtn?.getAttribute('download'))
      bindInteractiveToolbarEvents()
      if (currentMode === 'INTERACTIVE') {
        bindInteractiveCardEvents()
        bindInteractivePdfEvents()
        syncCountsFromInteractive()
        renderHwQuestionMap()
        refreshProReview()
        if (isAdminProUI()) {
          bindMdFileImport()
          bindProPdfControls()
        }
      } else {
        initPdfListeners()
        if (isAdminProUI()) bindPdfAnswerTools()
      }
    }
  }

  // Toolbar events (Mẫu Toán, Mẫu Hóa, Phân tích)
  const bindInteractiveToolbarEvents = () => {
    document.getElementById('btn-mode-interactive')?.addEventListener('click', () => {
      currentMode = 'INTERACTIVE'
      updateLeftPane()
    })
    document.getElementById('btn-mode-pdf')?.addEventListener('click', () => {
      currentMode = 'PDF'
      updateLeftPane()
    })

    // Math template
    document.getElementById('btn-load-math-tpl')?.addEventListener('click', () => {
      const textarea = document.getElementById('hw-markdown-input')
      if (textarea) textarea.value = MATH_TEMPLATE
      interactiveMarkdown = MATH_TEMPLATE
      const parsed = parseExamMarkdown(MATH_TEMPLATE)
      interactiveQuestions = parsed.questions || []
      refreshInteractiveCards()
      syncCountsFromInteractive()
      showToast('Đã nạp đề mẫu môn Toán (Chuẩn BGD)!', 'success')
    })

    // Chem template
    document.getElementById('btn-load-chem-tpl')?.addEventListener('click', () => {
      const textarea = document.getElementById('hw-markdown-input')
      if (textarea) textarea.value = CHEM_TEMPLATE
      interactiveMarkdown = CHEM_TEMPLATE
      const parsed = parseExamMarkdown(CHEM_TEMPLATE)
      interactiveQuestions = parsed.questions || []
      refreshInteractiveCards()
      syncCountsFromInteractive()
      showToast('Đã nạp đề mẫu môn Hóa học (Chuẩn BGD)!', 'success')
    })

    // Parse button
    document.getElementById('btn-parse-markdown')?.addEventListener('click', () => {
      const textarea = document.getElementById('hw-markdown-input')
      const text = textarea?.value || ''
      interactiveMarkdown = text
      const parsed = parseExamMarkdown(text)
      if (parsed.questions && parsed.questions.length > 0) {
        // Guarantee sequential 1..N numbering
        parsed.questions.forEach((q, idx) => {
          q.questionNumber = idx + 1
        })
        // Preserve any existing attached images if questions match by index or type+number
        parsed.questions.forEach((newQ, idx) => {
          let oldQ = interactiveQuestions[idx]
          if (!oldQ || oldQ.questionType !== newQ.questionType || oldQ.questionNumber !== newQ.questionNumber) {
            oldQ = interactiveQuestions.find(x => x.questionType === newQ.questionType && x.questionNumber === newQ.questionNumber)
          }
          if (oldQ && oldQ.imageUrl) {
            newQ.imageUrl = oldQ.imageUrl
            newQ.hasImagePlaceholder = true
          }
        })
        interactiveQuestions = parsed.questions
        proLastParsedMarkdown = text
        proLastParsedAt = new Date()
        refreshInteractiveCards()
        syncCountsFromInteractive()
        const issues = collectDiagramIssues(interactiveQuestions)
        const errCount = issues.reduce((s, it) => s + it.errors.length, 0)
        const warnCount = issues.reduce((s, it) => s + it.warnings.length, 0)
        if (isAdminProUI()) {
          afterProParse()
          setTimeout(() => {
            const all = collectAllQuestionIssues()
            const bad = all.filter(i => i.errors.length).length
            const warn = all.filter(i => !i.errors.length && i.warnings.length).length
            if (bad || warn) showToast(`Đã phân tích ${parsed.questions.length} câu: ${bad} câu lỗi hiển thị, ${warn} câu cần kiểm tra — xem sơ đồ câu hỏi.`, bad ? 'error' : 'warning')
            else showToast(`Đã phân tích ${parsed.questions.length} câu hỏi, không phát hiện lỗi.`, 'success')
          }, 750)
        } else if (errCount > 0) {
          showToast(`Đã phân tích ${parsed.questions.length} câu hỏi, nhưng có ${errCount} LỖI khối hình — xem mục "Chẩn đoán khối hình" và sửa trước khi lưu.`, 'error')
        } else if (warnCount > 0) {
          showToast(`Đã phân tích thành công ${parsed.questions.length} câu hỏi (${warnCount} cảnh báo khối hình cần kiểm tra).`, 'warning')
        } else {
          showToast(`Đã phân tích thành công ${parsed.questions.length} câu hỏi!`, 'success')
        }
      } else {
        showToast(isAdminProUI()
          ? 'Không tìm thấy câu hỏi hợp lệ. Mỗi câu cần bắt đầu bằng [Câu 1], [Câu 2]… — xem "Cú pháp soạn đề".'
          : 'Không tìm thấy câu hỏi hợp lệ trong văn bản!', 'error')
      }
    })

    // Pro: theo dõi thay đổi Markdown + phím tắt Ctrl/Cmd + Enter để phân tích
    const proMdInput = isAdminProUI() ? document.getElementById('hw-markdown-input') : null
    if (proMdInput) {
      proMdInput.addEventListener('input', updateMdStatus)
      // Dán đề vào khung → tự phân tích
      proMdInput.addEventListener('paste', () => {
        setTimeout(() => {
          if (proMdInput.value.trim()) {
            proMdFileName = ''
            document.getElementById('btn-parse-markdown')?.click()
          }
        }, 0)
      })
      // Kéo-thả file .md vào khung Markdown
      const dropZone = document.getElementById('ap-md-source')
      if (dropZone) {
        dropZone.addEventListener('dragover', (e) => {
          if (!e.dataTransfer?.types?.includes?.('Files')) return
          e.preventDefault()
          dropZone.classList.add('is-dragover')
        })
        dropZone.addEventListener('dragleave', (e) => {
          if (!dropZone.contains(e.relatedTarget)) dropZone.classList.remove('is-dragover')
        })
        dropZone.addEventListener('drop', async (e) => {
          const file = e.dataTransfer?.files?.[0]
          dropZone.classList.remove('is-dragover')
          if (!file) return
          e.preventDefault()
          if (!/\.(md|markdown|txt)$/i.test(file.name)) {
            showToast('Chỉ nhận file .md, .markdown hoặc .txt', 'warning')
            return
          }
          try {
            const text = await file.text()
            if (!text.trim()) { showToast('File .md trống!', 'error'); return }
            proMdInput.value = text
            proMdFileName = file.name
            document.getElementById('btn-parse-markdown')?.click()
          } catch (err) {
            showToast(`Đọc file thất bại: ${err.message}`, 'error')
          }
        })
      }
      proMdInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
          e.preventDefault()
          document.getElementById('btn-parse-markdown')?.click()
        }
      })
    }

    // Xuất PDF đề (đề trắng / kèm đáp án) từ nội dung Markdown hiện tại
    document.getElementById('btn-export-exam-pdf')?.addEventListener('click', () => {
      openModal('Xuất PDF đề bài', `
        <p style="margin:0 0 12px; font-size:13px; color:#475569;">Chọn loại bản in. Trình duyệt sẽ mở hộp thoại in — chọn <strong>Lưu dưới dạng PDF</strong>.</p>
        <div style="display:flex; gap:10px; flex-wrap:wrap;">
          <button type="button" class="btn-secondary" id="btn-export-pdf-student" style="width:auto; padding:10px 16px; cursor:pointer;">
            <i class="fa-regular fa-file-lines"></i> Đề trắng
          </button>
          <button type="button" class="btn-primary" id="btn-export-pdf-answer" style="width:auto; padding:10px 16px; cursor:pointer;">
            <i class="fa-solid fa-file-circle-check"></i> Đề kèm đáp án & lời giải
          </button>
        </div>
      `, null, { cancelLabel: 'Đóng' })
      const runExport = async (mode) => {
        closeModal()
        const text = document.getElementById('hw-markdown-input')?.value || ''
        if (!text.trim()) {
          showToast('Nội dung đề đang trống, chưa thể xuất PDF.', 'warning')
          return
        }
        const parsed = parseExamMarkdown(text)
        const questions = parsed.questions || []
        if (!questions.length) {
          showToast(parsed.error || 'Không tìm thấy câu hỏi hợp lệ để xuất PDF!', 'error')
          return
        }
        questions.forEach((q, idx) => { q.questionNumber = idx + 1 })
        // Giữ ảnh đã dán thủ công (giống nút Phân tích)
        questions.forEach((newQ, idx) => {
          let oldQ = interactiveQuestions[idx]
          if (!oldQ || oldQ.questionType !== newQ.questionType || oldQ.questionNumber !== newQ.questionNumber) {
            oldQ = interactiveQuestions.find(x => x.questionType === newQ.questionType && x.questionNumber === newQ.questionNumber)
          }
          if (oldQ && oldQ.imageUrl && !newQ.imageUrl) newQ.imageUrl = oldQ.imageUrl
        })
        const diagErrors = questions.reduce((sum, q) => sum + validateQuestionDiagrams(q).errors.length, 0)
        if (diagErrors > 0) {
          showToast(`Đề có ${diagErrors} lỗi khối hình — bản in sẽ hiển thị hộp báo lỗi tại vị trí đó.`, 'warning')
        }
        const hwType = document.getElementById('hw-type')?.value || 'PRACTICE'
        const duration = parseInt(document.getElementById('hw-duration')?.value || '', 10)
        await exportExamPdf({
          title: document.getElementById('hw-title')?.value.trim() || 'De_bai',
          meta: { durationMinutes: Number.isFinite(duration) ? duration : null },
          questions,
          mode,
          role: state.user?.role,
          homework: { type: hwType }
        })
      }
      document.getElementById('btn-export-pdf-student')?.addEventListener('click', () => runExport('student'))
      document.getElementById('btn-export-pdf-answer')?.addEventListener('click', () => runExport('answer'))
    })
  }

  // Initial binding for interactive mode
  bindInteractiveToolbarEvents()
  if (currentMode === 'INTERACTIVE') {
    bindInteractiveCardEvents()
    bindInteractivePdfEvents()
    syncCountsFromInteractive()
    if (isAdminProUI()) {
      bindProPdfControls()
    }
  }

  // Nhập 1 file .md soạn theo quy chuẩn: tự đổ vào khung soạn + phân tích ra câu hỏi/đáp án/hình
  function bindMdFileImport() {
  document.getElementById('btn-import-md-file')?.addEventListener('click', () => {
    document.getElementById('hw-md-file-input')?.click()
  })
  document.getElementById('hw-md-file-input')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      showToast(`Đang đọc file ${file.name}...`, 'info')
      const text = await file.text()
      if (!text.trim()) {
        showToast('File .md trống!', 'error')
        return
      }
      // Pro: đổ vào khung Markdown rồi dùng chung luồng "Phân tích & xem trước"
      if (isAdminProUI()) {
        const proTa = document.getElementById('hw-markdown-input')
        if (proTa) {
          proTa.value = text
          proMdFileName = file.name
          document.getElementById('btn-parse-markdown')?.click()
          return
        }
      }
      const textarea = document.getElementById('hw-markdown-input')
      if (textarea) textarea.value = text
      interactiveMarkdown = text
      const parsed = parseExamMarkdown(text, {})
      if (parsed.questions && parsed.questions.length > 0) {
        parsed.questions.forEach((q, idx) => { q.questionNumber = idx + 1 })
        // Giữ ảnh đã dán thủ công nếu parse trùng câu
        parsed.questions.forEach((newQ, idx) => {
          let oldQ = interactiveQuestions[idx]
          if (!oldQ || oldQ.questionType !== newQ.questionType || oldQ.questionNumber !== newQ.questionNumber) {
            oldQ = interactiveQuestions.find(x => x.questionType === newQ.questionType && x.questionNumber === newQ.questionNumber)
          }
          if (oldQ && oldQ.imageUrl && !newQ.imageUrl) {
            newQ.imageUrl = oldQ.imageUrl
            newQ.hasImagePlaceholder = true
          }
        })
        interactiveQuestions = parsed.questions
        refreshInteractiveCards()
        syncCountsFromInteractive()
        const withImg = parsed.questions.filter(q => q.imageUrl || q.hasImagePlaceholder).length
        const issues = collectDiagramIssues(interactiveQuestions)
        const errCount = issues.reduce((s, it) => s + it.errors.length, 0)
        const warnCount = issues.reduce((s, it) => s + it.warnings.length, 0)
        if (errCount > 0) {
          showToast(`Đã nhập ${parsed.questions.length} câu hỏi từ file (${withImg} câu có hình), nhưng có ${errCount} LỖI khối hình — xem mục "Chẩn đoán khối hình" và sửa trước khi lưu.`, 'error')
        } else if (warnCount > 0) {
          showToast(`Đã nhập ${parsed.questions.length} câu hỏi từ file (${withImg} câu có hình, ${warnCount} cảnh báo khối hình).`, 'warning')
        } else {
          showToast(`Đã nhập ${parsed.questions.length} câu hỏi từ file (${withImg} câu có hình)!`, 'success')
        }
      } else {
        showToast('Không tìm thấy câu hỏi hợp lệ trong file! Xem quy chuẩn soạn file .md.', 'error')
      }
    } catch (err) {
      showToast(`Đọc file thất bại: ${err.message}`, 'error')
    }
  })
  }
  bindMdFileImport()

  function updateProPdfButtonState() {
    const btn = document.getElementById('btn-upload-pdf-file')
    if (!btn) return
    const hasPdf = !!(interactivePdfFile || interactivePdfUrl)
    if (hasPdf) {
      const name = interactivePdfFile ? interactivePdfFile.name : (interactivePdfName || 'PDF')
      const shortName = name.length > 18 ? name.slice(0, 15) + '...' : name
      btn.classList.add('is-attached')
      btn.title = `Đã đính kèm: ${name} — Nhấp để xem trước, đổi hoặc gỡ file`
      btn.innerHTML = `<i class="fa-solid fa-file-pdf" style="color:#ef4444;" aria-hidden="true"></i> <span id="btn-upload-pdf-label">PDF: ${escapeHtml(shortName)}</span>`
    } else {
      btn.classList.remove('is-attached')
      btn.title = 'Tải lên file PDF đề bài đính kèm cho bài tập'
      btn.innerHTML = `<i class="fa-solid fa-file-arrow-up" aria-hidden="true"></i> <span id="btn-upload-pdf-label">Upload PDF</span>`
    }
  }

  function bindProPdfControls() {
    const uploadBtn = document.getElementById('btn-upload-pdf-file')
    const pdfInput = document.getElementById('hw-pro-pdf-input')
    const genBtn = document.getElementById('btn-generate-exam-pdf')

    uploadBtn?.addEventListener('click', () => {
      const hasPdf = !!(interactivePdfFile || interactivePdfUrl)
      if (!hasPdf) {
        pdfInput?.click()
        return
      }

      const currentName = interactivePdfFile ? interactivePdfFile.name : (interactivePdfName || 'Tep_Dinh_Kem.pdf')
      const fileSize = interactivePdfFile ? ` (${(interactivePdfFile.size / 1024).toFixed(0)} KB)` : ''

      openModal('Quản lý file PDF đính kèm', `
        <div style="display:flex; flex-direction:column; gap:16px;">
          <div style="display:flex; align-items:center; gap:14px; padding:14px; background:#f8fafc; border:1px solid #cbd5e1; border-radius:12px;">
            <div style="width:42px; height:42px; border-radius:10px; background:#fee2e2; color:#ef4444; display:flex; align-items:center; justify-content:center; font-size:22px; flex-shrink:0;">
              <i class="fa-solid fa-file-pdf"></i>
            </div>
            <div style="flex:1; min-width:0;">
              <div style="font-weight:700; font-size:14px; color:#0f172a; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${escapeHtml(currentName)}">
                ${escapeHtml(currentName)}<span style="font-size:12px; font-weight:normal; color:#64748b;">${fileSize}</span>
              </div>
              <div style="font-size:12px; color:#059669; display:flex; align-items:center; gap:5px; margin-top:3px;">
                <i class="fa-solid fa-circle-check"></i> ${interactivePdfFile ? 'Đã chọn file từ máy (sẽ upload khi lưu bài tập)' : 'File PDF đính kèm của bài tập'}
              </div>
            </div>
          </div>
          <div style="display:flex; gap:10px; justify-content:flex-end; flex-wrap:wrap;">
            <button type="button" class="btn-secondary" id="modal-manage-pdf-preview" style="width:auto; padding:8px 16px; cursor:pointer;">
              <i class="fa-solid fa-eye"></i> Xem trước
            </button>
            <button type="button" class="btn-secondary" id="modal-manage-pdf-change" style="width:auto; padding:8px 16px; cursor:pointer;">
              <i class="fa-solid fa-arrow-rotate-right"></i> Chọn file khác
            </button>
            <button type="button" class="btn-secondary" id="modal-manage-pdf-remove" style="width:auto; padding:8px 16px; cursor:pointer; color:#ef4444; border-color:#fca5a5; background:#fff1f2;">
              <i class="fa-solid fa-trash"></i> Gỡ bỏ file
            </button>
          </div>
        </div>
      `, null, { cancelLabel: 'Đóng' })

      document.getElementById('modal-manage-pdf-preview')?.addEventListener('click', () => {
        closeModal()
        if (interactivePdfUrl) {
          openPdfPreviewModal(interactivePdfUrl, currentName)
        } else {
          showToast('Chưa có file PDF để xem trước!', 'warning')
        }
      })

      document.getElementById('modal-manage-pdf-change')?.addEventListener('click', () => {
        closeModal()
        pdfInput?.click()
      })

      document.getElementById('modal-manage-pdf-remove')?.addEventListener('click', () => {
        closeModal()
        if (interactivePdfUrl && interactivePdfUrl.startsWith('blob:')) {
          URL.revokeObjectURL(interactivePdfUrl)
        }
        interactivePdfFile = null
        interactivePdfUrl = ''
        interactivePdfName = ''
        isInteractivePdfRemoved = true
        if (pdfInput) pdfInput.value = ''
        updateProPdfButtonState()
        showToast('Đã gỡ bỏ file PDF đính kèm!', 'info')
      })
    })

    pdfInput?.addEventListener('change', (e) => {
      const file = e.target.files?.[0]
      if (file && file.type === 'application/pdf') {
        interactivePdfFile = file
        interactivePdfName = file.name
        isInteractivePdfRemoved = false
        if (interactivePdfUrl && interactivePdfUrl.startsWith('blob:')) {
          URL.revokeObjectURL(interactivePdfUrl)
        }
        interactivePdfUrl = URL.createObjectURL(file)
        updateProPdfButtonState()
        showToast(`Đã chọn file PDF: ${file.name}`, 'success')
      }
    })

    genBtn?.addEventListener('click', () => {
      openModal('Tạo & Xuất PDF đề bài', `
        <p style="margin:0 0 14px; font-size:13px; color:#475569;">Chọn hình thức tạo hoặc xuất PDF từ nội dung câu hỏi hiện tại:</p>
        <div style="display:flex; flex-direction:column; gap:10px;">
          <div style="display:flex; gap:10px; flex-wrap:wrap;">
            <button type="button" class="btn-secondary" id="pro-btn-export-pdf-student" style="flex:1; min-width:140px; padding:10px 16px; cursor:pointer; display:inline-flex; align-items:center; justify-content:center; gap:8px;">
              <i class="fa-regular fa-file-lines" style="color:#0284c7;"></i> Xuất đề trắng (In/PDF)
            </button>
            <button type="button" class="btn-secondary" id="pro-btn-export-pdf-answer" style="flex:1; min-width:140px; padding:10px 16px; cursor:pointer; display:inline-flex; align-items:center; justify-content:center; gap:8px;">
              <i class="fa-solid fa-file-circle-check" style="color:#10b981;"></i> Đề kèm đáp án & giải
            </button>
          </div>
          <button type="button" class="btn-primary" id="pro-btn-export-pdf-attach" style="width:100%; padding:10px 16px; cursor:pointer; display:inline-flex; align-items:center; justify-content:center; gap:8px;">
            <i class="fa-solid fa-file-arrow-up"></i> Tự động tạo & đính kèm file PDF vào bài tập
          </button>
        </div>
      `, null, { cancelLabel: 'Đóng' })

      const getParsedQuestions = () => {
        const text = document.getElementById('hw-markdown-input')?.value || ''
        if (!text.trim()) {
          showToast('Nội dung đề đang trống, chưa thể tạo PDF.', 'warning')
          return null
        }
        const parsed = parseExamMarkdown(text)
        const questions = parsed.questions || []
        if (!questions.length) {
          showToast(parsed.error || 'Không tìm thấy câu hỏi hợp lệ để tạo PDF!', 'error')
          return null
        }
        questions.forEach((q, idx) => { q.questionNumber = idx + 1 })
        questions.forEach((newQ, idx) => {
          let oldQ = interactiveQuestions[idx]
          if (!oldQ || oldQ.questionType !== newQ.questionType || oldQ.questionNumber !== newQ.questionNumber) {
            oldQ = interactiveQuestions.find(x => x.questionType === newQ.questionType && x.questionNumber === newQ.questionNumber)
          }
          if (oldQ && oldQ.imageUrl && !newQ.imageUrl) newQ.imageUrl = oldQ.imageUrl
        })
        return questions
      }

      document.getElementById('pro-btn-export-pdf-student')?.addEventListener('click', async () => {
        closeModal()
        const questions = getParsedQuestions()
        if (!questions) return
        const hwType = document.getElementById('hw-type')?.value || 'PRACTICE'
        const duration = parseInt(document.getElementById('hw-duration')?.value || '', 10)
        await exportExamPdf({
          title: document.getElementById('hw-title')?.value.trim() || 'De_bai',
          meta: { durationMinutes: Number.isFinite(duration) ? duration : null },
          questions,
          mode: 'student',
          role: state.user?.role,
          homework: { type: hwType }
        })
      })

      document.getElementById('pro-btn-export-pdf-answer')?.addEventListener('click', async () => {
        closeModal()
        const questions = getParsedQuestions()
        if (!questions) return
        const hwType = document.getElementById('hw-type')?.value || 'PRACTICE'
        const duration = parseInt(document.getElementById('hw-duration')?.value || '', 10)
        await exportExamPdf({
          title: document.getElementById('hw-title')?.value.trim() || 'De_bai',
          meta: { durationMinutes: Number.isFinite(duration) ? duration : null },
          questions,
          mode: 'answer',
          role: state.user?.role,
          homework: { type: hwType }
        })
      })

      document.getElementById('pro-btn-export-pdf-attach')?.addEventListener('click', async () => {
        closeModal()
        const questions = getParsedQuestions()
        if (!questions) return
        const hwTitle = document.getElementById('hw-title')?.value.trim() || 'De_bai'
        const duration = parseInt(document.getElementById('hw-duration')?.value || '', 10)
        showToast('Đang tạo file PDF từ nội dung đề...', 'info')
        try {
          const blob = await renderExamPdfBlob({
            title: hwTitle,
            meta: { durationMinutes: Number.isFinite(duration) ? duration : null },
            questions,
            mode: 'student'
          })
          const safeName = toSafeAsciiFileName(hwTitle)
          interactivePdfFile = new File([blob], safeName, { type: 'application/pdf' })
          interactivePdfName = safeName
          isInteractivePdfRemoved = false
          if (interactivePdfUrl && interactivePdfUrl.startsWith('blob:')) {
            URL.revokeObjectURL(interactivePdfUrl)
          }
          interactivePdfUrl = URL.createObjectURL(blob)
          updateProPdfButtonState()
          showToast(`Đã tạo thành công file PDF (${(blob.size / 1024).toFixed(0)} KB) và đính kèm vào bài tập!`, 'success')
        } catch (err) {
          console.error('[create-hw] Lỗi sinh PDF đính kèm:', err)
          showToast('Tạo file PDF thất bại: ' + (err.message || 'Lỗi không xác định'), 'error')
        }
      })
    })
  }
  if (isAdminProUI() && currentMode === 'INTERACTIVE') {
    bindProPdfControls()
  }

  const initPdfListeners = () => {
    if (isEditMode && hwData?.homework?.pdfUrl) {
      const container = document.getElementById('pdf-preview-container')
      const titleSpan = document.getElementById('pdf-viewer-title')
      const dBtn = document.getElementById('download-hw-pdf-btn')

      if (container) {
        const mappedUrl = hwData.homework.pdfUrl.replace(/https?:\/\/kong:8000/g, import.meta.env.VITE_SUPABASE_URL || 'http://localhost:54321')
        renderPdfViewer(container, mappedUrl)
        const fileName = hwData.homework.pdfPath || 'Homework_Attachment.pdf'
        if (titleSpan) titleSpan.textContent = fileName
        if (dBtn) {
          dBtn.href = mappedUrl
          dBtn.download = fileName
          dBtn.style.background = '#eff6ff'
          dBtn.style.color = '#0066cc'
          dBtn.style.borderColor = '#bfdbfe'
          dBtn.style.cursor = 'pointer'
          dBtn.style.opacity = '1'
          dBtn.title = `Tải file PDF: ${fileName}`
        }
      }
    }

    // PDF Preview file change listener
    const fInput = document.getElementById('hw-pdf-file')
    fInput?.addEventListener('change', (e) => {
      const file = e.target.files[0]
      const container = document.getElementById('pdf-preview-container')
      const titleSpan = document.getElementById('pdf-viewer-title')
      const dBtn = document.getElementById('download-hw-pdf-btn')

      if (file && file.type === 'application/pdf') {
        const fileURL = URL.createObjectURL(file)
        if (container) {
          renderPdfViewer(container, fileURL)
        }
        if (titleSpan) titleSpan.textContent = file.name
        if (dBtn) {
          dBtn.href = fileURL
          dBtn.download = file.name
          dBtn.style.background = '#eff6ff'
          dBtn.style.color = '#0066cc'
          dBtn.style.borderColor = '#bfdbfe'
          dBtn.style.cursor = 'pointer'
          dBtn.style.opacity = '1'
          dBtn.title = `Tải file PDF: ${file.name}`
        }
      }
    })
  }

  initPdfListeners()

  // Download PDF button click listener
  downloadBtn?.addEventListener('click', async (e) => {
    const href = downloadBtn.getAttribute('href')
    if (!href || href === '#' || downloadBtn.style.cursor === 'not-allowed') {
      e.preventDefault()
      showToast('Chưa có file PDF nào để tải xuống!', 'warning')
      return
    }
    if (href.startsWith('blob:')) {
      return
    }
    e.preventDefault()
    try {
      showToast('Đang tải file PDF...', 'info')
      const res = await fetch(href)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const blob = await res.blob()
      const blobUrl = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = blobUrl
      a.download = downloadBtn.getAttribute('download') || 'De_Bai.pdf'
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      setTimeout(() => URL.revokeObjectURL(blobUrl), 2000)
    } catch (err) {
      console.warn('Direct blob download failed, falling back to window.open:', err)
      window.open(href, '_blank')
    }
  })

  // Dynamic class -> chapter -> lesson dropdown loader
  const classSelect = document.getElementById('hw-class-select')
  const chapterSelect = document.getElementById('hw-chapter-select')
  const lessonSelect = document.getElementById('hw-lesson-select')
  const typeSelect = document.getElementById('hw-type')
  const guestParams = new URLSearchParams(window.location.hash.split('?')[1])
  const guestClassId = guestParams.get('guestClassId')
  const guestReturn = () => classSelect.dataset.guestReturn || '#admin-guest-portal?tab=exams'
  if (guestClassId) {
    const assignList = document.getElementById('assign-students-list')
    const assignment = assignList?.closest('.ap-assign-card') || assignList?.parentElement
    if (assignment) assignment.style.display = 'none'
    const links = document.querySelectorAll('.ap-btn-hero-cancel, .ap-btn-footer-cancel, .ap-breadcrumb-link[href="#homework-mgmt"]')
    const syncLinks = () => links.forEach(link => { link.href = guestReturn() })
    syncLinks()
    lessonSelect.addEventListener('change', syncLinks)
    const title = document.querySelector('.ap-create-hero-title')
    if (title) title.textContent = guestParams.has('homeworkId') ? 'Sửa đề thi cho khách' : 'Tạo đề thi cho khách'
    typeSelect.value = 'EXAM'
    typeSelect.disabled = true
    classSelect.disabled = true
    classSelect.replaceChildren(new Option('Đang tải cổng khách…', ''))
  }
  const maxAttemptsInput = document.getElementById('hw-max-attempts')

  const getSelectedLessonTitle = () => {
    if (!lessonSelect || lessonSelect.selectedIndex < 0) return ''
    const opt = lessonSelect.options[lessonSelect.selectedIndex]
    if (!opt || !opt.value) return ''
    return opt.textContent.trim()
  }

  // Disable max attempts if Exam
  const maxViolationsInput = document.getElementById('hw-max-violations')
  if (typeSelect && maxAttemptsInput) {
    const handleTypeChange = () => {
      if (typeSelect.value === 'EXAM') {
        maxAttemptsInput.value = 1;
        maxAttemptsInput.disabled = true;
        maxAttemptsInput.style.backgroundColor = '#f1f5f9';

        if (maxViolationsInput) {
          maxViolationsInput.disabled = false;
          maxViolationsInput.style.backgroundColor = '#ffffff';
        }
      } else {
        maxAttemptsInput.disabled = false;
        maxAttemptsInput.style.backgroundColor = '#ffffff';

        if (maxViolationsInput) {
          maxViolationsInput.disabled = true;
          maxViolationsInput.style.backgroundColor = '#f1f5f9';
        }
      }
    };
    typeSelect.addEventListener('change', handleTypeChange);
    // Init state
    handleTypeChange();
  }

  const updateChaptersDropdown = async (targetChapterId = null, targetLessonId = null) => {
    const classId = classSelect?.value
    if (!classId) {
      if (chapterSelect) {
        chapterSelect.innerHTML = '<option value="">Chọn lớp học trước...</option>'
      }
      if (lessonSelect) {
        lessonSelect.innerHTML = '<option value="">Chọn chương trước...</option>'
      }
      return
    }

    if (chapterSelect) {
      chapterSelect.innerHTML = '<option value="">Đang tải chương...</option>'
    }
    if (lessonSelect) {
      lessonSelect.innerHTML = '<option value="">Chọn chương trước...</option>'
    }

    try {
      const chapters = await api.getChapters(classId)
      const chList = Array.isArray(chapters) ? chapters : (chapters?.items || [])
      let chOptions = '<option value="">-- Chọn chương --</option>'

      const isEdit = !!state.editHomeworkData
      const hw = isEdit ? state.editHomeworkData.homework : null
      const editChapterId = targetChapterId || (hw ? (hw.chapterId || hw.chapter_id) : null)
      const editLessonId = targetLessonId || (hw ? (hw.lessonId || hw.lesson_id) : null)

      let selectedChId = ''
      for (const ch of chList) {
        const isSel = editChapterId === ch.id
        if (isSel) selectedChId = ch.id
        chOptions += `<option value="${ch.id}" ${isSel ? 'selected' : ''}>${escapeHtml(ch.title)}</option>`
      }

      if (chapterSelect) {
        chapterSelect.innerHTML = (chList && chList.length > 0) ? chOptions : '<option value="">Chưa có chương nào</option>'
      }

      // If we have a pre-selected chapter
      if (selectedChId) {
        await updateLessonsDropdown(selectedChId, editLessonId)
      } else if (!isEdit && chList && chList.length === 1) {
        chapterSelect.value = chList[0].id
        await updateLessonsDropdown(chList[0].id, null)
      }
    } catch (e) {
      if (chapterSelect) {
        chapterSelect.innerHTML = '<option value="">Lỗi khi tải chương</option>'
      }
    }
  }

  const updateLessonsDropdown = async (chapterId, targetLessonId = null) => {
    if (!chapterId) {
      if (lessonSelect) {
        lessonSelect.innerHTML = '<option value="">Chọn chương trước...</option>'
      }
      return
    }

    if (lessonSelect) {
      lessonSelect.innerHTML = '<option value="">Đang tải bài học...</option>'
    }

    try {
      const lessons = await api.getLessons(chapterId)
      const lList = Array.isArray(lessons) ? lessons : (lessons?.items || [])
      let lOptions = '<option value="">-- Chọn bài học --</option>'

      const isEdit = !!state.editHomeworkData
      const hw = isEdit ? state.editHomeworkData.homework : null
      const editLessonId = targetLessonId || (hw ? (hw.lessonId || hw.lesson_id) : null)

      for (const l of lList) {
        const isSel = editLessonId === l.id ? 'selected' : ''
        lOptions += `<option value="${l.id}" ${isSel}>${escapeHtml(l.title)}</option>`
      }

      if (lessonSelect) {
        lessonSelect.innerHTML = (lList && lList.length > 0) ? lOptions : '<option value="">Chưa có bài học nào</option>'
        if (!isEdit && lList && lList.length === 1) {
          lessonSelect.value = lList[0].id
        }
      }
    } catch (e) {
      if (lessonSelect) {
        lessonSelect.innerHTML = '<option value="">Lỗi khi tải bài học</option>'
      }
    }
  }

  // Danh sách học sinh để giao riêng (lọc theo lớp đang chọn)
  const assignListEl = () => document.getElementById('assign-students-list')
  const updateAssignCount = () => {
    const n = document.querySelectorAll('.assign-student-cb:checked').length
    const el = document.getElementById('assign-selected-count')
    if (!el) return
    if (document.getElementById('assign-mode-class')?.checked) { el.textContent = 'Cả lớp'; return }
    if (document.getElementById('assign-mode-select')) { el.textContent = n > 0 ? `Đã chọn ${n} học sinh` : 'Chưa chọn học sinh nào'; return }
    el.textContent = n > 0 ? `Đã chọn ${n} học sinh` : ''
  }
  const collectAssignStudentIds = () => {
    // Pro: chọn "Cả lớp" thì không giao riêng ai (giữ đúng nghĩa: danh sách rỗng = cả lớp)
    if (document.getElementById('assign-mode-class')?.checked) return []
    return Array.from(document.querySelectorAll('.assign-student-cb:checked')).map(cb => cb.value)
  }

  async function loadAssignStudents(classId, preselected = null) {
    const box = assignListEl()
    if (!box) return
    if (!classId) {
      box.innerHTML = 'Chọn lớp học ở trên để tải danh sách học sinh...'
      updateAssignCount()
      return
    }
    box.innerHTML = '<span style="color:#0284c7;"><i class="fa-solid fa-spinner fa-spin"></i> Đang tải học sinh...</span>'
    try {
      const res = await api.getStudents({ classId }, { silent: true })
      const list = Array.isArray(res) ? res : (res?.items || [])
      const pre = new Set(preselected || [])
      if (list.length === 0) {
        box.innerHTML = 'Lớp này chưa có học sinh nào.'
      } else {
        box.innerHTML = list.map(s => `
          <label style="display:flex; align-items:center; gap:8px; padding:5px 6px; border-radius:6px; cursor:pointer; font-size:13px; color:#334155;">
            <input type="checkbox" class="assign-student-cb" value="${s.id}" ${pre.has(s.id) ? 'checked' : ''} style="width:15px; height:15px; accent-color:#0066cc; cursor:pointer;">
            <span style="font-weight:600;">${s.fullName || s.username}</span>
            <span style="font-size:11px; color:#94a3b8;">${s.username || ''}</span>
          </label>
        `).join('')
        box.querySelectorAll('.assign-student-cb').forEach(cb => {
          cb.addEventListener('change', updateAssignCount)
        })
        applyAssignSearch()
      }
    } catch (err) {
      box.innerHTML = 'Không tải được danh sách học sinh.'
    }
    updateAssignCount()
  }

  // Pro: lọc danh sách học sinh theo ô tìm kiếm
  function applyAssignSearch() {
    const q = (document.getElementById('assign-student-search')?.value || '').trim().toLowerCase()
    document.querySelectorAll('#assign-students-list label').forEach(label => {
      label.hidden = !!q && !label.textContent.toLowerCase().includes(q)
    })
  }
  document.getElementById('assign-student-search')?.addEventListener('input', applyAssignSearch)
  document.querySelectorAll('input[name="hw-assign-mode"]').forEach(radio => {
    radio.addEventListener('change', () => {
      const selectMode = document.getElementById('assign-mode-select')?.checked
      const wrap = document.getElementById('assign-select-wrap')
      if (wrap) wrap.hidden = !selectMode
      updateAssignCount()
    })
  })

  document.getElementById('btn-assign-select-all')?.addEventListener('click', () => {
    // Chỉ chọn những em đang hiển thị (sau khi lọc)
    document.querySelectorAll('.assign-student-cb').forEach(cb => { if (!cb.closest('label')?.hidden) cb.checked = true })
    updateAssignCount()
  })
  document.getElementById('btn-assign-deselect-all')?.addEventListener('click', () => {
    document.querySelectorAll('.assign-student-cb').forEach(cb => { cb.checked = false })
    updateAssignCount()
  })

  chapterSelect?.addEventListener('change', (e) => {
    if (guestClassId) return
    updateLessonsDropdown(e.target.value)
  })

  classSelect?.addEventListener('change', () => {
    if (guestClassId) return
    updateChaptersDropdown()
    loadAssignStudents(classSelect?.value)
  })

  // Trigger initial dropdown load
  const isEdit = !!state.editHomeworkData
  const hw = isEdit ? state.editHomeworkData.homework : null

  const initDropdowns = async () => {
    // If state.classes is empty, load it fresh
    if (guestClassId) {
      try {
        const catalog = await api.guestList('catalog', { admin: true })
        const { bindGuestExamDestination, guestPlaces } = await import('../utils/guest-exam-destination.js')
        if (!classSelect.isConnected) return
        if (hw) {
          guestParams.set('chapterId', hw.chapterId || hw.chapter_id || '')
          guestParams.set('lessonId', hw.lessonId || hw.lesson_id || '')
        }
        bindGuestExamDestination(guestPlaces(catalog), guestParams, classSelect, chapterSelect, lessonSelect, isEdit)
      } catch (error) {
        showToast(error.message, 'error')
      }
      return
    }
    if (!state.classes || state.classes.length === 0) {
      try {
        const classesRes = await api.getClasses()
        state.classes = (classesRes || []).map(c => ({
          id: c.id,
          name: c.name,
          gradeBlock: c.gradeBlock || c.grade_block || '',
          studentsCount: c.studentsCount || 0,
          tuitionFee: c.tuitionFee || 0,
          progress: 0
        }))
        if (classSelect) {
          const editClassId = hw ? (hw.classId || hw.class_id) : null
          classSelect.innerHTML = [
            `<option value="">-- Chọn lớp học --</option>`,
            ...state.classes.map(c => `<option value="${c.id}" ${editClassId === c.id ? 'selected' : ''}>${c.name}</option>`)
          ].join('')
        }
      } catch (e) {
        console.warn('Failed to load classes', e)
      }
    }

    let initialChapterId = hw ? (hw.chapterId || hw.chapter_id) : null
    let initialLessonId = hw ? (hw.lessonId || hw.lesson_id) : null
    let initialClassId = hw ? (hw.classId || hw.class_id) : null

    // Tạo mới từ tab Chương trình học: tự fill lớp/chương/bài theo URL (?classId=&chapterId=&lessonId=)
    if (!isEdit) {
      const hashQuery = (window.location.hash.split('?')[1] || '')
      const urlParams = new URLSearchParams(hashQuery)
      if (urlParams.get('classId')) initialClassId = urlParams.get('classId')
      if (urlParams.get('chapterId')) initialChapterId = urlParams.get('chapterId')
      if (urlParams.get('lessonId')) initialLessonId = urlParams.get('lessonId')
    }

    if (initialClassId && classSelect) {
      // Nếu option lớp chưa có trong select (state.classes vừa load), thêm tạm để chọn được
      if (![...classSelect.options].some(o => o.value === initialClassId)) {
        const cls = (state.classes || []).find(c => c.id === initialClassId)
        if (cls) {
          const opt = document.createElement('option')
          opt.value = cls.id
          opt.textContent = cls.name
          classSelect.appendChild(opt)
        }
      }
      classSelect.value = initialClassId
      await updateChaptersDropdown(initialChapterId, initialLessonId)
    } else if (classSelect && classSelect.value) {
      await updateChaptersDropdown(null, null)
    }
  }

  initDropdowns()

  // Nạp danh sách học sinh để giao riêng (edit: tick sẵn các em đã chọn)
  const initAssignClassId = (isEdit && hw ? (hw.classId || hw.class_id) : null)
    || (classSelect?.value || null)
  if (!guestClassId) loadAssignStudents(initAssignClassId, isEdit && hw ? (hw.assignedStudentIds || []) : null)

  // Handler for updating question counts config
  const updateConfig = () => {
    const mcVal = parseInt(document.getElementById('cfg-mc-count')?.value || '0', 10)
    const tfVal = parseInt(document.getElementById('cfg-tf-count')?.value || '0', 10)
    const saVal = parseInt(document.getElementById('cfg-sa-count')?.value || '0', 10)

    currentConfig.mcCount = Math.max(0, mcVal)
    currentConfig.tfCount = Math.max(0, tfVal)
    currentConfig.saCount = Math.max(0, saVal)

    // Re-init state for new question indices if needed
    for (let i = 1; i <= currentConfig.mcCount; i++) {
      if (!mcAnswers[i]) mcAnswers[i] = 'A'
    }
    for (let i = 1; i <= currentConfig.tfCount; i++) {
      if (!tfAnswers[i]) tfAnswers[i] = { a: true, b: true, c: false, d: true }
    }
    for (let i = 1; i <= currentConfig.saCount; i++) {
      if (saAnswers[i] === undefined) saAnswers[i] = ''
    }

    const container = document.getElementById('answer-matrix-container')
    if (container) {
      container.innerHTML = renderAnswerMatrix()
      bindMatrixEvents()
    }
  }

  function bindPdfAnswerTools() {
    document.getElementById('update-config-btn')?.addEventListener('click', () => {
      updateConfig()
      showToast('Đã cập nhật số lượng câu hỏi và bảng đáp án!', 'info')
    })
    bindMatrixEvents()
  }
  document.getElementById('update-config-btn')?.addEventListener('click', () => {
    updateConfig()
    showToast('Đã cập nhật số lượng câu hỏi và bảng đáp án!', 'info')
  })

  // Universal clipboard copy helper
  const copyTextToClipboard = async (text) => {
    if (navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(text)
        return true
      } catch (e) {
        // fallback below
      }
    }
    const textArea = document.createElement('textarea')
    textArea.value = text
    textArea.style.position = 'fixed'
    textArea.style.left = '-999999px'
    textArea.style.top = '-999999px'
    document.body.appendChild(textArea)
    textArea.focus()
    textArea.select()
    try {
      const successful = document.execCommand('copy')
      document.body.removeChild(textArea)
      return successful
    } catch (err) {
      document.body.removeChild(textArea)
      return false
    }
  }

  // Handle Copy Sample JSON
  document.getElementById('copy-sample-btn')?.addEventListener('click', async () => {
    const sampleQuestions = [];

    // Part I: MC (12 questions)
    for (let i = 1; i <= 12; i++) {
      sampleQuestions.push({
        questionNumber: i,
        questionType: "MULTIPLE_CHOICE",
        mcAnswer: i % 4 === 1 ? "A" : i % 4 === 2 ? "B" : i % 4 === 3 ? "C" : "D"
      });
    }

    // Part II: TF (4 questions)
    for (let i = 1; i <= 4; i++) {
      sampleQuestions.push({
        questionNumber: 12 + i,
        questionType: "TRUE_FALSE",
        tfAnswers: {
          a: i % 2 === 1,
          b: i % 2 === 0,
          c: i % 3 === 1,
          d: i % 3 !== 1
        }
      });
    }

    // Part III: SA (6 questions)
    const saSamples = ["10.5", "42", "Hà Nội", "3.14", "2026", "Bài tập"];
    for (let i = 1; i <= 6; i++) {
      sampleQuestions.push({
        questionNumber: 16 + i,
        questionType: "SHORT_ANSWER",
        saAnswer: saSamples[i - 1]
      });
    }

    const jsonStr = JSON.stringify(sampleQuestions, null, 2);
    const success = await copyTextToClipboard(jsonStr);
    if (success) {
      showToast("Đã sao chép JSON mẫu vào bộ nhớ tạm!", "success");
    } else {
      showToast("Không thể tự động sao chép vào bộ nhớ tạm!", "error");
    }
  });

  // Handle Copy Current Answers JSON
  document.getElementById('copy-answers-btn')?.addEventListener('click', async () => {
    const totalQuestions = currentConfig.mcCount + currentConfig.tfCount + currentConfig.saCount;
    if (totalQuestions === 0) {
      showToast('Chưa có câu hỏi nào để sao chép đáp án!', 'warning');
      return;
    }

    const currentQuestions = [];
    let globalIndex = 1;

    // Part I: MC
    for (let i = 1; i <= currentConfig.mcCount; i++) {
      currentQuestions.push({
        questionNumber: globalIndex++,
        questionType: 'MULTIPLE_CHOICE',
        mcAnswer: mcAnswers[i] || 'A'
      });
    }

    // Part II: TF
    for (let i = 1; i <= currentConfig.tfCount; i++) {
      const tf = tfAnswers[i] || {};
      currentQuestions.push({
        questionNumber: globalIndex++,
        questionType: 'TRUE_FALSE',
        tfAnswers: {
          a: tf.a !== undefined ? tf.a : true,
          b: tf.b !== undefined ? tf.b : true,
          c: tf.c !== undefined ? tf.c : false,
          d: tf.d !== undefined ? tf.d : true
        }
      });
    }

    // Part III: SA
    for (let i = 1; i <= currentConfig.saCount; i++) {
      const ans = saAnswers[i] !== undefined && saAnswers[i] !== null ? String(saAnswers[i]) : '';
      currentQuestions.push({
        questionNumber: globalIndex++,
        questionType: 'SHORT_ANSWER',
        saAnswer: ans
      });
    }

    const jsonStr = JSON.stringify(currentQuestions, null, 2);
    const success = await copyTextToClipboard(jsonStr);
    if (success) {
      showToast(`Đã sao chép đáp án JSON (${currentQuestions.length} câu) vào bộ nhớ tạm!`, 'success');
    } else {
      showToast('Không thể tự động sao chép vào bộ nhớ tạm!', 'error');
    }
  });

  // Handle Import JSON Text Dialog
  document.getElementById('import-answers-btn')?.addEventListener('click', () => {
    const bodyHTML = `
      <div style="display:flex; flex-direction:column; gap:10px;">
        <div style="font-size:12px; color:#64748b; line-height:1.4;">
          Dán chuỗi JSON danh sách đáp án của bạn vào khung bên dưới. Định dạng dữ liệu phải khớp với cấu trúc mẫu (mảng gồm các câu hỏi liên tục bắt đầu từ câu 1).
        </div>
        <textarea id="import-json-textarea" class="form-input" placeholder="[\n  {\n    &quot;questionNumber&quot;: 1,\n    &quot;questionType&quot;: &quot;MULTIPLE_CHOICE&quot;,\n    &quot;mcAnswer&quot;: &quot;A&quot;\n  }\n]" style="width:100%; height:250px; font-family:monospace; font-size:12px; padding:10px; line-height:1.5; resize:vertical; background:#f8fafc; border:1px solid #cbd5e1; border-radius:6px;"></textarea>
        <div id="modal-error-msg" style="color:#ef4444; font-size:12px; display:none; font-weight:600;"></div>
      </div>
    `;

    openModal("Nhập đáp án JSON", bodyHTML, () => {
      const textarea = document.getElementById('import-json-textarea');
      const errorMsgDiv = document.getElementById('modal-error-msg');
      if (!textarea) return false;

      const text = textarea.value.trim();
      if (!text) {
        if (errorMsgDiv) {
          errorMsgDiv.textContent = "Vui lòng nhập dữ liệu JSON!";
          errorMsgDiv.style.display = "block";
        }
        return false;
      }

      try {
        const parsed = JSON.parse(text);

        if (!Array.isArray(parsed)) {
          throw new Error("Dữ liệu JSON phải là một danh sách các câu hỏi (mảng).");
        }

        if (parsed.length === 0) {
          throw new Error("Danh sách câu hỏi trống.");
        }

        // 1. Validate structure and numbers
        const sorted = [...parsed].sort((a, b) => a.questionNumber - b.questionNumber);

        for (let i = 0; i < sorted.length; i++) {
          const q = sorted[i];
          const expectedNum = i + 1;
          if (q.questionNumber !== expectedNum) {
            throw new Error(`Số câu không liên tục hoặc không hợp lệ. Mong đợi Câu ${expectedNum} nhưng nhận được Câu ${q.questionNumber}.`);
          }
          if (!q.questionType || !['MULTIPLE_CHOICE', 'TRUE_FALSE', 'SHORT_ANSWER'].includes(q.questionType)) {
            throw new Error(`Câu ${q.questionNumber} có loại câu hỏi không hợp lệ hoặc bị thiếu.`);
          }

          if (q.questionType === 'MULTIPLE_CHOICE') {
            if (!q.mcAnswer || !['A', 'B', 'C', 'D'].includes(q.mcAnswer)) {
              throw new Error(`Câu ${q.questionNumber} (Trắc nghiệm) phải có đáp án 'mcAnswer' là A, B, C hoặc D.`);
            }
          } else if (q.questionType === 'TRUE_FALSE') {
            if (!q.tfAnswers || typeof q.tfAnswers !== 'object') {
              throw new Error(`Câu ${q.questionNumber} (Đúng/Sai) thiếu cấu trúc đáp án 'tfAnswers'.`);
            }
            const keys = ['a', 'b', 'c', 'd'];
            for (const key of keys) {
              if (q.tfAnswers[key] === undefined || typeof q.tfAnswers[key] !== 'boolean') {
                throw new Error(`Câu ${q.questionNumber} (Đúng/Sai) phải chứa ý phụ '${key}' có giá trị true hoặc false.`);
              }
            }
          } else if (q.questionType === 'SHORT_ANSWER') {
            if (q.saAnswer === undefined || q.saAnswer === null || String(q.saAnswer).trim() === '') {
              throw new Error(`Câu ${q.questionNumber} (Trả lời ngắn) phải có đáp án 'saAnswer' không được để trống.`);
            }
          }
        }

        // 2. Validate ordering partition (MULTIPLE_CHOICE -> TRUE_FALSE -> SHORT_ANSWER)
        let lastType = 'MULTIPLE_CHOICE';
        for (let i = 0; i < sorted.length; i++) {
          const q = sorted[i];
          const type = q.questionType;
          if (type === 'MULTIPLE_CHOICE') {
            if (lastType !== 'MULTIPLE_CHOICE') {
              throw new Error(`Lỗi thứ tự: Câu trắc nghiệm (Câu ${q.questionNumber}) không được phép đứng sau câu loại khác.`);
            }
          } else if (type === 'TRUE_FALSE') {
            if (lastType === 'SHORT_ANSWER') {
              throw new Error(`Lỗi thứ tự: Câu Đúng/Sai (Câu ${q.questionNumber}) không được phép đứng sau câu tự luận/ngắn.`);
            }
            lastType = 'TRUE_FALSE';
          } else if (type === 'SHORT_ANSWER') {
            lastType = 'SHORT_ANSWER';
          }
        }

        // 3. Count types
        const mcQ = sorted.filter(q => q.questionType === 'MULTIPLE_CHOICE');
        const tfQ = sorted.filter(q => q.questionType === 'TRUE_FALSE');
        const saQ = sorted.filter(q => q.questionType === 'SHORT_ANSWER');

        const mcCount = mcQ.length;
        const tfCount = tfQ.length;
        const saCount = saQ.length;

        // 4. Update in-memory answer maps
        const newMcAnswers = {};
        const newTfAnswers = {};
        const newSaAnswers = {};

        mcQ.forEach((q, idx) => {
          newMcAnswers[idx + 1] = q.mcAnswer;
        });

        tfQ.forEach((q, idx) => {
          newTfAnswers[idx + 1] = {
            a: q.tfAnswers.a,
            b: q.tfAnswers.b,
            c: q.tfAnswers.c,
            d: q.tfAnswers.d
          };
        });

        saQ.forEach((q, idx) => {
          newSaAnswers[idx + 1] = String(q.saAnswer);
        });

        // Apply updates
        currentConfig.mcCount = mcCount;
        currentConfig.tfCount = tfCount;
        currentConfig.saCount = saCount;

        mcAnswers = newMcAnswers;
        tfAnswers = newTfAnswers;
        saAnswers = newSaAnswers;

        // Update input element values in HTML if they exist
        const mcInput = document.getElementById('cfg-mc-count');
        const tfInput = document.getElementById('cfg-tf-count');
        const saInput = document.getElementById('cfg-sa-count');
        if (mcInput) mcInput.value = mcCount;
        if (tfInput) tfInput.value = tfCount;
        if (saInput) saInput.value = saCount;

        // Re-render UI matrix
        const container = document.getElementById('answer-matrix-container');
        if (container) {
          container.innerHTML = renderAnswerMatrix();
          bindMatrixEvents();
        }

        showToast(`Nhập thành công ${sorted.length} câu hỏi từ chuỗi JSON!`, "success");
        return true; // Closes modal
      } catch (err) {
        if (errorMsgDiv) {
          errorMsgDiv.textContent = `Lỗi: ${err.message}`;
          errorMsgDiv.style.display = "block";
        }
        return false; // Keep modal open
      }
    });
  });

  bindMatrixEvents()

  // Vẽ sơ đồ câu hỏi lần đầu + tự refresh khi sửa đáp án ở ma trận
  renderHwQuestionMap()
  document.getElementById('answer-matrix-container')?.addEventListener('input', () => window.refreshHwQuestionMap?.())
  document.getElementById('answer-matrix-container')?.addEventListener('click', () => window.refreshHwQuestionMap?.())

  // Save Homework Event
  const handleSaveHomework = async (skipReviewConfirm = false) => {
    const saveBtn = document.getElementById('save-homework-btn')
    if (saveBtn?.dataset.saving === '1') return

    let title = document.getElementById('hw-title')?.value.trim()
    const classId = document.getElementById('hw-class-select')?.value
    const lessonId = document.getElementById('hw-lesson-select')?.value
    const selectedLessonTitle = getSelectedLessonTitle()
    const duration = parseInt(document.getElementById('hw-duration')?.value || '90', 10)
    const deadlineDate = document.getElementById('hw-deadline-date')?.value
    let deadline = null
    if (deadlineDate) {
      const deadlineHour = document.getElementById('hw-deadline-hour')?.value || '23'
      const deadlineMinute = document.getElementById('hw-deadline-minute')?.value || '59'
      const dlObj = new Date(`${deadlineDate}T${deadlineHour}:${deadlineMinute}:00`)
      if (!isNaN(dlObj.getTime())) {
        deadline = dlObj.toISOString()
      }
    }
    const maxAttempts = parseInt(document.getElementById('hw-max-attempts')?.value || '0', 10)
    const maxViolations = parseInt(document.getElementById('hw-max-violations')?.value || '3', 10)
    const typeVal = document.getElementById('hw-type')?.value || 'PRACTICE'
    const showSolutions = document.getElementById('hw-show-solutions') ? document.getElementById('hw-show-solutions').checked : false

    if (!title) {
      showToast('Vui lòng nhập tên bài tập!', 'error')
      if (isAdminProUI()) window.goToHwStep?.(1, 'hw-title')
      return
    }

    if (!lessonId) {
      showToast('Vui lòng chọn bài học cho bài tập này!', 'error')
      if (isAdminProUI()) window.goToHwStep?.(1, classId ? 'hw-lesson-select' : 'hw-class-select')
      return
    }

    let finalTitle = title
    if (selectedLessonTitle) {
      const prefix = `${selectedLessonTitle} - `
      if (!title.startsWith(prefix)) {
        finalTitle = `${prefix}${title}`
      }
    }

    // Build questions list
    let questions = []

    if (currentMode === 'INTERACTIVE') {
      if (!interactiveQuestions || interactiveQuestions.length === 0) {
        showToast('Bài tập phải có ít nhất 1 câu hỏi!', 'error')
        return
      }

      for (let i = 0; i < interactiveQuestions.length; i++) {
        const q = interactiveQuestions[i]
        if (q.questionType === 'MULTIPLE_CHOICE' && !q.mcAnswer) {
          showToast(`Vui lòng chọn đáp án đúng cho Câu ${q.questionNumber} (Phần I)!`, 'error')
          if (isAdminProUI()) window.goToHwStep?.(2)
          return
        }
        if (q.questionType === 'SHORT_ANSWER' && (!q.saAnswer || String(q.saAnswer).trim() === '')) {
          showToast(`Vui lòng nhập đáp án cho Câu ${q.questionNumber} (Phần III)!`, 'error')
          if (isAdminProUI()) window.goToHwStep?.(2)
          return
        }
      }

      // Chặn lưu đề có khối hình lỗi (hình vẽ sai/không vẽ được)
      const blockingDiagramErrors = getBlockingDiagramErrors(interactiveQuestions)
      if (blockingDiagramErrors.length > 0) {
        const first = blockingDiagramErrors[0]
        const detail = first.errors.map(e => `[${e.code}] ${e.message}`).join(' | ')
        showToast(
          `Có lỗi khối hình ở Câu ${first.questionNumber}: ${detail}. Vui lòng sửa trước khi lưu!`,
          'error'
        )
        if (isAdminProUI()) window.goToHwStep?.(2)
        return
      }

      // Pro: cảnh báo (không chặn) khi còn lỗi hiển thị / chưa phân tích bản Markdown mới nhất
      if (isAdminProUI() && !skipReviewConfirm) {
        const mdTa = document.getElementById('hw-markdown-input')
        const unparsed = !!mdTa && mdTa.value !== (proLastParsedMarkdown ?? '')
        const all = collectAllQuestionIssues()
        const errQs = all.filter(i => i.errors.length)
        const warnQs = all.filter(i => !i.errors.length && i.warnings.length)
        if (unparsed || errQs.length || warnQs.length) {
          const lines = []
          if (unparsed) lines.push('Nội dung Markdown đã sửa nhưng <strong>chưa bấm "Phân tích & xem trước"</strong> — bài sẽ được lưu theo bản xem trước hiện tại.')
          if (errQs.length) lines.push(`<strong>${errQs.length} câu lỗi hiển thị</strong>: ${errQs.slice(0, 8).map(i => `Câu ${escapeHtml(i.qNum)}`).join(', ')}${errQs.length > 8 ? '…' : ''}`)
          if (warnQs.length) lines.push(`<strong>${warnQs.length} câu cần kiểm tra</strong>: ${warnQs.slice(0, 8).map(i => `Câu ${escapeHtml(i.qNum)}`).join(', ')}${warnQs.length > 8 ? '…' : ''}`)
          openModal('Kiểm tra trước khi lưu', `
            <div class="ap-save-review">
              <ul>${lines.map(l => `<li>${l}</li>`).join('')}</ul>
              <p>Bạn có thể quay lại Bước 2 để sửa, hoặc vẫn lưu bài.</p>
            </div>
          `, () => {
            setTimeout(() => handleSaveHomework(true), 0)
            return true
          }, { confirmLabel: 'Vẫn lưu bài', cancelLabel: 'Quay lại sửa', onCancel: () => window.goToHwStep?.(2) })
          return
        }
      }

      questions = interactiveQuestions.map((q, idx) => {
        const isTf = q.questionType === 'TRUE_FALSE'
        const isMc = q.questionType === 'MULTIPLE_CHOICE'
        const isSa = q.questionType === 'SHORT_ANSWER'

        const opts = (q.options && q.options.length > 0) ? q.options : (q.statements || [])
        const statements = isTf ? opts : (q.statements || [])

        const difficulty = q.difficulty || 'THONG_HIEU'
        const taxonomyMetadata = {
          classTag: q.classTag || q.gradeTag || null,
          gradeTag: q.gradeTag || q.classTag || null,
          subjectTag: q.subjectTag || null,
          chapterTag: q.chapterTag || null,
          lessonTag: q.lessonTag || null,
          questionTypeTag: q.questionTypeTag || null
        }
        return {
          id: `q_${idx + 1}`,
          questionNumber: idx + 1,
          questionType: q.questionType,
          difficulty,
          points: q.points || (isTf ? 1.0 : (isSa ? 0.5 : 0.25)),
          source: 'MARKDOWN_INTERACTIVE',
          partTitle: q.partTitle || '',
          classTag: taxonomyMetadata.classTag,
          gradeTag: taxonomyMetadata.gradeTag,
          subjectTag: taxonomyMetadata.subjectTag,
          chapterTag: taxonomyMetadata.chapterTag,
          lessonTag: taxonomyMetadata.lessonTag,
          questionTypeTag: taxonomyMetadata.questionTypeTag,
          prompt: JSON.stringify({
            isInteractive: true,
            text: q.promptText || '',
            imageUrl: q.imageUrl || '',
            partTitle: q.partTitle || '',
            options: isMc ? opts : [],
            statements: isTf ? statements : [],
            explanation: q.explanation || '',
            difficulty,
            metadata: taxonomyMetadata
          }),
          content: q.promptText || '',
          options: isMc ? opts : null,
          statements: isTf ? statements : null,
          explanation: q.explanation || '',
          mcAnswer: isMc ? q.mcAnswer || 'A' : undefined,
          tfAnswers: isTf ? (q.tfAnswers || { a: true, b: true, c: false, d: true }) : undefined,
          saAnswer: isSa ? String(q.saAnswer || '').trim() : undefined,
          saTolerance: isSa ? (Number(q.saTolerance) || 0) : 0
        }
      })
    } else {
      const totalQuestions = currentConfig.mcCount + currentConfig.tfCount + currentConfig.saCount
      if (totalQuestions === 0) {
        showToast('Bài tập phải có ít nhất 1 câu hỏi!', 'error')
        return
      }

      let globalIndex = 1

      // Part I: MC
      for (let i = 1; i <= currentConfig.mcCount; i++) {
        const ans = mcAnswers[i]
        if (!ans) {
          showToast(`Vui lòng chọn đáp án cho Câu ${i} (Phần I)`, 'error')
          return
        }
        questions.push({
          id: `q_${globalIndex}`,
          questionNumber: globalIndex,
          questionType: 'MULTIPLE_CHOICE',
          partTitle: 'Phần I: Trắc nghiệm',
          prompt: `Câu hỏi số ${i}`,
          mcAnswer: ans,
          points: 1.0
        })
        globalIndex++
      }

      // Part II: TF
      for (let i = 1; i <= currentConfig.tfCount; i++) {
        const tf = tfAnswers[i] || {}
        if (tf.a === undefined || tf.b === undefined || tf.c === undefined || tf.d === undefined) {
          showToast(`Vui lòng chọn đầy đủ Đúng/Sai cho Câu ${i} (Phần II)`, 'error')
          return
        }
        questions.push({
          id: `q_${globalIndex}`,
          questionNumber: globalIndex,
          questionType: 'TRUE_FALSE',
          partTitle: 'Phần II: Đúng / Sai',
          prompt: `Câu hỏi số ${i}`,
          tfAnswers: { a: tf.a, b: tf.b, c: tf.c, d: tf.d },
          points: 1.0
        })
        globalIndex++
      }

      // Part III: SA
      for (let i = 1; i <= currentConfig.saCount; i++) {
        const ans = saAnswers[i]
        if (ans === undefined || ans === null || ans.trim() === '') {
          showToast(`Vui lòng nhập đáp án cho Câu ${i} (Phần III)`, 'error')
          return
        }
        questions.push({
          id: `q_${globalIndex}`,
          questionNumber: globalIndex,
          questionType: 'SHORT_ANSWER',
          partTitle: 'Phần III: Trả lời ngắn',
          prompt: `Câu hỏi số ${i}`,
          saAnswer: ans.trim(),
          points: 1.0
        })
        globalIndex++
      }
    }

    const isEdit = !!state.editHomeworkData
    const hw = isEdit ? state.editHomeworkData.homework : null

    let pdfPath = 'INTERACTIVE'
    let fileToUpload = null

    if (currentMode === 'INTERACTIVE') {
      if (interactivePdfFile) {
        fileToUpload = interactivePdfFile
      } else if (!isInteractivePdfRemoved && isEdit && hw && hw.pdfPath && hw.pdfPath !== 'INTERACTIVE') {
        pdfPath = hw.pdfPath
      } else {
        pdfPath = 'INTERACTIVE'
      }
    } else {
      const fileInput = document.getElementById('hw-pdf-file')
      const file = fileInput?.files?.[0]
      pdfPath = hw ? (hw.pdfPath || hw.pdf_path || 'Homework_Attachment.pdf') : 'Homework_Attachment.pdf'
      if (file) {
        fileToUpload = file
      }
    }

    try {
      if (saveBtn) {
        saveBtn.dataset.saving = '1'
        saveBtn.disabled = true
      }
      if (fileToUpload) {
        const sanitizedName = fileToUpload.name.replace(/[^a-zA-Z0-9.]/g, '_')
        const isSameFile = hw && (hw.pdfPath || hw.pdf_path) && (hw.pdfPath || hw.pdf_path).endsWith(sanitizedName)
        if (!isSameFile) {
          showToast('Đang tải file PDF lên kho lưu trữ...', 'info')
          pdfPath = await api.uploadFile(fileToUpload)
        } else {
          console.log('[CreateHw] File name is identical to existing. Skipping upload.')
          pdfPath = hw.pdfPath || hw.pdf_path
        }
      }

      if (isEdit && hw) {
        showToast('Đang cập nhật bài tập...', 'info')
        const updateResult = await api.updateHomework({
          homeworkId: hw.id,
          lessonId,
          title: finalTitle,
          pdfPath,
          durationMinutes: duration,
          passScore: hw.passScore || hw.pass_score || 5.0,
          maxScore: hw.maxScore || hw.max_score || 10.0,
          isPublished: hw.isPublished !== false,
          questions,
          deadline,
          maxAttempts,
          type: typeVal,
          maxViolations,
          showSolutions,
          assignedStudentIds: collectAssignStudentIds()
        })
        showToast(`Đã cập nhật bài tập "${finalTitle}" thành công!`, 'success')
        showAutoBankSyncToast(updateResult?.autoBankSync)
        window.location.hash = guestClassId ? guestReturn() : '#homework-mgmt'
      } else {
        showToast('Đang lưu cấu hình bài tập...', 'info')
        const createResult = await api.createHomework({
          lessonId,
          title: finalTitle,
          pdfPath,
          durationMinutes: duration,
          passScore: 5.0,
          maxScore: 10.0,
          isPublished: !guestClassId,
          questions,
          deadline,
          maxAttempts,
          type: typeVal,
          maxViolations,
          showSolutions,
          assignedStudentIds: collectAssignStudentIds()
        })
        showToast(guestClassId ? 'Đã lưu bản nháp đề thi cho khách.' : `Đã xuất bản bài tập "${finalTitle}" thành công!`, 'success')
        showAutoBankSyncToast(createResult?.autoBankSync)
        window.location.hash = guestClassId ? guestReturn() : '#homework-mgmt'
      }
    } catch (err) {
      showToast(`Lưu bài tập thất bại: ${err.message}`, 'error')
    } finally {
      if (saveBtn) {
        delete saveBtn.dataset.saving
        saveBtn.disabled = false
      }
    }
  }
  document.getElementById('save-homework-btn')?.addEventListener('click', () => handleSaveHomework(false))

  // Clear Deadline Event
  document.getElementById('hw-deadline-clear-btn')?.addEventListener('click', () => {
    const dateInput = document.getElementById('hw-deadline-date')
    if (dateInput) {
      dateInput.value = ''
      showToast('Đã xóa hạn nộp bài', 'info')
      updateDeadlinePreview()
    }
  })

  // Pro: chọn nhanh hạn nộp + dòng mô tả hạn nộp
  function updateDeadlinePreview() {
    const el = document.getElementById('hw-deadline-preview')
    if (!el) return
    const date = document.getElementById('hw-deadline-date')?.value
    if (!date) { el.textContent = 'Không đặt hạn nộp — học sinh làm bất cứ lúc nào.'; return }
    const h = document.getElementById('hw-deadline-hour')?.value || '23'
    const m = document.getElementById('hw-deadline-minute')?.value || '59'
    const d = new Date(`${date}T${h}:${m}:00`)
    if (isNaN(d.getTime())) { el.textContent = ''; return }
    const days = Math.ceil((d.getTime() - Date.now()) / 86400000)
    const when = d.toLocaleString('vi-VN', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    const sameDay = d.toDateString() === new Date().toDateString()
    el.textContent = days < 0 || d.getTime() < Date.now() ? `Hạn nộp ${when} — đã qua.` : sameDay ? `Hạn nộp ${when} (trong hôm nay).` : `Hạn nộp ${when} (còn ${days} ngày).`
    el.classList.toggle('is-past', days < 0 || d.getTime() < Date.now())
  }
  document.querySelectorAll('[data-deadline-days]').forEach(btn => {
    btn.addEventListener('click', () => {
      const n = parseInt(btn.getAttribute('data-deadline-days'), 10) || 0
      const d = new Date()
      d.setDate(d.getDate() + n)
      const dateInput = document.getElementById('hw-deadline-date')
      if (dateInput) dateInput.value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
      const hourSel = document.getElementById('hw-deadline-hour')
      const minSel = document.getElementById('hw-deadline-minute')
      if (hourSel) hourSel.value = '23'
      if (minSel) minSel.value = '59'
      updateDeadlinePreview()
    })
  })
  ;['hw-deadline-date', 'hw-deadline-hour', 'hw-deadline-minute'].forEach(id => {
    document.getElementById(id)?.addEventListener('change', updateDeadlinePreview)
  })
  updateDeadlinePreview()

  if (isAdminProUI()) {
    bindProStepper()
    refreshProReview()
  }
}

/* ==========================================================================
 * Pro: điều hướng 3 bước (gắn MỘT lần — trước đây nằm trong bindMatrixEvents
 * nên bị gắn lặp và nhảy về bước 1 mỗi khi bảng đáp án render lại).
 * ========================================================================== */
function bindProStepper() {
  const stepperBar = document.getElementById('hw-stepper-bar')
  if (!stepperBar) return
  const TOTAL = 3
  let currentStep = 1
  const stepButtons = document.querySelectorAll('.ap-step-btn')
  const stepPanels = document.querySelectorAll('.ap-step-panel')
  const prevBtn = document.getElementById('btn-hw-prev-step')
  const nextBtn = document.getElementById('btn-hw-next-step')
  const stepDisplay = document.getElementById('current-step-display')

  const optionText = (id) => {
    const el = document.getElementById(id)
    if (!el || el.selectedIndex < 0 || !el.value) return ''
    return el.options[el.selectedIndex]?.textContent?.trim() || ''
  }

  const missingStep1 = () => {
    const missing = []
    if (!document.getElementById('hw-title')?.value.trim()) missing.push(['hw-title', 'tên bài tập'])
    if (!document.getElementById('hw-class-select')?.value) missing.push(['hw-class-select', 'lớp học'])
    if (!document.getElementById('hw-chapter-select')?.value) missing.push(['hw-chapter-select', 'chương học'])
    if (!document.getElementById('hw-lesson-select')?.value) missing.push(['hw-lesson-select', 'bài học'])
    return missing
  }

  const renderReviewSummary = () => {
    const box = document.getElementById('ap-hw-review-summary')
    if (!box) return
    const isInteractive = currentMode === 'INTERACTIVE'
    const all = isInteractive ? collectAllQuestionIssues() : []
    const bad = all.filter(i => i.errors.length || i.warnings.length).length
    const qCount = isInteractive ? interactiveQuestions.length : (currentConfig.mcCount + currentConfig.tfCount + currentConfig.saCount)
    const rows = [
      ['Tên bài', document.getElementById('hw-title')?.value.trim() || '—'],
      ['Phân loại', document.getElementById('hw-type')?.value === 'EXAM' ? 'Bài thi' : 'Luyện tập'],
      ['Lớp', optionText('hw-class-select') || '—'],
      ['Bài học', optionText('hw-lesson-select') || '—'],
      ['Đề bài', `${qCount} câu · ${isInteractive ? 'Markdown' : 'File PDF'}`]
    ]
    box.innerHTML = `
      <dl>${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${escapeHtml(v)}</dd></div>`).join('')}</dl>
      ${bad ? `<button type="button" class="ap-review-warn" data-go-step="2"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> ${bad} câu cần xem lại ở Bước 2</button>` : ''}
    `
    box.querySelector('[data-go-step]')?.addEventListener('click', () => setStep(2))
  }

  function setStep(newStep, focusId = null) {
    currentStep = Math.max(1, Math.min(TOTAL, newStep))
    if (stepDisplay) stepDisplay.textContent = String(currentStep)
    stepButtons.forEach(btn => {
      const stepNum = parseInt(btn.getAttribute('data-step'), 10)
      btn.classList.toggle('active', stepNum === currentStep)
      btn.classList.toggle('completed', stepNum < currentStep)
      if (stepNum === currentStep) btn.setAttribute('aria-current', 'step')
      else btn.removeAttribute('aria-current')
    })
    stepPanels.forEach(panel => {
      const panelNum = parseInt(panel.getAttribute('data-step-panel'), 10)
      panel.classList.toggle('active', panelNum === currentStep)
    })
    if (prevBtn) prevBtn.style.visibility = currentStep === 1 ? 'hidden' : 'visible'
    if (nextBtn) {
      const display = currentStep === TOTAL ? 'none' : 'inline-flex'
      if (typeof nextBtn.style.setProperty === 'function') nextBtn.style.setProperty('display', display, 'important')
      else nextBtn.style.display = display
    }
    if (currentStep === 2) {
      const previewEl = document.getElementById('interactive-preview-container')
      if (previewEl) renderMath(previewEl)
      window.refreshProHwReview?.()
    }
    if (currentStep === 3) renderReviewSummary()
    // Bước 2: đưa thẳng thanh công cụ + khung soạn/xem trước lên đầu màn hình
    const step2Anchor = currentStep === 2 ? document.getElementById('create-hw-left-pane') : null
    if (step2Anchor && typeof step2Anchor.scrollIntoView === 'function') {
      step2Anchor.scrollIntoView({ block: 'start', behavior: 'smooth' })
    } else if (typeof window.scrollTo === 'function') {
      window.scrollTo({ top: 0, behavior: 'smooth' })
    }
    if (focusId) setTimeout(() => document.getElementById(focusId)?.focus(), 250)
  }
  window.goToHwStep = setStep

  stepButtons.forEach(btn => {
    btn.addEventListener('click', () => {
      const stepNum = parseInt(btn.getAttribute('data-step'), 10)
      if (!isNaN(stepNum)) setStep(stepNum)
    })
  })
  prevBtn?.addEventListener('click', () => setStep(currentStep - 1))
  nextBtn?.addEventListener('click', () => {
    if (currentStep === 1) {
      const missing = missingStep1()
      if (missing.length) {
        showToast(`Vui lòng chọn/nhập: ${missing.map(m => m[1]).join(', ')}.`, 'warning')
        missing.forEach(([id]) => document.getElementById(id)?.classList.add('ap-invalid'))
        document.getElementById(missing[0][0])?.focus()
        return
      }
    }
    setStep(currentStep + 1)
  })
  ;['hw-title', 'hw-class-select', 'hw-chapter-select', 'hw-lesson-select'].forEach(id => {
    const el = document.getElementById(id)
    el?.addEventListener(el.tagName === 'SELECT' ? 'change' : 'input', () => el.classList.remove('ap-invalid'))
  })
  setStep(1)
}

function bindMatrixEvents() {
  // MC click selection
  document.querySelectorAll('.mc-option-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const qNum = parseInt(btn.getAttribute('data-qnum'), 10)
      const opt = btn.getAttribute('data-option')
      mcAnswers[qNum] = opt

      // Update active UI for this qNum
      document.querySelectorAll(`.mc-option-btn[data-qnum="${qNum}"]`).forEach(b => {
        const isCurrent = b.getAttribute('data-option') === opt
        b.style.background = isCurrent ? '#0066cc' : '#ffffff'
        b.style.color = isCurrent ? '#ffffff' : '#334155'
        b.style.borderColor = isCurrent ? '#0066cc' : '#cbd5e1'
      })
    })
  })

  // TF click selection
  document.querySelectorAll('.tf-option-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const index = parseInt(btn.getAttribute('data-index'), 10)
      const sub = btn.getAttribute('data-sub')
      const val = btn.getAttribute('data-val') === 'true'

      if (!tfAnswers[index]) tfAnswers[index] = {}
      tfAnswers[index][sub] = val

      // Update UI for this sub item
      const parent = btn.parentElement
      if (parent) {
        parent.querySelectorAll('.tf-option-btn').forEach(b => {
          const isVal = b.getAttribute('data-val') === (val ? 'true' : 'false')
          if (isVal) {
            b.style.background = val ? '#16a34a' : '#dc2626'
            b.style.color = '#ffffff'
            b.style.borderColor = val ? '#16a34a' : '#dc2626'
          } else {
            b.style.background = '#ffffff'
            b.style.color = '#475569'
            b.style.borderColor = '#cbd5e1'
          }
        })
      }
    })
  })

  // Short answer inputs change
  document.querySelectorAll('.sa-input').forEach(input => {
    input.addEventListener('input', (e) => {
      const index = parseInt(input.getAttribute('data-index'), 10)
      saAnswers[index] = e.target.value
    })
  })
}
