// Run with node check.cjs [path/to/content/english] [--complete]
const fs=require('node:fs'), path=require('node:path')
const md=require('markdown-it')({html:true}).disable("reference").use(require('markdown-it-texmath'),{engine:require('katex'),delimiters:'dollars'})
const root=process.argv.slice(2).find(a=>!a.startsWith('--'))||path.join(__dirname,'../../public/books/algorithmica/content/english')
const zh=path.resolve(__dirname,'../../public/books/algorithmica/zh')
const files=fs.readdirSync(root,{recursive:true}).filter(f=>f.endsWith('.md')).sort()
let missing=[],errors=0,blocks=0
function inspect(file){
 const s=fs.readFileSync(file,'utf8')
 if(!/^---\r?\n[\s\S]*?\n---/.test(s))console.log('front matter?',file)
 const tokens=md.parse(s.replace(/^---[\s\S]*?\n---/,'').replace(/<!--[\s\S]*?-->/g,''),{})
 const result={structure:[],code:[],math:[],links:[],images:[]}
 for(const t of tokens){
  result.structure.push(t.type+' '+t.tag)
  const start=Object.fromEntries(Object.entries(result).map(([k,v])=>[k,v.length]))
  for(const child of [t,...(t.children||[])]){
   // The book proposal uses a plain fenced block for its numbered outline.
   if(child.type==='fence'&&!child.info&&file.endsWith('/hpc/_index.md')&&child.content.startsWith('0. ')){
    const outline=child.content.trimEnd().split('\n').map(line=>{
     const m=line.match(/^( *\(?(?:\d+\.)+ )(.+?)(\)?)$/)
     if(!m||file.startsWith(zh+'/')&&!/[一-龥]/.test(m[2]))throw Error('Invalid outline entry: '+line)
     return m[1]+m[3]
    })
    result.code.push('outline|'+outline.join('\n'))
    continue
   }
   if(['fence','code_block','code_inline'].includes(child.type))result.code.push(child.info+'|'+child.content.trimEnd())
   if(child.type.startsWith('math'))result.math.push(child.content.trim())
   if(child.type==='link_open')result.links.push(child.attrGet('href'))
   if(child.type==='image')result.images.push(child.attrGet('src'))
  }
  for(const key of ["math","code","links"])result[key].push(...result[key].splice(start[key]).sort())
 }
 return result
}
for(const file of files){
 if(!fs.existsSync(path.join(zh,file))){missing.push(file);continue}
 const a=inspect(path.join(root,file)),b=inspect(path.join(zh,file))
 blocks+=a.structure.filter(x=>x.startsWith('inline')).length
 for(const type in a){
  const x=a[type],y=b[type]
  const i=Array.from({length:Math.max(x.length,y.length)},(_,i)=>i).find(i=>x[i]!==y[i])
  if(i!==undefined){
   errors++
   console.log(file,type,i+1,x.length,y.length,JSON.stringify(x[i])?.slice(0,80),'→',JSON.stringify(y[i])?.slice(0,80))
  }
 }
}
if(missing.length)console.log(missing.join('\n'))
console.log({translated:files.length-missing.length,total:files.length,missing:missing.length,blocks,errors})
if(errors||missing.length&&process.argv.includes('--complete'))process.exitCode=1
