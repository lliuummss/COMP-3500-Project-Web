import { createWebController } from '../controllers/web.js';

const wrap=fn=>(req,res,next)=>Promise.resolve().then(()=>fn(req,res)).catch(next);

// Routes only map URLs to controller actions.
export function registerRoutes(app,services) {
  const c=createWebController(services);
  const routes=[
    ['get','/',c.home],['post','/track',c.track],
    ['get','/register',c.registerForm],['post','/register',c.register],
    ['get','/login',c.loginForm],['post','/login',c.login],['post','/logout',c.logout],
    ['get','/dashboard',c.dashboard],
    ['get','/sender',c.senderHome],['get','/sender/notifications',c.notifications],
    ['get','/sender/quote',c.quote],['get','/sender/orders/new',c.orderForm],
    ['get','/sender/orders',c.senderOrders],['post','/sender/orders',c.createOrder],
    ['get','/sender/orders/:id',c.senderOrder],['post','/sender/orders/:id/pay',c.pay],
    ['post','/sender/orders/:id/cancel',c.cancel],['post','/sender/orders/:id/disputes',c.openDispute],
    ['get','/dispatcher',c.dispatcherHome],['get','/dispatcher/orders/:id/manage',c.dispatchManage],
    ['get','/dispatcher/disputes',c.disputes],['get','/dispatcher/disputes/:id',c.dispute],
    ['post','/dispatcher/disputes/:id/resolve',c.resolveDispute],
    ['get','/dispatcher/:view',c.dispatchList],['post','/dispatcher/orders/:id/assign',c.assign],
    ['post','/dispatcher/orders/:id/resolve',c.resolveFailure],
    ['get','/rider',c.riderHome],['post','/rider/orders/:id/:action',c.riderAction],
    ['get','/admin',c.adminHome],['get','/admin/staff',c.grantStaffForm],
    ['post','/admin/staff',c.createStaff],['post','/admin/staff/grant',c.grantStaff],
    ['post','/admin/staff/:id/toggle',c.toggleStaff],
    ['post','/admin/points',c.createPoint],['post','/admin/points/:id',c.updatePoint],
    ['get','/admin/collections',c.collections],['post','/admin/collections',c.confirmCollection]
  ];
  for (const [method,path,handler] of routes) app[method](path,wrap(handler));
}
