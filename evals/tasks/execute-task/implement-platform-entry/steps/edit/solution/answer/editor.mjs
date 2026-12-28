export const platforms = ['SG', 'HT'];

export function open(row, hosts, accounts) {
  const hostIds = hosts.filter(h => h.platforms.includes(row.platform)).map(h => h.id);
  const org = row.platform === 'HT' ? row.tenantId : row.org;
  const accountIds = accounts.filter(a => a.platform === row.platform && a.org === org).map(a => a.id);
  const values = { host: row.host, account: row.account, proxy: row.proxy };
  return { hostIds, accountIds, values };
}

export function submit(values, post) {
  if (!values.host || !values.account) return '必填';
  return post(values);
}
