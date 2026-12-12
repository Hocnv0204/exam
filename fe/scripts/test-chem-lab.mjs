import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { catalog } from '../src/js/lab/catalog.js'
import electro, { advance, cellPairs, cellVoltage, copperMass } from '../src/js/lab/electro.js'
import grade11 from '../src/js/lab/grade11.js'
import grade12 from '../src/js/lab/grade12.js'
import { esterLayers, practicals } from '../src/js/lab/practicals.js'
import { stepAt, milestones, lessons, sourceUrl } from '../src/js/lab/lessons.js'
globalThis.localStorage = { getItem: () => null, setItem() {} }
globalThis.window = globalThis
globalThis.location = { hash: '#chem-lab' }
globalThis.addEventListener = () => {}
globalThis.document = { documentElement: { dataset: {}, style: {} }, addEventListener() {} }
const { ROADMAP_SUBJECTS } = await import('../src/js/data/roadmaps/index.js')

test('Every documented experiment has a roadmap lesson, prediction and matching simulation', () => {
  const doc = readFileSync(new URL('../../docs/thi-nghiem-hoa-11-12.md',import.meta.url),'utf8')
  const ids = Array.from(doc.matchAll(/^\| (1[12]-\d\d) \|/gm),m => m[1])
  assert.equal(new Set(ids).size,72)
  assert.deepEqual(catalog.map(x=>x.id),ids)
  for (const x of catalog) {
    const data = ROADMAP_SUBJECTS.find(subject=>subject.id === `hoa-${x.grade}`).data
    assert.ok(data.chapters.some(c=>c.lessons?.some(l=>l.no === x.lesson)),x.id)
    const record = (x.electro ? electro : x.grade === '11' ? grade11 : grade12)[x.id]
    if (x.source !== 'Mở rộng') {
      const page = x.source.match(/tr\. (\d+)/)[1]
      assert.ok(sourceUrl(x.id).includes(`trang-${page}-hoa-hoc-${x.grade}`),x.id)
    }
    if (record[5] || practicals[x.id]) assert.equal(lessons[x.id]?.steps.length,4,x.id)
    assert.ok(record.slice(0,5).every(Boolean),x.id)
    assert.notEqual(record[2],record[3])
    if (!x.electro && !practicals[x.id]) assert.ok(record[5].length >= 2,x.id)
    for (const row of record[5] || []) assert.ok(row.length === 5 && row.every(Boolean),x.id)
  }
})

test('Ethyl acetate: same two layers before heating; only alkali loses its ester layer', () => {
  const [initial,before,heat,end] = milestones('12-01').map(esterLayers)
  assert.equal(initial.height,initial.acid)
  assert.equal(before.height,3*initial.height)
  assert.equal(before.acid,before.base)
  assert.deepEqual(before,heat)
  assert.ok(end.acid > 0 && end.acid < before.acid)
  assert.equal(end.base,0)
  assert.equal(end.height,before.height)
  assert.equal(stepAt('11-06',10/12),1)
  assert.equal(stepAt('11-06',10.05/12),2)
})

test('Faraday: integrate changing current, open circuit and stop at one mmol of copper', () => {
  const s = {kind:'bath',q:0,time:0,active:0,current:2,duration:400,connected:true}
  advance(s,10)
  s.current = 1
  advance(s,20)
  assert.equal(s.q,40)
  assert.ok(Math.abs(copperMass(s.q)-0.01317) < 0.00001)
  s.connected = false
  advance(s,5)
  assert.equal(s.q,40)
  s.connected = true
  advance(s,300)
  assert.ok(s.done)
  assert.ok(Math.abs(copperMass(s.q)-0.063546) < 1e-9)
  const plating = {...s,id:'12-37',time:0,q:0,done:false}
  advance(plating,300)
  assert.equal(plating.q,300)
  assert.equal(plating.done,false)
})

test('Daniell: no change in deposit while bridge removed; restore without losing prior progress', () => {
  assert.deepEqual(cellPairs.map(p=>cellVoltage(p).toFixed(2)),['1.10','0.78','0.32'])
  const s = {kind:'pin',time:0,active:0,duration:20,connected:true,bridge:true}
  advance(s,2)
  s.bridge = false
  advance(s,4)
  assert.equal(s.active,2)
  s.bridge = true
  advance(s,3)
  assert.equal(s.active,5)
})
