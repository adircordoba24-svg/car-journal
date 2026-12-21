/* ---------- temporary car: a replacement car after an accident, a rental here or abroad, a borrowed car ----------
   It lives in its own collection ("rental"), so it never mixes with your car's history or counts toward the car limit.
   While it is open, everything you log (fuel, expenses, mileage) goes to it; when you return it you get a summary. */
const RENT_KIND={replacement:'רכב חלופי',rental:'השכרה בארץ',abroad:'השכרה בחו״ל',borrowed:'רכב שאול',company:'רכב חברה זמני'};
const FUEL_LVL=[[8,'מלא'],[6,'¾'],[4,'½'],[2,'¼'],[0,'כמעט ריק']];
const lvlName=v=>(FUEL_LVL.find(x=>x[0]===n(v))||[0,'—'])[1];
const activeRentals=()=>RAW.rental.filter(r=>r.active);
const rentName=r=>r.nickname||[r.make,r.model].filter(Boolean).join(' ')||RENT_KIND[r.kind]||'רכב זמני';
function rentDaysLeft(r){return r.end?daysBetween(today(),r.end):null;}
function mainCarId(){return (S.cars[0]&&S.cars[0].id)||'car';}
function rentRecords(id){const cid='rent:'+id;return {fuel:RAW.fuel.filter(x=>x.carId===cid),expense:RAW.expense.filter(x=>x.carId===cid),reminder:RAW.reminder.filter(x=>x.carId===cid),service:RAW.service.filter(x=>x.carId===cid)};}
function rentCost(r){
  const rec=rentRecords(r.id),days=Math.max(1,daysBetween(r.start,r.returnedAt||r.end||today())+1);
  const fuel=rec.fuel.reduce((s,x)=>s+(n(x.total)||0),0),exp=rec.expense.reduce((s,x)=>s+(n(x.amount)||0),0)+rec.service.reduce((s,x)=>s+(n(x.cost)||0),0);
  const rent=(n(r.pricePerDay)||0)*days+(n(r.extraCost)||0);
  return {days,fuel,exp,rent,total:fuel+exp+rent,fills:rec.fuel.length};
}

/* banner on every screen while a temporary car is open */
function rentalBanner(){
  const act=activeRentals();if(!act.length||!S.car)return '';
  if(S.car.temp){const r=act.find(x=>'rent:'+x.id===S.car.id)||act[0];const dl=rentDaysLeft(r);
    return `<div class="banner rent"><span><b>מצב ${esc(RENT_KIND[r.kind]||'רכב זמני')}:</b> ${esc(rentName(r))}. מה שתרשום עכשיו נשמר לרכב הזה ולא לרכב שלך.${dl!==null?` ${dl<0?`<b>ההחזרה הייתה לפני ${-dl} ימים.</b>`:dl===0?'<b>מחזירים היום.</b>':`להחזרה עוד ${dl} ימים.`}`:''}</span>
      <span style="display:flex;gap:6px;flex-wrap:wrap"><button class="btn primary sm" data-act="rentReturn" data-id="${esc(r.id)}">${I('check')}החזרת הרכב</button><button class="btn sm" data-act="rentLeave">${I('car')}לרכב שלי</button></span></div>`;}
  const r=act[0];
  return `<div class="banner rent"><span><b>יש לך ${esc(RENT_KIND[r.kind]||'רכב זמני')} פתוח:</b> ${esc(rentName(r))}.</span><button class="btn primary sm" data-act="rentGo" data-id="${esc(r.id)}">${I('car')}מעבר לרכב הזמני</button></div>`;
}
/* the home card in place of the health score */
function rentalCard(){
  const r=RAW.rental.find(x=>'rent:'+x.id===S.car.id);if(!r)return '';
  const c=rentCost(r),dl=rentDaysLeft(r),km0=n(r.startOdo),kmNow=odo(),drove=km0&&kmNow>km0?kmNow-km0:0;
  return `<section class="card rent-card"><div class="card-head"><h2>${esc(RENT_KIND[r.kind]||'רכב זמני')}</h2>${r.company?`<span class="small muted">${esc(r.company)}</span>`:''}</div>
    <div class="rent-kpis">
      <div><span>מאז</span><b>${fmtD(r.start)}</b></div>
      <div><span>החזרה</span><b class="${dl!==null&&dl<0?'crit':dl!==null&&dl<=1?'warn':''}">${r.end?fmtD(r.end):'—'}</b></div>
      <div><span>נסעת</span><b class="num">${drove?km(drove)+' ק״מ':'—'}</b></div>
      <div><span>עלות עד עכשיו</span><b class="num">${ils(c.total)}</b></div>
    </div>
    <div class="small muted" style="margin-top:8px">דלק בקבלה: ${esc(lvlName(r.fuelStart))}${n(r.deductible)?` · השתתפות עצמית ${ils(r.deductible)}`:''}${r.claimNo?` · תביעה ${esc(r.claimNo)}`:''}${r.phone?` · <a href="tel:${esc(String(r.phone).replace(/[^\d+]/g,''))}">${esc(r.phone)}</a>`:''}</div>
    <div class="formacts" style="margin-top:12px"><button class="btn primary sm" data-act="rentReturn" data-id="${esc(r.id)}">${I('check')}החזרת הרכב</button><button class="btn sm" data-act="rentEdit" data-id="${esc(r.id)}">${I('edit')}פרטים ותמונות</button></div></section>`;
}

function photoPicker(id,label){return `<div class="field full"><label for="${id}">${label}</label><input type="file" class="ph-in" id="${id}" accept="image/*" multiple capture="environment"><div class="small muted" id="${id}N"></div></div>`;}
async function uploadMany(inp){const out=[];for(const f of [...(inp&&inp.files||[])].slice(0,8)){try{const u=await uploadReceipt(f);if(u)out.push(u);}catch(e){}}return out;}

function rentalSheet(id){
  const r=id?RAW.rental.find(x=>x.id===id):{kind:'replacement',start:today(),fuelStart:8};if(!r)return;
  const opt=(o,v)=>Object.entries(o).map(([k,t])=>`<option value="${k}" ${String(v)===String(k)?'selected':''}>${t}</option>`).join('');
  openModal(id?'פרטי הרכב הזמני':'רכב חלופי או השכרה',`<form id="rf"><p class="small muted" style="margin-top:0">${id?'':'לתאונה, למוסך, לחופשה בחו״ל או לרכב שאול. כל מה שתרשום בזמן הזה (דלק, הוצאות, ק״מ) יישמר לרכב הזמני, וההיסטוריה של הרכב שלך תישאר נקייה. בהחזרה תקבל סיכום.'}</p>
   <div class="fgrid">
   <div class="field full"><label for="rK">סוג</label><select id="rK">${opt(RENT_KIND,r.kind)}</select></div>
   <div class="field"><label for="rMk">יצרן</label><input type="text" id="rMk" value="${esc(r.make||'')}" placeholder="יונדאי"></div>
   <div class="field"><label for="rMd">דגם</label><input type="text" id="rMd" value="${esc(r.model||'')}" placeholder="i20"></div>
   <div class="field"><label for="rP">מספר רישוי</label><input type="text" id="rP" value="${esc(r.plate||'')}" inputmode="numeric"></div>
   <div class="field"><label for="rCo">חברה / ממי</label><input type="text" id="rCo" value="${esc(r.company||'')}" placeholder="שלמה SIXT, הביטוח…"></div>
   <div class="field"><label for="rS">מתאריך</label><input type="date" id="rS" value="${esc(r.start||today())}" required></div>
   <div class="field"><label for="rE">החזרה עד</label><input type="date" id="rE" value="${esc(r.end||'')}"></div>
   <div class="field"><label for="rO">ק״מ בקבלה</label><input type="number" id="rO" value="${esc(r.startOdo??'')}" inputmode="numeric"></div>
   <div class="field"><label for="rFl">דלק בקבלה</label><select id="rFl">${FUEL_LVL.map(([v,t])=>`<option value="${v}" ${n(r.fuelStart)===v?'selected':''}>${t}</option>`).join('')}</select></div>
   <div class="field"><label for="rPd">מחיר ליום (₪)</label><input type="number" id="rPd" value="${esc(r.pricePerDay??'')}" step="0.01" placeholder="0 אם על חשבון הביטוח"></div>
   <div class="field"><label for="rDd">השתתפות עצמית (₪)</label><input type="number" id="rDd" value="${esc(r.deductible??'')}"></div>
   <div class="field"><label for="rPh">טלפון לשירות</label><input type="tel" id="rPh" value="${esc(r.phone||'')}"></div>
   <div class="field"><label for="rCl">מספר תביעה / הזמנה</label><input type="text" id="rCl" value="${esc(r.claimNo||'')}"></div>
   ${id?'':photoPicker('rPh0','תמונות של הרכב בקבלה (שריטות ומכות קיימות)')}
   ${!id&&S.car&&!S.car.temp&&!S.car.example?`<div class="field full" id="rAccBox"><label class="toggle"><input type="checkbox" id="rAcc"> לרשום תאונה ב${esc(carName(S.car))} (חשוב להערכת שווי בעתיד)</label></div>`:''}
   <div class="field full"><label for="rN">הערות</label><textarea id="rN" placeholder="כיסוי ביטוחי, מה כלול, איפה מחזירים…">${esc(r.note||'')}</textarea></div>
   </div>
   ${id&&(r.photosOut||[]).length?`<div class="rent-ph">${r.photosOut.map(f=>`<button type="button" class="rcpt" data-act="rcpt" data-id="${esc(f.id)}" data-type="${esc(f.type||'')}"><div class="img" style="background-image:url('${rcptSrc(f.id)}')"></div></button>`).join('')}</div>`:''}
   <div class="formacts"><button class="btn primary" type="submit">${I('check')}${id?'שמירה':'התחלת מצב רכב זמני'}</button><button class="btn ghost" type="button" data-act="close">ביטול</button></div></form>`,root=>{
    const ph=root.querySelector('#rPh0');if(ph)ph.onchange=()=>{root.querySelector('#rPh0N').textContent=ph.files.length?`${ph.files.length} תמונות נבחרו`:'';};
    const kSel=root.querySelector('#rK'),acc=root.querySelector('#rAcc');if(kSel&&acc){const sync=()=>{acc.checked=kSel.value==='replacement'&&!id;};kSel.onchange=sync;sync();}
    root.querySelector('#rf').onsubmit=async e=>{e.preventDefault();const btn=e.submitter||root.querySelector('button[type=submit]');busy(btn,true);
      try{const d={kind:fv(root,'rK'),make:fv(root,'rMk'),model:fv(root,'rMd'),plate:fv(root,'rP'),company:fv(root,'rCo'),start:fv(root,'rS')||today(),end:fv(root,'rE')||'',
          startOdo:n(fv(root,'rO')),fuelStart:n(fv(root,'rFl')),pricePerDay:n(fv(root,'rPd')),deductible:n(fv(root,'rDd')),phone:fv(root,'rPh'),claimNo:fv(root,'rCl'),note:fv(root,'rN')};
        if(d.end&&d.end<d.start){busy(btn,false);toast('תאריך ההחזרה לפני תאריך הקבלה');shake(root.querySelector('#rE').closest('.field'));return;}
        if(id){await updRec('rental',id,d);closeModal();toast('נשמר');return;}
        const photos=await uploadMany(ph);
        const from=S.car&&!S.car.temp?S.car.id:mainCarId();
        const ref=await addRec('rental',Object.assign(d,{active:true,photosOut:photos,fromCar:from,odometer:d.startOdo||0}));
        const rid=ref&&ref.id;if(!rid)throw new Error('no id');
        if(acc&&acc.checked){const c=S.cars.find(x=>x.id===from);if(c){const list=Array.isArray(c.accidents)?c.accidents:[];await updRec('garage',c.id,{accidents:[...list,{id:'a'+Date.now(),date:d.start,severity:'claim',desc:'תאונה, רכב חלופי'+(d.company?` מ${d.company}`:''),claimNo:d.claimNo||''}]});}}
        // reminders for the temporary car: the return date, and filling up before it
        if(d.end){const prevCar=CAR;CAR='rent:'+rid;
          try{await addRec('reminder',{title:'החזרת '+(RENT_KIND[d.kind]||'הרכב'),kind:'doc',once:true,docKey:'rent:return',intervalKm:null,intervalDays:Math.max(1,daysBetween(d.start,d.end)),lastDate:d.start,lastKm:null,history:[],note:d.company||''});
            if(n(d.fuelStart)>=6&&daysBetween(d.start,d.end)>=1)await addRec('reminder',{title:'לתדלק לפני ההחזרה ('+lvlName(d.fuelStart)+')',kind:'check',once:true,docKey:'rent:fuel',intervalKm:null,intervalDays:Math.max(1,daysBetween(d.start,d.end)-1),lastDate:d.start,lastKm:null,history:[],note:''});
          }finally{CAR=prevCar;}}
        closeModal();switchCar('rent:'+rid);toast('מצב רכב זמני הופעל');
      }catch(err){console.error(err);busy(btn,false);toast('השמירה נכשלה');}};
  });
}

function rentalReturnSheet(id){
  const r=RAW.rental.find(x=>x.id===id);if(!r)return;
  const kmNow=Math.max(odo()||0,n(r.odometer)||0,n(r.startOdo)||0);
  openModal('החזרת הרכב',`<form id="rr"><p class="small muted" style="margin-top:0">כמה פרטים אחרונים, ונשמור סיכום. כדאי לצלם את הרכב בהחזרה, כדי שיהיה תיעוד אם יגיע חיוב על נזק או על דלק.</p>
   <div class="fgrid">
   <div class="field"><label for="rrD">תאריך החזרה</label><input type="date" id="rrD" value="${today()}" required></div>
   <div class="field"><label for="rrO">ק״מ בהחזרה</label><input type="number" id="rrO" value="${kmNow||''}" inputmode="numeric"></div>
   <div class="field"><label for="rrF">דלק בהחזרה</label><select id="rrF">${FUEL_LVL.map(([v,t])=>`<option value="${v}" ${n(r.fuelStart)===v?'selected':''}>${t}</option>`).join('')}</select></div>
   <div class="field"><label for="rrX">חיובים נוספים (₪)</label><input type="number" id="rrX" step="0.01" placeholder="דלק, נזק, ביטוח"></div>
   ${photoPicker('rrP','תמונות של הרכב בהחזרה')}
   <div class="field full" id="rrW" role="status"></div>
   </div>
   <div class="formacts"><button class="btn primary" type="submit">${I('check')}סיום והחזרה</button><button class="btn ghost" type="button" data-act="close">ביטול</button></div></form>`,root=>{
    const f=root.querySelector('#rrF'),w=root.querySelector('#rrW');const warn=()=>{w.innerHTML=n(f.value)<n(r.fuelStart)?`<div class="banner warn" style="margin:0"><span>קיבלת את הרכב עם ${esc(lvlName(r.fuelStart))} מכל ואתה מחזיר עם ${esc(lvlName(f.value))}. חברות השכרה גובות על דלק חסר מחיר גבוה בהרבה מהתחנה.</span></div>`:'';};f.onchange=warn;warn();
    const ph=root.querySelector('#rrP');ph.onchange=()=>{root.querySelector('#rrPN').textContent=ph.files.length?`${ph.files.length} תמונות נבחרו`:'';};
    root.querySelector('#rr').onsubmit=async e=>{e.preventDefault();const btn=root.querySelector('button[type=submit]');busy(btn,true,'מסיים…');
      try{const photos=await uploadMany(ph);
        const upd={active:false,returnedAt:fv(root,'rrD')||today(),endOdo:n(fv(root,'rrO')),fuelEnd:n(fv(root,'rrF')),extraCost:n(fv(root,'rrX'))||0,photosIn:photos};
        await updRec('rental',id,upd);
        for(const x of rentRecords(id).reminder)await delRec('reminder',x.id).catch(()=>{});
        const done=Object.assign({},r,upd),c=rentCost(done);
        CAR=r.fromCar&&S.cars.some(x=>x.id===r.fromCar)?r.fromCar:mainCarId();try{localStorage.setItem('cj-car',CAR);}catch(x){}applyCar();render();
        rentalSummary(done,c);
      }catch(err){console.error(err);busy(btn,false);toast('השמירה נכשלה');}};
  });
}
function rentalSummary(r,c){
  c=c||rentCost(r);const drove=n(r.endOdo)&&n(r.startOdo)?n(r.endOdo)-n(r.startOdo):0;
  openModal('סיכום הרכב הזמני',`<div class="stack" style="gap:14px">
    <div class="est-hero"><div class="eyebrow">${esc(RENT_KIND[r.kind]||'רכב זמני')} · ${esc(rentName(r))}</div><div class="est-big num">${ils(c.total)}</div><div class="small muted">${fmtD(r.start)} – ${fmtD(r.returnedAt||r.end||today())} · ${c.days} ימים</div></div>
    <table class="gov-t"><tbody>
      <tr><th>נסעת</th><td>${drove>0?km(drove)+' ק״מ':'—'}</td></tr>
      <tr><th>השכרה</th><td>${ils(c.rent)}${n(r.pricePerDay)?` (${ils(r.pricePerDay)} ליום)`:''}</td></tr>
      <tr><th>דלק</th><td>${ils(c.fuel)} · ${c.fills} תדלוקים</td></tr>
      <tr><th>הוצאות אחרות</th><td>${ils(c.exp)}</td></tr>
      <tr><th>דלק בקבלה / בהחזרה</th><td>${esc(lvlName(r.fuelStart))} / ${esc(lvlName(r.fuelEnd))}</td></tr>
      ${drove>0&&c.total?`<tr><th>עלות לק״מ</th><td>${ils2(c.total/drove)}</td></tr>`:''}
    </tbody></table>
    <p class="small muted" style="margin:0">הסיכום והתמונות נשמרים. אפשר לראות אותם שוב בכפתור הרכב ← ״רכבים זמניים קודמים״.${r.kind==='replacement'?' אם הביטוח צריך לכסות את העלות, אפשר להעביר להם את הסיכום.':''}</p>
    <div class="formacts"><button class="btn primary" data-act="close">סגירה</button></div></div>`);
}
function rentalHistorySheet(){
  const past=RAW.rental.filter(r=>!r.active).sort((a,b)=>(b.start||'').localeCompare(a.start||''));
  openModal('רכבים זמניים קודמים',`<div class="stack" style="gap:10px">${past.map(r=>{const c=rentCost(r);return `<button type="button" class="caropt" data-rsum="${esc(r.id)}"><div class="ic">${I('car')}</div><div style="min-width:0;flex:1"><b>${esc(rentName(r))}</b><span>${esc(RENT_KIND[r.kind]||'')} · ${fmtD(r.start)} · ${c.days} ימים · ${ils(c.total)}</span></div></button>`;}).join('')||'<div class="empty">אין עדיין</div>'}</div>`,root=>{
    root.querySelectorAll('[data-rsum]').forEach(b=>b.onclick=()=>{const r=RAW.rental.find(x=>x.id===b.dataset.rsum);if(r)rentalSummary(r);});});
}
document.addEventListener('click',e=>{const b=e.target.closest('[data-act^="rent"]');if(!b)return;const a=b.dataset.act,id=b.dataset.id;
  if(a==='rentNew')rentalSheet();else if(a==='rentEdit')rentalSheet(id);else if(a==='rentReturn')rentalReturnSheet(id);else if(a==='rentHist')rentalHistorySheet();
  else if(a==='rentGo'){if($('#ov').hidden===false)closeModal();switchCar('rent:'+id);}
  else if(a==='rentLeave'){const r=RAW.rental.find(x=>'rent:'+x.id===CAR);switchCar(r&&r.fromCar&&S.cars.some(x=>x.id===r.fromCar)?r.fromCar:mainCarId());}});
