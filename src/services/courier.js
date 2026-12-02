import { randomBytes, timingSafeEqual } from 'node:crypto';
import { fail, requireIndependentDispatcher, requireIndependentRider, requireRole, requireStatus, required } from '../domain/rules.js';
import { validateOrderInput } from '../domain/order-input.js';
import { quoteForWeight } from '../domain/pricing.js';
import { requireDeliveryPoint } from '../domain/storage-points.js';
import { INCIDENT_REASONS, DISPUTE_CATEGORIES, requireChoice, requireExplanation } from '../domain/issues.js';

export function createCourier(store, gateway, now = () => new Date()) {
  const stamp = () => now().toISOString();
  const notify = (order,audience,title,message) => store.notifications.add(order.id,audience,title,message,stamp());
  const change = (order, status, type, actor, note='') => {
    store.orders.setStatus(order.id,status);
    store.event(order.id,status,type,actor?.id ?? null,note);
    const messages={
      'dispatch.assign':['Rider assigned','A Rider has been assigned to your parcel.'],
      'dispatch.reassign':['Rider changed','A different Rider has been assigned to your parcel.'],
      'pickup.confirm':['Parcel picked up','Your parcel has been picked up and is on its way.'],
      'delivery.fail':['Delivery issue','The Rider reported a problem. A Dispatcher will review it.']
    };
    if (messages[type]) notify(order,'Sender',...messages[type]);
  };
  const get = id => { const order=store.orders.byId(Number(id)); if (!order) fail('Order not found',404); return order; };
  const expire = order => {
    if (order.status === 'CREATED' && now().getTime() >= Date.parse(order.expires_at)) {
      change(order,'CANCELLED','order.expire',null,'PAYMENT_TIMEOUT');
      return store.orders.byId(order.id);
    }
    return order;
  };
  const actorOrder = (actor,id) => { const o=get(id); if (o.sender_id !== actor.id) fail('You do not have permission to view this order',403); return o; };
  const recordDelivery = (order, actor, input, eventType) => {
    const point=requireDeliveryPoint(store.points.byId(Number(input.storage_point_id)),order.dropoff_district,now());
    const reference=required(input.evidence,'delivery receipt reference');
    store.orders.setPoint(order.id,point.id);
    store.receipts.add(order.id,point.id,actor.id,reference,stamp());
    change(order,'DELIVERED',eventType,actor,`Storage point ${point.name}; Receipt ${reference}`);
    const pickupCode=randomBytes(4).toString('hex').toUpperCase();
    store.collections.create(order.id,pickupCode);
    notify(order,'Recipient','Ready for collection',`Your parcel is ready at ${point.name}, ${point.address}. Show the pickup code at the point.`);
    notify(order,'Sender','Delivered to storage point',`Your parcel arrived at ${point.name}. The recipient can see a pickup code on the tracking page.`);
  };
  return {
    get, expire,
    canDispute(actor,id) {
      requireRole(actor,'Sender');
      const order=actorOrder(actor,id);
      const receipt=store.receipts.byOrder(order.id);
      return order.status==='DELIVERED' && !!receipt && now().getTime() <= Date.parse(receipt.delivered_at)+48*60*60_000;
    },
    openDispute(actor,id,input) {
      requireRole(actor,'Sender');
      return store.transaction(() => {
        const order=actorOrder(actor,id);
        if (!this.canDispute(actor,id)) fail('The 48-hour dispute window has closed');
        if (store.disputes.byOrder(order.id)) fail('A dispute already exists for this order');
        const category=requireChoice(input.category,DISPUTE_CATEGORIES,'issue type');
        const description=requireExplanation(input.description,'issue description');
        const disputeId=store.disputes.create(order.id,category,description,stamp());
        store.event(order.id,'DELIVERED','dispute.open',actor.id,DISPUTE_CATEGORIES[category]);
        notify(order,'Sender','Dispute submitted','A Dispatcher will review your issue.');
        return Number(disputeId);
      });
    },
    resolveDispute(actor,id,input) {
      requireRole(actor,'Dispatcher');
      return store.transaction(() => {
        const dispute=store.disputes.byId(Number(id));
        if (!dispute) fail('Dispute not found',404);
        if (dispute.status!=='OPEN') fail('This dispute has already been resolved');
        const outcome=requireChoice(input.outcome,{UPHELD:true,NOT_UPHELD:true},'outcome');
        const response=requireExplanation(input.response,'response');
        const order=get(dispute.order_id);
        requireIndependentDispatcher(actor,order);
        store.disputes.resolve(dispute.id,outcome,response,actor.id,stamp());
        store.event(order.id,'DELIVERED','dispute.resolve',actor.id,outcome);
        notify(order,'Sender','Dispute reviewed',`Decision: ${outcome==='UPHELD'?'Issue confirmed':'Issue not confirmed'}. See the order for the response.`);
        return store.disputes.byId(dispute.id);
      });
    },
    notifications(actor) {
      requireRole(actor,'Sender');
      return store.notifications.forSender(actor.id);
    },
    confirmCollection(actor,trackingNo,code) {
      requireRole(actor,'Administrator');
      return store.transaction(() => {
        const order=store.orders.byTracking(String(trackingNo||'').trim().toUpperCase());
        if (!order) fail('Parcel not found',404);
        requireStatus(order,'DELIVERED');
        const collection=store.collections.byOrder(order.id);
        if (!collection || collection.collected_at) fail('This parcel is not awaiting collection');
        const actual=Buffer.from(String(code||'').trim().toUpperCase());
        const expected=Buffer.from(collection.pickup_code);
        if (actual.length!==expected.length || !timingSafeEqual(actual,expected)) fail('Pickup code does not match');
        store.collections.confirm(order.id,stamp(),actor.id);
        store.event(order.id,'DELIVERED','collection.confirm',actor.id,'Recipient collected at storage point');
        notify(order,'Sender','Parcel collected','The recipient collected the parcel from the storage point.');
        notify(order,'Recipient','Collection confirmed','Your parcel has been collected.');
        return store.orders.byId(order.id);
      });
    },
    create(actor,input) {
      requireRole(actor,'Sender');
      const values=validateOrderInput(input);
      const recipientName=values.recipient_name;
      const recipientPhone=values.recipient_phone;
      const pickupDistrict=values.pickup_district;
      const pickup=values.pickup_address;
      const district=values.dropoff_district;
      const destination=values.dropoff_address;
      const price=quoteForWeight(values.weight_kg);
      const no='HK'+Date.now().toString(36).toUpperCase()+randomBytes(3).toString('hex').toUpperCase();
      const expires=new Date(now().getTime()+15*60_000).toISOString();
      return store.transaction(() => {
        const id=Number(store.orders.create([no,actor.id,recipientName,recipientPhone,pickupDistrict,pickup,district,destination,values.item_category,values.item_description,price.weightGrams,price.chargeableGrams,'CREATED',price.amountCents,expires]));
        store.payments.createPending(id,price.amountCents);
        store.event(id,'CREATED','order.create',actor.id);
        return store.orders.byId(id);
      });
    },
    mockPay(actor,id) {
      requireRole(actor,'Sender');
      const order=actorOrder(actor,id);
      return this.confirmPayment(gateway.pay(order.id,order.amount_cents));
    },
    cancel(actor,id) {
      requireRole(actor,'Sender');
      expire(actorOrder(actor,id));
      return store.transaction(() => {
        const order=actorOrder(actor,id);
        requireStatus(order,'CREATED','PAID','ASSIGNED','PICKING_UP');
        const payment=store.payments.byOrder(order.id);
        if (order.status==='CREATED') {
          if (payment.status!=='pending') fail('Payment state does not allow cancellation');
        } else {
          if (payment.status!=='succeeded') fail('Payment state does not allow a refund');
          const refund=gateway.refund(order.id,order.amount_cents);
          store.payments.markRefunded(order.id,refund.ref,stamp());
        }
        if (order.current_rider_id) {
          store.assignments.endActive(order.id,stamp());
          store.orders.setRider(order.id,null);
        }
        change(order,'CANCELLED','order.cancel',actor,payment.status==='pending'?'Cancelled before payment':'Mock refund completed');
        return store.orders.byId(order.id);
      });
    },
    confirmPayment(payload) {
      gateway.verify(payload);
      // Persist expiry independently: a rejected late payment must not roll back cancellation.
      expire(get(payload.orderId));
      return store.transaction(() => {
        const order=get(payload.orderId);
        const payment=store.payments.byOrder(order.id);
        if (payment.status==='succeeded' && payment.provider_ref===payload.ref) return order;
        requireStatus(order,'CREATED');
        if (Number(payload.amount)!==order.amount_cents || payment.amount_cents!==order.amount_cents) fail('Payment amount does not match');
        if (payment.status!=='pending') fail('Payment status cannot be confirmed');
        store.payments.markPaid(order.id,payload.ref,stamp());
        change(order,'PAID','payment.succeeded',null,`Mock ref ${payload.ref}`);
        return store.orders.byId(order.id);
      });
    },
    assign(actor,id,riderId,reason) {
      requireRole(actor,'Dispatcher');
      return store.transaction(() => {
        const order=get(id); const rider=store.users.byId(Number(riderId));
        requireIndependentDispatcher(actor,order);
        if (!rider || !rider.roles.includes('Rider') || !rider.active) fail('Select an active Rider');
        requireIndependentRider(actor,order,rider);
        if (order.status==='PAID') {
          store.assignments.add(order.id,rider.id,'Initial assignment',actor.id);
          store.orders.setRider(order.id,rider.id);
          change(order,'ASSIGNED','dispatch.assign',actor,`Rider ${rider.name}`);
        } else {
          requireStatus(order,'ASSIGNED','PICKING_UP');
          const why=required(reason,'reassignment reason');
          if (order.current_rider_id===rider.id) fail('Choose a different Rider');
          store.assignments.endActive(order.id,stamp());
          store.assignments.add(order.id,rider.id,why,actor.id);
          store.orders.setRiderAndStatus(order.id,rider.id,'ASSIGNED');
          store.event(order.id,'ASSIGNED','dispatch.reassign',actor.id,why);
          notify(order,'Sender','Rider changed','A different Rider has been assigned to your parcel.');
        }
        return store.orders.byId(order.id);
      });
    },
    riderAction(actor,id,action,input={}) {
      requireRole(actor,'Rider');
      return store.transaction(() => {
        const order=get(id);
        if (order.current_rider_id!==actor.id) fail('This task is not assigned to you',403);
        if (order.sender_id===actor.id) fail('You cannot handle an order you placed',403);
        if (action==='depart') { requireStatus(order,'ASSIGNED'); change(order,'PICKING_UP','rider.depart',actor); }
        else if (action==='pickup') { requireStatus(order,'PICKING_UP'); change(order,'PICKED_UP','pickup.confirm',actor); }
        else if (action==='deliver') {
          requireStatus(order,'PICKED_UP');
          recordDelivery(order,actor,input,'delivery.dropoff');
        } else if (action==='fail') {
          requireStatus(order,'ASSIGNED','PICKING_UP','PICKED_UP');
          const stage=order.status==='PICKED_UP'?'DELIVERY':'PICKUP';
          const reasonCode=requireChoice(input.reason_code || 'OTHER',INCIDENT_REASONS,'issue type');
          const reason=requireExplanation(input.reason,'failure reason');
          store.incidents.add(order.id,stage,reasonCode,reason,actor.id,stamp());
          change(order,'FAILED','delivery.fail',actor,`${INCIDENT_REASONS[reasonCode]}: ${reason}`);
        }
        else fail('Unknown Rider action');
        return store.orders.byId(order.id);
      });
    },
    resolveFailure(actor,id,input) {
      requireRole(actor,'Dispatcher');
      return store.transaction(() => {
        const order=get(id); requireStatus(order,'FAILED');
        requireIndependentDispatcher(actor,order);
        const resolution=required(input.resolution,'resolution');
        const incident=store.incidents.openForOrder(order.id);
        const stage=incident?.stage || 'DELIVERY';
        const note=requireExplanation(input.reason || input.evidence,'resolution note');
        if (resolution==='REASSIGN') {
          if (stage!=='PICKUP') fail('A picked-up parcel cannot be reassigned without a custody transfer');
          const rider=store.users.byId(Number(input.rider_id));
          if (!rider || !rider.active || !rider.roles.includes('Rider') || rider.id===order.current_rider_id) fail('Select a different active Rider');
          requireIndependentRider(actor,order,rider);
          store.assignments.endActive(order.id,stamp());
          store.assignments.add(order.id,rider.id,note,actor.id);
          store.orders.setRider(order.id,rider.id);
          change(order,'ASSIGNED','incident.resolve',actor,`Reassigned to ${rider.name}: ${note}`);
          notify(order,'Sender','Rider changed','A new Rider has been assigned after a pickup issue.');
        }
        else if (resolution==='CANCELLED') {
          store.assignments.endActive(order.id,stamp());
          store.orders.setRider(order.id,null);
          change(order,'CANCELLED','incident.resolve',actor,note);
          store.payments.markRefundPending(order.id);
          notify(order,'Sender','Order cancelled after issue','The order was cancelled. The simulated payment is marked for refund review.');
        }
        else if (resolution==='DELIVERED') {
          if (stage!=='DELIVERY') fail('Pickup issues cannot be resolved as delivered');
          recordDelivery(order,actor,input,'incident.resolve');
        } else fail('Invalid resolution');
        if (incident) store.incidents.resolve(incident.id,resolution,note,actor.id,stamp());
        return store.orders.byId(order.id);
      });
    },
    track(no,lastFour) {
      if (!/^\d{4}$/.test(String(lastFour||''))) fail('Enter the last four digits of the phone number');
      const order=store.orders.byTracking(String(no||'').trim().toUpperCase());
      if (!order || !order.recipient_phone.endsWith(String(lastFour))) fail('No matching parcel found',404);
      const point=order.storage_point_id ? store.points.tracking(order.storage_point_id):null;
      const receipt=store.receipts.byOrder(order.id);
      const collection=store.collections.byOrder(order.id);
      const notices=store.notifications.forRecipient(order.id);
      return { tracking_no:order.tracking_no,status:order.status,point,delivered_at:receipt?.delivered_at || null,pickup_code:collection?.collected_at?null:collection?.pickup_code || null,collected_at:collection?.collected_at || null,notices,events:store.events(order.id).filter(e=>!e.event_type.startsWith('dispute.')).map(e=>({status:e.status,created_at:e.created_at,event_type:e.event_type})) };
    }
  };
}
