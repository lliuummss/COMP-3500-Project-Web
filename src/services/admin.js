import { fail, requireRole, required } from '../domain/rules.js';
import { validatePoint } from '../domain/storage-points.js';

export function createAdmin(store, auth) {
  return {
    createStaff(actor,input) { requireRole(actor,'Administrator'); auth.createStaff(input); },
    grantStaff(actor,input) {
      requireRole(actor,'Administrator');
      const role=required(input.role,'Role');
      if (!['Dispatcher','Rider'].includes(role)) fail('Only Dispatcher or Rider access can be granted');
      const email=required(input.email,'Email').toLowerCase();
      const user=store.users.byEmail(email);
      if (!user) fail('No account found for this email address');
      if (store.users.hasRole(user.id,role)) fail('This account already has the selected role');
      store.users.grantRole(user.id,role);
      return store.users.byId(user.id);
    },
    toggleStaff(actor,id) {
      requireRole(actor,'Administrator');
      const staff=store.users.byId(Number(id));
      if (!staff || !staff.roles.some(role=>['Dispatcher','Rider'].includes(role))) fail('Staff member not found');
      store.users.setActive(staff.id,staff.active?0:1);
    },
    createPoint(actor,input) {
      requireRole(actor,'Administrator');
      const p=validatePoint(input);
      store.points.create(p);
    },
    updatePoint(actor,id,input) {
      requireRole(actor,'Administrator');
      const point=store.points.byId(Number(id));
      if (!point) fail('Storage point not found');
      const p=validatePoint(input);
      store.points.update(point.id,p,input.active==='1'?1:0);
    }
  };
}
