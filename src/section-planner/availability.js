const load=async name=>{
 const response=await fetch(`/data/${name}.json`,{cache:'no-cache'});
 if(!response.ok)throw Error('Course data is not available right now. Please try again later.');
 return response.json();
};
/** The section list, and what to tell students while it is not the upcoming trimester's. */
export async function availability(){
 const [data,status]=await Promise.all([load('sections'),load('status')]);
 if(data.sections.length&&data.trimester===status.upcoming)return {data,soon:null};
 const trimester=status.upcoming,problem=status.problems?.sections;
 return {data,soon:problem?{trimester,title:'Coming soon',text:`UIU has published the ${trimester} sections, but they could not be read automatically yet. Until then, see UIU’s notice:`,source:problem.source}
  :{trimester,title:'Coming soon',text:`UIU has not published the ${trimester} section and faculty list yet. Its website is checked every day, and Section Planner will open on its own once the list is out.`}};
}
export function sourceLink({url,title}){
 if(!/^https:\/\/([a-z]+\.)*uiu\.ac\.bd\//.test(url))return document.createTextNode(title);
 const a=document.createElement('a');a.href=url;a.target='_blank';a.rel='noreferrer';a.textContent=title;return a;
}
