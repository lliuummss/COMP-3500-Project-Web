import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { openDatabase } from '../src/db/index.js';
import { hashPassword } from '../src/services/auth.js';

test('web controllers render each role page and enforce access after login', async t => {
  const db=openDatabase(':memory:');
  const {app,store,courier}=createApp({db,sessionSecret:'integration-session-secret'});
  for (const role of ['Sender','Dispatcher','Rider','Administrator'])
    store.users.create(role,`${role.toLowerCase()}@test.com`,'91234567',hashPassword('Demo1234!'),role);
  const server=app.listen(0,'127.0.0.1');
  t.after(()=>new Promise(resolve=>server.close(()=>{db.close();resolve();})));
  await new Promise(resolve=>server.once('listening',resolve));
  const base=`http://127.0.0.1:${server.address().port}`;

  async function signIn(role) {
    const form=await fetch(`${base}/login`);
    const html=await form.text();
    const csrf=html.match(/name="_csrf" value="([^"]+)"/)?.[1];
    assert.ok(csrf,'login form contains CSRF token');
    const cookie=form.headers.get('set-cookie').split(';')[0];
    const response=await fetch(`${base}/login`,{method:'POST',redirect:'manual',headers:{cookie,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({_csrf:csrf,email:`${role.toLowerCase()}@test.com`,password:'Demo1234!'})});
    assert.equal(response.status,302);
    return cookie;
  }
  async function page(cookie,path,expected) {
    const response=await fetch(`${base}${path}`,{headers:{cookie},redirect:'manual'});
    assert.equal(response.status,200,`${path} returns a page`);
    assert.match(await response.text(),expected);
  }

  const sender=await signIn('Sender');
  await page(sender,'/sender/orders/new',/Create order/);
  await page(sender,'/sender/orders',/My orders/);
  const orderForm=await (await fetch(`${base}/sender/orders/new`,{headers:{cookie:sender}})).text();
  const orderCsrf=orderForm.match(/name="_csrf" value="([^"]+)"/)?.[1];
  const create=await fetch(`${base}/sender/orders`,{method:'POST',redirect:'manual',headers:{cookie:sender,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({
    _csrf:orderCsrf,pickup_district:'Eastern',pickup_address:'1 Test Street',dropoff_district:'Sha Tin',dropoff_address:'2 Test Road',item_category:'Documents',item_description:'Course notes',weight_kg:'0.5',recipient_name:'Lee',recipient_phone:'98765432'
  })});
  assert.equal(create.status,302);
  assert.match(create.headers.get('location'),/^\/sender\/orders\/\d+$/);
  await page(sender,create.headers.get('location'),/Order details/);
  assert.equal((await fetch(`${base}/admin`,{headers:{cookie:sender}})).status,403);
  const dispatcher=await signIn('Dispatcher');
  await page(dispatcher,'/dispatcher/assign',/Assign orders/);
  const orderId=Number(create.headers.get('location').split('/').at(-1));
  courier.mockPay(store.user(1),orderId);
  store.users.grantRole(2,'Rider');
  await page(dispatcher,'/dispatcher/assign',new RegExp(store.order(orderId).tracking_no));
  const manage=await (await fetch(`${base}/dispatcher/orders/${orderId}/manage`,{headers:{cookie:dispatcher}})).text();
  assert.doesNotMatch(manage,/<option value="2">/,'Dispatcher is not offered as their own Rider');
  const dispatchCsrf=manage.match(/name="_csrf" value="([^"]+)"/)?.[1];
  assert.ok(dispatchCsrf);
  const forged=await fetch(`${base}/dispatcher/orders/${orderId}/assign`,{method:'POST',redirect:'manual',headers:{cookie:dispatcher,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({_csrf:dispatchCsrf,rider_id:'2'})});
  assert.equal(forged.status,403,'forged self-assignment is rejected by the server');
  assert.equal(store.order(orderId).status,'PAID');
  const rider=await signIn('Rider');
  await page(rider,'/rider',/My delivery tasks/);
  const administrator=await signIn('Administrator');
  await page(administrator,'/admin',/Staff and storage points/);
});
