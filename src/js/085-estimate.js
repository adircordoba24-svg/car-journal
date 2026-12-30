/* ---------- cost estimate for the next services: by model and by your own history, with an optional AI check ---------- */
// Typical Israeli prices (₪, incl. VAT, 2026) for a mainstream petrol car: [independent garage, authorised dealer].
const EST_BASE={
  periodic:{t:'טיפול תקופתי (שמן ומסנן)',r:[450,950]},
  major:{t:'טיפול גדול (מסננים, מצתים, נוזלים)',r:[1300,2800]},
  brakes:{t:'רפידות בלמים',r:[450,1100]},
  discs:{t:'דיסקים ורפידות',r:[1100,2400]},
  tires:{t:'4 צמיגים',r:[1600,3400]},
  battery:{t:'מצבר',r:[450,950]},
  alignment:{t:'איזון וכיוון פרונט',r:[150,320]},
  belt:{t:'רצועת טיימינג',r:[1800,3900]},
  ac:{t:'מילוי גז / טיפול מזגן',r:[250,550]},
  airf:{t:'מסנן אוויר',r:[80,240]},
  cabin:{t:'מסנן מזגן',r:[80,220]},
  coolant:{t:'החלפת נוזל קירור',r:[220,480]},
  brakefl:{t:'החלפת נוזל בלמים',r:[180,420]},
  plugs:{t:'מצתים',r:[300,850]},
  wipers:{t:'מגבים',r:[60,220]},
  gearbox:{t:'שמן גיר',r:[450,1200]},
  test:{t:'טסט שנתי (מכון רישוי)',r:[110,190]},
  other:{t:'טיפול או תיקון',r:[300,1300]},
};
function estType(title){
  const t=String(title||'');
  if(/טסט|מבחן רישוי/.test(t))return 'test';
  if(/טיימינג|רצוע/.test(t))return 'belt';
  if(/דיסק/.test(t))return 'discs';
  if(/רפיד|בלמ(?!ים\s*נוזל)/.test(t)&&!/נוזל/.test(t))return 'brakes';
  if(/נוזל\s*בלמ/.test(t))return 'brakefl';
  if(/צמיג/.test(t)&&!/לחץ|אוויר/.test(t))return 'tires';
  if(/מצבר/.test(t))return 'battery';
  if(/איזון|כיוון|פרונט/.test(t))return 'alignment';
  if(/מזגן|גז/.test(t)&&!/מסנן/.test(t))return 'ac';
  if(/מסנן\s*(מזגן|אבקה|קבינה)/.test(t))return 'cabin';
  if(/מסנן\s*אוויר/.test(t))return 'airf';
  if(/נוזל\s*קירור|רדיאטור/.test(t))return 'coolant';
  if(/מצת/.test(t))return 'plugs';
  if(/מגב/.test(t))return 'wipers';
  if(/גיר/.test(t))return 'gearbox';
  if(/גדול|60,?000|120,?000|90,?000/.test(t))return 'major';
  if(/טיפול|שמן/.test(t))return 'periodic';
  return 'other';
}
const PREMIUM=/bmw|ב\.?מ\.?וו|מרצדס|mercedes|אאודי|audi|לקסוס|lexus|וולוו|volvo|פורשה|porsche|לנד ?רובר|land ?rover|ריינג|range|יגואר|jaguar|ג'?נסיס|genesis|אינפיניטי|infiniti|אלפא|alfa|מזראטי|maserati/i;
const UPPER=/מיני|mini|טסלה|tesla|פולקסווגן|volkswagen|vw|סובארו|subaru|ג'?יפ|jeep|פיג'?ו|peugeot|סיטרואן|citroen|רנו|renault|קופרה|cupra/i;
const BUDGET=/סוזוקי|suzuki|דאצ'?יה|dacia|שרי|chery|גילי|geely|אם ?ג'?י|\bmg\b|ג'?ילי|bayd|byd|גרייט|great ?wall|האוואל|haval|סקיילוורת|skywell|ג'?ק|jac|לינק|lynk|אורה|ora|זיקר|zeekr|xpeng|ניאו|nio/i;
function brandClass(c){const s=[c.make,c.model].join(' ');return PREMIUM.test(s)?'premium':UPPER.test(s)?'upper':BUDGET.test(s)?'budget':'main';}
const BRAND_K={premium:1.6,upper:1.12,main:1,budget:0.92};
function serviceHistoryCosts(type){
  // what you paid for this kind of job before (newest first), with 3% a year added for prices going up
  return [...S.service].filter(r=>n(r.cost)>0&&estType(r.title)===type).sort((a,b)=>(b.date||'').localeCompare(a.date||''))
    .slice(0,3).map(r=>{const yrs=Math.max(0,daysBetween(r.date,today())/365);return {date:r.date,cost:n(r.cost),adj:n(r.cost)*Math.pow(1.03,yrs),garage:r.garage||''};});
}
function estimateFor(rem){
  const c=S.car||{};let type=estType(rem.title);
  // the periodic service that lands on a 60,000 km step is usually the big one
  if(type==='periodic'&&n(rem.intervalKm)){const at=(n(rem.lastKm)||0)+n(rem.intervalKm);if(at>=55000&&Math.round(at/60000)*60000>=at-2500&&Math.round(at/60000)*60000<=at+2500)type='major';}
  const base=EST_BASE[type]||EST_BASE.other,cls=brandClass(c);
  let k=BRAND_K[cls];
  const ev=/חשמל/.test(String(c.fuelType||''));
  if(ev&&(type==='periodic'||type==='major'))k*=0.45;           // no oil, no plugs
  if(ev&&(type==='plugs'||type==='belt'||type==='gearbox'))return null; // not on an electric car
  if(/היבר/.test(String(c.fuelType||''))&&type==='brakes')k*=0.85;   // regen braking: pads last longer, same price
  const yr=n(c.year),age=yr?new Date().getFullYear()-yr:5;
  // newer cars usually go to the dealer (warranty), older ones to an independent garage
  const w=age<=3?0.72:age<=6?0.5:0.3;
  const lo=base.r[0]*k,hi=base.r[1]*k,mid=lo+(hi-lo)*w;
  const hist=type==='test'?[]:serviceHistoryCosts(type);
  let est,low,high,src;
  if(hist.length){const h=hist.reduce((s,x)=>s+x.adj,0)/hist.length;est=hist.length>=2?h*0.75+mid*0.25:h*0.6+mid*0.4;low=est*0.85;high=est*1.15;src=hist.length>=2?'history':'mixed';}
  else{est=mid;low=Math.max(lo,mid*0.8);high=Math.min(hi,mid*1.25);src='model';}
  const r50=v=>Math.round(v/50)*50;
  const ai=rem.estimate&&rem.estimate.src==='ai'&&daysBetween(rem.estimate.at,today())<=90?rem.estimate:null;
  if(ai&&n(ai.low)&&n(ai.high)){low=(low+n(ai.low))/2;high=(high+n(ai.high))/2;est=(low+high)/2;}
  return {type,label:base.t,cls,low:r50(low),high:r50(Math.max(high,low+50)),est:r50(est),src:ai?'ai':src,hist,ai,ageW:w};
}
const EST_SRC={history:'לפי מה ששילמת בעבר',mixed:'לפי מה ששילמת ולפי הדגם',model:'לפי הדגם וסוג הטיפול',ai:'כולל בדיקת הסוכן לדגם שלך'};
const estRange=e=>e?`${ils(e.low)}–${ils(e.high)}`:'';
function upcomingEstimates(days){
  const lim=addDays(today(),days||120);
  return sortedReminders(r=>r.kind==='service'||(r.kind==='doc'&&isTest(r))).filter(x=>!x.st.dueDate||x.st.dueDate<=lim||x.st.status!=='ok').slice(0,6)
    .map(x=>({x,e:estimateFor(x.r)})).filter(o=>o.e);
}
// one line under the next service (home)
function estLine(rem){const e=rem&&estimateFor(rem);if(!e)return '';return `<button type="button" class="est-line" data-act="estimate" data-id="${esc(rem.id)}">${I('receipt')}<span>הערכת עלות: <b class="num">${estRange(e)}</b></span></button>`;}
function estimateCard(){
  if(!S.car||S.car.temp)return '';
  const list=upcomingEstimates(120);if(!list.length)return '';
  const tot=list.reduce((s,o)=>s+o.e.est,0);
  return `<section class="card est-card" style="margin-top:16px"><div class="card-head"><h2>צפי עלויות</h2><span class="small muted">4 החודשים הקרובים · כ־${ils(tot)}</span></div>
    <div class="est-list">${list.map(({x,e})=>`<button type="button" class="est-row" data-act="estimate" data-id="${esc(x.r.id)}"><span class="ic">${I(iconFor(x.r.title,x.r.kind))}</span><span class="est-t"><b>${esc(x.r.title)}</b><span class="small muted">${esc(x.st.label)}${x.st.dueDate?` · ${fmtD(x.st.dueDate)}`:''}</span></span><span class="est-v num">${estRange(e)}</span></button>`).join('')}</div>
    <p class="small muted" style="margin:10px 0 0">הערכה ${list.some(o=>o.e.hist.length)?'לפי מה ששילמת בעבר ולפי הדגם':'לפי הדגם וסוג הטיפול'}. לחיצה על שורה מראה פירוט, ואפשר לבקש מהסוכן לבדוק לפי הדגם המדויק.</p></section>`;
}
function estimateSheet(id){
  const r=S.reminder.find(x=>x.id===id);if(!r)return;const e=estimateFor(r);if(!e){toast('אין הערכה לטיפול הזה');return;}
  const c=S.car||{},st=remState(r);
  const clsTxt={premium:'יוקרה (חלפים ועבודה יקרים יותר)',upper:'מעל הממוצע',main:'רגיל',budget:'חסכוני'}[e.cls];
  const ai=e.ai;
  openModal('הערכת עלות',`<div class="stack" style="gap:14px">
    <div class="est-hero"><div class="eyebrow">${esc(r.title)}</div><div class="est-big num">${estRange(e)}</div><div class="small muted">${esc(EST_SRC[e.src])} · ${esc(st.label)}${st.dueDate?` · משוער ל־${fmtD(st.dueDate)}`:''}</div></div>
    <table class="gov-t"><tbody>
      <tr><th>סוג הטיפול</th><td>${esc(e.label)}</td></tr>
      <tr><th>הרכב</th><td>${esc([c.make,c.model,c.year].filter(Boolean).join(' ')||'—')}${c.fuelType?` · ${esc(c.fuelType)}`:''}</td></tr>
      <tr><th>רמת מחירים לדגם</th><td>${esc(clsTxt)}</td></tr>
      <tr><th>איפה כנראה תעשה</th><td>${e.ageW>=0.7?'מוסך מורשה (הרכב חדש, בדרך כלל באחריות)':e.ageW>=0.5?'מוסך מורשה או מוסך פרטי':'מוסך פרטי (בדרך כלל זול יותר)'}</td></tr>
      ${e.hist.length?`<tr><th>שילמת בעבר</th><td>${e.hist.map(h=>`${ils(h.cost)} ב־${fmtD(h.date)}${h.garage?` (${esc(h.garage)})`:''}`).join('<br>')}</td></tr>`:''}
    </tbody></table>
    ${ai?`<div class="est-ai"><div class="eyebrow">${I('spark')} בדיקת הסוכן · ${fmtD(ai.at)}</div>
      ${Array.isArray(ai.items)&&ai.items.length?`<ul class="hlp">${ai.items.slice(0,8).map(it=>`<li>${esc(it.name)}${n(it.low)?` · ${ils(it.low)}${n(it.high)?'–'+ils(it.high):''}`:''}</li>`).join('')}</ul>`:''}
      ${ai.note?`<p class="small" style="margin:6px 0 0">${esc(ai.note)}</p>`:''}
      ${Array.isArray(ai.tips)&&ai.tips.length?`<p class="small muted" style="margin:6px 0 0">${ai.tips.slice(0,3).map(esc).join(' · ')}</p>`:''}</div>`:''}
    <div class="formacts">${sample?`<button class="btn primary" id="estAi">${I('spark')}${ai?'בדיקה מחדש':'בדיקה לפי הדגם המדויק'}</button>`:''}<button class="btn ghost" data-act="close">סגירה</button></div>
    <p class="small muted" style="margin:0">זו הערכה בלבד. המחיר בפועל תלוי במוסך, בחלפים ובמה שיתגלה בטיפול. כדאי לבקש הצעת מחיר לפני.</p></div>`,root=>{
    const b=root.querySelector('#estAi');if(!b)return;
    b.onclick=async()=>{busy(b,true,'בודק לפי הדגם…');
      try{
        const hist=S.service.filter(x=>x.date).sort((a,b)=>b.date.localeCompare(a.date)).slice(0,8).map(x=>`${x.date}: ${x.title||''}${n(x.cost)?` ₪${Math.round(n(x.cost))}`:''}${n(x.odo)?` ב־${Math.round(n(x.odo))} ק״מ`:''}${x.garage?` (${x.garage})`:''}`).join('\n')||'אין';
        const dueKm=n(r.intervalKm)?(n(r.lastKm)||0)+n(r.intervalKm):null;
        const res=await sample.json(`אתה שמאי ומכונאי רכב בישראל. העריך כמה יעלה הטיפול הבא, במחירי ${new Date().getFullYear()} בשקלים כולל מע״מ.
רכב: ${c.make||''} ${c.model||''} שנת ${c.year||'לא ידוע'}, דלק ${c.fuelType||'לא ידוע'}, קילומטראז׳ נוכחי ${Math.round(odo())}.
הטיפול: "${r.title}"${dueKm?`, אמור להתבצע ב־${dueKm} ק״מ`:''}.
טיפולים קודמים של הרכב:
${hist}
הערכה ראשונית לפי טבלה: ${e.low}–${e.high} ₪.
ציין מה בדרך כלל כלול בטיפול הזה לדגם הזה לפי היצרן (למשל בטיפול של ${dueKm||'הק״מ הזה'}), והאם יש פריטים יקרים שכדאי לצפות להם. אם הרכב צעיר מ־3 שנים, הנח מוסך מורשה.
החזר JSON בלבד: {"low":number,"high":number,"items":[{"name":string,"low":number,"high":number}],"note":string,"tips":[string]}. note עד 30 מילים. tips עד 3, קצרים, לחיסכון. אל תמציא מחירים לא סבירים.`,{modelTier:'default'});
        const lo=n(res&&res.low),hi=n(res&&res.high);
        if(!lo||!hi||hi<lo||hi>e.high*4)throw new Error('bad');
        await updRec('reminder',r.id,{estimate:{src:'ai',at:today(),low:Math.round(lo),high:Math.round(hi),items:(Array.isArray(res.items)?res.items:[]).slice(0,8).map(it=>({name:String(it.name||'').slice(0,80),low:n(it.low),high:n(it.high)})),note:String(res.note||'').slice(0,240),tips:(Array.isArray(res.tips)?res.tips:[]).slice(0,3).map(t=>String(t).slice(0,120))}});
        r.estimate={src:'ai',at:today(),low:lo,high:hi,items:res.items,note:res.note,tips:res.tips};
        closeModal();estimateSheet(id);
      }catch(err){busy(b,false);toast(err&&['quota_exceeded','service_down'].includes(err.code)?aiErr(err,'הגעת למכסה החודשית'):'הבדיקה לא הצליחה. נסה שוב.');}};
  });
}
document.addEventListener('click',e=>{const b=e.target.closest('[data-act="estimate"]');if(b)estimateSheet(b.dataset.id);});
