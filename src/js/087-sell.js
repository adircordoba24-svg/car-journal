/* ---------- selling the car: what it is worth, accidents and damage, and handing the history to the buyer ---------- */
const ACC_SEV={cosmetic:'נזק קל (שריטות, פח)',claim:'תאונה עם תביעת ביטוח',structural:'נזק לשלדה / מבני'};
const OWN_TYPE=t=>{t=String(t||'');return /ליסינג|החכר/.test(t)?'leasing':/השכר/.test(t)?'rental':/חבר|מסחר/.test(t)?'company':/סוחר/.test(t)?'dealer':/פרטי/.test(t)?'private':'';};
const OWN_NAME={leasing:'ליסינג',rental:'השכרה',company:'חברה',dealer:'סוחר',private:'פרטי'};
async function govValue(c,force){
  const g=c.valueGov;
  if(!force&&g&&g.checkedAt&&daysBetween(g.checkedAt,today())<30)return g;
  if(!window.cjSB||String(c.plate||'').replace(/\D/g,'').length<7)return g||null;
  const r=await window.cjSB.functions.invoke('gov',{body:{action:'value',plate:c.plate}});
  if(r.error||!r.data||r.data.error)return g||null;
  const v=Object.assign({},r.data,{checkedAt:today()});await updRec('garage',c.id,{valueGov:v}).catch(()=>{});return v;
}
function serviceScore(){
  // a documented service roughly every 15,000 km or every year counts as a full history
  const svc=S.service.filter(r=>r.date&&!/איזון|צמיג|שטיפ/.test(r.title||''));
  const c=S.car||{},yr=n(c.year),age=yr?Math.max(1,new Date().getFullYear()-yr):null;
  if(!svc.length||!age)return {ok:false,count:svc.length,need:age?Math.max(1,Math.min(age,Math.ceil(odo()/15000))):null};
  const need=Math.max(1,Math.min(age,Math.ceil(odo()/15000)));
  return {ok:svc.length>=need*0.8,count:svc.length,need};
}
function valuate(c,g,o){
  // o: {newPrice (₪, manual if no official price), hands, prevTypes[]}
  const yr=n(c.year);const age=yr?Math.max(0,(Date.now()-new Date(yr,6,1))/(365.25*864e5)):null; // a model year counts from mid-year
  const levi=n(o.levi);
  const base=levi||n(o.newPrice)||n(g&&g.newPrice);if(!base||(age===null&&!levi))return null;
  // depreciation in Israel: about 15% in the first year, then about 9% a year, slowing to 7% after six years, never under 12%
  // with a Levi Yitzhak price the market already counts age, mileage, owners and ownership type
  let v=levi?levi:base*(age<=1?1-0.15*age:0.85*Math.pow(0.91,Math.min(age,6)-1)*Math.pow(0.93,Math.max(0,age-6)));
  if(!levi)v=Math.max(v,base*0.12);
  const f=[];const add=(label,pct)=>{if(Math.abs(pct)<0.001)return;f.push({label,pct});};
  const kmNow=odo(),expKm=Math.max(1,age)*15000,diff=(kmNow-expKm)/10000;
  if(!levi&&kmNow&&age>=0.5)add(diff>0?`קילומטראז׳ גבוה מהממוצע (${km(kmNow)} מול כ־${km(expKm)})`:`קילומטראז׳ נמוך מהממוצע (${km(kmNow)} מול כ־${km(expKm)})`,diff>0?-Math.min(0.2,diff*0.02):Math.min(0.08,-diff*0.015));
  const hands=n(o.hands)||1;if(!levi&&hands>1)add(`${hands} ידיים`,-Math.min(0.12,(hands-1)*0.03));
  const types=o.prevTypes||[];
  if(levi){}else if(types.includes('rental'))add('היה רכב השכרה',-0.1);else if(types.includes('leasing'))add('היה רכב ליסינג',-0.07);else if(types.includes('company'))add('היה רכב חברה',-0.04);
  const acc=Array.isArray(c.accidents)?c.accidents:[];
  const nc=acc.filter(a=>a.severity==='cosmetic').length,ncl=acc.filter(a=>a.severity==='claim').length,ns=acc.filter(a=>a.severity==='structural').length;
  if(ns)add('נזק לשלדה',-0.18);
  if(ncl)add(ncl===1?'תאונה עם תביעה':`${ncl} תאונות עם תביעה`,-Math.min(0.15,ncl*0.07));
  if(nc)add(nc===1?'נזק קל':`${nc} נזקים קלים`,-Math.min(0.05,nc*0.02));
  const sv=serviceScore();if(sv.ok)add(`היסטוריית טיפולים מלאה ומתועדת (${sv.count} טיפולים)`,0.03);
  const rc=(Array.isArray(c.recalls)?c.recalls:[]).filter(r=>r.exact).length;if(rc)add('ריקול פתוח (מתקנים בחינם אצל היבואן לפני המכירה)',-0.01);
  const mult=f.reduce((m,x)=>m*(1+x.pct),1);v*=mult;
  const spread=levi?0.04:n(o.newPrice)&&!(g&&g.newPrice)?0.09:0.06;
  const r500=x=>Math.round(x/500)*500;
  return {base,age,value:r500(v),low:r500(v*(1-spread)),high:r500(v*(1+spread)),ask:r500(v*(1+spread)*1.03),factors:f,manualBase:!(g&&g.newPrice),levi:!!levi};
}
function valuationSheet(){
  const c=S.car;if(!c||c.example||c.temp){toast('אין עדיין רכב להערכה');return;}
  let g=c.valueGov||null,ai=c.valueAI&&daysBetween(c.valueAI.at,today())<=30?c.valueAI:null;
  const owners=()=>(g&&Array.isArray(g.owners)?g.owners:[]).filter(o=>OWN_TYPE(o.type)!=='dealer');
  const st={newPrice:n(c.newPrice)||'',hands:n(c.hands)||'',levi:c.levi&&daysBetween(c.levi.at,today())<=60?n(c.levi.price)||'':''};
  const draw=root=>{
    const own=owners(),types=[...new Set(own.slice(0,-1).map(o=>OWN_TYPE(o.type)).filter(Boolean))];
    const hands=n(st.hands)||own.length||1;
    const v=valuate(c,g,{newPrice:st.newPrice,hands,prevTypes:types,levi:st.levi});
    const box=root.querySelector('#valOut');
    if(!v){box.innerHTML=`<div class="banner" style="margin:0"><span>${n(c.year)?'לא מצאתי במאגר הממשלתי את מחיר הרכב כשהיה חדש. כתוב אותו למטה (מופיע בדרך כלל במחירון היבואן או בחוזה הקנייה), ואחשב.':'חסרה שנת הייצור של הרכב. אפשר להוסיף אותה בעריכת פרטי הרכב.'}</span></div>`;return;}
    box.innerHTML=`<div class="val-prices"><div><span>מינימום</span><b>${ils(v.low)}</b></div><div class="main"><span>שווי משוער</span><b>${ils(v.value)}</b></div><div><span>מחיר לבקש</span><b>${ils(v.ask)}</b></div></div>
      <p class="small muted" style="margin:8px 0 0">כדאי לפרסם ב<b>${ils(v.ask)}</b>, להשאיר מקום למשא ומתן, ולא לרדת מתחת ל־${ils(v.low)}.</p>
      ${ai?`<div class="est-ai" style="margin-top:12px"><div class="eyebrow">${I('spark')} חוות דעת הסוכן · ${fmtD(ai.at)}</div><div class="num" style="font-size:18px;margin:4px 0">${ils(ai.low)}–${ils(ai.high)}</div>${ai.note?`<p class="small" style="margin:0">${esc(ai.note)}</p>`:''}</div>`:''}
      <div class="eyebrow" style="margin:14px 0 4px">איך חישבתי</div>
      <div class="val-f">${v.levi?`<div class="row"><span>מחירון לוי יצחק (לפי הדגם והקילומטראז׳)</span><span class="p">${ils(v.base)}</span></div>`:`<div class="row"><span>מחיר כשהיה חדש${v.manualBase?' (לפי מה שכתבת)':' (מחירון היבואן, משרד התחבורה)'}</span><span class="p">${ils(v.base)}</span></div>
        <div class="row"><span>ירידת ערך לפי גיל (${nf1.format(v.age)} שנים)</span><span class="p down" dir="ltr">${Math.round((v.value/ (v.factors.reduce((m,x)=>m*(1+x.pct),1))/v.base-1)*100)}%</span></div>`}
        ${v.factors.map(x=>`<div class="row"><span>${esc(x.label)}</span><span class="p ${x.pct>0?'up':'down'}" dir="ltr">${x.pct>0?'+':''}${Math.round(x.pct*100)}%</span></div>`).join('')}</div>`;
  };
  const acc=Array.isArray(c.accidents)?c.accidents:[];
  openModal(`כמה שווה ה${carName(c)}?`,`<div class="stack" style="gap:14px">
    <p class="small muted" style="margin:0">הערכה לפי מחיר הדגם כשהיה חדש, הגיל, הקילומטראז׳, מספר הידיים וסוג הבעלות, תאונות, והטיפולים שמתועדים ביומן.</p>
    <div id="valOut" role="status"><div class="small muted">${PUMP}בודק במאגר משרד התחבורה…</div></div>
    <div class="field"><label for="vLevi">מחיר לוי יצחק (₪)</label><input type="number" id="vLevi" inputmode="numeric" value="${esc(st.levi)}" placeholder="לא חובה">
      <div class="small muted" style="margin-top:4px">הכי מדויק: בודקים באפליקציה או באתר של לוי יצחק לפי הדגם והקילומטראז׳, ומקלידים כאן. אני מוסיף את השקלול של תאונות והיסטוריית הטיפולים.</div></div>
    <details class="im-map"><summary>פרטים שמשפיעים על המחיר</summary><div class="fgrid" style="margin-top:10px">
      <div class="field"><label for="vNP">מחיר כשהיה חדש (₪)</label><input type="number" id="vNP" inputmode="numeric" value="${esc(st.newPrice)}" placeholder="${g&&g.newPrice?esc(String(g.newPrice)):'לפי מחירון היבואן'}"></div>
      <div class="field"><label for="vH">מספר ידיים</label><input type="number" id="vH" inputmode="numeric" min="1" max="12" value="${esc(st.hands)}" placeholder="לפי משרד התחבורה"></div>
      <div class="field full"><div class="small muted" id="vOwn"></div></div>
    </div></details>
    <div><div class="card-head" style="margin:0"><h3 style="margin:0;font-size:15px">תאונות ונזקים</h3><button type="button" class="link" id="vAcc">${acc.length?'עריכה':'הוספה'}</button></div>
      <div class="small muted">${acc.length?acc.map(a=>`${fmtD(a.date)}: ${esc(ACC_SEV[a.severity]||'')}`).join(' · '):'לא נרשמו תאונות.'}</div></div>
    <div class="formacts">${sample?`<button class="btn" id="vAi">${I('spark')}חוות דעת מהסוכן</button>`:''}<button class="btn primary" data-act="transfer">${I('send')}מכרתי: העברת ההיסטוריה</button><button class="btn ghost" data-act="close">סגירה</button></div>
    <p class="small muted" style="margin:0">הערכה בלבד, לא שומה ולא מחירון רשמי. כדאי להשוות ל<a href="https://carlistprice.mot.gov.il/" target="_blank" rel="noopener">מחירון של משרד התחבורה</a> (לפי עסקאות אמיתיות) ולמודעות של רכבים דומים. לפני קנייה, הקונה צריך לבדוק את הרכב במכון בדיקה.</p></div>`,root=>{
    const showOwn=()=>{const own=owners();root.querySelector('#vOwn').innerHTML=own.length?`לפי משרד התחבורה: ${own.length} ידיים (${own.map(o=>esc(OWN_NAME[OWN_TYPE(o.type)]||o.type||'')).filter(Boolean).join(', ')}).`:'משרד התחבורה לא החזיר היסטוריית בעלויות. אפשר לכתוב את מספר הידיים.';};
    const np=root.querySelector('#vNP'),vh=root.querySelector('#vH'),lv=root.querySelector('#vLevi');
    lv.oninput=()=>{st.levi=n(lv.value)||'';draw(root);};lv.onchange=()=>updRec('garage',c.id,{levi:n(lv.value)?{price:n(lv.value),at:today(),km:Math.round(odo())}:null}).catch(()=>{});
    np.oninput=()=>{st.newPrice=n(np.value)||'';draw(root);};vh.oninput=()=>{st.hands=n(vh.value)||'';draw(root);};
    np.onchange=()=>updRec('garage',c.id,{newPrice:n(np.value)||null}).catch(()=>{});vh.onchange=()=>updRec('garage',c.id,{hands:n(vh.value)||null}).catch(()=>{});
    root.querySelector('#vAcc').onclick=()=>accidentsSheet();
    govValue(c).then(x=>{if(!root.isConnected)return;g=x||g;draw(root);showOwn();}).catch(()=>{if(root.isConnected){draw(root);showOwn();}});
    const b=root.querySelector('#vAi');if(b)b.onclick=async()=>{busy(b,true,'בודק את השוק…');
      try{const own=owners();const res=await sample.json(`אתה שמאי רכב מנוסה בשוק הרכב המשומש בישראל. העריך בכמה אפשר למכור היום את הרכב, במחירי ${new Date().getFullYear()}.
רכב: ${c.make||''} ${c.model||''} ${(c.gov&&c.gov.trim)||''} שנת ${c.year||'לא ידוע'}, דלק ${c.fuelType||''}, קילומטראז׳ ${Math.round(odo())}.
ידיים: ${n(st.hands)||own.length||'לא ידוע'}. בעלויות קודמות: ${own.map(o=>o.type).join(', ')||'לא ידוע'}.
תאונות: ${(Array.isArray(c.accidents)?c.accidents:[]).map(a=>ACC_SEV[a.severity]).join(', ')||'לא נרשמו'}.
טיפולים מתועדים: ${serviceScore().count}. ${g&&g.newPrice?`מחיר מחירון כשהיה חדש: ${g.newPrice} ₪.`:n(st.newPrice)?`מחיר כשהיה חדש לפי המשתמש: ${st.newPrice} ₪.`:''}
קח בחשבון את שמירת הערך של הדגם הזה בישראל, הביקוש לו ובעיות ידועות שלו.
החזר JSON בלבד: {"low":number,"high":number,"note":string}. note עד 35 מילים: מה משפיע על המחיר של הדגם הזה ומה כדאי להכין לפני המכירה.`,{modelTier:'default'});
        const lo=n(res&&res.low),hi=n(res&&res.high);if(!lo||!hi||hi<lo)throw new Error('bad');
        ai={at:today(),low:Math.round(lo/500)*500,high:Math.round(hi/500)*500,note:String(res.note||'').slice(0,260)};await updRec('garage',c.id,{valueAI:ai}).catch(()=>{});
        busy(b,false);draw(root);
      }catch(err){busy(b,false);toast(err&&['quota_exceeded','service_down'].includes(err.code)?aiErr(err,'הגעת למכסה החודשית'):'הבדיקה לא הצליחה. נסה שוב.');}};
  });
}
function accidentsSheet(){
  const c=S.car;if(!c||c.temp)return;const list=Array.isArray(c.accidents)?[...c.accidents]:[];
  const rows=()=>list.map((a,i)=>`<div class="acc-row"><span>${fmtD(a.date)} · ${esc(ACC_SEV[a.severity]||'')}${a.desc?` · ${esc(a.desc)}`:''}</span><button type="button" class="btn sm ghost" data-accdel="${i}" aria-label="מחיקה">${I('trash')}</button></div>`).join('')||'<div class="small muted">לא נרשמו תאונות.</div>';
  openModal('תאונות ונזקים',`<div class="stack" style="gap:14px"><p class="small muted" style="margin:0">רישום כנה של תאונות עוזר להעריך את השווי, ונשמר רק אצלך. בהעברת הרכב לקונה הרישום עובר איתו, כמו שמופיע גם בבדיקה במכון.</p>
    <div id="accL">${rows()}</div>
    <form id="accF" class="fgrid"><div class="field"><label for="aD">תאריך</label><input type="date" id="aD" value="${today()}" required></div>
      <div class="field"><label for="aS">חומרה</label><select id="aS">${Object.entries(ACC_SEV).map(([k,t])=>`<option value="${k}">${t}</option>`).join('')}</select></div>
      <div class="field full"><label for="aT">מה קרה (לא חובה)</label><input type="text" id="aT" placeholder="פגוש אחורי, דלת ימין…"></div>
      <div class="formacts" style="grid-column:1/-1"><button class="btn primary" type="submit">${I('plus')}הוספה</button><button class="btn ghost" type="button" data-act="close">סיום</button></div></form></div>`,root=>{
    const save=async()=>{await updRec('garage',c.id,{accidents:list});root.querySelector('#accL').innerHTML=rows();bind();};
    const bind=()=>root.querySelectorAll('[data-accdel]').forEach(b=>b.onclick=async()=>{list.splice(+b.dataset.accdel,1);await save();});bind();
    root.querySelector('#accF').onsubmit=async e=>{e.preventDefault();list.push({id:'a'+Date.now(),date:fv(root,'aD'),severity:fv(root,'aS'),desc:fv(root,'aT')});await save();root.querySelector('#aT').value='';toast('נרשם');};
  });
}

/* handing the history to the buyer: a one-time code the buyer types (or opens as a link) in their own account */
const fmtCode=c=>String(c||'').replace(/(.{4})(?=.)/g,'$1-');
async function transferSheet(){
  const c=S.car;if(!c||c.example||c.temp){toast('אין רכב להעברה');return;}
  if(!window.cjSB){toast('צריך חיבור לאינטרנט');return;}
  let list=[];try{const r=await window.cjSB.from('car_transfers').select('code,created_at,expires_at,claimed_at,revoked').eq('car_id',c.id).order('created_at',{ascending:false});list=(r.data||[]).filter(x=>!x.revoked);}catch(e){}
  const claimed=list.find(x=>x.claimed_at),open=list.filter(x=>!x.claimed_at&&new Date(x.expires_at)>new Date());
  openModal('מכרתי את הרכב',`<div class="stack" style="gap:14px">
    ${claimed?`<div class="banner" style="margin:0"><span><b>הקונה קיבל את ההיסטוריה</b> ב־${fmtD(claimed.claimed_at.slice(0,10))}. אם כבר אין לך את הרכב, אפשר להסיר אותו מהחשבון שלך.</span>${S.cars.length>1?`<button class="btn sm" id="trDel">${I('trash')}הסרה</button>`:''}</div>`:''}
    <p style="margin:0">אם הקונה משתמש ביומן הרכב, הוא יכול לקבל את <b>כל ההיסטוריה של הרכב בלחיצה</b>: טיפולים, בדיקות שוטפות, תדלוקים, קילומטראז׳, תאונות ולוח הטיפולים. זה שווה לו, וזה עוזר לך למכור.</p>
    <ul class="hlp small" style="margin:0"><li><b>לא עובר:</b> הביטוח, המסמכים, הקבלות והתמונות, הדוחות והנקודות, ופרטי הנהג שלך.</li><li>ההיסטוריה נשארת גם אצלך עד שתמחק את הרכב.</li><li>הקוד חד פעמי ותקף 14 ימים.</li></ul>
    <label class="toggle"><input type="checkbox" id="trCost"> להעביר גם עלויות (כמה שילמת על טיפולים ותדלוקים)</label>
    <div class="formacts"><button class="btn primary" id="trGo">${I('send')}יצירת קוד העברה</button><button class="btn" data-act="valuation">${I('chart')}כמה הרכב שווה?</button><button class="btn ghost" data-act="close">סגירה</button></div>
    <div id="trOut"></div>
    ${open.length?`<div><div class="eyebrow" style="margin-bottom:6px">קודים פעילים</div>${open.map(x=>`<div class="sh-row"><span dir="ltr">${esc(fmtCode(x.code))}</span><span>עד ${fmtD(x.expires_at.slice(0,10))}</span><button class="btn sm ghost" data-trrev="${esc(x.code)}">ביטול</button></div>`).join('')}</div>`:''}</div>`,root=>{
    root.querySelectorAll('[data-trrev]').forEach(b=>b.onclick=async()=>{b.disabled=true;const r=await window.cjSB.rpc('revoke_car_transfer',{p_code:b.dataset.trrev});if(r.error){b.disabled=false;toast('הביטול נכשל');return;}b.closest('.sh-row').remove();toast('הקוד בוטל');});
    const del=root.querySelector('#trDel');if(del)del.onclick=()=>deleteCarSheet();
    const go=root.querySelector('#trGo');
    go.onclick=async()=>{busy(go,true,'מכין…');
      try{const r=await window.cjSB.rpc('create_car_transfer',{p_car:c.id,p_costs:root.querySelector('#trCost').checked});
        if(r.error||!r.data||r.data.error)throw new Error((r.data&&r.data.error)||'x');
        busy(go,false);go.hidden=true;const code=r.data.code,url=APP_URL+'#claim='+code;
        root.querySelector('#trOut').innerHTML=`<div class="stack" style="gap:10px"><div class="small muted">תן לקונה את הקוד, או שלח לו את הקישור. הוא נכנס עם החשבון שלו ביומן ומאשר.</div><div class="tr-code">${esc(fmtCode(code))}</div>
          <div class="formacts" style="margin:0">${navigator.share?`<button class="btn primary" id="trSend">${I('send')}שליחה לקונה</button>`:''}<button class="btn" id="trCopy">העתקת הקישור</button></div><div class="small muted">${r.data.count} רישומים יועברו.</div></div>`;
        root.querySelector('#trCopy').onclick=async()=>{try{await navigator.clipboard.writeText(url);toast('הקישור הועתק');}catch(e){toast(url);}};
        const sd=root.querySelector('#trSend');if(sd)sd.onclick=()=>navigator.share({title:'היסטוריית הרכב',text:`קוד להעברת ההיסטוריה של ה${carName(c)} ביומן הרכב: ${fmtCode(code)}`,url}).catch(()=>{});
      }catch(e){busy(go,false);toast(String(e.message)==='too_many'?'יצרת יותר מדי קודים היום':'לא הצלחתי ליצור קוד. ייתכן שהתכונה עוד לא הופעלה בשרת.');}};
  });
}
const CLAIM_ERR={not_found:'הקוד לא נמצא. כדאי לבדוק שהוקלד נכון.',claimed:'הקוד כבר נוצל.',expired:'פג תוקף הקוד. בקש מהמוכר קוד חדש.',own:'זה קוד שיצרת בעצמך. את הקוד צריך להזין הקונה בחשבון שלו.',car_limit:'הגעת למספר הרכבים המרבי בחשבון. אפשר למחוק רכב ישן ולנסות שוב.'};
function claimSheet(pre){
  if(!window.cjSB){toast('צריך חיבור לאינטרנט');return;}
  openModal('קבלת רכב עם היסטוריה',`<div class="stack" style="gap:14px"><p class="small muted" style="margin:0">קנית רכב ממי שמשתמש ביומן? הזן את הקוד שקיבלת ממנו, וכל ההיסטוריה של הרכב תיכנס לחשבון שלך כרכב חדש.</p>
    <div class="field"><label for="clC">קוד העברה</label><input type="text" id="clC" dir="ltr" autocomplete="off" autocapitalize="characters" value="${esc(fmtCode(pre||''))}" placeholder="XXXX-XXXX-XXXX"></div>
    <div id="clOut" role="status"></div>
    <div class="formacts"><button class="btn primary" id="clGo">${I('search')}בדיקת הקוד</button><button class="btn ghost" data-act="close">ביטול</button></div></div>`,root=>{
    const out=root.querySelector('#clOut'),go=root.querySelector('#clGo');let ok=null;
    go.onclick=async()=>{const code=root.querySelector('#clC').value;
      if(!ok){busy(go,true,'בודק…');const r=await window.cjSB.rpc('transfer_preview',{p_code:code}).catch(e=>({error:e}));busy(go,false);
        if(r.error||!r.data){out.innerHTML='<span class="small" style="color:var(--crit)">הבדיקה נכשלה. נסה שוב.</span>';return;}
        if(r.data.error){out.innerHTML=`<span class="small" style="color:var(--crit)">${esc(CLAIM_ERR[r.data.error]||'הקוד לא תקין')}</span>`;shake(root.querySelector('#clC').closest('.field'));return;}
        const d=r.data;ok=code;
        out.innerHTML=`<div class="est-hero"><div class="eyebrow">נמצא</div><div style="font-size:20px">${esc(d.name||'רכב')} ${esc(String(d.year||''))}</div><div class="small muted">${n(d.odometer)?km(d.odometer)+' ק״מ · ':''}${d.services} טיפולים · ${d.fuel} תדלוקים · ${d.reminders} תזכורות${d.since?` · מתועד מאז ${fmtD(d.since)}`:''}</div></div>`;
        go.innerHTML=`${I('check')}קבלת הרכב והיסטוריה`;return;}
      busy(go,true,'מעביר…');const r=await window.cjSB.rpc('claim_car_transfer',{p_code:ok}).catch(e=>({error:e}));
      if(r.error||!r.data||r.data.error){busy(go,false);out.innerHTML=`<span class="small" style="color:var(--crit)">${esc((r.data&&CLAIM_ERR[r.data.error])||'ההעברה נכשלה. נסה שוב.')}</span>`;return;}
      closeModal();try{if(window.cjRefresh)await window.cjRefresh();}catch(e){}
      if(S.cars.some(c=>c.id===r.data.car_id))switchCar(r.data.car_id);else{try{localStorage.setItem('cj-car',r.data.car_id);}catch(e){}}toast(`הרכב עבר אליך עם ${r.data.count} רישומים`);celebrate&&celebrate('הרכב החדש שלך ביומן 🎉');};
  });
}
// a link like …/#claim=CODE opens the claim window after sign-in
try{const m=location.hash.match(/^#claim=([A-Za-z0-9-]+)/);if(m){const code=m[1];history.replaceState(null,'',location.pathname);const t=setInterval(()=>{if(window.cjSB&&S.ready.size>=COLS.length){clearInterval(t);claimSheet(code);}},700);setTimeout(()=>clearInterval(t),60000);}}catch(e){}
document.addEventListener('click',e=>{const b=e.target.closest('[data-act="valuation"],[data-act="transfer"],[data-act="claim"],[data-act="accidents"]');if(!b)return;
  const a=b.dataset.act;if(a==='valuation')valuationSheet();else if(a==='transfer')transferSheet();else if(a==='claim')claimSheet();else accidentsSheet();});
