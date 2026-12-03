import test from 'node:test';
import assert from 'node:assert/strict';
import {fork} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

test('database sessions, staff accounts and verification survive a server restart', {timeout:180000}, async()=>{
  const directory=mkdtempSync(join(tmpdir(),'ethio-deployment-test-'));
  const runner=join(directory,'runner.mjs');
  const entry=pathToFileURL(join(process.cwd(),'server.js')).href;
  writeFileSync(runner,`
    process.on('message',message=>{
      if(message==='stop'){
        process.emit('SIGTERM');
        process.disconnect();
      }
    });
    await import(${JSON.stringify(entry)});
  `);
  const environment={
    ...process.env,DATABASE_URL:'',VERCEL:'',DEMO_MODE:'true',
    DEMO_DB:join(directory,'database'),PORT:'0',BIND_HOST:'127.0.0.1',
    STAFF_JSON:JSON.stringify([{id:'testadmin',name:'Test Administrator',role:'admin',password:'OriginalAdmin123!'}])
  };
  async function start(){
    const child=fork(runner,[],{env:environment,stdio:['ignore','pipe','pipe','ipc']});
    let errors='';
    child.stderr.on('data',data=>{errors+=data;});
    const url=await new Promise((resolve,reject)=>{
      let output='';
      child.stdout.on('data',data=>{
        output+=data;
        const match=output.match(/is listening at (http:\/\/[^\s]+)/);
        if(match)resolve(match[1].replace(/\/$/,''));
      });
      child.once('error',reject);
      child.once('exit',code=>reject(Error('Server exited '+code+': '+errors.slice(-1000))));
    });
    return {url,child};
  }
  async function stop(server){
    const exited=once(server.child,'exit');
    server.child.send('stop');
    const [code]=await exited;
    assert.equal(code,0);
  }
  let server=await start();
  async function request(path,body,cookie=''){
    const response=await fetch(server.url+'/api'+path,{
      method:body===undefined?'GET':'POST',
      headers:{'Content-Type':'application/json',Cookie:cookie},
      body:body===undefined?undefined:JSON.stringify(body)
    });
    return {code:response.status,body:await response.json().catch(()=>null),
      cookie:response.headers.get('set-cookie')?.split(';')[0] || cookie};
  }
  try{
    const admin=await request('/login',{user:'testadmin',password:'OriginalAdmin123!'});
    const other=await request('/login',{user:'testadmin',password:'OriginalAdmin123!'});
    assert.equal(admin.code,200);
    const staffDetails={id:'  A  ',name:'New Staff',role:'cashier',password:'StaffPassword123!'};
    const created=await request('/staff',staffDetails,admin.cookie);
    assert.equal(created.code,201);
    assert.equal(created.body.id,'a');
    assert.equal((await request('/staff',{...staffDetails,id:'a'},admin.cookie)).code,409);
    assert.equal((await request('/me/password',{currentPassword:'WrongPassword123!',newPassword:'UpdatedAdmin123!'},admin.cookie)).code,400);
    assert.equal((await request('/me/password',{currentPassword:'OriginalAdmin123!',newPassword:'UpdatedAdmin123!'},admin.cookie)).code,200);
    assert.equal((await request('/me',undefined,other.cookie)).code,401);
    assert.equal((await request('/me',undefined,admin.cookie)).code,200);
    assert.equal((await request('/shift/open',{},admin.cookie)).code,200);
    assert.equal((await request('/verify',{provider:'demo',reference:'DEMO-1001',expectedAmount:'1000'},admin.cookie)).body.status,'VERIFIED');
    await stop(server);
    server=await start();
    const profile=await request('/me',undefined,admin.cookie);
    assert.equal(profile.code,200);
    assert.deepEqual(Object.keys(profile.body).sort(),['id','name','role']);
    assert.equal((await request('/login',{user:'testadmin',password:'OriginalAdmin123!'})).code,401);
    assert.equal((await request('/login',{user:'testadmin',password:'UpdatedAdmin123!'})).code,200);
    assert.equal((await request('/verify',{provider:'demo',reference:'DEMO-1001',expectedAmount:'1000'},admin.cookie)).body.status,'DUPLICATE');
    const staff=await request('/login',{user:'  A  ',password:'StaffPassword123!'});
    assert.equal(staff.code,200);
    assert.equal(staff.body.role,'cashier');
    assert.equal((await request('/staff',undefined,staff.cookie)).code,403);
    assert.equal((await request('/logout',{},staff.cookie)).code,200);
    assert.equal((await request('/me',undefined,staff.cookie)).code,401);
  }finally{
    if(server.child.exitCode===null)await stop(server);
  }
});
