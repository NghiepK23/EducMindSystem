/* EducMind · js/46-file-readers.js
   Bộ đọc tệp .xlsx / .docx / .csv chạy ngay trong trang (dùng khi không tải được thư viện). */
/* --- Bộ đọc tệp văn phòng tối giản, chạy ngay trên trang, không cần mạng ---
   Chỉ dùng khi chưa tải được XLSX/mammoth từ CDN: tự giải nén .xlsx/.docx và đọc bảng dữ liệu. */
const colIdx=ref=>{const m=/^([A-Z]+)/.exec(String(ref||''));if(!m)return 0;let n=0;for(const ch of m[1])n=n*26+(ch.charCodeAt(0)-64);return n-1};
const xdec=s=>String(s==null?'':s).replace(/<[^>]+>/g,'').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&#(\d+);/g,(m,d)=>String.fromCharCode(+d)).replace(/&amp;/g,'&');
const xjoin=(s,preserveBreaks=false)=>{const src=String(s==null?'':s),joined=src.split(/<\/(?:[\w.-]+:)?p>|<(?:[\w.-]+:)?br\s*\/?>|<(?:[\w.-]+:)?tab\s*\/?>/).map(seg=>{let t='';seg.replace(/<(?:[\w.-]+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:[\w.-]+:)?t>/g,(m,g)=>{t+=g;return m});return xdec(t).trim()}).filter(Boolean).join(preserveBreaks?'\n':' ');return preserveBreaks?joined.replace(/[ \t]+/g,' ').replace(/\n[ \t]*/g,'\n').trim():joined.replace(/\s+/g,' ').trim()};
/* DEFLATE raw ưu tiên API DecompressionStream của trình duyệt; inflateJs là fallback nội bộ. */
async function inflateRaw(u8){
  if(typeof DecompressionStream!=='undefined'&&typeof Response!=='undefined'&&typeof Blob==='function'&&Blob.prototype.stream){
    try{const ab=await new Response(new Blob([u8]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer();return new Uint8Array(ab)}catch(e){}
  }
  return inflateJs(u8);
}
/* giải nén DEFLATE thuần JS: dùng khi trình duyệt không có DecompressionStream */
function inflateJs(u8){
  const out=[];let p=0,bitPos=0,bitBuf=0;
  const need=n=>{while(bitPos<n){if(p>=u8.length)throw new Error('Tệp nén bị cắt ngắn.');bitBuf|=u8[p++]<<bitPos;bitPos+=8}};
  const bits=n=>{need(n);const v=bitBuf&((1<<n)-1);bitBuf>>>=n;bitPos-=n;return v};
  const build=len=>{
    const cnt=new Array(16).fill(0),nxt=new Array(16).fill(0),codes=new Map();
    for(let i=0;i<len.length;i++)if(len[i])cnt[len[i]]++;
    cnt[0]=0;let code=0;
    for(let b=1;b<16;b++){code=(code+cnt[b-1])<<1;nxt[b]=code}
    for(let n=0;n<len.length;n++){const l=len[n];if(l){codes.set((l<<16)|nxt[l],n);nxt[l]++}}
    return codes;
  };
  const decode=codes=>{let c=0;for(let l=1;l<16;l++){c=(c<<1)|bits(1);const v=codes.get((l<<16)|c);if(v!==undefined)return v}throw new Error('Tệp nén bị hỏng.')};
  const LB=[3,4,5,6,7,8,9,10,11,13,15,17,19,23,27,31,35,43,51,59,67,83,99,115,131,163,195,227,258];
  const LE=[0,0,0,0,0,0,0,0,1,1,1,1,2,2,2,2,3,3,3,3,4,4,4,4,5,5,5,5,0];
  const DB=[1,2,3,4,5,7,9,13,17,25,33,49,65,97,129,193,257,385,513,769,1025,1537,2049,3073,4097,6145,8193,12289,16385,24577];
  const DE=[0,0,0,0,1,1,2,2,3,3,4,4,5,5,6,6,7,7,8,8,9,9,10,10,11,11,12,12,13,13];
  const CO=[16,17,18,0,8,7,9,6,10,5,11,4,12,3,13,2,14,1,15];
  for(;;){
    const last=bits(1),type=bits(2);
    if(type===0){bitBuf=0;bitPos=0;const len=u8[p]|(u8[p+1]<<8);p+=4;for(let i=0;i<len;i++)out.push(u8[p++])}
    else if(type===1||type===2){
      let lit,dist;
      if(type===1){
        const l=new Array(288).fill(8);for(let i=144;i<256;i++)l[i]=9;for(let i=256;i<280;i++)l[i]=7;for(let i=280;i<288;i++)l[i]=8;
        lit=build(l);dist=build(new Array(30).fill(5));
      }else{
        const hlit=bits(5)+257,hdist=bits(5)+1,hclen=bits(4)+4,cl=new Array(19).fill(0);
        for(let i=0;i<hclen;i++)cl[CO[i]]=bits(3);
        const ch=build(cl),len=[];
        while(len.length<hlit+hdist){
          const s=decode(ch);
          if(s<16)len.push(s);
          else if(s===16){const r=bits(2)+3,v=len[len.length-1]||0;for(let i=0;i<r;i++)len.push(v)}
          else if(s===17){const r=bits(3)+3;for(let i=0;i<r;i++)len.push(0)}
          else{const r=bits(7)+11;for(let i=0;i<r;i++)len.push(0)}
        }
        lit=build(len.slice(0,hlit));dist=build(len.slice(hlit));
      }
      for(;;){
        const s=decode(lit);
        if(s<256)out.push(s);
        else if(s===256)break;
        else{
          const i=s-257;if(i>=LB.length)throw new Error('Tệp nén bị hỏng.');
          const n=LB[i]+bits(LE[i]),ds=decode(dist),d=DB[ds]+bits(DE[ds]);
          if(d>out.length)throw new Error('Tệp nén bị hỏng.');
          for(let k=0;k<n;k++)out.push(out[out.length-d]);
        }
      }
    }else throw new Error('Tệp nén dùng thuật toán không hỗ trợ.');
    if(last)break;
  }
  return new Uint8Array(out);
}
async function unzipBuf(buf){
  const b=buf instanceof Uint8Array?buf:new Uint8Array(buf),dv=new DataView(b.buffer,b.byteOffset,b.byteLength),out=new Map();
  let e=-1;for(let i=b.length-22;i>=Math.max(0,b.length-66000);i--){if(dv.getUint32(i,true)===0x06054b50){e=i;break}}
  if(e<0)throw new Error('Tệp không đúng định dạng Office: không đọc được cấu trúc nén.');
  const n=dv.getUint16(e+10,true);let p=dv.getUint32(e+16,true),expanded=0;
  if(n>10000)throw resourceReadError('CONTENT_LIMIT','Tệp Office có quá nhiều thành phần.');
  for(let k=0;k<n;k++){
    if(dv.getUint32(p,true)!==0x02014b50)break;
    const meth=dv.getUint16(p+10,true),csz=dv.getUint32(p+20,true),usz=dv.getUint32(p+24,true),nl=dv.getUint16(p+28,true),el=dv.getUint16(p+30,true),cl=dv.getUint16(p+32,true),lo=dv.getUint32(p+42,true);
    expanded+=usz;
    if(expanded>100*1048576)throw resourceReadError('CONTENT_LIMIT','Tệp Office giải nén vượt quá giới hạn 100 MB.');
    if(meth!==0&&meth!==8)throw resourceReadError('UNSUPPORTED_FORMAT','Tệp Office dùng kiểu nén chưa được hỗ trợ.');
    const name=new TextDecoder().decode(b.subarray(p+46,p+46+nl));
    const lnl=dv.getUint16(lo+26,true),lel=dv.getUint16(lo+28,true),st=lo+30+lnl+lel;
    const raw=b.subarray(st,st+csz);
    out.set(name,meth===0?raw:await inflateRaw(raw));
    p+=46+nl+el+cl;
  }
  if(!out.size)throw new Error('Tệp Office không có phần dữ liệu nào đọc được.');
  return out;
}
/* CSV hỗ trợ dấu phẩy/chấm phẩy/tab và trích xuất ô nằm trong dấu nháy kép. */
function csvRows(text){
  const s=String(text).replace(/^\ufeff/,''),first=(s.split(/\r?\n/)[0]||'');
  const d=first.indexOf(',')>=0?',':(first.indexOf(';')>=0?';':(first.indexOf('\t')>=0?'\t':','));
  const rows=[];let r=[],cur='',q=false;
  for(let i=0;i<s.length;i++){const ch=s[i];
    if(q){if(ch==='"'){if(s[i+1]==='"'){cur+='"';i++}else q=false}else cur+=ch}
    else if(ch==='"')q=true;
    else if(ch===d){r.push(cur);cur=''}
    else if(ch==='\n'){r.push(cur);rows.push(r);r=[];cur=''}
    else if(ch!=='\r')cur+=ch}
  if(cur!==''||r.length){r.push(cur);rows.push(r)}
  return rows.filter(x=>x.some(v=>String(v).trim()!=='')).map(x=>x.map(v=>String(v).trim()));
}
function xlsxSheets(z){
  const td=new TextDecoder(),sst=[],shared=z.get('xl/sharedStrings.xml');
  if(shared)String(td.decode(shared)).replace(/<(?:[\w.-]+:)?si\b[^>]*>([\s\S]*?)<\/(?:[\w.-]+:)?si>/g,(m,si)=>{sst.push(xjoin(si,true));return m});
  const workbook=String(td.decode(z.get('xl/workbook.xml')||new Uint8Array()));
  const rels=String(td.decode(z.get('xl/_rels/workbook.xml.rels')||new Uint8Array()));
  const relationships=new Map();
  rels.replace(/<Relationship\b([^>]*)\/?>/g,(m,attrs)=>{
    const id=/\bId="([^"]+)"/.exec(attrs),target=/\bTarget="([^"]+)"/.exec(attrs);
    if(id&&target)relationships.set(id[1],target[1]);
    return m});
  const resolveTarget=target=>{
    const source=target.replace(/\\/g,'/');
    const parts=(source.startsWith('/')?source.slice(1).split('/'):source.startsWith('xl/')?source.split('/'):['xl',...source.split('/')]);
    const path=[];
    for(const part of parts){if(!part||part==='.')continue;if(part==='..')path.pop();else path.push(part)}
    return path.join('/')};
  const sheets=[];
  workbook.replace(/<(?:[\w.-]+:)?sheet\b([^>]*)\/?>/g,(m,attrs)=>{
    const name=/\bname="([^"]*)"/.exec(attrs),id=/\br:id="([^"]+)"/.exec(attrs);
    const target=id&&relationships.get(id[1]),path=target&&resolveTarget(target);
    if(path&&z.has(path))sheets.push({name:name?xdec(name[1]):path.split('/').pop(),path});
    return m});
  if(!sheets.length){
    [...z.keys()].filter(k=>/^xl\/worksheets\/[^/]+\.xml$/.test(k)).sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}))
      .forEach((path)=>sheets.push({name:path.split('/').pop(),path}));
  }
  if(!sheets.length)throw new Error('Không thấy trang tính nào trong tệp Excel.');
  return sheets.map(({name,path})=>{
    const rows=[];
    String(td.decode(z.get(path))).replace(/<(?:[\w.-]+:)?row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:[\w.-]+:)?row>)/g,(m,at,body)=>{
      const cells=[];
      String(body==null?'':body).replace(/<(?:[\w.-]+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:[\w.-]+:)?c>)/g,(mm,cat,cb)=>{
        const ci=colIdx((/\sr="([A-Z]+)\d+"/.exec(cat||'')||['',''])[1]),t=(/\st="([^"]+)"/.exec(cat||'')||['',''])[1];
        let v='';
        if(t==='inlineStr')v=xjoin((/<(?:[\w.-]+:)?is\b[^>]*>([\s\S]*?)<\/(?:[\w.-]+:)?is>/.exec(cb||'')||['',''])[1],true);
        else{const raw=(/<(?:[\w.-]+:)?v\b[^>]*>([\s\S]*?)<\/(?:[\w.-]+:)?v>/.exec(cb||'')||['',''])[1];v=t==='s'?(sst[+raw]==null?'':sst[+raw]):xdec(raw)}
        while(cells.length<ci)cells.push('');
        cells[ci]=v==null?'':String(v);
        return mm});
      rows.push(cells);return m});
    return {name,rows}});
}
/* DOCX fallback chỉ đọc bảng đầu tiên theo format import, không dùng để xem toàn bộ tài liệu. */
function docxRows(z){
  const d=z.get('word/document.xml');if(!d)throw new Error('Tệp Word không đúng định dạng .docx.');
  let x=new TextDecoder().decode(d),rows=[];
  const tb=/<w:tbl(?:\s[^>]*)?>([\s\S]*?)<\/w:tbl>/.exec(x);   /* chỉ lấy bảng đầu tiên */
  if(tb)x=tb[1];
  x.replace(/<w:tr(?:\s[^>]*)?>([\s\S]*?)<\/w:tr>/g,(m,tr)=>{
    const cells=[];
    tr.replace(/<w:tc(?:\s[^>]*)?>([\s\S]*?)<\/w:tc>/g,(mm,tc)=>{cells.push(xjoin(tc));return mm});
    rows.push(cells);return m});
  if(!rows.length)throw new Error('Tệp Word cần chứa một bảng theo đúng các cột mẫu.');
  return rows;
}
/* API đọc bảng: ưu tiên thư viện CDN (XLSX/mammoth), fallback ZIP/XML khi offline. */
async function readWorkbookSheets(f){
  const ext=(f.name.split('.').pop()||'').toLowerCase(),buf=await f.arrayBuffer();
  if(ext==='xlsx'||ext==='xlsm'||ext==='xls'||ext==='csv'){
    if(typeof XLSX!=='undefined'){
      const wb=ext==='csv'?XLSX.read(new TextDecoder('utf-8').decode(buf),{type:'string'}):XLSX.read(buf,{type:'array'});
      return wb.SheetNames.map(name=>({name,rows:XLSX.utils.sheet_to_json(wb.Sheets[name],{header:1,defval:'',raw:false})}));
    }
    if(ext==='csv')return [{name:f.name,rows:csvRows(new TextDecoder('utf-8').decode(buf))}];
    if(ext==='xlsx'||ext==='xlsm')return xlsxSheets(await unzipBuf(buf));
    throw new Error('Không đọc được tệp .xls khi trang chạy không có mạng. Hãy lưu lại thành .xlsx hoặc .csv rồi tải lên.');
  }
  if(ext==='docx'){
    if(typeof mammoth!=='undefined'){
      const r=await mammoth.convertToHtml({arrayBuffer:buf}),t=new DOMParser().parseFromString(r.value,'text/html').querySelector('table');
      if(!t)throw new Error('Tệp Word cần chứa một bảng theo đúng các cột mẫu.');
      const cellText=td=>{const parts=[...td.childNodes].map(n=>String(n.textContent||'').trim()).filter(Boolean);return (parts.length?parts.join(' '):String(td.textContent||'')).replace(/\s+/g,' ').trim()};
      return [{name:f.name,rows:[...t.rows].map(tr=>[...tr.cells].map(cellText))}];
    }
    return [{name:f.name,rows:docxRows(await unzipBuf(buf))}];
  }
  throw new Error('Chỉ nhận tệp .xlsx, .xls, .csv hoặc .docx.');
}
/* Trả trang tính đầu tiên dưới dạng mảng dòng để các form nhập liệu hiện có có thể dùng chung. */
async function readRows(f){
  const sheets=await readWorkbookSheets(f);
  if(!sheets.length)throw new Error('Tệp không có trang tính nào để đọc.');
  return sheets[0].rows;
}

const RESOURCE_CHUNK_LENGTH=1300;
const RESOURCE_CHUNK_OVERLAP=120;
const RESOURCE_MAX_CHUNKS=160;
const RESOURCE_MAX_TEXT=224000;
const RESOURCE_PDF_OCR_MAX_PAGES=20;
const RESOURCE_OFFICE_OCR_MAX_IMAGES=24;
const RESOURCE_MEDIA_MAX_SECONDS=600;
const RESOURCE_MEDIA_SAMPLE_RATE=16000;
const RESOURCE_MEDIA_MAX_FRAMES=10;
const RESOURCE_MEDIA_PROBE_MAX_FRAMES=RESOURCE_MEDIA_MAX_FRAMES+1;
const RESOURCE_MEDIA_MAX_AUDIO_BYTES=RESOURCE_MEDIA_SAMPLE_RATE*2*RESOURCE_MEDIA_MAX_SECONDS;
const RESOURCE_RASTER_EXTENSIONS=['png','jpg','jpeg','webp','bmp','gif'];
const RESOURCE_RASTER_MIMES=['image/png','image/jpeg','image/webp','image/bmp','image/gif'];
const RESOURCE_MEDIA_EXTENSIONS=['mp4','webm','ogv','mov','m4v','mp3','wav','ogg','oga','m4a','aac','flac','opus'];
let resourceTesseractPromise=null;
let resourceFfmpegPromise=null;
let resourceAsrPromise=null;
let resourceMediaQueue=Promise.resolve();
/* Xác định định dạng có thể trích xuất thành chunk cho Buddy trước khi tải hoặc lưu tài liệu. */
function dbResourceIndexSupported(name,mime=''){
  const ext=(String(name||'').split('.').pop()||'').toLowerCase();
  return [  'pptx','docx','xlsx','xlsm','xls','csv','pdf','html','htm',...RESOURCE_RASTER_EXTENSIONS,
    'txt','md','json','xml','js','ts','jsx','tsx','css','scss','py','java','c','cpp','h','hpp','cs',
    'php','rb','go','rs','sql','yml','yaml','sh','toml','log',...RESOURCE_MEDIA_EXTENSIONS].includes(ext)
    ||String(mime||'').startsWith('text/')
    ||RESOURCE_RASTER_MIMES.includes(String(mime||'').toLowerCase())
    ||String(mime||'').startsWith('audio/')
    ||String(mime||'').startsWith('video/');
}
function resourceReadError(code,message){
  const error=new Error(message);
  error.code=code;
  return error;
}
function resourceCleanText(value){
  return String(value||'').replace(/\u0000/g,'').replace(/\r\n?/g,'\n')
    .replace(/[ \t]+\n/g,'\n').replace(/\n{3,}/g,'\n\n').trim();
}
/* Chia văn bản theo cửa sổ 1300 ký tự với chồng lấp 120; bỏ dấu để tạo search_text phụ. */
function resourceChunks(sections){
  const chunks=[];
  let total=0;
  for(const section of sections){
    const text=resourceCleanText(section.text);
    if(!text)continue;
    total+=text.length;
    if(total>RESOURCE_MAX_TEXT)throw resourceReadError('CONTENT_LIMIT','Tài liệu có quá nhiều văn bản để lập chỉ mục an toàn.');
    let start=0;
    while(start<text.length){
      let end=Math.min(start+RESOURCE_CHUNK_LENGTH,text.length);
      if(end<text.length){
        const boundary=text.lastIndexOf(' ',end);
        if(boundary>start+RESOURCE_CHUNK_LENGTH*0.65)end=boundary;
      }
      const content=text.slice(start,end).trim();
      const searchText=resourceCleanText(content).normalize('NFD').replace(/\p{M}/gu,'')
        .toLowerCase().replace(/đ/g,'d').replace(/[^a-z0-9]+/g,' ').trim();
      if(content&&searchText)chunks.push({
        source_locator:String(section.locator||'').slice(0,120),
        content,
        search_text:searchText,
      });
      if(chunks.length>RESOURCE_MAX_CHUNKS)
        throw resourceReadError('CONTENT_LIMIT','Tài liệu có quá nhiều phần; hãy tách nhỏ tệp rồi tải lên.');
      if(end>=text.length)break;
      start=Math.max(start+1,end-RESOURCE_CHUNK_OVERLAP);
    }
  }
  if(!chunks.length)throw resourceReadError('EMPTY_CONTENT','Không tìm thấy văn bản có thể lập chỉ mục trong tệp.');
  return chunks;
}
function resourcePlainText(file){
  return file.text().then(text=>[{locator:'',text}]);
}
/* Spreadsheet biến từng ô thành dòng có cột ngăn cách để giữ cấu trúc trang tính dễ tìm. */
async function resourceSpreadsheetSections(file){
  const sheets=await readWorkbookSheets(file);
  return sheets.map(sheet=>({
    locator:`Trang tính: ${sheet.name}`,
    text:sheet.rows.map(row=>row.map(cell=>String(cell??'').trim()).filter(Boolean).join(' | '))
      .filter(Boolean).join('\n'),
  }));
}
/* DOCX lấy văn bản đoạn và OCR tối đa các hình nhúng theo locator hình trong tài liệu. */
async function resourceDocxSections(file,onProgress){
  const zip=await unzipBuf(await file.arrayBuffer());
  const document=zip.get('word/document.xml');
  if(!document)throw resourceReadError('UNSUPPORTED_FORMAT','Tệp Word không có nội dung .docx hợp lệ.');
  const xml=new TextDecoder().decode(document),paragraphs=[];
  xml.replace(/<(?:[\w.-]+:)?p\b[^>]*>[\s\S]*?<\/(?:[\w.-]+:)?p>/g,paragraph=>{
    const text=xjoin(paragraph,true);
    if(text)paragraphs.push(text);
    return paragraph;
  });
  const sections=[{locator:'Nội dung Word',text:paragraphs.join('\n')}];
  const imagePaths=resourceOfficeImageTargets(
    zip,xml,'word/document.xml','word/_rels/document.xml.rels',
  );
  const imageText=await resourceOcrEmbeddedImages(zip,imagePaths,'Word',onProgress);
  imagePaths.forEach((path,index)=>{
    const text=imageText.get(path);
    if(text)sections.push({locator:`Hình ${index+1} trong tài liệu Word`,text});
  });
  return sections;
}
/* PPTX gom nội dung theo slide; hình ảnh nhúng được OCR và gắn chung với slide nguồn. */
async function resourcePptxSections(file,onProgress){
  const zip=await unzipBuf(await file.arrayBuffer());
  const slides=[...zip.keys()].filter(path=>/^ppt\/slides\/slide\d+\.xml$/.test(path))
    .sort((a,b)=>Number(/slide(\d+)/.exec(a)?.[1])-Number(/slide(\d+)/.exec(b)?.[1]));
  if(!slides.length)throw resourceReadError('UNSUPPORTED_FORMAT','Tệp PowerPoint không có trang chiếu .pptx hợp lệ.');
  const decoder=new TextDecoder();
  const slideData=slides.map(path=>{
    const slideNumber=Number(/slide(\d+)/.exec(path)?.[1]);
    const xml=decoder.decode(zip.get(path));
    return {
      slideNumber,
      text:xjoin(xml,true),
      imagePaths:resourceOfficeImageTargets(
        zip,xml,path,`ppt/slides/_rels/slide${slideNumber}.xml.rels`,
      ),
    };
  });
  const allImagePaths=[...new Set(slideData.flatMap(slide=>slide.imagePaths))];
  const imageText=await resourceOcrEmbeddedImages(zip,allImagePaths,'PowerPoint',onProgress);
  return slideData.map(slide=>({
    locator:`Slide ${slide.slideNumber}`,
    text:[slide.text,...slide.imagePaths.map(path=>imageText.get(path)||'')].filter(Boolean).join('\n'),
  }));
}
function resourceXmlAttribute(attributes,name){
  const escaped=name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const match=new RegExp(`(?:^|\\s)${escaped}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(attributes);
  return match?xdec(match[1]??match[2]??''):'';
}
function resourceResolveOfficeTarget(sourcePath,target){
  const parts=target.startsWith('/')?[]:sourcePath.split('/').slice(0,-1);
  for(const part of target.replace(/\\/g,'/').replace(/^\/+/,'').split('/')){
    if(!part||part==='.')continue;
    if(part==='..')parts.pop();
    else parts.push(part);
  }
  return parts.join('/');
}
function resourceOfficeImageTargets(zip,xml,sourcePath,relationshipsPath){
  const relationships=zip.get(relationshipsPath);
  if(!relationships)return [];
  const targets=new Map();
  new TextDecoder().decode(relationships).replace(/<(?:[\w.-]+:)?Relationship\b([^>]*)\/?>/g,(match,attributes)=>{
    const id=resourceXmlAttribute(attributes,'Id');
    const target=resourceXmlAttribute(attributes,'Target');
    if(id&&target)targets.set(id,resourceResolveOfficeTarget(sourcePath,target));
    return match;
  });
  const paths=[];
  xml.replace(/<(?:[\w.-]+:)?(?:blip|imagedata)\b([^>]*)\/?>/g,(match,attributes)=>{
    const id=resourceXmlAttribute(attributes,'r:embed')||resourceXmlAttribute(attributes,'r:id');
    const path=id&&targets.get(id);
    if(path&&zip.has(path)&&!paths.includes(path))paths.push(path);
    return match;
  });
  return paths;
}
function resourceReport(onProgress,message,progress=null){
  if(typeof onProgress==='function')onProgress(message,progress);
}
async function resourceLoadTesseract(){
  if(globalThis.Tesseract)return globalThis.Tesseract;
  if(!resourceTesseractPromise){
    resourceTesseractPromise=new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      script.src='https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
      script.onload=resolve;
      script.onerror=()=>reject(resourceReadError('EXTRACTION_FAILED','Không tải được bộ OCR cục bộ.'));
      document.head.appendChild(script);
    }).catch(error=>{
      resourceTesseractPromise=null;
      throw error;
    });
  }
  await resourceTesseractPromise;
  if(!globalThis.Tesseract)throw resourceReadError('EXTRACTION_FAILED','Bộ OCR chưa sẵn sàng.');
  return globalThis.Tesseract;
}
async function resourceCreateOcrWorker(onProgress,progress=0.05){
  resourceReport(onProgress,'Đang khởi tạo OCR tiếng Việt trong trình duyệt…',progress);
  const tesseract=await resourceLoadTesseract();
  return tesseract.createWorker('vie+eng');
}
async function resourceImageCanvas(image){
  const bitmap=await createImageBitmap(image,{resizeWidth:2600,resizeQuality:'medium'});
  try{
    const scale=Math.min(1,2600/Math.max(bitmap.width,bitmap.height));
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(bitmap.width*scale));
    canvas.height=Math.max(1,Math.round(bitmap.height*scale));
    const context=canvas.getContext('2d',{willReadFrequently:false});
    if(!context)throw resourceReadError('EXTRACTION_FAILED','Không tạo được vùng xử lý OCR cho ảnh.');
    context.drawImage(bitmap,0,0,canvas.width,canvas.height);
    return canvas;
  }finally{
    bitmap.close();
  }
}
async function resourceOcrImage(image,worker){
  const canvas=await resourceImageCanvas(image);
  try{
    const result=await worker.recognize(canvas);
    return resourceCleanText(result.data.text||'');
  }finally{
    canvas.width=0;
    canvas.height=0;
  }
}
async function resourceOcrEmbeddedImages(zip,imagePaths,kind,onProgress){
  const paths=[...new Set(imagePaths)].filter(path=>
    RESOURCE_RASTER_EXTENSIONS.includes((path.split('.').pop()||'').toLowerCase()));
  if(paths.length>RESOURCE_OFFICE_OCR_MAX_IMAGES)
    throw resourceReadError('CONTENT_LIMIT',`Tài liệu có quá ${RESOURCE_OFFICE_OCR_MAX_IMAGES} hình ảnh cần OCR; hãy tách nhỏ tệp.`);
  if(!paths.length)return new Map();
  const textByPath=new Map(),worker=await resourceCreateOcrWorker(onProgress,0.08);
  try{
    for(let i=0;i<paths.length;i++){
      const path=paths[i],ext=(path.split('.').pop()||'').toLowerCase();
      const mime=ext==='jpg'?'image/jpeg':`image/${ext}`;
      const image=new Blob([zip.get(path)],{type:mime});
      resourceReport(onProgress,`Đang OCR hình ${i+1}/${paths.length} trong ${kind}…`,0.12+0.76*i/paths.length);
      textByPath.set(path,await resourceOcrImage(image,worker));
      resourceReport(onProgress,`Đã OCR hình ${i+1}/${paths.length} trong ${kind}…`,0.12+0.76*(i+1)/paths.length);
    }
  }finally{
    await worker.terminate();
  }
  return textByPath;
}
async function resourceHtmlSections(file){
  const html=await file.text();
  const doc=new DOMParser().parseFromString(html,'text/html');
  doc.querySelectorAll('script,style,noscript,svg,iframe,canvas,nav,footer,header').forEach(node=>node.remove());
  const title=resourceCleanText(doc.querySelector('title')?.textContent||'');
  const body=resourceCleanText(doc.body?.innerText||doc.body?.textContent||'');
  return [{locator:'Trang HTML',text:[title,body].filter(Boolean).join('\n')}];
}
/* PDF trích text từng trang; trang scan ít chữ sẽ được OCR với giới hạn số trang. */
async function resourcePdfSections(file,onProgress){
  if(!globalThis.pdfjsLib){
    await new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      script.src='https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
      script.onload=resolve;
      script.onerror=()=>reject(resourceReadError('EXTRACTION_FAILED','Không tải được bộ đọc PDF.'));
      document.head.appendChild(script);
    });
  }
  if(!globalThis.pdfjsLib)throw resourceReadError('EXTRACTION_FAILED','Bộ đọc PDF chưa sẵn sàng.');
  pdfjsLib.GlobalWorkerOptions.workerSrc='https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  const pdf=await pdfjsLib.getDocument({data:await file.arrayBuffer()}).promise;
  if(pdf.numPages>100){
    await pdf.destroy();
    throw resourceReadError('CONTENT_LIMIT','PDF vượt quá giới hạn 100 trang để lập chỉ mục.');
  }
  const sections=[],scannedPages=[];
  let worker=null;
  try{
    for(let pageNumber=1;pageNumber<=pdf.numPages;pageNumber++){
      const page=await pdf.getPage(pageNumber);
      const content=await page.getTextContent();
      const text=resourceCleanText(content.items.map(item=>typeof item.str==='string'?item.str:'').filter(Boolean).join(' '));
      const section={locator:`Trang ${pageNumber}`,text};
      sections.push(section);
      if(text.replace(/\s/g,'').length<12)scannedPages.push({page,pageNumber,section});
      resourceReport(onProgress,`Đang đọc trang ${pageNumber}/${pdf.numPages} của PDF…`,
        0.05+0.5*pageNumber/pdf.numPages);
    }
    if(scannedPages.length>RESOURCE_PDF_OCR_MAX_PAGES)
      throw resourceReadError('CONTENT_LIMIT',`PDF có quá ${RESOURCE_PDF_OCR_MAX_PAGES} trang cần OCR; hãy chia nhỏ tệp.`);
    if(scannedPages.length){
      worker=await resourceCreateOcrWorker(onProgress,0.58);
      for(let i=0;i<scannedPages.length;i++){
        const {page,pageNumber,section}=scannedPages[i];
        resourceReport(onProgress,`Đang OCR trang ${pageNumber}/${pdf.numPages} của PDF…`,
          0.58+0.34*i/scannedPages.length);
        const viewport=page.getViewport({scale:1});
        const scale=Math.min(2,2200/Math.max(viewport.width,viewport.height));
        const scaledViewport=page.getViewport({scale});
        const canvas=document.createElement('canvas');
        canvas.width=Math.max(1,Math.ceil(scaledViewport.width));
        canvas.height=Math.max(1,Math.ceil(scaledViewport.height));
        const context=canvas.getContext('2d',{willReadFrequently:false});
        if(!context)throw resourceReadError('EXTRACTION_FAILED','Không tạo được vùng xử lý OCR cho PDF.');
        await page.render({canvasContext:context,viewport:scaledViewport}).promise;
        const result=await worker.recognize(canvas);
        const ocrText=resourceCleanText(result.data.text||'');
        if(ocrText)section.text=[section.text,ocrText].filter(Boolean).join('\n');
        resourceReport(onProgress,`Đã OCR trang ${pageNumber}/${pdf.numPages} của PDF…`,
          0.58+0.34*(i+1)/scannedPages.length);
        canvas.width=0;
        canvas.height=0;
      }
    }
    return sections;
  }finally{
    if(worker)await worker.terminate();
    await pdf.destroy();
  }
}
async function resourceImageSections(file,onProgress){
  if(file.size>12*1048576)throw resourceReadError('CONTENT_LIMIT','Ảnh vượt quá giới hạn 12 MB cho OCR nội bộ.');
  const worker=await resourceCreateOcrWorker(onProgress,0.08);
  try{
    resourceReport(onProgress,'Đang nhận dạng chữ trong ảnh…',0.15);
    const text=await resourceOcrImage(file,worker);
    resourceReport(onProgress,'Đã nhận dạng xong chữ trong ảnh…',0.88);
    return [{locator:'Văn bản trong ảnh',text}];
  }finally{
    await worker.terminate();
  }
}
function resourceParseMediaDuration(value){
  const match=String(value||'').match(/Duration:\s*(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/);
  return match?Number(match[1])*3600+Number(match[2])*60+Number(match[3]):null;
}
function resourceEnforceMediaDuration(duration){
  if(Number.isFinite(duration)&&duration>RESOURCE_MEDIA_MAX_SECONDS)
    throw resourceReadError('CONTENT_LIMIT','Video hoặc âm thanh vượt quá giới hạn 10 phút để lập chỉ mục.');
}
function resourceEnforceVideoFrameLimit(frameCount,duration){
  if(duration==null&&frameCount>RESOURCE_MEDIA_MAX_FRAMES)
    throw resourceReadError('CONTENT_LIMIT','Video vượt quá giới hạn 10 phút để lập chỉ mục.');
}
/* Định dạng timestamp mm:ss hoặc hh:mm:ss để gắn thời điểm vào lời thoại. */
function resourceFormatTimestamp(seconds){
  if(!Number.isFinite(seconds))return '';
  const total=Math.max(0,Math.floor(seconds));
  const hours=Math.floor(total/3600),minutes=Math.floor((total%3600)/60),remainder=total%60;
  return hours
    ? `${String(hours).padStart(2,'0')}:${String(minutes).padStart(2,'0')}:${String(remainder).padStart(2,'0')}`
    : `${String(minutes).padStart(2,'0')}:${String(remainder).padStart(2,'0')}`;
}
function resourceTranscriptText(output){
  const chunks=Array.isArray(output?.chunks)?output.chunks:[];
  const lines=chunks.map(chunk=>{
    const text=resourceCleanText(chunk?.text||'');
    if(!text)return '';
    const timestamps=Array.isArray(chunk.timestamp)?chunk.timestamp:[];
    const start=typeof timestamps[0]==='number'?resourceFormatTimestamp(timestamps[0]):'';
    const end=typeof timestamps[1]==='number'?resourceFormatTimestamp(timestamps[1]):'';
    return start?`[${start}${end?` - ${end}`:''}] ${text}`:text;
  }).filter(Boolean);
  return lines.join('\n')||resourceCleanText(output?.text||'');
}
async function resourceFetchBlobUrl(url,mime){
  const response=await fetch(url);
  if(!response.ok)throw resourceReadError('EXTRACTION_FAILED',`Không tải được thành phần xử lý cục bộ (HTTP ${response.status}).`);
  return URL.createObjectURL(new Blob([await response.arrayBuffer()],{type:mime}));
}
function resourceFfmpegWorkerSource(source,packageBase){
  const rewritten=source
    .replaceAll('"./const.js"',JSON.stringify(`${packageBase}/dist/esm/const.js`))
    .replaceAll('"./errors.js"',JSON.stringify(`${packageBase}/dist/esm/errors.js`));
  if(rewritten.includes('"./const.js"')||rewritten.includes('"./errors.js"'))
    throw resourceReadError('EXTRACTION_FAILED','Không thể khởi tạo worker giải mã media cục bộ.');
  return rewritten;
}
/* Tải cache trong phiên FFmpeg và WASM một lần; worker được ghi lại thành blob URL để chạy worker. */
async function resourceLoadFfmpeg(onProgress){
  if(!resourceFfmpegPromise){
    resourceFfmpegPromise=(async()=>{
      const packageBase='https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.12.10';
      const coreBase='https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/esm';
      const urls=[];
      let ffmpeg=null;
      try{
        resourceReport(onProgress,'Đang tải bộ giải mã media cục bộ (khoảng 31 MB, chỉ lần đầu)…',0.04);
        const {FFmpeg}=await import(`${packageBase}/dist/esm/index.js`);
        const workerResponse=await fetch(`${packageBase}/dist/esm/worker.js`);
        if(!workerResponse.ok)throw resourceReadError('EXTRACTION_FAILED','Không tải được worker giải mã media cục bộ.');
        const workerSource=resourceFfmpegWorkerSource(await workerResponse.text(),packageBase);
        const classWorkerURL=URL.createObjectURL(new Blob([workerSource],{type:'text/javascript'}));
        urls.push(classWorkerURL);
        const coreURL=await resourceFetchBlobUrl(`${coreBase}/ffmpeg-core.js`,'text/javascript');
        urls.push(coreURL);
        const wasmURL=await resourceFetchBlobUrl(`${coreBase}/ffmpeg-core.wasm`,'application/wasm');
        urls.push(wasmURL);
        ffmpeg=new FFmpeg();
        await ffmpeg.load({classWorkerURL,coreURL,wasmURL});
        return ffmpeg;
      }catch(error){
        if(ffmpeg)ffmpeg.terminate();
        if(error?.code==='EXTRACTION_FAILED')throw error;
        const wrapped=resourceReadError('EXTRACTION_FAILED','Không tải hoặc khởi tạo được bộ giải mã media cục bộ. Hãy kiểm tra kết nối rồi thử lại.');
        wrapped.cause=error;
        throw wrapped;
      }finally{
        urls.forEach(url=>URL.revokeObjectURL(url));
      }
    })().catch(error=>{
      resourceFfmpegPromise=null;
      throw error;
    });
  }
  return resourceFfmpegPromise;
}
/* Tải mô hình Whisper Vietnamese quantized một lần và tái sử dụng pipeline ASR cho mọi media. */
async function resourceLoadAsr(onProgress,progressStart=0.4,progressEnd=0.65){
  if(!resourceAsrPromise){
    resourceAsrPromise=(async()=>{
      try{
        resourceReport(onProgress,'Đang tải mô hình nhận dạng tiếng Việt cục bộ (chỉ lần đầu)…',progressStart);
        const {pipeline,env}=await import('https://cdn.jsdelivr.net/npm/@xenova/transformers@2.17.2');
        env.allowLocalModels=false;
        env.allowRemoteModels=true;
        env.useBrowserCache=true;
        env.useFS=false;
        env.backends.onnx.wasm.numThreads=1;
        return await pipeline('automatic-speech-recognition','Xenova/whisper-tiny',{
          quantized:true,
          progress_callback:progress=>{
            if(progress?.status==='progress'&&Number.isFinite(progress.progress)){
              const file=String(progress.file||'').split('/').pop();
              const detail=file?` (${file}, ${Math.round(progress.progress)}%)`:` (${Math.round(progress.progress)}%)`;
              const modelProgress=Math.max(0,Math.min(100,progress.progress));
              resourceReport(onProgress,`Đang tải mô hình nhận dạng tiếng Việt cục bộ${detail}…`,
                progressStart+(progressEnd-progressStart)*modelProgress/100);
            }
          },
        });
      }catch(error){
        const wrapped=resourceReadError('EXTRACTION_FAILED','Không tải hoặc khởi tạo được mô hình nhận dạng tiếng nói cục bộ. Hãy kiểm tra kết nối rồi thử lại.');
        wrapped.cause=error;
        throw wrapped;
      }
    })().catch(error=>{
      resourceAsrPromise=null;
      throw error;
    });
  }
  return resourceAsrPromise;
}
async function resourceMediaProbe(ffmpeg,inputPath){
  const logs=[],listener=entry=>logs.push(entry.message);
  ffmpeg.on('log',listener);
  try{
    await ffmpeg.exec(['-i',inputPath]);
  }finally{
    ffmpeg.off('log',listener);
  }
  const text=logs.join('\n');
  return {
    duration:resourceParseMediaDuration(text),
    hasAudio:logs.some(line=>/Stream #\d+:\d+.*\bAudio:/.test(line)),
    hasVideo:logs.some(line=>/Stream #\d+:\d+.*\bVideo:/.test(line)),
  };
}
async function resourceTranscribeAudio(ffmpeg,inputPath,probe,onProgress){
  if(!probe.hasAudio)return [];
  resourceReport(onProgress,'Đang tách âm thanh trong trình duyệt…',0.32);
  const audioPath='resource-audio.pcm';
  const code=await ffmpeg.exec([
    '-i',inputPath,'-t',String(RESOURCE_MEDIA_MAX_SECONDS+1),'-vn','-map','0:a:0',
    '-ac','1','-ar',String(RESOURCE_MEDIA_SAMPLE_RATE),'-f','s16le',audioPath,
  ]);
  if(code!==0)throw resourceReadError('EXTRACTION_FAILED','Không thể trích xuất âm thanh cục bộ từ tệp media.');
  const pcm=await ffmpeg.readFile(audioPath);
  if(!pcm.byteLength)throw resourceReadError('EMPTY_CONTENT','Tệp không chứa âm thanh có thể nhận dạng.');
  if(probe.duration==null&&pcm.byteLength>RESOURCE_MEDIA_MAX_AUDIO_BYTES)
    throw resourceReadError('CONTENT_LIMIT','Video hoặc âm thanh vượt quá giới hạn 10 phút để lập chỉ mục.');
  if(pcm.byteLength%2)throw resourceReadError('EXTRACTION_FAILED','Dữ liệu âm thanh trích xuất không hợp lệ.');
  const samples=new Int16Array(pcm.buffer,pcm.byteOffset,pcm.byteLength/2);
  const audio=Float32Array.from(samples,sample=>sample/32768);
  resourceReport(onProgress,'Đang nhận dạng tiếng nói bằng mô hình chạy cục bộ…',0.4);
  const transcriber=await resourceLoadAsr(onProgress,0.42,0.65);
  resourceReport(onProgress,'Đang xử lý lời thoại bằng mô hình cục bộ…',0.68);
  const result=await transcriber(audio,{
    language:'vietnamese',
    task:'transcribe',
    chunk_length_s:30,
    stride_length_s:5,
    return_timestamps:true,
  });
  resourceReport(onProgress,'Đã nhận dạng xong lời thoại…',0.82);
  const text=resourceTranscriptText(result);
  return text?[{locator:'Lời thoại',text}]:[];
}
async function resourceVideoFrameSections(ffmpeg,inputPath,probe,onProgress){
  resourceReport(onProgress,'Đang trích khung hình định kỳ để OCR cục bộ…',0.84);
  await ffmpeg.createDir('resource-frames');
  const code=await ffmpeg.exec([
    '-i',inputPath,'-t',String(RESOURCE_MEDIA_MAX_SECONDS+1),'-an','-vf','fps=1/60,scale=1600:-2',
    '-frames:v',String(probe.duration==null?RESOURCE_MEDIA_PROBE_MAX_FRAMES:RESOURCE_MEDIA_MAX_FRAMES),
    'resource-frames/frame-%02d.png',
  ]);
  if(code!==0)throw resourceReadError('EXTRACTION_FAILED','Không thể trích khung hình video để OCR cục bộ.');
  const entries=await ffmpeg.listDir('resource-frames');
  const frames=entries.filter(item=>!item.isDir&&/^frame-\d+\.png$/.test(item.name))
    .sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true}));
  resourceEnforceVideoFrameLimit(frames.length,probe.duration);
  if(!frames.length)return [];
  resourceReport(onProgress,`Đã trích ${frames.length} khung hình video…`,0.88);
  const worker=await resourceCreateOcrWorker(onProgress,0.89),sections=[];
  try{
    for(let i=0;i<frames.length;i++){
      const frame=frames[i],match=/frame-(\d+)\.png/.exec(frame.name);
      const ordinal=match?Number(match[1])-1:i;
      const bytes=await ffmpeg.readFile(`resource-frames/${frame.name}`);
      const image=new Blob([bytes],{type:'image/png'});
      resourceReport(onProgress,`Đang OCR khung hình ${i+1}/${frames.length} của video…`,0.89+0.09*i/frames.length);
      const text=await resourceOcrImage(image,worker);
      resourceReport(onProgress,`Đã OCR khung hình ${i+1}/${frames.length} của video…`,0.89+0.09*(i+1)/frames.length);
      if(text)sections.push({
        locator:`Khung hình video khoảng ${resourceFormatTimestamp(ordinal*60)}`,
        text,
      });
    }
  }finally{
    await worker.terminate();
  }
  return sections;
}
async function resourceBrowserMediaDuration(file){
  const media=document.createElement('video'),url=URL.createObjectURL(file);
  try{
    const duration=await new Promise(resolve=>{
      let settled=false,timer;
      const finish=value=>{
        if(settled)return;
        settled=true;
        clearTimeout(timer);
        media.onloadedmetadata=null;
        media.onerror=null;
        resolve(value);
      };
      timer=setTimeout(()=>finish(null),5000);
      media.preload='metadata';
      media.onloadedmetadata=()=>finish(media.duration);
      media.onerror=()=>finish(null);
      media.src=url;
      media.load();
    });
    return Number.isFinite(duration)?duration:null;
  }finally{
    media.pause();
    media.removeAttribute('src');
    media.load();
    URL.revokeObjectURL(url);
  }
}
async function resourceMediaSectionsNow(file,isVideo,onProgress){
  if(file.size>50*1048576)throw resourceReadError('CONTENT_LIMIT','Tệp vượt quá giới hạn 50 MB.');
  const ffmpeg=await resourceLoadFfmpeg(onProgress);
  const extension=(String(file.name||'').split('.').pop()||'').toLowerCase();
  const inputPath=`resource-input.${RESOURCE_MEDIA_EXTENSIONS.includes(extension)?extension:'media'}`;
  try{
    resourceReport(onProgress,'Đang chuẩn bị tệp media trong trình duyệt…',0.12);
    await ffmpeg.writeFile(inputPath,new Uint8Array(await file.arrayBuffer()));
    resourceReport(onProgress,'Đang phân tích luồng âm thanh và hình ảnh…',0.22);
    const probe=await resourceMediaProbe(ffmpeg,inputPath);
    resourceEnforceMediaDuration(probe.duration);
    if(!probe.hasAudio&&!probe.hasVideo)
      throw resourceReadError('EXTRACTION_FAILED','Không nhận dạng được luồng âm thanh hoặc video trong tệp.');
    if(probe.duration==null&&isVideo&&probe.hasVideo){
      const duration=await resourceBrowserMediaDuration(file);
      resourceEnforceMediaDuration(duration);
      if(duration!=null)probe.duration=duration;
    }
    resourceReport(onProgress,'Đã phân tích xong tệp media…',0.3);
    const sections=[];
    sections.push(...await resourceTranscribeAudio(ffmpeg,inputPath,probe,onProgress));
    if(isVideo&&probe.hasVideo)
      sections.push(...await resourceVideoFrameSections(ffmpeg,inputPath,probe,onProgress));
    if(!sections.length)throw resourceReadError('EMPTY_CONTENT','Không tìm thấy lời thoại hoặc chữ trong video.');
    return sections;
  }finally{
    ffmpeg.terminate();
    resourceFfmpegPromise=null;
  }
}
/* resourceMediaQueue tuần tự hóa video/âm thanh để một tệp không phải chờ nhiều tác vụ FFmpeg nặng cùng lúc. */
async function resourceMediaSections(file,isVideo,onProgress){
  const previous=resourceMediaQueue;
  let release;
  resourceMediaQueue=new Promise(resolve=>{release=resolve});
  await previous;
  try{
    return await resourceMediaSectionsNow(file,isVideo,onProgress);
  }finally{
    release();
  }
}
/* Dispatch theo phần mở rộng/MIME rồi chuẩn hóa kết quả thành danh sách section {locator,text}. */
async function resourceExtractSections(file,onProgress){
  const name=String(file?.name||'');
  const ext=(name.split('.').pop()||'').toLowerCase();
  let sections;
  const mime=String(file.type||'').toLowerCase();
  if(RESOURCE_MEDIA_EXTENSIONS.includes(ext)||mime.startsWith('audio/')||mime.startsWith('video/'))
    sections=await resourceMediaSections(file,mime.startsWith('video/')||['mp4','webm','ogv','mov','m4v'].includes(ext),onProgress);
  else if(['pptx'].includes(ext))sections=await resourcePptxSections(file,onProgress);
  else if(['docx'].includes(ext))sections=await resourceDocxSections(file,onProgress);
  else if(['xlsx','xlsm','xls','csv'].includes(ext))sections=await resourceSpreadsheetSections(file);
  else if(ext==='pdf'||mime==='application/pdf')sections=await resourcePdfSections(file,onProgress);
  else if(['html','htm'].includes(ext)||file.type==='text/html')sections=await resourceHtmlSections(file);
  else if(RESOURCE_RASTER_EXTENSIONS.includes(ext)||RESOURCE_RASTER_MIMES.includes(mime))
    sections=await resourceImageSections(file,onProgress);
  else if(['txt','md','json','xml','csv','js','ts','jsx','tsx','css','scss','py','java','c','cpp','h','hpp','cs','php','rb','go','rs','sql','yml','yaml','sh','toml','log'].includes(ext)
    ||String(file.type||'').startsWith('text/'))sections=await resourcePlainText(file);
  else throw resourceReadError('UNSUPPORTED_FORMAT','Định dạng này chưa được hỗ trợ để lập chỉ mục.');
  resourceReport(onProgress,'Đã trích xuất xong; đang chuẩn bị lưu nội dung…',0.92);
  return sections;
}
/* Pipeline lập chỉ mục: trích section → chunk → SHA-256 để máy chủ bỏ qua chunk trùng hoặc thay đổi. */
async function dbExtractResourceContent(file,onProgress){
  const sections=await resourceExtractSections(file,onProgress);
  const chunks=resourceChunks(sections);
  const digest=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());
  const contentHash=[...new Uint8Array(digest)].map(byte=>byte.toString(16).padStart(2,'0')).join('');
  return {chunks,contentHash};
}
/* Xem trước theo định dạng: spreadsheet đọc ô, DOCX chuyển HTML, còn lại trích text/slide. */
async function dbReadResourcePreview(file,onProgress){
  if(file.size>50*1048576)throw resourceReadError('CONTENT_LIMIT','Tệp vượt quá giới hạn 50 MB.');
  const ext=(String(file.name||'').split('.').pop()||'').toLowerCase();
  if(['xlsx','xlsm','xls','csv'].includes(ext))
    return {kind:'spreadsheet',sheets:await readWorkbookSheets(file)};
  if(ext==='docx'&&typeof mammoth!=='undefined'){
    const result=await mammoth.convertToHtml({arrayBuffer:await file.arrayBuffer()});
    return {kind:'document-html',html:result.value};
  }
  const sections=await resourceExtractSections(file,onProgress);
  resourceChunks(sections);
  return {kind:ext==='pptx'?'slides':'text',sections};
}
function dbResourceIndexErrorCode(error){
  const code=error?.code||error?.raw?.code;
  return ['UNSUPPORTED_FORMAT','EMPTY_CONTENT','CONTENT_LIMIT','EXTRACTION_FAILED',
    'EMBEDDING_FAILED','EMBEDDING_UNAVAILABLE'].includes(code) ? code : 'EXTRACTION_FAILED';
}
/* Tải tệp nếu cần, trích/chunk/hash rồi gửi RPC lập chỉ mục; mỗi tài nguyên dùng chính file_name/mime hiện tại. */
async function dbIndexResourceContent(resource,file=null,onProgress=null){
  if(!file){
    if(typeof onProgress==='function')onProgress('Đang tải tệp gốc từ Supabase…',3);
    const blob=await dbCall(EducMindDB.downloadResourceFile(resource.storage_path));
    file=new File([blob],resource.file_name,{type:resource.mime_type||blob.type||'application/octet-stream'});
  }
  if(file.size>50*1048576)throw resourceReadError('CONTENT_LIMIT','Tệp vượt quá giới hạn 50 MB.');
  if(typeof onProgress==='function')onProgress('Đang đọc và trích xuất nội dung…',12);
  let latestPercent=12;
  const report=(message,progress)=>{
    if(typeof onProgress!=='function')return;
    if(Number.isFinite(progress))latestPercent=Math.max(latestPercent,Math.min(84,Math.round(12+progress*72)));
    onProgress(message,latestPercent);
  };
  const {chunks,contentHash}=await dbExtractResourceContent(file,report);
  if(typeof onProgress==='function')onProgress('Đang tạo embedding cho nội dung tài liệu…',86);
  let count;
  try{
    count=await dbCall(EducMindDB.indexBuddyResourceChunks(resource.id,contentHash,chunks));
  }catch(error){
    const code=error?.raw?.code||error?.code;
    if(['EMBEDDING_FAILED','EMBEDDING_UNAVAILABLE'].includes(code))
      throw resourceReadError(code,error.message||'Không tạo được embedding cho tài liệu.');
    throw error;
  }
  if(count!==chunks.length)throw resourceReadError('EXTRACTION_FAILED','Máy chủ chưa xác nhận đã lưu đủ nội dung trích xuất.');
  if(typeof onProgress==='function')onProgress('Đã lưu xong nội dung Buddy…',100);
  return count;
}
