// Who sees which page. Sales (field sales) only enters orders; FOC only (marketing) only enters FOC orders;
// Accounts only sees invoices and dispatch.
// The database enforces the same limits, so a hidden page can't be reached by typing its address.
const TEAM = ['super_admin', 'admin', 'manager', 'ops']
const ACC = ['super_admin', 'admin', 'manager', 'accounts']
const ALL = [...TEAM, 'accounts', 'sales', 'marketing']

export const PAGE_ROLES: Record<string, string[]> = {
  '/': TEAM,
  '/orders/new': [...TEAM, 'sales', 'marketing'],
  '/inbox': TEAM,
  '/plan': TEAM,
  '/invoice': ACC,
  '/dispatch': [...TEAM, 'accounts'],
  '/orders': TEAM,
  '/online': TEAM,
  '/returns': TEAM,
  '/invoices': ACC,
  '/downloads': TEAM,
  '/needs': TEAM,
  '/products': TEAM,
  '/customers': TEAM,
  '/checks': TEAM,
  '/team': TEAM,
  '/activity': TEAM,
  '/my-pin': ALL,
  '/orders/:id': ALL, // sales and FOC only get just the orders they entered (database rule)
}

export const mayOpen = (path: string, role?: string) => (PAGE_ROLES[path] ?? TEAM).includes(role ?? '')

/** A short menu for one login (by username); the rest of its pages sit under More. Other managers
 *  (Tejashree, Zeeshan) see the full menu. */
export const SHORT_MENU: Record<string, string[]> = {
  accounts: ['/invoice', '/dispatch', '/orders', '/invoices', '/customers', '/my-pin'],
}

/** Where each login lands. */
export const homeFor = (role?: string, username?: string) =>
  role === 'sales' || role === 'marketing' ? '/orders/new' : role === 'accounts' || (username && SHORT_MENU[username]) ? '/invoice' : '/'
