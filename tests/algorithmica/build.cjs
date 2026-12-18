const f=require('fs'),p=require('path'),{JSDOM}=require('jsdom'),md=require('markdown-it')({html:true}).disable("reference").use(require('markdown-it-texmath'),{engine:require('katex'),delimiters:'dollars',katexOptions:{strict:'ignore'}})
const src=process.argv[2]||p.join(__dirname,'../../public/books/algorithmica/content/english'),out=p.resolve(__dirname,'../../public/books/algorithmica'),read=x=>f.readFileSync(x,'utf8'),d=new JSDOM('').window.document
f.cpSync(p.dirname(require.resolve('katex')),out+'/math',{recursive:true,filter:x=>!x.includes('contrib')&&(!p.extname(x)||/woff2?$|ttf$|min.css$/.test(x))})
const pages=[],map={}
for(let file of f.readdirSync(src,{recursive:true})){
 if(!file.endsWith('.md'))continue
 let key=file.replace(/(?:\/?_index(?:\.en)?)?\.md$/,'')||'home'
 let en=read(src+'/'+file),zh=f.existsSync(out+'/zh/'+file)&&read(out+'/zh/'+file)
 let title=x=>x.match(/^title: *(.*)/m)?.[1]?.replace(/^["']|["']$/g,'')||key
 let item={file,key,en,zh,name:title(zh||en),weight:+en.match(/^weight: *(.*)/m)?.[1]||0}
 pages.push(item);map[key]=item
 for(let alias of en.match(/^aliases: *\[(.*)\]/m)?.[1].split(',')||[])map[alias.trim().replace(/^\/|\/$/g,'')]=item
}
const order=x=>x.key==='hpc'?-100:x.key==='home'?-101:x.key==='hpc/preface'?-50:map[x.key.split('/').slice(0,2).join('/')]?.weight||0
pages.sort((a,b)=>order(a)-order(b)||a.key.split('/').length-b.key.split('/').length||a.weight-b.weight||a.key.localeCompare(b.key))
const link=k=>'#'+encodeURI(k)
const ready=pages.filter(x=>x.zh)
let nav=ready.map(x=>'<a class="'+(x.key.split('/').length<3?'chapter':'item')+'" href="'+link(x.key)+'">'+x.name+'</a>').join('')
const notes=read(out+'/errata.md').split('\n### ').slice(1).map(s=>{let [title,loc,,...body]=s.split('\n'),[file,line]=loc.slice(1,-1).split(':');return {title,file,line:+line,body:md.render(body.join('\n'))}})
const sections=['<template id="errata"><h1>勘误与译注</h1>'+notes.map(n=>'<h3>'+n.title+'</h3><a href="'+link(pages.find(x=>x.file===n.file).key)+'~note'+n.line+'">'+n.file+' · 第 '+n.line+' 行</a>'+n.body).join('')+'</template>']
nav='<a href="#errata">勘误与译注</a>'+nav
for(let {file,key,en,zh,name} of pages){
 if(!zh)continue
 function render(s){
 let box=d.createElement('div')
 let raw=s.replace(/^---[\s\S]*?\n---/,'').replace(/<!--[\s\S]*?-->/g,'')
 let tokens=md.parse(raw,{})
 for(let t of tokens)if(t.type==='inline')for(let c of t.children)if(c.type==='text')c.content=c.content.replace(/\[\^([^\]]+)\]/g,'〔$1〕')
 box.innerHTML=md.renderer.render(tokens,md.options,{})
 const top=tokens.filter(t=>t.level===0&&t.map&&t.nesting!==-1)
 if(s===en) for(const n of notes.filter(n=>n.file===file)){
 const pos=s.split('\n').slice(0,n.line-1).join('\n').replace(/^---[\s\S]*?\n---/,'').replace(/<!--[\s\S]*?-->/g,'').split('\n').length
 const index=top.findIndex(t=>t.map[0]<=pos&&pos<t.map[1])
 if(index<0||!box.children[index])throw Error(n.title+JSON.stringify([pos,top.map(t=>t.map),box.children.length]))
 box.children[index].note=n
 }
 for(let a of box.querySelectorAll('a[href],img[src]')){
 let img=a.tagName=='IMG',attr=img?'src':'href',v=a.getAttribute(attr)
 v=v.replace(/^https?:\/\/en\.algorithmica\.org\//,'/').replace(/^\.\.exponentiation/,'../exponentiation')
 if(/^(https?:|mailto:|data:)/.test(v))continue
 let url=new URL(v,'https://en.algorithmica.org/'+(key==='home'?'':key+'/')),path=url.pathname.slice(1).replace(/\/$/,'')
 if(path.lastIndexOf('/hpc/')>0)path=path.slice(path.lastIndexOf('/hpc/')+1)
 if(!img&&path.endsWith('.svg')&&f.existsSync(src+'/'+path)){a.href=path;continue}
 if(img&&!f.existsSync(src+'/'+path)){
 const options=f.readdirSync(src,{recursive:true}).filter(z=>z.endsWith('/'+p.basename(path)))
 if(options.length===1)path=options[0]
 }
 if(img&&f.existsSync(src+'/'+path)&&f.statSync(src+'/'+path).isFile()){f.mkdirSync(p.dirname(out+'/'+path),{recursive:true});f.copyFileSync(src+'/'+path,out+'/'+path);a.src=path}
 else a.setAttribute(attr,map[path]?.zh?link(map[path].key)+(url.hash?'~'+url.hash.slice(1):''):new URL(v,'https://en.algorithmica.org/'+key+'/').href)
 }
 return box
 }
 let a=render(en),b=render(zh)
 let h=x=>x.match(/^title: *(.*)/m)?.[1]||name
 const ids=new Set()
 function pair(x,y){
 let prefix=''
 if(x.note){let n=x.note;prefix='<details id="note'+n.line+'"><summary>译注 '+n.title+'</summary>'+n.body+'</details>'}
 if(/^H[1-6]$/.test(x.tagName)){
 let slug=x.textContent.toLowerCase().replace(/[^a-z0-9 _-]/g,'').replace(/ +/g,'-'),id=slug,i=0
 while(ids.has(id))id=slug+'-'+(++i)
 ids.add(id);prefix+='<span id="'+id+'"></span>'
 }
 return prefix+content(x,y)
 }
 function content(x,y){
 if(x.querySelector('img')&&x.children.length===1&&x.firstElementChild.tagName==='IMG'&&!x.textContent.trim()){
 let image=y.firstElementChild,caption=image.alt,original=x.firstElementChild.alt
 const escape=s=>md.utils.escapeHtml(s)
 return '<figure>'+image.outerHTML+(caption?'<figcaption>'+wrap(escape(original),escape(caption))+'</figcaption>':'')+'</figure>'
 }
 if(x.outerHTML===y.outerHTML)return x.outerHTML
 if(['UL','OL'].includes(x.tagName)&&x.children.length===y.children.length)return '<'+x.tagName+(x.hasAttribute('start')?' start="'+x.getAttribute('start')+'"':'')+'>'+Array.from(x.children,(li,i)=>'<li>'+wrap(li.innerHTML,y.children[i].innerHTML)+'</li>').join('')+'</'+x.tagName+'>'
 return wrap(x.outerHTML,y.outerHTML)
 }
 function wrap(e,z){return '<div class="pair" tabindex="0"><div lang="en">'+e+'</div><div lang="zh">'+z+'</div></div>'}
 let body=wrap('<h1>'+h(en)+'</h1>','<h1>'+name+'</h1>')
 if(/^draft: true/m.test(en))body+='<small>原书草稿 · 内容可能尚未写完</small>'
 if(!a.children.length)body+='<p>英文原稿仅有标题。</p>'
 if(a.children.length!==b.children.length)throw Error(file+' 结构不一致')
 else body+=Array.from(a.children,(x,i)=>pair(x,b.children[i])).join('')
 const next=ready[ready.findIndex(x=>x.file===file)+1]
 if(next)body+='<footer><a href="'+link(next.key)+'">下一篇　'+next.name+' →</a></footer>'
 sections.push('<template id="'+key+'">'+body+'</template>')
}
f.writeFileSync(out+'/index.html',read(__dirname+'/base.html').replace('NAV',()=>nav).replace('SECTIONS',()=>sections.join('')))
console.log(ready.length+' articles, '+notes.length+' notes')
