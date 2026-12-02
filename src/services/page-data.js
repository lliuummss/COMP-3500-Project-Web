import { fail, requireIndependentDispatcher, requireRole } from '../domain/rules.js';
import { pointIsOpen } from '../domain/storage-points.js';
import { DISTRICT_GROUPS } from '../domain/districts.js';
import { ORDER_FIELD_LABELS, ITEM_CATEGORIES } from '../domain/order-input.js';
import { INCIDENT_REASONS, DISPUTE_CATEGORIES } from '../domain/issues.js';
import { quoteForWeight } from '../domain/pricing.js';

const ORDER_GROUPS = [
  {key:'all',label:'All orders',statuses:null},
  {key:'payment',label:'Awaiting payment',statuses:['CREATED']},
  {key:'delivery',label:'In delivery',statuses:['PAID','ASSIGNED','PICKING_UP','PICKED_UP']},
  {key:'issue',label:'Delivery issue',statuses:['FAILED']},
  {key:'delivered',label:'Delivered',statuses:['DELIVERED']},
  {key:'cancelled',label:'Cancelled',statuses:['CANCELLED']}
];
const DISPATCH_VIEWS = {
  assign:{title:'Assign orders',statuses:['PAID'],description:'Paid orders waiting for a Rider.'},
  reassign:{title:'Change rider',statuses:['ASSIGNED','PICKING_UP'],description:'Orders you can reassign before pickup is confirmed.'},
  issues:{title:'Pickup and delivery issues',statuses:['FAILED'],description:'Rider-reported issues waiting for your decision.'}
};

// Read models collect data for a page. They enforce access before fetching records.
export function createPageData(store,courier,now=()=>new Date()) {
  return {
    orderForm(values={},errors={}) { return {districtGroups:DISTRICT_GROUPS,itemCategories:ITEM_CATEGORIES,formValues:values,formErrors:errors,fieldLabels:ORDER_FIELD_LABELS}; },
    quote(actor,weight) { requireRole(actor,'Sender'); return quoteForWeight(weight); },
    senderHome(actor) { requireRole(actor,'Sender'); return {noticeCount:courier.notifications(actor).length}; },
    senderOrders(actor,rawQuery,groupKey) {
      requireRole(actor,'Sender');
      const query=String(rawQuery||'').trim().toUpperCase().slice(0,40);
      const selected=ORDER_GROUPS.find(group=>group.key===groupKey)||ORDER_GROUPS[0];
      store.orders.expiredForSender(actor.id,now().toISOString()).forEach(courier.expire);
      const counts=Object.fromEntries(store.orders.senderStatusCounts(actor.id,query).map(row=>[row.status,row.count]));
      const orders=store.orders.senderList(actor.id,query,selected.statuses);
      const groups=ORDER_GROUPS.map(group=>({...group,count:group.statuses?group.statuses.reduce((total,status)=>total+(counts[status]||0),0):Object.values(counts).reduce((total,count)=>total+count,0)}));
      return {orders,query,groups,selected};
    },
    senderOrder(actor,id) {
      requireRole(actor,'Sender');
      const order=courier.get(id);
      if (order.sender_id!==actor.id) fail('You cannot view this order',403);
      return {order:courier.expire(order),events:store.events(order.id),payment:store.payments.byOrder(order.id),receipt:store.receipts.byOrder(order.id),collection:store.collections.byOrder(order.id),dispute:store.disputes.byOrder(order.id),canDispute:courier.canDispute(actor,order.id),disputeCategories:DISPUTE_CATEGORIES};
    },
    dispatchHome(actor) {
      requireRole(actor,'Dispatcher');
      const counts=Object.fromEntries(store.orders.dispatchCounts(actor.id).map(row=>[row.status,row.count]));
      return {counts:{assign:counts.PAID||0,reassign:(counts.ASSIGNED||0)+(counts.PICKING_UP||0),issues:counts.FAILED||0,disputes:store.disputes.openCount(actor.id)}};
    },
    dispatchManage(actor,id) {
      requireRole(actor,'Dispatcher');
      const order=store.orders.dispatchDetail(Number(id));
      if (!order||!['PAID','ASSIGNED','PICKING_UP','FAILED'].includes(order.status)) fail('This order is no longer available for dispatch',404);
      requireIndependentDispatcher(actor,order);
      const mode=order.status==='PAID'?'assign':order.status==='FAILED'?'issues':'reassign';
      const incident=mode==='issues'?store.incidents.openForOrder(order.id):null;
      const riders=store.users.activeRiders().filter(rider=>rider.id!==actor.id && rider.id!==order.sender_id && (mode==='assign'||rider.id!==order.current_rider_id));
      const points=mode==='issues'?store.points.activeInDistrict(order.dropoff_district).filter(point=>pointIsOpen(point,now())):[];
      return {title:mode==='assign'?'Assign a Rider':mode==='reassign'?'Change Rider':incident?.stage==='PICKUP'?'Resolve pickup issue':'Resolve delivery issue',order,mode,incident,riders,reasonLabels:INCIDENT_REASONS,points};
    },
    dispatchList(actor,view) {
      requireRole(actor,'Dispatcher');
      const config=DISPATCH_VIEWS[view]; if (!config) fail('Page not found',404);
      return {...config,orders:store.orders.dispatchList(config.statuses,actor.id),view};
    },
    disputes(actor) { requireRole(actor,'Dispatcher'); return {disputes:store.disputes.list(actor.id)}; },
    dispute(actor,id) { requireRole(actor,'Dispatcher'); const dispute=store.disputes.detail(Number(id)); if (!dispute) fail('Dispute not found',404); requireIndependentDispatcher(actor,courier.get(dispute.order_id)); return {dispute,categoryLabels:DISPUTE_CATEGORIES}; },
    riderTasks(actor) { requireRole(actor,'Rider'); return {orders:store.orders.riderTasks(actor.id),points:store.points.active().filter(point=>pointIsOpen(point,now())),incidentReasons:INCIDENT_REASONS}; },
    adminHome(actor) { requireRole(actor,'Administrator'); return {districtGroups:DISTRICT_GROUPS,staff:store.users.staff(),points:store.points.all()}; }
  };
}
