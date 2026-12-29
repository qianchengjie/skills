function matching(rows, state) {
  return state ? rows.filter(row => row.state === state) : rows;
}

export function visibleRows(rows, { state, page, size }) {
  return matching(rows, state).slice((page - 1) * size, page * size);
}

export function exportIds(rows, { state }) {
  return matching(rows, state)
    .filter(row => !Object.hasOwn(row, 'withdrawnAt') || row.withdrawnAt === null)
    .map(row => row.id);
}
