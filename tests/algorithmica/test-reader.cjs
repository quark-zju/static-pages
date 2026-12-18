const {JSDOM}=require('jsdom'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const book=path.resolve(__dirname,'../../public/books/algorithmica')
const {window:w}=new JSDOM(fs.readFileSync(path.join(book,'index.html'),'utf8'),{runScripts:'dangerously',url:'https://reader.invalid/',beforeParse(win){win.scrollTo=win.scrollBy=win.Element.prototype.scrollIntoView=()=>{}}})
const d=w.document,main=d.querySelector('main'),sel=d.querySelector('select'),templates=[...d.querySelectorAll('template')]
assert(main.querySelector('h1'))
assert.equal(sel.value,'click')
const pair=main.querySelector('.pair')
for(const mode of ['click','hover','zh','en','both']){
 sel.value=mode;sel.dispatchEvent(new w.Event('change'));assert.equal(main.className,mode)
 pair.click()
 assert.equal(pair.classList.contains('open'),['click','hover'].includes(mode))
 pair.click()
 assert(!pair.classList.contains('open'))
}
d.getElementById('menu').click();assert.equal(d.querySelector('nav').hidden,false)
const targets=new Set(templates.map(t=>t.id)),remote=new Set(),anchors=new Set()
let notes=0,pairs=0,imgs=0
for(const t of templates){
 const c=t.content
 assert(c.querySelector('h1'),t.id)
 for(const x of c.querySelectorAll('.pair')){
  assert.equal(x.firstElementChild.lang,'en');assert.equal(x.lastElementChild.lang,'zh');pairs++
 }
 for(const a of c.querySelectorAll('a[href^="#"]')){
  const [page,anchor]=a.hash.slice(1).split('~')
  assert(targets.has(page),a.hash)
  if(anchor&&!d.getElementById(page).content.getElementById(anchor))anchors.add(a.hash)
 }
 for(const img of c.querySelectorAll('img')){
  const src=img.getAttribute('src')
  if(/^https?:/.test(src))remote.add(src)
  else assert(fs.existsSync(path.join(book,src)),src)
  imgs++
 }
 for(const detail of c.querySelectorAll('details[id^="note"]')){
  const n=+detail.id.slice(4)
  const src=fs.readFileSync(path.join(process.argv[2]||path.join(book,'content/english'),t.id+(t.id.endsWith('/gpu')?'/_index.en':'')+'.md'),'utf8')
  const first=src.split('\n')[n-1].trim().replace(/^\d+\.\s+/, "").replace(/^\[/, "").split(/[ $\\]/)[0]
  const target=detail.nextElementSibling.textContent.trim()
  if(first.length>1)assert(target.includes(first),t.id+':'+n+' '+target.slice(0,65))
  notes++
 }
}
assert.equal(notes,(fs.readFileSync(path.join(book,'errata.md'),'utf8').match(/^### /gm)||[]).length)
assert.deepEqual([...anchors], [], 'Unresolved reader anchors')
console.log({pages:templates.length-1,notes,pairs,imgs,remote:[...remote],anchors:[...anchors]})
w.close()
