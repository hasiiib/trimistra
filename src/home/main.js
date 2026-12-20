import {availability,sourceLink} from '../section-planner/availability.js';

const link=document.querySelector('a[href="/section-planner/"]'),dialog=document.getElementById('soon');
const ready=availability().catch(()=>({soon:null})); // the planner's own page explains a failed load

link.addEventListener('click',async event=>{
 if(event.button||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
 event.preventDefault();
 const {soon}=await ready;
 if(!soon){location.href=link.href;return}
 const text=document.getElementById('soonText');
 document.getElementById('soonTitle').textContent=soon.title;
 text.textContent=soon.text;
 if(soon.source)text.append(' ',sourceLink(soon.source));
 dialog.showModal();
});
dialog.addEventListener('click',event=>{if(event.target===dialog)dialog.close()});
document.getElementById('soonClose').addEventListener('click',()=>dialog.close());
