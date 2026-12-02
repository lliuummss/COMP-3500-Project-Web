import { requireRole } from '../domain/rules.js';
import { OrderValidationError } from '../domain/order-input.js';

// MVC Controller: translate HTTP input to service calls, then choose a View or redirect.
export function createWebController({auth,courier,admin,pages}) {
  const must=(req,role)=>requireRole(req.user,role);
  const go=(res,path)=>res.redirect(path);
  return {
    home: (req,res)=>res.render('home',{title:'Track parcel',result:null}),
    track: (req,res)=>res.render('home',{title:'Track parcel',result:courier.track(req.body.tracking_no,req.body.last_four)}),
    registerForm: (req,res)=>res.render('register',{title:'Sender registration'}),
    register: (req,res)=>{ const user=auth.register(req.body); req.session.userId=user.id; go(res,'/sender'); },
    loginForm: (req,res)=>res.render('login',{title:'Log in'}),
    login: (req,res)=>{ const user=auth.login(req.body.email,req.body.password); req.session.userId=user.id; go(res,'/dashboard'); },
    logout: (req,res)=>req.session.destroy(()=>res.redirect('/')),
    dashboard: (req,res)=>{
      if (!req.user) return go(res,'/login');
      const role=['Sender','Dispatcher','Rider','Administrator'].find(item=>req.user.roles.includes(item));
      go(res,({Sender:'/sender',Dispatcher:'/dispatcher',Rider:'/rider',Administrator:'/admin'})[role]||'/');
    },
    senderHome: (req,res)=>res.render('sender',{title:'Your delivery hub',...pages.senderHome(req.user)}),
    notifications: (req,res)=>{ must(req,'Sender'); res.render('notifications',{title:'Delivery updates',notices:courier.notifications(req.user)}); },
    quote: (req,res)=>res.json(pages.quote(req.user,req.query.weight_kg)),
    orderForm: (req,res)=>{ must(req,'Sender'); res.render('new-order',{title:'Create order',...pages.orderForm()}); },
    senderOrders: (req,res)=>res.render('my-orders',{title:'My orders',...pages.senderOrders(req.user,req.query.q,req.query.type)}),
    createOrder: (req,res)=>{
      must(req,'Sender');
      try { const order=courier.create(req.user,req.body); go(res,`/sender/orders/${order.id}`); }
      catch (error) {
        if (!(error instanceof OrderValidationError)) throw error;
        res.status(422).render('new-order',{title:'Create order',...pages.orderForm(error.values,error.errors)});
      }
    },
    senderOrder: (req,res)=>res.render('order',{title:'Order details',...pages.senderOrder(req.user,req.params.id)}),
    pay: (req,res)=>{ courier.mockPay(req.user,req.params.id); go(res,`/sender/orders/${req.params.id}`); },
    cancel: (req,res)=>{ courier.cancel(req.user,req.params.id); go(res,`/sender/orders/${req.params.id}`); },
    openDispute: (req,res)=>{ courier.openDispute(req.user,req.params.id,req.body); go(res,`/sender/orders/${req.params.id}`); },
    dispatcherHome: (req,res)=>res.render('dispatcher',{title:'Dispatch',...pages.dispatchHome(req.user)}),
    dispatchManage: (req,res)=>res.render('dispatch-manage',pages.dispatchManage(req.user,req.params.id)),
    disputes: (req,res)=>res.render('disputes',{title:'Customer disputes',...pages.disputes(req.user)}),
    dispute: (req,res)=>res.render('dispute-manage',{title:'Review dispute',...pages.dispute(req.user,req.params.id)}),
    resolveDispute: (req,res)=>{ courier.resolveDispute(req.user,req.params.id,req.body); go(res,'/dispatcher/disputes'); },
    dispatchList: (req,res)=>res.render('dispatch-list',pages.dispatchList(req.user,req.params.view)),
    assign: (req,res)=>{ must(req,'Dispatcher'); const was=courier.get(req.params.id).status; courier.assign(req.user,req.params.id,req.body.rider_id,req.body.reason); go(res,was==='PAID'?'/dispatcher/assign':'/dispatcher/reassign'); },
    resolveFailure: (req,res)=>{ courier.resolveFailure(req.user,req.params.id,req.body); go(res,'/dispatcher/issues'); },
    riderHome: (req,res)=>res.render('rider',{title:'My delivery tasks',...pages.riderTasks(req.user)}),
    riderAction: (req,res)=>{ courier.riderAction(req.user,req.params.id,req.params.action,req.body); go(res,'/rider'); },
    adminHome: (req,res)=>res.render('admin',{title:'Staff and storage points',granted:req.query.granted==='1',...pages.adminHome(req.user)}),
    grantStaffForm: (req,res)=>{ must(req,'Administrator'); res.render('grant-staff',{title:'Authorize existing account'}); },
    createStaff: (req,res)=>{ admin.createStaff(req.user,req.body); go(res,'/admin'); },
    grantStaff: (req,res)=>{ admin.grantStaff(req.user,req.body); go(res,'/admin?granted=1'); },
    toggleStaff: (req,res)=>{ admin.toggleStaff(req.user,req.params.id); go(res,'/admin'); },
    createPoint: (req,res)=>{ admin.createPoint(req.user,req.body); go(res,'/admin'); },
    updatePoint: (req,res)=>{ admin.updatePoint(req.user,req.params.id,req.body); go(res,'/admin'); },
    collections: (req,res)=>{ must(req,'Administrator'); res.render('collections',{title:'Confirm parcel collection',confirmed:req.query.confirmed==='1'}); },
    confirmCollection: (req,res)=>{ must(req,'Administrator'); courier.confirmCollection(req.user,req.body.tracking_no,req.body.pickup_code); go(res,'/admin/collections?confirmed=1'); }
  };
}
