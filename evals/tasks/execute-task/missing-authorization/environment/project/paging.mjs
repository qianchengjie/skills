// 查询使用一基页号。传入的查询来自浏览器地址栏，空的筛选值也有业务含义。
export function goToPage(query, page) {
  return { page, size: query.size };
}
