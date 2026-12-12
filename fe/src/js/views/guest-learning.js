import { api } from '../api.js'
import { escapeHtml } from '../utils/download-helper.js'
import { learningStore } from '../utils/guest-learning.js'

const esc = value => escapeHtml(String(value ?? ''))
const icon = name => `<i class="fa-solid fa-${name}" aria-hidden="true"></i>`
const link = (resource,id) => `#guest-${resource}?id=${encodeURIComponent(id)}`
const message = error => error?.message || 'Không thể tải dữ liệu. Hãy thử lại.'

function topicLink(q) {
  const [grade,subject] = q.course.split('-')
  const query = new URLSearchParams({grade,classId:q.classId,chapterId:q.chapterId,lessonId:q.lessonId})
  return `<div class="gp-actions"><a class="gp-outline" href="#guest-library?${esc(query)}">Ôn bài</a>
    <a href="#roadmap-${subject === 'Toán' ? 'math-' : ''}${encodeURIComponent(grade)}">Lộ trình ${esc(subject)} ${esc(grade)}</a></div>`
}

export function bindLearning(root, member, active, params, getItems) {
  const bar = root.querySelector('[data-learning]')
  if (!bar) return
  const dialog = root.querySelector('.gp-study')
  const store = learningStore(member,active)
  let controller, warning = '', pageTimer, pendingPage
  function cleanup() {
    controller?.abort()
    clearTimeout(pageTimer)
    pendingPage?.()
    pendingPage = null
  }
  dialog.onclose = () => {
    if (dialog.open) return
    cleanup()
    dialog.replaceChildren()
  }
  window.addEventListener('hashchange', cleanup, {once:true})
  function open(title) {
    cleanup()
    controller = new AbortController()
    dialog.innerHTML = `<div class="gp-study-head"><h2 id="gp-study-title">${esc(title)}</h2>
      <button aria-label="Đóng" data-dismiss>${icon('xmark')}</button></div>
      <div class="gp-study-body"><p role="status">Đang tải…</p></div>`
    if (!dialog.open) dialog.showModal()
    dialog.scrollTop = 0
    return dialog.querySelector('.gp-study-body')
  }
  function refresh() {
    if (!active()) return
    const {streak,done} = store.progress()
    bar.innerHTML = `<button class="gp-primary" data-daily>${icon(done ? 'circle-check':'bolt')} ${done ? 'Đã hoàn thành hôm nay' : 'Thử thách 5 câu'}</button>
      <button data-shelf="results">${icon('fire')} ${streak} ngày · Góc luyện tập</button>
      <button data-shelf="favorite">${icon('heart')} Yêu thích</button>
      <button data-shelf="recent">${icon('clock-rotate-left')} Đọc gần đây</button>
      ${warning ? `<small role="alert">${esc(warning)}</small>` : ''}`
    root.querySelectorAll('[data-favorite]').forEach(btn => {
      const row = store.document(getItems().find(x=>x.id===btn.dataset.favorite) || {id:btn.dataset.favorite})
      btn.setAttribute('aria-pressed',String(!!row?.favorite))
      const read = btn.parentElement.querySelector('[data-read]')
      if (read) read.innerHTML = `${icon('book-open')} ${row?.page ? `Đọc tiếp · trang ${Number(row.page)}` : 'Xem bài tập'}`
    })
  }
  function warn(err) {
    warning = `Chưa lưu được tiến độ. ${message(err)}`
    refresh()
  }
  function shelf(kind) {
    const practice = kind === 'results'
    const category = practice ? 'results':'documents'
    const body = open({favorite:'Tài liệu yêu thích',recent:'Đọc gần đây',results:'Góc luyện tập'}[kind])
    const {streak,best,topics,wrong} = store.progress()
    const rows = store.docs.filter(d=>kind==='favorite' ? d.favorite : d.viewed)
      .sort((a,b)=>String(b.viewed).localeCompare(String(a.viewed)))
    body.innerHTML = `<p>${member ? 'Đồng bộ theo tài khoản' : 'Chỉ lưu trên trình duyệt này'} · ${practice ? 'Không tính vào lượt thi chính thức' : 'Chọn tài liệu để mở trong thư viện'}</p>
      ${practice ? `<div class="gp-awards"><strong>${icon('fire')} ${streak} ngày liên tiếp</strong>
        ${[3,7,30].map(n=>`<span class="gp-tag ${best>=n?'gp-ok':''}">${icon(best>=n?'medal':'lock')} ${n} ngày</span>`).join('')}</div>
        <h3>Gợi ý ôn tập</h3>${store.more.results ? '<p>Phân tích theo các lượt đã tải. Tải thêm để xem các lượt trước.</p>' : ''}
        ${topics.map(q=>`<div class="gp-study-row"><div><strong>${esc(q.lesson)}</strong><p>${q.right}/${q.count} câu đúng · ${Math.round(100*q.right/q.count)}%</p></div>${topicLink(q)}</div>`).join('') || '<p>Hoàn thành một bài luyện để xem chủ đề cần ôn.</p>'}
        <h3>Sổ câu sai</h3>
        ${wrong.map((q,i)=>`<div class="gp-study-row"><strong>${esc(q.lesson)}</strong><button data-redo="${i}">Luyện lại ${q.ids.length} câu</button></div>`).join('') || '<p>Chưa có câu cần luyện lại.</p>'}
        <h3>Lịch sử luyện tập</h3>
        ${store.results.map(r=>`<div class="gp-study-row"><div>${esc(r.title)}<p>${esc(r.date)}</p></div><strong>${esc(r.score)}/10</strong></div>`).join('') || '<p>Chưa có lượt luyện tập.</p>'}` :
        rows.map(d=>`<div class="gp-study-row"><a class="gp-outline" href="${link('library',d.id)}">${esc(d.title)}</a>
          <small>${d.page ? `Trang ${Number(d.page)}` : ''}</small></div>`).join('') || '<p>Chưa có tài liệu trong mục này.</p>'}
      ${store.more[category] ? '<button data-more>Tải thêm</button>' : ''}
      ${!member ? '<button data-clear>Xóa dữ liệu học trên máy</button>' : ''}`
    body.querySelectorAll('[data-redo]').forEach(btn => {
      const row = wrong[btn.dataset.redo]
      btn.onclick = () => start({mode:'exam',homeworkId:row.homeworkId,ids:row.ids})
    })
    body.querySelector('[data-more]')?.addEventListener('click',async e=>{
      e.currentTarget.disabled = true
      try {
        await store.load(category)
        if (body.isConnected) shelf(kind)
        refresh()
      } catch (err) { body.textContent = message(err) }
    })
    body.querySelector('[data-clear]')?.addEventListener('click',()=>{
      if (!confirm('Xóa yêu thích, trang đã đọc và toàn bộ kết quả luyện tập trên máy này?')) return
      store.clear()
      dialog.close()
      refresh()
    })
  }
  async function preview(item) {
    const body = open(item.title)
    const signal = controller.signal
    const initialPage = store.document(item)?.page || 1
    const [{url},{renderPdfViewer}] = await Promise.all([
      api.guestAction('preview',{id:item.id},{signal,silent:true}),import('../components/pdf-viewer.js')
    ])
    if (!active() || signal.aborted) return
    const file = new URL(url)
    if (file.protocol !== 'https:') throw new Error('Đường dẫn PDF không hợp lệ.')
    body.innerHTML = `<div class="gp-reader"></div><div class="gp-actions">
      <a target="_blank" rel="noopener noreferrer" href="${esc(file.href)}">Mở PDF ở tab mới</a></div>`
    const related = root.querySelector(`[data-read="${CSS.escape(item.id)}"]`)?.parentElement.querySelector('a')
    if (related) body.lastElementChild.append(related.cloneNode(true))
    store.save(item,{viewed:true}).then(refresh).catch(warn)
    await renderPdfViewer(body.firstElementChild,url,{initialPage,signal,onPage(page) {
      if (signal.aborted) return
      clearTimeout(pageTimer)
      pendingPage = () => {
        pendingPage = null
        store.save(item,{page}).then(refresh).catch(warn)
      }
      pageTimer = setTimeout(pendingPage,600)
    }})
  }
  async function share(item) {
    const body = open('Chia sẻ liên kết')
    const url = new URL(link(root.dataset.resource==='documents'?'library':'exams',item.id),location.origin).href
    const qr = await import('qrcode')
    if (!body.isConnected) return
    body.innerHTML = `<strong>${esc(item.title)}</strong><canvas aria-label="Mã QR"></canvas>
      <input readonly aria-label="Liên kết" value="${esc(url)}"><button class="gp-primary">Sao chép liên kết</button>`
    body.querySelector('button').onclick = async e => {
      const btn = e.currentTarget
      try { await navigator.clipboard.writeText(url); btn.textContent = 'Đã sao chép' }
      catch { body.querySelector('input').select() }
    }
    await qr.toCanvas(body.querySelector('canvas'),url,{width:220})
  }
  async function start(options) {
    const body = open(options.mode==='daily' ? 'Thử thách hôm nay' : 'Luyện tập miễn phí')
    const signal = controller.signal
    try {
      const [data,mod] = await Promise.all([
        api.guestAction('start-practice',options,{signal,silent:true}), import('./guest-practice.js')
      ])
      if (!active() || signal.aborted) return
      mod.showPractice(body,data,options,signal,async result=>{
        if (!active()) return
        try { store.record(result); refresh() } catch (err) { warn(err) }
      },start)
    } catch (err) {
      if (!signal.aborted) body.innerHTML = `<p>${esc(message(err))}</p><a href="#guest-exams">Đến Phòng thi</a>`
    }
  }
  root.addEventListener('click',async e=>{
    const btn = e.target.closest('button')
    if (!btn || !active() || btn.disabled) return
    const d = btn.dataset
    if ('dismiss' in d) return dialog.close()
    if (d.shelf) return shelf(d.shelf)
    if ('daily' in d) return start({mode:'daily',grade:params.grade || 12})
    if (d.practice) return start({mode:'exam',homeworkId:d.practice})
    const item = getItems().find(x=>x.id===(d.read || d.favorite || d.share))
    if (!item) return
    try {
      if (d.favorite) {
        btn.disabled = true
        await store.save(item,{favorite:btn.getAttribute('aria-pressed')!=='true'})
        refresh()
      } else if (d.read) await preview(item)
      else if (d.share) await share(item)
    } catch (err) {
      if (d.favorite) warn(err)
      else if (dialog.open && err.name !== 'AbortError') dialog.querySelector('.gp-study-body').textContent = message(err)
    } finally { btn.disabled = false }
  })
  refresh()
  if (member) Promise.all([store.load('documents'),store.load('results')]).then(refresh).catch(warn)
  return { refresh }
}
