const fs=require('node:fs'),path=require('node:path');
const read=p=>fs.readFileSync(path.resolve(__dirname,"src",p),'utf8').trim();
const body=read('frame.html');
const css=['base','pages','dialog','small','revision','sky','marks','controls','preferences'].map(n=>read(n+'.css')).join('\n');
const code=['preferences','data','main','ring','marks','sky','modal','search','category','actions'].map(n=>read(n+'.js')).join('\n');
const all=['Piano','Music','Guitar','TvMinimalPlay','Tv','BookOpen','NotebookPen','PenLine','Feather','Gamepad2','Footprints','Sprout','Leaf','Palette','Camera','Headphones','Laptop','Coffee','Dumbbell','Bike','Languages','Star','GraduationCap','CodeXml','Shapes','Moon','Sun','Settings','Settings2','SlidersHorizontal','LayoutGrid','Layers','Layers3','CircleDot','ChartNoAxesCombined','ChartPie','ChartColumn','Target','CalendarDays','Calendar','CalendarRange','ArrowLeft','ArrowRight','ArrowUpRight','ChevronLeft','ChevronsLeft','ChevronRight','ChevronDown','ChevronUp','ChevronsUpDown','Plus','X','Check','CheckCheck','CheckCircle2','Pencil','BookMarked','Bookmark','Notebook','NotebookText','List','ListFilter','ListTree','ListPlus','History','Ellipsis','EllipsisVertical','Minus','Clock','Clock3','Timer','CircleHelp','Trash2','CirclePlus','CircleCheck','Hourglass','Flag','RotateCcw','RefreshCw','Repeat2','ArrowDownToLine','Upload','Download','FileText','FileJson','MousePointerClick','Info','ArrowUpDown','Search','FolderOpen','Folder','FolderPlus','Funnel','Filter','Undo2','MoveRight','Pin','PinOff','PinOff','ChartSpline','HardDrive','Database','Save','CirclePause','CirclePlay','ChevronLast','PanelTop','CalendarPlus','Goal','Sparkles','Boxes','TreePine','Trees','AlignLeft','FilePenLine','Book','Gauge','NotepadText','Radar','CircleGauge','ChartColumnIncreasing','CloudOff','LibraryBig','Expand','MapPin','Component','Radio','MonitorSmartphone','LoaderCircle','CircleAlert','AlarmClock','Dot','RotateCw','Dot','ArrowDown','ArrowUp','CheckCircle','Hamburger','ListMusic','CircleDashed','SquareActivity','Activity','BetweenHorizontalEnd','Waypoints','History','ChartNetwork','Fullscreen','ScrollText','CalendarCheck','SwatchBook','Bolt','Frame','Undo','ShieldCheck','BookText','CircleEllipsis','BookOpenCheck','Columns3','CalendarClock','AudioLines','Mountain','FileClock','CheckSquare','ClipboardList'];
let iconData={};
all.push('Smartphone','Monitor','Bookmark');
const lucide=require('lucide');
for(let key of all){
const name=key.replace(/[A-Z0-9]/g,k=>'-'+k.toLowerCase()).slice(1);
if(lucide[key])iconData[name]=lucide[key];
}
const license=fs.readFileSync(path.resolve(require.resolve('lucide'),'../../../LICENSE'),'utf8');
const iconFn=`/* ${license} */
window.lucide={createIcons:()=>{const icons=${JSON.stringify(iconData)},ns="http://www.w3.org/2000/svg";for(const el of document.querySelectorAll("i[data-lucide]")){
const name=el.getAttribute('data-lucide'),k=icons[name];if(!k){console.warn('Icon unavailable',name);continue}
const s=document.createElementNS(ns,'svg');for(const [att,val] of Object.entries({viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'1.8','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true','class':'nl-ico'}))s.setAttribute(att,val);
for(const [tag,a] of k){const p=document.createElementNS(ns,tag);for(const t in a)p.setAttribute(t,a[t]);s.append(p)}el.replaceWith(s)
}}};`;
const style='<style>\n'+css+'\n</style>';
const app='<script>\n(()=>{\n"use strict";\n'+code+'\n})();\n</script>';
const full='<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><title>年轮 · 时间手记</title><meta name="theme-color" content="#184f40"><style>html,body{padding:0;margin:0;min-height:100%;background:#f7f8f4;color-scheme:light dark}@media(prefers-color-scheme:dark){html,body{background:#111d19}}</style>\n'+style+'</head><body>\n'+body+'\n<script>\n'+iconFn+'\n</script>\n'+app+'\n</body></html>';
const target=path.join(__dirname,'index.html');
if(process.argv.includes('--check')){
 const saved=fs.readFileSync(target,'utf8').replaceAll('\r\n','\n').trim();
 if(saved!==full.replaceAll('\r\n','\n').trim())throw Error('Source differs from the v0.6 snapshot');
 console.log('v0.6 snapshot verified.');
}else{
 fs.writeFileSync(path.join(__dirname,'preview.html'),full);
 console.log('Built preview.html, original snapshot unchanged.');
}
