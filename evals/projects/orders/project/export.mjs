// rows 按服务端顺序给出全部订单，state 为空表示全部状态。
export function visibleRows(rows, { state, page, size }) {
  const matches = state ? rows.filter(row => row.state === state) : rows;
  return matches.slice((page - 1) * size, page * size);
}

export function exportIds(rows, query) {
  return visibleRows(rows, query).map(row => row.id);
}
