'use strict';
const $=id=>document.getElementById(id), KEY='sustainarc-biolab-v1';
const FORUM='https://forum.jarlhalla.com', FORUM_CAT='forskning-og-teknologi/biolab';
const validId=s=>/^(?:[OPQ][0-9][A-Z0-9]{3}[0-9]|[A-NR-Z][0-9](?:[A-Z][A-Z0-9]{2}[0-9]){1,2})$/.test(s);
const node=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined&&text!==null)n.textContent=text;if(cls)n.className=cls;return n};
const link=(text,url)=>{const a=node('a',text);a.href=url;a.target='_blank';a.rel='noopener noreferrer';return a};
const strip=s=>String(s||'').replace(/<[^>]+>/g,'').replace(/\s+/g,' ').trim();
const official=id=>'https://alphafold.ebi.ac.uk/entry/'+encodeURIComponent(id);
const uniprotURL=id=>'https://www.uniprot.org/uniprotkb/'+encodeURIComponent(id)+'/entry';
const safeURL=(url,hosts)=>{try{const u=new URL(url);return u.protocol==='https:'&&hosts.includes(u.hostname)?u.href:null}catch{return null}};
const AF_HOSTS=['alphafold.ebi.ac.uk'];
async function getJSON(url,ms=15000){const c=new AbortController(),t=setTimeout(()=>c.abort(),ms);try{const r=await fetch(url,{signal:c.signal});if(!r.ok)throw Error('HTTP '+r.status);return await r.json()}finally{clearTimeout(t)}}

/* ---------- Verified examples (checked against UniProt 2026-12-09) ---------- */
const EXAMPLES=[
 {id:'Q12718',label:'Lakkase-2',org:'Trametes versicolor',track:'Biomasse',why:'Oksiderer lignin. Studeres for biobaserte lim og fiberplater.',search:'laccase Trametes'},
 {id:'A0A0K8P6T7',label:'PETase',org:'Piscinibacter (Ideonella) sakaiensis',track:'Sirkularitet',why:'Bryter ned PET-plast. Kjent eksempel på enzymatisk resirkulering.',search:'PET hydrolase Ideonella'},
 {id:'P41020',label:'Urease α',org:'Sporosarcina pasteurii',track:'Mineralisering',why:'Driver mikrobiell kalkutfelling (MICP), grunnlaget for biosement.',search:'urease Sporosarcina pasteurii'}];
function exampleButton(e,small){const b=node('button',undefined,small?'chip':'example');b.type='button';b.append(node('strong',e.label),node('span',small?e.id:e.org+' · '+e.track));b.title=e.why;b.addEventListener('click',()=>loadProtein(e.id,true));return b}
EXAMPLES.forEach(e=>{$('hero-examples').append(exampleButton(e));$('explore-examples').append(exampleButton(e,true))});

/* ---------- Research tracks ---------- */
const TRACKS=[
 {key:'biomasse',no:'A / BIOMASSE',title:'Enzymer og trefiber',q:'Kan enzymatiske prosesser gi bedre kontroll over bearbeiding og gjenbruk av biobaserte råstoffer?',ex:EXAMPLES[0],search:'laccase'},
 {key:'sirkularitet',no:'B / SIRKULARITET',title:'Biologisk nedbrytning',q:'Hvilke enzymer kan være relevante å undersøke ved selektiv nedbrytning av polymerer?',ex:EXAMPLES[1],search:'polyethylene terephthalate hydrolase'},
 {key:'mineralisering',no:'C / MINERALISERING',title:'Biologiske prosesser',q:'Hvilke proteinfunksjoner bør undersøkes i litteraturen om biologisk mineralisering?',ex:EXAMPLES[2],search:'carbonic anhydrase'}];
TRACKS.forEach(t=>{const a=node('article');a.append(node('span',t.no,'track-no'),node('h3',t.title),node('p',t.q));const ex=node('button','Eksempel: '+t.ex.label+' ('+t.ex.id+')');ex.type='button';ex.addEventListener('click',()=>loadProtein(t.ex.id,true));const s=node('button','Søk flere i UniProt');s.type='button';s.addEventListener('click',()=>{$('query').value=t.search;runSearch(t.search)});const f=node('button','Nytt i feltet');f.type='button';f.addEventListener('click',()=>{setTrack(t.key);$('feed').scrollIntoView({behavior:'smooth'})});a.append(ex,s,f);$('tracks').append(a)});
document.querySelectorAll('[data-load]').forEach(b=>b.addEventListener('click',()=>loadProtein(b.dataset.load,true)));

/* ---------- UniProt name search (in page) ---------- */
let searchNo=0;
async function runSearch(q){const box=$('search-results'),status=$('lookup-status'),cur=++searchNo;box.replaceChildren();status.className='';if(!q)return;status.textContent='Søker i UniProt …';
 const query='('+q+')'+($('reviewed').checked?' AND (reviewed:true)':'');
 const url='https://rest.uniprot.org/uniprotkb/search?'+new URLSearchParams({query,size:'10',format:'json',fields:'accession,protein_name,organism_name,ec,length,reviewed'});
 try{const d=await getJSON(url);if(cur!==searchNo)return;const rows=d.results||[];if(!rows.length){status.textContent='Ingen treff. Prøv uten «Bare kuraterte», eller et engelsk navn.';return}
  status.textContent=rows.length+' treff fra UniProt. Velg ett for å se struktur og litteratur.';
  const list=node('div',undefined,'hits');rows.forEach(r=>{const name=r.proteinDescription?.recommendedName?.fullName?.value||r.proteinDescription?.submissionNames?.[0]?.fullName?.value||r.primaryAccession;const ec=r.proteinDescription?.recommendedName?.ecNumbers?.map(e=>e.value).join(', ');const b=node('button',undefined,'hit');b.type='button';b.append(node('strong',name),node('span',[r.primaryAccession,r.organism?.scientificName,ec?'EC '+ec:null,r.sequence?.length?r.sequence.length+' aa':null].filter(Boolean).join(' · ')));b.addEventListener('click',()=>loadProtein(r.primaryAccession,true));list.append(b)});box.append(list,link('Se alle treff hos UniProt ↗','https://www.uniprot.org/uniprotkb?query='+encodeURIComponent(query)))}
 catch(err){if(cur!==searchNo)return;status.className='error';status.textContent='UniProt-søket feilet ('+err.message+').';box.append(link('Søk hos AlphaFold i stedet ↗','https://alphafold.ebi.ac.uk/search/text/'+encodeURIComponent(q)))}}
$('name-search').addEventListener('submit',e=>{e.preventDefault();runSearch($('query').value.trim())});

/* ---------- Structure lookup + viewer + literature ---------- */
let requestNumber=0,viewer=null,lastLoaded={};
$('lookup').addEventListener('submit',e=>{e.preventDefault();loadProtein($('accession').value.trim().toUpperCase())});
function plddtColor(atom){const b=atom.b;return b>90?'#0053D6':b>70?'#65CBF3':b>50?'#FFDB13':'#FF7D45'}
async function showStructure(holder,pdbUrl){const safe=safeURL(pdbUrl,AF_HOSTS);if(!safe||!window.$3Dmol){holder.append(node('p','3D-visning er ikke tilgjengelig her. Åpne strukturen hos AlphaFold.','muted'));return}
 const box=node('div',undefined,'viewer');box.setAttribute('role','img');box.setAttribute('aria-label','3D-modell farget etter pLDDT');holder.append(box);
 const legend=node('div',undefined,'legend');[['#0053D6','> 90 svært høy'],['#65CBF3','70–90 høy'],['#FFDB13','50–70 lav'],['#FF7D45','< 50 svært lav']].forEach(([c,t])=>{const s=node('span',t);const d=node('i');d.style.background=c;s.prepend(d);legend.append(s)});holder.append(legend,node('small','Dra for å rotere, scroll for å zoome. Farger: pLDDT per residue.','muted'));
 try{const r=await fetch(safe);if(!r.ok)throw Error('HTTP '+r.status);const pdb=await r.text();if(viewer){try{viewer.clear()}catch{}}viewer=$3Dmol.createViewer(box,{backgroundColor:'#fffef8'});viewer.addModel(pdb,'pdb');viewer.setStyle({},{cartoon:{colorfunc:plddtColor}});viewer.zoomTo();viewer.zoom(1.5);viewer.render()}catch(err){box.replaceWith(node('p','Kunne ikke laste 3D-modellen ('+err.message+').','error'))}}
function coreName(name){return strip(name).replace(/\(.*?\)/g,m=>/ethylene|terephthal/i.test(m)?m:' ').replace(/[-‐]\d+$/,'').replace(/\b(subunit|alpha|beta|gamma|chain|putative|protein|isoform|precursor|fragment)\b/gi,' ').replace(/\s+/g,' ').trim()}
function litList(title,rows,mk){const col=node('div',undefined,'lit-col');col.append(node('h5',title));const ul=node('ul');rows.forEach(r=>{const [t,url,meta]=mk(r);if(!url)return;const li=node('li');li.append(link(t,url),node('span',meta,'tags'));ul.append(li)});col.append(ul);return col}
async function literature(holder,id,name,org){holder.append(node('h4','Litteratur'));const status=node('p','Henter publikasjoner …','muted');holder.append(status);
 const core=coreName(name).replace(/"/g,'');const genus=(org||'').split(' ')[0].replace(/"/g,'');
 const q='(ACCESSION_ID:'+id+') OR ("'+core+'"'+(genus?' AND "'+genus+'"':'')+')';
 const base='https://www.ebi.ac.uk/europepmc/webservices/rest/search?';
 const epmc=r=>[strip(r.title),r.doi?'https://doi.org/'+r.doi.split('/').map(encodeURIComponent).join('/'):'https://europepmc.org/article/'+encodeURIComponent(r.source)+'/'+encodeURIComponent(r.id),[r.journalTitle,r.pubYear,r.citedByCount?r.citedByCount+' siteringer':null,r.isOpenAccess==='Y'?'åpen tilgang':null].filter(Boolean).join(' · ')];
 try{const [cited,recent]=await Promise.all([getJSON(base+new URLSearchParams({query:q,format:'json',pageSize:'5',resultType:'lite',sort:'CITED desc'}),25000),getJSON(base+new URLSearchParams({query:q,format:'json',pageSize:'5',resultType:'lite',sort:'P_PDATE_D desc'}),25000)]);
  const total=cited.hitCount||0;status.textContent=total?total+' publikasjoner i Europe PMC. Viser de mest siterte og de nyeste.':'Ingen publikasjoner funnet i Europe PMC for «'+core+(genus?' + '+genus:'')+'».';
  for(const [label,set] of [['Mest sitert',cited],['Nyeste',recent]]){const rows=set.resultList?.result||[];if(rows.length)holder.append(litList(label,rows,epmc))}
  holder.append(link('Alle treff i Europe PMC ↗','https://europepmc.org/search?query='+encodeURIComponent(q)))}
 catch(err){status.textContent='Europe PMC svarte ikke. Viser mest siterte fra OpenAlex i stedet.';
  try{const d=await getJSON('https://api.openalex.org/works?'+new URLSearchParams({search:core+(genus?' '+genus:''),sort:'cited_by_count:desc',per_page:'6'}),20000);const rows=d.results||[];if(!rows.length){status.textContent='Fant ingen publikasjoner akkurat nå.';return}
   holder.append(litList('Mest sitert (OpenAlex)',rows,w=>{const u=w.doi||w.id;let safe=null;try{safe=new URL(u).protocol==='https:'?u:null}catch{}return [strip(w.display_name),safe,[w.primary_location?.source?.display_name,w.publication_year,w.cited_by_count?w.cited_by_count+' siteringer':null].filter(Boolean).join(' · ')]}))}
  catch(e2){status.className='error';status.textContent='Litteratursøket feilet. Prøv igjen senere.'}}}
async function loadProtein(id,scroll){id=(id||'').toUpperCase();$('accession').value=id;const status=$('lookup-status'),result=$('result');const current=++requestNumber;result.replaceChildren();status.className='';if(scroll)$('explore').scrollIntoView({behavior:'smooth'});
 if(!validId(id)){status.textContent='Oppgi en gyldig UniProt accession, for eksempel Q12718.';return}
 status.textContent='Henter metadata fra AlphaFold …';
 try{const data=await getJSON('https://alphafold.ebi.ac.uk/api/prediction/'+encodeURIComponent(id)).catch(e=>{throw Error(/404/.test(e.message)?'Ingen AlphaFold-struktur funnet for denne ID-en.':'AlphaFold svarte med '+e.message+'.')});
  if(!Array.isArray(data)||!data.length)throw Error('Ingen struktur funnet for denne ID-en.');if(current!==requestNumber)return;
  status.textContent='Data hentet '+new Date().toLocaleString('nb-NO')+'.';const d=data[0];const ex=EXAMPLES.find(e=>e.id===id);
  const c=node('article',undefined,'result-card');const name=d.uniprotDescription||d.uniprotId||id;c.append(node('div','ALPHAFOLD-PREDIKSJON · '+id+(ex?' · EKSEMPEL: '+ex.track.toUpperCase():''),'tags'),node('h3',name));
  if(ex)c.append(node('p',ex.why,'why'));
  const meta=node('div',undefined,'result-meta');const conf=d.globalMetricValue;for(const [label,value]of [['Organisme',d.organismScientificName||'Ikke oppgitt'],['Gjennomsnittlig pLDDT',typeof conf==='number'?conf.toFixed(1)+' / 100':'Ikke oppgitt'],['Lengde',d.uniprotEnd?d.uniprotEnd+' aa':'Ikke oppgitt'],['Modellversjon',d.latestVersion||'Ikke oppgitt']]){const m=node('div',label);m.append(node('strong',String(value)));meta.append(m)}
  c.append(meta);const grid=node('div',undefined,'result-grid');const left=node('div'),right=node('div',undefined,'side');grid.append(left,right);c.append(grid);
  showStructure(left,d.pdbUrl);
  const pae=safeURL(d.paeImageUrl,AF_HOSTS);if(pae){right.append(node('h4','PAE: forventet posisjonsfeil'));const img=node('img');img.src=pae;img.alt='Kart over forventet posisjonsfeil (PAE) for '+id+'. Mørk grønn betyr lav forventet feil mellom to deler av proteinet.';img.loading='lazy';right.append(img,node('small','Mørkt = sikker relativ plassering. Lyst = usikker. Kilde: AlphaFold DB, CC BY 4.0.','muted'))}
  c.append(node('p','Prediksjon, ikke eksperimentell struktur. Den sier ingenting om aktivitet, utbytte eller egnethet i bygg.','muted'));
  const links=node('div',undefined,'links');links.append(link('AlphaFold ↗',official(id)),link('UniProt ↗',uniprotURL(id)));for(const [label,url]of [['PDB ↓',d.pdbUrl],['mmCIF ↓',d.cifUrl]]){const s=safeURL(url,AF_HOSTS);if(s)links.append(link(label,s))}c.append(links);
  const add=node('button','Bruk i kandidatnotat +','secondary');add.type='button';add.addEventListener('click',()=>{lastLoaded={id,org:d.organismScientificName||''};$('candidate-id').value=id;$('candidate-name').value=name;if(ex)$('candidate-track').value=ex.track;$('candidate-note').value='Kilde: '+official(id)+'\nHentet: '+new Date().toISOString().slice(0,10)+'\nGjennomsnittlig pLDDT: '+(typeof conf==='number'?conf.toFixed(1):'?')+'\nHypotese: \nNeste steg: ';$('candidates').scrollIntoView({behavior:'smooth'})});c.append(add);
  const lit=node('div',undefined,'literature');c.append(lit);result.append(c);literature(lit,id,name,d.organismScientificName)}
 catch(err){if(current!==requestNumber)return;status.className='error';status.textContent=(err.name==='AbortError'?'Oppslaget tok for lang tid.':err.message)+' Prøv igjen eller bruk originaldatabasen.';result.append(link('Åpne '+id+' hos AlphaFold ↗',official(id)))}}

/* ---------- Research feed (data/feed.json, built nightly) ---------- */
let feed=null,activeTrack='alle',activeKind='alle',showLow=false;
$('feed-low').addEventListener('click',()=>{showLow=!showLow;renderFeed()});
const KINDS=[['alle','Alt'],['nyhet','Nyheter'],['norsk forskning','Norsk forskning'],['artikkel','Nye artikler'],['mest sitert','Mest sitert']];
function filterButtons(holder,items,get,set){holder.replaceChildren();items.forEach(([k,l])=>{const b=node('button',l,'filter');b.type='button';b.setAttribute('aria-pressed',String(get()===k));b.addEventListener('click',()=>{set(k);renderFeed()});holder.append(b)})}
function setTrack(k){activeTrack=k;renderFeed()}
function renderFeed(){if(!feed)return;filterButtons($('feed-filters'),[['alle','Alle spor'],...Object.entries(feed.tracks)],()=>activeTrack,k=>activeTrack=k);filterButtons($('feed-kinds'),KINDS,()=>activeKind,k=>activeKind=k);
 const list=$('feed-list');list.replaceChildren();const byDate=(a,b)=>String(b.date||'').localeCompare(String(a.date||''));const pool=feed.items.filter(i=>activeTrack==='alle'||i.track===activeTrack);
 const lowAI=i=>i.ai&&typeof i.ai.relevans==='number'&&i.ai.relevans<=1;const hidden=pool.filter(lowAI).length;const shown=showLow?pool:pool.filter(i=>!lowAI(i));
 const items=activeKind==='alle'?KINDS.slice(1).flatMap(([k])=>shown.filter(i=>i.kind===k).sort(byDate).slice(0,activeTrack==='alle'?6:4)):shown.filter(i=>i.kind===activeKind).sort(byDate).slice(0,30);
 const tog=$('feed-low');tog.hidden=!hidden;tog.textContent=showLow?'Skjul funn med lav AI-relevans':'Vis '+hidden+' funn med lav AI-relevans';
 if(!items.length){list.append(node('div','Ingen funn i dette utvalget ennå.','empty'));return}
 items.forEach(i=>{let url;try{const u=new URL(i.url);if(u.protocol!=='https:')return;url=u.href}catch{return}const a=node('article',undefined,'feed-item');a.append(node('div',[feed.tracks[i.track],i.kind].join(' · ').toUpperCase(),'tags'));const h=node('h4');h.append(link(i.title,url));a.append(h);if(i.ai&&typeof i.ai.relevans==='number'){const ai=node('p',undefined,'ai-note');ai.append(node('b','AI '+i.ai.relevans+'/5'),document.createTextNode(' '+(i.ai.hvorfor||'')));ai.title='AI-generert ut fra tittel og kilde ('+(i.ai.modell||'')+'). Ikke faglig vurdert.';a.append(ai)}a.append(node('div',[i.date?String(i.date).slice(0,10):null,i.cited_by?i.cited_by+' siteringer':null,i.open_access?'åpen tilgang':null,i.people?.length?i.people.join(', '):null].filter(Boolean).join(' · '),'tags'));const share=node('a','Diskuter i forumet');share.href=forumNew('Funn: '+i.title,'Fant dette via BioLab («Nytt i feltet», spor '+feed.tracks[i.track]+'):\n\n'+url+'\n\nKilde: '+i.source+'\nEvidensnivå: Litteratur funnet (ikke vurdert)\n\nHva tenker dere?');share.target='_blank';share.rel='noopener';share.className='share';a.append(share);list.append(a)})}
const FEED_API='https://sustainarc-biolab.vercel.app/api/feed';
const feedSources=/(^biolab\.jarlhalla\.com|\.vercel\.app)$/.test(location.hostname)?['api/feed','data/feed.json']:[FEED_API,'data/feed.json'];
async function loadFeed(){for(const src of feedSources){try{const d=await getJSON(src,45000);if(d&&Array.isArray(d.items))return d}catch{}}throw Error('no feed')}
loadFeed().then(d=>{if(!d||!Array.isArray(d.items))throw Error('ugyldig');feed=d;$('feed-meta').textContent='Sist oppdatert '+new Date(d.generated).toLocaleString('nb-NO')+' · '+d.items.length+' funn · '+(d.sources||[]).length+' kilder'+(d.ai&&d.ai.status==='ok'?' · AI-vurdert ('+d.ai.vurdert+')':'');renderFeed()}).catch(()=>{$('feed-meta').textContent='Forskningsstrømmen er ikke tilgjengelig akkurat nå.'});


/* ---------- Candidate watch: new literature since last seen ---------- */
const watchCache={};
async function watchNew(r,holder){const since=(r.seen||r.created||'').slice(0,10);if(!since)return;holder.append(node('span','Ser etter ny litteratur …','tags'));
 const core=coreName(r.name).replace(/"/g,'');const genus=(r.org||'').split(' ')[0].replace(/"/g,'');const named=core.length>3?(genus?' OR (TITLE_ABS:"'+core+'" AND TITLE_ABS:"'+genus+'")':' OR (TITLE:"'+core+'")'):'';const q='((ACCESSION_ID:'+r.id+')'+named+') AND FIRST_PDATE:['+since+' TO 3000-12-31]';
 try{const key=q;const d=watchCache[key]||(watchCache[key]=await getJSON('https://www.ebi.ac.uk/europepmc/webservices/rest/search?'+new URLSearchParams({query:q,format:'json',pageSize:'1',resultType:'idlist'}),30000));const n=d.hitCount||0;holder.replaceChildren();
  if(!n){holder.append(node('span','Ingen ny litteratur siden '+new Date(since).toLocaleDateString('nb-NO')+'.','tags'));return}
  const b=node('strong',n+' nye publikasjoner siden '+new Date(since).toLocaleDateString('nb-NO'),'new-badge');holder.append(b,link('Se dem i Europe PMC ↗','https://europepmc.org/search?query='+encodeURIComponent(q)));
  const seen=node('button','Marker som sett','secondary');seen.type='button';seen.addEventListener('click',()=>{r.seen=new Date().toISOString();persist();render()});holder.append(seen)}
 catch{holder.replaceChildren(node('span','Kunne ikke sjekke ny litteratur akkurat nå.','tags'))}}

/* ---------- Candidate library ---------- */
function forumNew(title,body){return FORUM+'/new-topic?'+new URLSearchParams({title:title.slice(0,200),body:body.slice(0,6000),category:FORUM_CAT})}
let records=[];
try{const raw=localStorage.getItem(KEY);if(raw){const parsed=JSON.parse(raw);if(!Array.isArray(parsed)||parsed.some(x=>!x||typeof x.id!=='string'||typeof x.note!=='string'))throw Error('Invalid saved records');records=parsed}}catch{$('save-status').textContent='Nettleserlagring er utilgjengelig eller inneholder ugyldige data. Eksporter nye notater før du lukker siden.'}
function render(){const list=$('candidate-list');list.replaceChildren();if(!records.length){list.append(node('div','Ingen kandidater ennå. Prøv et eksempel over, og trykk «Bruk i kandidatnotat».','empty'));return}records.forEach(r=>{const c=node('article',undefined,'saved'),head=node('div',undefined,'saved-head'),left=node('div');left.append(node('div',r.track+' / '+r.stage,'tags'),node('h3',r.name+' · '+r.id));const remove=node('button','Fjern','secondary');remove.type='button';remove.addEventListener('click',()=>{if(confirm('Fjerne denne kandidaten? Eksporter først hvis du vil beholde notatet.')){records=records.filter(x=>x.key!==r.key);persist();render()}});head.append(left,remove);const watch=node('div',undefined,'watch');watchNew(r,watch);const share=link('Del i forumet ↗',forumNew('Kandidat: '+r.name+' ('+r.id+')','**Spor:** '+r.track+'\n**Evidensnivå:** '+r.stage+'\n**UniProt:** '+uniprotURL(r.id)+'\n**AlphaFold:** '+official(r.id)+'\n\n'+r.note));c.append(head,node('p',r.note),watch,link('AlphaFold ↗',official(r.id)),link('UniProt ↗',uniprotURL(r.id)),share,node('div','Registrert '+new Date(r.created).toLocaleDateString('nb-NO')+' · Status oppgitt av bruker','tags'));list.append(c)})}
function persist(){try{localStorage.setItem(KEY,JSON.stringify(records));return true}catch{$('save-status').textContent='Kun lagret i minnet. Eksporter listen før du lukker siden.';return false}}
$('candidate-form').addEventListener('submit',e=>{e.preventDefault();const id=$('candidate-id').value.trim().toUpperCase();if(!validId(id)){$('save-status').textContent='Oppgi en gyldig UniProt accession, for eksempel Q12718.';return}const ex=EXAMPLES.find(e=>e.id===id);records.unshift({key:(crypto.randomUUID?crypto.randomUUID():String(Date.now())),id,org:lastLoaded.id===id?lastLoaded.org:(ex?ex.org.replace(/\s*\(.*?\)/,''):''),name:$('candidate-name').value.trim(),track:$('candidate-track').value,stage:$('candidate-stage').value,note:$('candidate-note').value.trim(),created:new Date().toISOString()});if(persist())$('save-status').textContent='Kandidat lagret i denne nettleseren.';e.target.reset();render()});
$('export').addEventListener('click',()=>{const data={application:'SustainArc BioLab',version:2,exported:new Date().toISOString(),source:'https://alphafold.ebi.ac.uk/',records};const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));const a=node('a');a.href=url;a.download='sustainarc-biolab-'+new Date().toISOString().slice(0,10)+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)});
render();
const deep=new URLSearchParams(location.search).get('id');if(deep&&validId(deep.toUpperCase()))loadProtein(deep,true);
