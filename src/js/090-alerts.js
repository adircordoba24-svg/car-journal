/* ---------- nudges: fuel economy dropped, odometer not updated, insurance renewal ---------- */
const NUDGE_X='cj-nudge-x';
const nudgeOff=k=>{try{return (JSON.parse(localStorage.getItem(NUDGE_X)||'{}'))[k];}catch(e){return false;}};
function nudgeHide(k){try{const o=JSON.parse(localStorage.getItem(NUDGE_X)||'{}');o[k]=Date.now();localStorage.setItem(NUDGE_X,JSON.stringify(o));}catch(e){}render();}

// the last full fill-up gave at least 12% fewer km per liter than the ones before it
function effDrop(){
  if(!S.car||S.car.example)return null;
  const e=fuelEff();if(e.length<4)return null;
  const last=e[e.length-1];if(!last.date||daysBetween(last.date,today())>14)return null;
  const prev=e.slice(-6,-1),base=prev.reduce((s,x)=>s+x.km,0)/prev.reduce((s,x)=>s+x.km/x.kmpl,0);
  const pct=Math.round((1-last.kmpl/base)*100);
  return pct>=12?{pct,id:last.id,last:last.kmpl,base}:null;
}
// when the odometer was last written down: the car itself, or any record with a reading
function lastOdoDate(){
  if(!S.car)return null;
  const ds=[S.car.odoUpdatedAt,...S.fuel.filter(r=>n(r.odo)).map(r=>r.date),...S.service.filter(r=>n(r.odo)).map(r=>r.date)].filter(Boolean).sort();
  return ds.length?ds[ds.length-1]:(S.car.createdAt?dstr(new Date(S.car.createdAt)):null);
}
function nudges(cls){
  if(!S.car||S.car.example||S.car.temp)return '';
  const out=[],c=cls||'';
  const d=effDrop();
  if(d&&!nudgeOff('eff:'+d.id))out.push(`<section class="banner warn ${c}"><span><b>הצריכה ירדה ב־${d.pct}%.</b> בתדלוק האחרון ${nf1.format(d.last)} ק״מ לליטר, לעומת ${nf1.format(d.base)} בדרך כלל. כדאי לבדוק לחץ אוויר בצמיגים.</span><span class="banner-acts"><button class="btn sm primary" data-act="effChecked" data-id="${d.id}">${I('tire')}בדקתי לחץ אוויר</button><button class="btn sm ghost" data-act="nudgeX" data-id="eff:${d.id}">הסתר</button></span></section>`);
  const lo=lastOdoDate(),age=lo?daysBetween(lo,today()):0;
  if(lo&&age>=45&&!nudgeOff('odo:'+lo))out.push(`<section class="banner ${c}"><span><b>הקילומטראז׳ לא עודכן ${age} ימים.</b> עדכון קצר שומר על התזכורות מדויקות.</span><span class="banner-acts"><button class="btn sm primary" data-act="odo">${I('gauge')}עדכון מד אוץ</button><button class="btn sm ghost" data-act="nudgeX" data-id="odo:${lo}">הסתר</button></span></section>`);
  return out.join('');
}
async function effChecked(id){
  const r=S.reminder.find(x=>x.kind==='check'&&/אוויר|צמיג/.test(x.title||''));
  try{if(r)await markDone(r.id,odo(),today(),true);}catch(e){}
  nudgeHide('eff:'+id);toast(r?'✓ לחץ האוויר נרשם כנבדק היום':'תודה. נמשיך לעקוב אחרי הצריכה');
}

/* insurance renewal: what to compare, and a ready message to send to agents or insurers */
function insCompare(){
  const p=S.paper.filter(x=>x.type==='insurance').sort((a,b)=>(b.end||'').localeCompare(a.end||''))[0]||{};
  const c=S.car||{};
  const covs=(p.coverages||[]).filter(x=>x&&x.title).map(x=>x.title);
  const msg=[`שלום, אני מבקש הצעת מחיר לביטוח ${p.policyType||'רכב'}.`,
    `הרכב: ${[c.make,c.model,c.year].filter(Boolean).join(' ')}${c.plate?`, מספר רישוי ${c.plate}`:''}.`,
    p.end?`הביטוח הנוכחי מסתיים ב־${fmtD(p.end)}.`:'',
    p.drivers?`נהגים: ${p.drivers}.`:'',
    covs.length?`כיסויים שיש לי היום: ${covs.slice(0,8).join(', ')}.`:'',
    n(p.premium)?`הפרמיה היום: ${money(p.premium)} לשנה.`:'',
    'אשמח להצעה עם אותם כיסויים, ופירוט של ההשתתפות העצמית.'].filter(Boolean).join('\n');
  const tips=['אותם כיסויים בדיוק, כדי להשוות תפוח לתפוח','גובה ההשתתפות העצמית בנזק עצמי, בצד ג׳ ובשמשות','מי רשאי לנהוג: גיל וותק הנהג הצעיר','רכב חלופי, גרירה ושירותי דרך','מוסכי הסדר או מוסך לבחירתך','הנחת היעדר תביעות: לבקש מהחברה הנוכחית אישור על עבר ביטוחי'];
  openModal('השוואת הצעות לביטוח',`<div class="stack" style="gap:14px">
    <p class="small muted" style="margin:0">${p.end?`הביטוח מסתיים ב־${fmtD(p.end)}. `:''}כדאי לבקש 2–3 הצעות ולהשוות לפני שהחברה מחדשת אוטומטית.</p>
    <div><h3 style="margin:0 0 6px">מה להשוות</h3><ul class="hlp">${tips.map(t=>`<li>${t}</li>`).join('')}</ul></div>
    <div class="field"><label for="icMsg">הודעה מוכנה לסוכן או לחברת ביטוח</label><textarea id="icMsg" rows="7">${esc(msg)}</textarea></div>
    <div class="formacts"><button class="btn primary" id="icCopy">${I('doc')}העתקת ההודעה</button>${navigator.share?`<button class="btn" id="icShare">${I('send')}שליחה</button>`:''}<button class="btn ghost" data-act="close">סגירה</button></div>
  </div>`,root=>{
    const t=()=>root.querySelector('#icMsg').value;
    root.querySelector('#icCopy').onclick=async()=>{try{await navigator.clipboard.writeText(t());toast('ההודעה הועתקה');}catch(e){root.querySelector('#icMsg').select();toast('סמן והעתק את ההודעה');}};
    const sh=root.querySelector('#icShare');if(sh)sh.onclick=()=>navigator.share({text:t()}).catch(()=>{});
  });
}
// opened from a notification
try{if(location.hash==='#ins-compare'){history.replaceState(null,'',location.pathname+'#home');const t=setInterval(()=>{if(S.ready.size>=COLS.length){clearInterval(t);if(S.car)insCompare();}},300);setTimeout(()=>clearInterval(t),20000);}}catch(e){}
