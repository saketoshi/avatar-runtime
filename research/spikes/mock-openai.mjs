import http from 'node:http';import fs from 'node:fs';
http.createServer((q,r)=>{let b='';q.on('data',d=>b+=d);q.on('end',()=>{
 fs.appendFileSync('mock-openai.log',JSON.stringify({m:q.method,u:q.url,b:b?JSON.parse(b):null})+'\n');
 if(q.url.endsWith('/models')){r.setHeader('content-type','application/json');return r.end(JSON.stringify({object:'list',data:[{id:'mock-1',object:'model'}]}))}
 r.setHeader('content-type','text/event-stream');const c=(d,f=null,u)=>r.write('data: '+JSON.stringify({id:'c1',object:'chat.completion.chunk',created:1,model:'mock-1',choices:[{index:0,delta:d,finish_reason:f}],...(u?{usage:u}:{})})+'\n\n');
 c({role:'assistant',content:'mock reply'});c({},'stop',{prompt_tokens:10,completion_tokens:2,total_tokens:12});r.end('data: [DONE]\n\n')})}).listen(8099,'127.0.0.1')
