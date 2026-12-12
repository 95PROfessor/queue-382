const cfg=window.QUEUE_CONFIG;
const form=$('account-form');
let mode='register',auth,db,api={},stop=[],generation=0,working=false,connected=false;
function setMode(next){
 mode=next;const login=next==='login',finish=next==='finish';
 $('authSubmit').textContent=login?'Войти':finish?'Отправить заявку':'Зарегистрироваться';
 $('modeLogin').setAttribute('aria-pressed',String(login));$('modeRegister').setAttribute('aria-pressed',String(!login));
 $('modeLogin').parentElement.hidden=finish;$('authHint').hidden=login;
 $('regRole').disabled=login;$('roleLabel').hidden=login;
 $('regPass').disabled=finish;$('regPass').parentElement.hidden=finish;
 $('regPass').autocomplete=login?'current-password':'new-password'
}
$('modeLogin').onclick=()=>{setMode('login');$('authMessage').textContent=''};
$('modeRegister').onclick=()=>{setMode('register');$('authMessage').textContent=''};
async function accountAddress(input){
 const value=input.normalize('NFKC').trim().replace(/\s+/gu,' ').toLowerCase();
 if(!value)throw Error('Введите имя, логин или ник.');
 if(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)){
  if(value.endsWith('@login.queue382.invalid'))throw Error('Введите свой логин.');
  return value
 }
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
 return Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')+'@login.queue382.invalid'
}
function message(e){
 const labels={'auth/invalid-credential':'Проверьте логин и пароль.','auth/email-already-in-use':'Этот логин уже зарегистрирован.','auth/weak-password':'Выберите более длинный пароль.','auth/too-many-requests':'Попробуйте позднее.','auth/network-request-failed':'Проверьте интернет-соединение.'};
 return labels[e.code]||e.message||'Ошибка соединения'
}
async function post(type,params={}){
 const token=await auth.currentUser.getIdToken();
 const res=await fetch(cfg.endpoint,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({...params,type,token})});
 if(!res.ok)throw Error('Google не ответил. Обновите очередь перед повтором.');
 const data=await res.json();if(!data.ok)throw Error(data.error);return data
}
window.send=async(type,params={},version=state.version)=>{
 if(working||!connected)return false;
 working=true;
 try{await post(type,{...params,version});$('msg').textContent='Изменение сохранено.';return true}
 catch(e){$('msg').textContent=message(e);if(!state.base.length||!$('rosterPanel').open)render();return false}
 finally{working=false}
};
function drawRequests(){
 const panel=$('requests');panel.replaceChildren();
 for(const [uid,request] of Object.entries(requests)){
  if(request.rejected||request.removed)continue;
  const row=document.createElement('div'),label=document.createElement('b'),roles=document.createElement('select'),accept=document.createElement('button');
  const reject=document.createElement('button');
  row.className='delegate';label.textContent=request.name+' · заявка';
  roles.setAttribute('aria-label','Подтверждаемая роль');roles.append(option('helper','Помощник'),option('driver','Машинист'));roles.value=request.role;
  accept.textContent='Подтвердить';accept.onclick=()=>send('approve',{uid,role:roles.value});
  reject.textContent='Отклонить';reject.onclick=()=>send('reject',{uid});
  row.append(label,roles,accept,reject);panel.append(row)
 }
}
function clearView(){
 stop.splice(0).forEach(fn=>fn());actor=null;log=[];requests={};connected=false;
 $('privateApp').hidden=true;$('booking').hidden=true;$('rosterPanel').open=false;$('access').open=false;
 $('roster').replaceChildren();$('history').replaceChildren();$('msg').textContent='';$('authMessage').textContent='';
}
function gate(text){form.hidden=true;$('privateApp').hidden=true;$('gate').hidden=false;$('gateText').textContent=text}
function observe(path,callback,g,limited=false){
 const r=api.ref(db,path);const q=limited?api.query(r,api.limitToLast(100)):r;
 stop.push(api.onValue(q,s=>{if(g===generation)callback(s.val())},()=>{if(g===generation)gate('Доступ к данным закрыт. Проверьте подключение и права профиля.')}));
}
function session(user){
 const g=++generation;clearView();$('logout').hidden=!user;$('sync').hidden=true;
 if(!user){form.hidden=false;$('gate').hidden=true;setMode('login');return}
 gate('Проверяем доступ…');
 let attached=false,started=false;
 observe('members/'+user.uid,member=>{
  if(!member){
   if(attached){session(user);return}
   if(started)return;
   started=true;
   post('activateOwner').then(data=>{
    if(g!==generation||attached||data.activated)return;
    observe('requests/'+user.uid,request=>{
     if(attached)return;
     if(request?.removed)gate('Доступ к бригаде отозван.');
     else if(request?.rejected)gate('Заявка отклонена.');
     else if(request)gate('Заявка на роль «'+(request.role==='driver'?'Машинист':'Помощник')+'» ожидает подтверждения.');
     else if(!working){$('gate').hidden=true;form.hidden=false;setMode('finish')}
    },g)
   }).catch(()=>{if(g===generation&&!attached)gate('Не удалось проверить доступ. Выйдите и войдите снова.')});return
  }
  if(attached)return;attached=true;actor=member.id;
  observe('.info/connected',online=>{connected=online===true;$('sync').hidden=connected;$('sync').textContent=connected?'':'Нет связи. Изменения временно недоступны.'},g);
  observe('crew',raw=>{
   if(!raw)return;state=JSON.parse(raw);admins=state.admins;form.hidden=$('gate').hidden=true;$('privateApp').hidden=false;render();drawRequests()
  },g);
  observe('history',v=>{log=Object.values(v||{});if(!$('privateApp').hidden){$('history').replaceChildren(...log.slice().reverse().map(historyItem));if(!log.length)$('history').textContent='Действий пока нет.'}},g,true);
  if(actor===owner)observe('requests',v=>{requests=v||{};drawRequests()},g)
 },g)
}
form.onsubmit=async e=>{
 e.preventDefault();if(working)return;
 if(!auth){$('authMessage').textContent='Для подключения требуется конфигурация Firebase и Google Apps Script.';return}
 working=true;$('authSubmit').disabled=true;const intent=mode;
 const name=$('regEmail').value.trim(),role=$('regRole').value;
 try{
  if(intent!=='login'&&(!name||name.length>40||!['driver','helper'].includes(role)))throw Error('Введите имя и выберите роль.');
  if(intent==='register')await api.createUserWithEmailAndPassword(auth,await accountAddress(name),$('regPass').value);
  if(intent==='login')await api.signInWithEmailAndPassword(auth,await accountAddress(name),$('regPass').value);
  $('regPass').value='';
  if(intent!=='login')await post('register',{name,role});
  session(auth.currentUser)
 }catch(e){form.hidden=false;$('gate').hidden=true;if(auth.currentUser)setMode('finish');$('authMessage').textContent=message(e)}
 finally{working=false;$('authSubmit').disabled=false}
};
setMode('login');
if(cfg?.firebase?.databaseURL&&cfg?.firebase?.apiKey&&cfg.endpoint){
 try{
  const base='https://www.gstatic.com/firebasejs/11.10.0/';
  const [app,a,d]=await Promise.all(['firebase-app.js','firebase-auth.js','firebase-database.js'].map(file=>import(base+file)));
  api={...a,...d};const instance=app.initializeApp(cfg.firebase);auth=a.getAuth(instance);db=d.getDatabase(instance);
  $('logout').onclick=()=>a.signOut(auth);a.onAuthStateChanged(auth,session)
 }catch(e){$('authMessage').textContent='Не удалось подключиться к Firebase. Проверьте интернет и настройки проекта.'}
}
