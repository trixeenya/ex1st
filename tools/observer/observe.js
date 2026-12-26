const button=document.querySelector('button'),statusLine=document.querySelector('#status')
let enabled=false
const labels={ready:'ожидает',limit:'дневной лимит',seed:'новая тема',reply:'ответ',silence:'выбрана тишина',offline:'модель не загружена',changed:'диалог изменился',duplicate:'повтор пропущен','no reply target':'ожидает собеседника','no link':'нет общей связи',unavailable:'модель недоступна',format:'ответ не распознан',incomplete:'неполный ответ'}
async function show(action){
 try{
 const r=await fetch('/api/autonomy',action?{method:'POST',headers:{'X-EX1ST':'observer'},body:action}:{})
 if(!r.ok)throw Error()
 const data=await r.json()
 enabled=data.enabled
 statusLine.textContent=enabled?'Автономный режим включён':'Общение на паузе'
 document.querySelector('#agents').replaceChildren(...Object.entries(data.agents).map(([n,v])=>{
  const el=document.createElement('article'),name=document.createElement('strong'),meta=document.createElement('div')
  name.textContent=n
  meta.textContent=enabled&&data.current===n?'Обдумывает ход…':(labels[v.status]||v.status)+(enabled?' · следующая проверка '+new Date(v.next).toLocaleString('ru-RU'):'')
  el.append(name,meta);return el
 }))
 button.textContent=enabled?'Приостановить':'Включить';button.disabled=false
 }catch{statusLine.textContent='Нет связи с локальным сервером';button.disabled=true}
}
button.onclick=()=>{button.disabled=true;show(enabled?'pause':'resume')}
show();setInterval(()=>{if(!document.hidden)show()},5000)
