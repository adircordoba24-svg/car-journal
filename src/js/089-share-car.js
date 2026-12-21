/* ---------- sharing a car with one more person ----------
   The owner sends an invite link. The other person opens it in the app (signed in to their own account) and accepts.
   Both then see and add fill-ups, services, expenses and reminders of that car. The data stays in the owner's account. */
const ownCars=()=>S.cars.filter(c=>!c.shared);
const shareInfo=c=>c&&window.cjShares?window.cjShares.info(c.id):null;

function shareBlock(){
  const c=S.car;if(!c||c.example||c.temp||!window.cjShares)return '';
  const i=shareInfo(c);
  const txt=!i?'משתפים את הרכב עם בן או בת זוג או בן משפחה. שניכם רואים ומוסיפים תדלוקים, טיפולים והוצאות.'
    :i.role==='member'?`${i.other?esc(i.other):'הבעלים'} שיתף איתך את הרכב.`
    :i.pending?'נשלחה הזמנה, ועוד לא אושרה.':`משותף עם ${esc(i.other||'אדם נוסף')}.`;
  return `<div class="car-share"><div class="eyebrow" style="margin-bottom:6px">שיתוף</div><p class="small muted" style="margin:0 0 8px">${txt}</p>
    <button type="button" class="btn block" data-act="shareCar">${I('link')}${!i?'שיתוף הרכב עם אדם נוסף':i.role==='member'?'יציאה מהשיתוף':i.pending?'שליחת ההזמנה שוב':'ניהול השיתוף'}</button></div>`;
}

async function shareCarSheet(){
  const c=S.car;if(!c||!window.cjShares)return;
  let i=shareInfo(c);
  if(i&&(i.role==='member'||!i.pending)){
    const mem=i.role==='member';
    openModal(mem?'יציאה מהשיתוף':'שיתוף הרכב',`<div class="stack" style="gap:14px">
      <p style="margin:0">${mem?`אחרי היציאה ה${esc(carName(c))} ייעלם מהיומן שלך. הרישומים נשארים אצל הבעלים, כולל מה שהוספת.`:`הרכב משותף עם <b dir="ltr">${esc(i.other||'')}</b>. אם תפסיק את השיתוף, הרכב ייעלם אצלו. כל הרישומים, כולל מה שהוא הוסיף, נשארים אצלך.`}</p>
      <div class="formacts"><button class="btn primary" id="shOff" style="background:var(--crit);border-color:var(--crit)">${I('trash')}${mem?'יציאה מהשיתוף':'הפסקת השיתוף'}</button><button class="btn ghost" data-act="close">ביטול</button></div></div>`,root=>{
      root.querySelector('#shOff').onclick=async e=>{busy(e.currentTarget,true);
        try{await window.cjShares.remove(i.id);closeModal();
          if(mem){const other=ownCars()[0];if(other)switchCar(other.id);}
          if(window.cjRefresh)await window.cjRefresh();toast(mem?'יצאת מהשיתוף':'השיתוף הופסק');
        }catch(x){busy(e.currentTarget,false);toast('הפעולה נכשלה, נסה שוב');}};
    });
    return;
  }
  openModal('שיתוף הרכב',`<div class="stack" style="gap:14px">
    <p style="margin:0">שולחים קישור לאדם אחד נוסף. הוא נכנס עם החשבון שלו ביומן הרכב, מאשר, ומאותו רגע שניכם רואים ומוסיפים תדלוקים, טיפולים, הוצאות, תזכורות וביטוח של ה${esc(carName(c))}.</p>
    <ul class="hlp"><li>הרישומים נשארים בחשבון שלך. אפשר להפסיק את השיתוף בכל רגע.</li><li>דוחות, פרטי הנהג והרכבים האחרים שלך לא משותפים.</li><li>הקישור טוב לשבעה ימים ולאדם אחד.</li></ul>
    <div id="shOut" class="stack" style="gap:10px"></div>
    <div class="formacts"><button class="btn primary" id="shMake">${I('link')}יצירת קישור הזמנה</button><button class="btn ghost" data-act="close">סגירה</button></div></div>`,root=>{
    root.querySelector('#shMake').onclick=async e=>{const b=e.currentTarget;busy(b,true,'יוצר קישור…');
      try{const r=await window.cjShares.invite(c.id);
        if(!r||r.error){busy(b,false);toast(r&&r.error==='already_shared'?'הרכב כבר משותף':'לא הצלחנו ליצור קישור');return;}
        const url=location.origin+location.pathname+'#join='+encodeURIComponent(r.token);
        const msg=`הוספתי אותך לרכב ${carName(c)} ביומן הרכב. פותחים את הקישור ונכנסים לחשבון:\n${url}`;
        b.hidden=true;
        root.querySelector('#shOut').innerHTML=`<div class="field"><label for="shUrl">קישור ההזמנה</label><input type="text" id="shUrl" dir="ltr" readonly value="${esc(url)}"></div>
          <div class="formacts" style="margin:0"><button class="btn primary" id="shCopy">${I('doc')}העתקה</button>${navigator.share?`<button class="btn" id="shSend">${I('send')}שליחה</button>`:''}</div>
          <p class="small muted" style="margin:0">בתוקף עד ${fmtD(String(r.expires_at||'').slice(0,10))}.</p>`;
        root.querySelector('#shCopy').onclick=async()=>{try{await navigator.clipboard.writeText(url);toast('הקישור הועתק');}catch(x){root.querySelector('#shUrl').select();}};
        const s=root.querySelector('#shSend');if(s)s.onclick=()=>navigator.share({text:msg}).catch(()=>{});
        render();
      }catch(x){busy(b,false);toast('לא הצלחנו ליצור קישור. בדוק את החיבור');}};
  });
}

// opening an invite link
async function joinShare(token){
  if(!window.cjShares)return;
  let p;try{p=await window.cjShares.preview(token);}catch(e){toast('לא הצלחנו לבדוק את ההזמנה');return;}
  if(!p||p.error){toast(p&&p.error==='own'?'זה קישור ששלחת בעצמך. שלח אותו לאדם השני':p&&p.error==='expired'?'תוקף ההזמנה פג. בקש קישור חדש':p&&p.error==='used'?'ההזמנה כבר אושרה':'ההזמנה לא נמצאה');return;}
  openModal('הזמנה לרכב משותף',`<div class="stack" style="gap:14px">
    <p style="margin:0"><b dir="ltr">${esc(p.owner||'')}</b> מזמין אותך לרכב <b>${esc(p.name||'')}</b>.</p>
    <p class="small muted" style="margin:0">תראה ותוסיף תדלוקים, טיפולים, הוצאות ותזכורות של הרכב. מה שתוסיף יישמר אצל הבעלים, והם יראו את כתובת המייל שלך.</p>
    <div class="formacts"><button class="btn primary" id="jnOk">${I('check')}אישור והוספת הרכב</button><button class="btn ghost" data-act="close">לא עכשיו</button></div></div>`,root=>{
    root.querySelector('#jnOk').onclick=async e=>{busy(e.currentTarget,true);
      try{const r=await window.cjShares.accept(token);if(!r||!r.ok){busy(e.currentTarget,false);toast('האישור נכשל');return;}
        closeModal();if(window.cjRefresh)await window.cjRefresh();switchCar('sh_'+r.id);toast(`${r.name||'הרכב'} נוסף ליומן שלך`);
      }catch(x){busy(e.currentTarget,false);toast('האישור נכשל, נסה שוב');}};
  });
}
// the token waits in this tab until the user is signed in and the data has loaded
try{const m=location.hash.match(/^#join=([\w%-]+)/);if(m){sessionStorage.setItem('cj-join',decodeURIComponent(m[1]));history.replaceState(null,'',location.pathname);}}catch(e){}
const _arShare=afterRender;afterRender=function(){_arShare();let tok=null;try{tok=sessionStorage.getItem('cj-join');}catch(e){}
  if(tok&&window.cjSB&&S.ready.size>=COLS.length){try{sessionStorage.removeItem('cj-join');}catch(e){}setTimeout(()=>joinShare(tok),300);}};
