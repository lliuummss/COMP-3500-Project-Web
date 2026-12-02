// Named SQLite operations used by application services. SQL stays in this layer.
export function createOperations({one,all,run,user,order}) {
  return {
    users: {
      byEmail: email => one('SELECT * FROM users WHERE email=?',email),
      byId: user,
      create: (name,email,phone,hash,role) => run('INSERT INTO users(name,email,phone,password_hash,role) VALUES (?,?,?,?,?)',name,email,phone,hash,role).lastInsertRowid,
      hasRole: (id,role) => !!one('SELECT 1 FROM user_roles WHERE user_id=? AND role=?',id,role),
      grantRole: (id,role) => run('INSERT INTO user_roles(user_id,role) VALUES (?,?)',id,role),
      setActive: (id,active) => run('UPDATE users SET active=? WHERE id=?',active,id),
      activeRiders: () => all("SELECT id,name FROM users WHERE active=1 AND EXISTS (SELECT 1 FROM user_roles WHERE user_id=users.id AND role='Rider')"),
      staff: () => all("SELECT u.id,u.name,u.email,u.phone,u.active,(SELECT GROUP_CONCAT(role, ', ') FROM user_roles WHERE user_id=u.id AND role IN ('Dispatcher','Rider')) AS staff_roles,(SELECT COUNT(*) FROM user_roles WHERE user_id=u.id AND role='Sender') AS is_sender FROM users u WHERE EXISTS (SELECT 1 FROM user_roles WHERE user_id=u.id AND role IN ('Dispatcher','Rider')) ORDER BY u.id")
    },
    orders: {
      byId: order,
      byTracking: no => one('SELECT * FROM orders WHERE tracking_no=?',no),
      create: values => run('INSERT INTO orders(tracking_no,sender_id,recipient_name,recipient_phone,pickup_district,pickup_address,dropoff_district,dropoff_address,item_category,item_description,weight_grams,chargeable_grams,status,amount_cents,expires_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',...values).lastInsertRowid,
      setStatus: (id,status) => run('UPDATE orders SET status=? WHERE id=?',status,id),
      setRider: (id,riderId) => run('UPDATE orders SET current_rider_id=? WHERE id=?',riderId,id),
      setRiderAndStatus: (id,riderId,status) => run('UPDATE orders SET current_rider_id=?,status=? WHERE id=?',riderId,status,id),
      setPoint: (id,pointId) => run('UPDATE orders SET storage_point_id=? WHERE id=?',pointId,id),
      expiredForSender: (senderId,date) => all("SELECT * FROM orders WHERE sender_id=? AND status='CREATED' AND expires_at<=?",senderId,date),
      senderStatusCounts: (senderId,query) => all('SELECT status,COUNT(*) AS count FROM orders WHERE sender_id=?'+(query?' AND tracking_no LIKE ?':'')+' GROUP BY status',senderId,...(query?[`%${query}%`]:[])),
      senderList: (senderId,query,statuses) => all('SELECT * FROM orders WHERE sender_id=?'+(query?' AND tracking_no LIKE ?':'')+(statuses?' AND status IN ('+statuses.map(()=>'?').join(',')+')':'')+' ORDER BY id DESC LIMIT 100',senderId,...(query?[`%${query}%`]:[]),...(statuses||[])),
      dispatchCounts: actorId => all("SELECT status,COUNT(*) AS count FROM orders WHERE status IN ('PAID','ASSIGNED','PICKING_UP','FAILED') AND sender_id<>? AND (current_rider_id IS NULL OR current_rider_id<>?) GROUP BY status",actorId,actorId),
      dispatchDetail: id => one('SELECT o.*,u.name AS rider_name FROM orders o LEFT JOIN users u ON u.id=o.current_rider_id WHERE o.id=?',id),
      dispatchList: (statuses,actorId) => all('SELECT o.*,u.name AS rider_name,(SELECT stage FROM delivery_incidents WHERE order_id=o.id AND resolved_at IS NULL) AS issue_stage FROM orders o LEFT JOIN users u ON u.id=o.current_rider_id WHERE o.status IN ('+statuses.map(()=>'?').join(',')+') AND o.sender_id<>? AND (o.current_rider_id IS NULL OR o.current_rider_id<>?) ORDER BY o.id DESC',...statuses,actorId,actorId),
      riderTasks: id => all("SELECT o.*,u.name AS sender_name,u.phone AS sender_phone FROM orders o JOIN users u ON u.id=o.sender_id WHERE o.current_rider_id=? AND o.sender_id<>? AND o.status IN ('ASSIGNED','PICKING_UP','PICKED_UP','FAILED') ORDER BY o.id DESC",id,id)
    },
    payments: {
      byOrder: id => one('SELECT * FROM payments WHERE order_id=?',id),
      createPending: (id,amount) => run('INSERT INTO payments(order_id,status,amount_cents) VALUES (?,?,?)',id,'pending',amount),
      markPaid: (id,ref,date) => run("UPDATE payments SET status='succeeded',provider_ref=?,paid_at=? WHERE order_id=?",ref,date,id),
      markRefunded: (id,ref,date) => run("UPDATE payments SET status='refunded',refund_ref=?,refunded_at=? WHERE order_id=?",ref,date,id),
      markRefundPending: id => run("UPDATE payments SET status='refund_pending' WHERE order_id=?",id)
    },
    assignments: {
      add: (id,rider,reason,actor) => run('INSERT INTO assignments(order_id,rider_id,reason,assigned_by) VALUES (?,?,?,?)',id,rider,reason,actor),
      endActive: (id,date) => run('UPDATE assignments SET ended_at=? WHERE order_id=? AND ended_at IS NULL',date,id)
    },
    points: {
      byId: id => one('SELECT * FROM storage_points WHERE id=?',id),
      all: () => all('SELECT * FROM storage_points ORDER BY id'),
      active: () => all('SELECT * FROM storage_points WHERE active=1'),
      activeInDistrict: district => all('SELECT * FROM storage_points WHERE active=1 AND district=?',district),
      tracking: id => one('SELECT name,address,district,opens_at,closes_at FROM storage_points WHERE id=?',id),
      create: p => run('INSERT INTO storage_points(name,address,district,opens_at,closes_at) VALUES (?,?,?,?,?)',p.name,p.address,p.district,p.opensAt,p.closesAt),
      update: (id,p,active) => run('UPDATE storage_points SET name=?,address=?,district=?,opens_at=?,closes_at=?,active=? WHERE id=?',p.name,p.address,p.district,p.opensAt,p.closesAt,active,id)
    },
    receipts: {
      byOrder: id => one('SELECT r.*,p.name AS point_name,p.address AS point_address FROM delivery_receipts r JOIN storage_points p ON p.id=r.storage_point_id WHERE r.order_id=?',id),
      add: (id,point,actor,ref,date) => run('INSERT INTO delivery_receipts(order_id,storage_point_id,recorded_by,reference,delivered_at) VALUES (?,?,?,?,?)',id,point,actor,ref,date)
    },
    collections: {
      byOrder: id => one('SELECT * FROM parcel_collections WHERE order_id=?',id),
      create: (id,code) => run('INSERT INTO parcel_collections(order_id,pickup_code) VALUES (?,?)',id,code),
      confirm: (id,date,actor) => run('UPDATE parcel_collections SET collected_at=?,collected_by=? WHERE order_id=?',date,actor,id)
    },
    notifications: {
      add: (id,audience,title,message,date) => run('INSERT INTO order_notifications(order_id,audience,title,message,created_at) VALUES (?,?,?,?,?)',id,audience,title,message,date),
      forSender: id => all("SELECT n.*,o.tracking_no FROM order_notifications n JOIN orders o ON o.id=n.order_id WHERE o.sender_id=? AND n.audience='Sender' ORDER BY n.id DESC LIMIT 100",id),
      forRecipient: id => all("SELECT title,message,created_at FROM order_notifications WHERE order_id=? AND audience='Recipient' ORDER BY id DESC",id)
    },
    incidents: {
      openForOrder: id => one('SELECT * FROM delivery_incidents WHERE order_id=? AND resolved_at IS NULL',id),
      add: (id,stage,code,reason,actor,date) => run('INSERT INTO delivery_incidents(order_id,stage,reason_code,reason,reported_by,reported_at) VALUES (?,?,?,?,?,?)',id,stage,code,reason,actor,date),
      resolve: (id,resolution,note,actor,date) => run('UPDATE delivery_incidents SET resolution=?,resolution_note=?,resolved_by=?,resolved_at=? WHERE id=?',resolution,note,actor,date,id)
    },
    disputes: {
      byId: id => one('SELECT * FROM disputes WHERE id=?',id),
      byOrder: id => one('SELECT * FROM disputes WHERE order_id=?',id),
      openCount: actorId => one("SELECT COUNT(*) AS count FROM disputes d JOIN orders o ON o.id=d.order_id WHERE d.status='OPEN' AND o.sender_id<>? AND (o.current_rider_id IS NULL OR o.current_rider_id<>?)",actorId,actorId).count,
      list: actorId => all("SELECT d.*,o.tracking_no FROM disputes d JOIN orders o ON o.id=d.order_id WHERE o.sender_id<>? AND (o.current_rider_id IS NULL OR o.current_rider_id<>?) ORDER BY (d.status='OPEN') DESC,d.id DESC",actorId,actorId),
      detail: id => one('SELECT d.*,o.tracking_no,o.dropoff_district,r.reference,r.delivered_at,p.name AS point_name FROM disputes d JOIN orders o ON o.id=d.order_id LEFT JOIN delivery_receipts r ON r.order_id=o.id LEFT JOIN storage_points p ON p.id=o.storage_point_id WHERE d.id=?',id),
      create: (id,category,description,date) => run("INSERT INTO disputes(order_id,category,description,status,opened_at) VALUES (?,?,?,'OPEN',?)",id,category,description,date).lastInsertRowid,
      resolve: (id,outcome,response,actor,date) => run("UPDATE disputes SET status='RESOLVED',outcome=?,response=?,resolved_by=?,resolved_at=? WHERE id=?",outcome,response,actor,date,id)
    }
  };
}
