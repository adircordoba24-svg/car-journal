/* ---------- electric cars: charging log ----------
   A charge is a fuel record with kind:'charge' (kWh instead of liters), so it counts in costs, reports and backups
   like a fill-up. Electric cars see only charging; plug-in hybrids see both. */
const isEV=c=>/חשמל/.test(String(c?.fuelType||''));
const hasPlug=c=>isEV(c)||/פלאג/.test(String(c?.fuelType||''));
const isCharge=r=>r&&r.kind==='charge';
const CH_PLACE={home:'בבית',public:'עמדה ציבורית',work:'בעבודה',fast:'טעינה מהירה'};
const fuelOnly=()=>S.fuel.filter(r=>!isCharge(r));
const charges=()=>S.fuel.filter(isCharge);

// kWh per 100 km between charges that have an odometer reading: energy put in at a charge = energy used since the one before
function chargeStats(){
  const all=charges();if(!all.length)return null;
  const pts=all.filter(r=>n(r.odo)&&n(r.kwh)).sort((a,b)=>a.odo-b.odo);
  const series=[];let tk=0,te=0;
  for(let i=1;i<pts.length;i++){const d=pts[i].odo-pts[i-1].odo;if(d>0&&d<2000){series.push({id:pts[i].id,date:pts[i].date,odo:pts[i].odo,kwh100:pts[i].kwh/d*100,km:d});tk+=d;te+=n(pts[i].kwh);}}
  const kwh=all.reduce((s,r)=>s+(n(r.kwh)||0),0),cost=all.reduce((s,r)=>s+(n(r.total)||0),0);
  const home=all.filter(r=>r.place==='home').reduce((s,r)=>s+(n(r.kwh)||0),0);
  return {n:all.length,kwh,cost,avg:tk?te/tk*100:null,perKm:tk&&te?(cost*(te/kwh))/tk:null,homeShare:kwh?home/kwh:0,series};
}

function chargeForm(id,pre){
  const r=id?S.fuel.find(x=>x.id===id):Object.assign({date:today(),odo:'',place:'home'},pre||{});
  openModal(id?'עריכת טעינה':'טעינה חדשה',`<form id="chf"><div class="fgrid">
   <div class="field"><label for="chD">תאריך</label><input type="date" id="chD" value="${esc(r.date)}" required></div>
   <div class="field"><label for="chO">מד אוץ (ק״מ)</label><input type="number" id="chO" inputmode="numeric" value="${esc(r.odo??'')}" placeholder="אחרון: ${km(odo())}"></div>
   <div class="field"><label for="chK">כמה קוט״ש נטענו</label><input type="number" step="0.1" id="chK" inputmode="decimal" value="${esc(r.kwh??'')}" required></div>
   <div class="field"><label for="chT">סכום ששולם (₪)</label><input type="number" step="0.01" id="chT" inputmode="decimal" value="${esc(r.total??'')}"></div>
   <div class="field"><label for="chP">מחיר לקוט״ש (₪)</label><input type="number" step="0.001" id="chP" inputmode="decimal" value="${esc(r.pricePerKwh??'')}"></div>
   <div class="field"><label for="chW">איפה נטען</label><select id="chW">${Object.entries(CH_PLACE).map(([k,v])=>`<option value="${k}" ${r.place===k?'selected':''}>${v}</option>`).join('')}</select></div>
   <div class="field"><label for="chA">סוללה לפני (%)</label><input type="number" id="chA" min="0" max="100" inputmode="numeric" value="${esc(r.socFrom??'')}"></div>
   <div class="field"><label for="chB">סוללה אחרי (%)</label><input type="number" id="chB" min="0" max="100" inputmode="numeric" value="${esc(r.socTo??'')}"></div>
   <div class="field full"><label for="chS">עמדה או חברה</label><input type="text" id="chS" value="${esc(r.station||'')}" placeholder="אפקון, EVcharge, Tesla…"></div>
   ${fileField('קבלה','chFile')}
   <div class="field full"><label for="chN">הערה</label><input type="text" id="chN" value="${esc(r.note||'')}"></div>
  </div><div class="formacts"><button class="btn primary" type="submit">${I('check')}שמירה</button><button class="btn ghost" type="button" data-act="close">ביטול</button></div></form>`,root=>{
    const getFile=wireFile(root,'chFile');
    const K=root.querySelector('#chK'),T=root.querySelector('#chT'),P=root.querySelector('#chP');
    const calc=src=>{const k=n(K.value),t=n(T.value),p=n(P.value);
      if(src!=='p'&&k&&t)P.value=(t/k).toFixed(3);else if(src==='p'&&p&&k)T.value=(p*k).toFixed(2);};
    K.oninput=()=>calc('k');T.oninput=()=>calc('t');P.oninput=()=>calc('p');
    // a home charge with no price: use the last home price the user entered
    if(!id&&!n(P.value)){const last=charges().filter(x=>x.place==='home'&&n(x.pricePerKwh)).sort((a,b)=>(b.date||'').localeCompare(a.date||''))[0];if(last)P.placeholder=nf2.format(last.pricePerKwh);}
    root.querySelector('#chf').onsubmit=async e=>{e.preventDefault();const btn=e.submitter||root.querySelector('[type=submit]');busy(btn,true);
      try{const pct=v=>{const x=n(v);return x==null?null:Math.max(0,Math.min(100,x));};
        const data={kind:'charge',date:fv(root,'chD'),odo:n(fv(root,'chO')),kwh:n(fv(root,'chK')),total:n(fv(root,'chT')),pricePerKwh:n(fv(root,'chP'))||n(P.placeholder),
          place:fv(root,'chW'),socFrom:pct(fv(root,'chA')),socTo:pct(fv(root,'chB')),station:fv(root,'chS'),note:fv(root,'chN'),liters:null};
        if(!data.total&&data.kwh&&data.pricePerKwh)data.total=+(data.kwh*data.pricePerKwh).toFixed(2);
        const f=getFile();if(f){const rc=await uploadReceipt(f);if(rc)data.receipt=rc;}
        if(id)await updRec('fuel',id,data);else await addRec('fuel',data);
        await bumpOdo(data.odo);closeModal();toast('הטעינה נשמרה');
      }catch(err){console.error(err);busy(btn,false);toast('השמירה נכשלה. בדוק את החיבור ונסה שוב');}};
  });
}

function chargeSection(){
  const st=chargeStats(),rows=charges().sort((a,b)=>(b.date||'').localeCompare(a.date||'')||(b.odo||0)-(a.odo||0));
  const m=new Map((st?.series||[]).map(x=>[x.id,x.kwh100]));
  return `<section class="kpis" style="margin-top:0">
    <div class="card kpi"><div class="eyebrow">קוט״ש ל־100 ק״מ</div><div class="v">${st&&st.avg?nf1.format(st.avg):'—'}</div><div class="d">${st&&st.avg?`${nf1.format(100/st.avg)} ק״מ לקוט״ש`:'נדרשות שתי טעינות עם קילומטראז׳'}</div></div>
    <div class="card kpi"><div class="eyebrow">אנרגיה שנטענה</div><div class="v">${km(st?.kwh||0)}<small>קוט״ש</small></div><div class="d">${st?st.n:0} טעינות</div></div>
    <div class="card kpi"><div class="eyebrow">עלות הטעינות</div><div class="v">${ils(st?.cost||0)}</div><div class="d">${st&&st.kwh?`ממוצע ${ils2(st.cost/st.kwh)} לקוט״ש`:''}</div></div>
    <div class="card kpi"><div class="eyebrow">עלות לק״מ</div><div class="v">${st&&st.perKm?'₪'+nf2.format(st.perKm):'—'}</div><div class="d">${st&&st.kwh?`${Math.round(st.homeShare*100)}% נטען בבית`:''}</div></div>
  </section>
  <section class="card" style="margin-top:16px"><div class="card-head"><h2>קוט״ש ל־100 ק״מ לאורך זמן</h2><span class="small muted">בין טעינות</span></div>${lineChart((st?.series||[]).slice(-14).map(x=>({label:fmtD(x.date).replace(/\s?\d{2}$/,''),y:x.kwh100})),{unit:'קוט״ש ל־100 ק״מ',empty:'הגרף יופיע אחרי עוד טעינה עם קילומטראז׳'})}</section>
  <section class="card" style="margin-top:16px"><div class="card-head"><h2>יומן טעינות</h2></div>
  ${rows.length?`<div class="tablewrap"><table class="ledger"><thead><tr><th>תאריך</th><th>איפה</th><th>קוט״ש</th><th>סכום</th><th>סוללה</th><th>ל־100 ק״מ</th><th>מד אוץ</th><th></th></tr></thead><tbody>
  ${rows.map(r=>`<tr><td data-label="תאריך">${fmtD(r.date)}</td><td class="wrap">${esc(CH_PLACE[r.place]||'—')}${r.station?` · ${esc(r.station)}`:''}</td><td class="n" data-label="קוט״ש">${n(r.kwh)?nf1.format(r.kwh):'—'}</td><td class="n" data-label="סכום">${n(r.total)?ils2(r.total):'—'}</td><td class="n" data-label="סוללה">${r.socFrom!=null||r.socTo!=null?`<bdi>${r.socFrom??'?'}%–${r.socTo??'?'}%</bdi>`:'—'}</td><td class="n" data-label="ל־100 ק״מ">${m.has(r.id)?nf1.format(m.get(r.id)):'—'}</td><td class="n" data-label="מד אוץ">${n(r.odo)?km(r.odo):'—'}</td><td><div class="rowacts">${rcptChip(r.receipt)}<button class="mini" data-act="chargeForm" data-id="${r.id}" aria-label="עריכה">${I('edit')}</button><button class="mini" data-act="del" data-col="fuel" data-id="${r.id}" aria-label="מחיקה">${I('trash')}</button></div></td></tr>`).join('')}
  </tbody></table></div>`:`<div class="empty"><b>אין טעינות עדיין</b>רשום טעינה ראשונה: כמה קוט״ש נטענו, כמה שילמת ואיפה</div>`}</section>`;
}

function vCharge(){
  return `<div class="sec-title"><h2>טעינה וצריכה</h2><button class="btn primary" data-act="chargeForm">${I('plus')}טעינה חדשה</button></div>${chargeSection()}`;
}

function evKpi(short){
  const st=chargeStats();
  return `<div class="card kpi"><div class="eyebrow">קוט״ש ל־100 ק״מ</div><div class="v">${st&&st.avg?nf1.format(st.avg):'—'}${short?'':'<small>ממוצע</small>'}</div><div class="d">${st&&st.avg?(short?'ממוצע':`${st.n} טעינות`):'אחרי 2 טעינות עם ק״מ'}</div>${!short&&st&&st.series.length>1?spark(st.series.slice(-10).map(x=>x.kwh100)):''}</div>`;
}

// the floating button: charging for an electric car
const _arEv=afterRender;afterRender=function(){_arEv();const f=document.querySelector('.fab');if(!f)return;const ev=isEV(S.car);
  if(f.dataset.ev===String(ev))return;f.dataset.ev=String(ev);f.dataset.act=ev?'chargeForm':'fuelQuick';
  f.innerHTML=`${I(ev?'battery':'fuel')}<span>${ev?'טעינה':'תדלוק'}</span>`;f.setAttribute('aria-label',ev?'טעינה חדשה':'תדלוק חדש');};
